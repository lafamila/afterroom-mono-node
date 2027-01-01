import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { gameServer } from '../server/http.mjs'
import { fieldView, markPosition } from '../public/pixel/field.mjs'
import { paintSurfaces, paintTarget } from '../public/pixel/paint.mjs'
import { FLOOR, paintSize, walls } from '../public/walls.mjs'
import { act, state, walkTo } from './browser-walk.mjs'

const { chromium } = await import(process.env.PLAYWRIGHT_CORE_PATH || 'playwright-core')
const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader'] })
const server = gameServer({})
const output = process.env.SHOT_DIR
const errors = []
const canvas = '#pixel-paint-canvas'
const ready = 'body.pixel-mode #pixel-view[data-ready=true]:visible'
let base

async function open(touch) {
  const page = await browser.newPage({
    viewport: touch ? { width: 390, height: 844 } : { width: 1280, height: 800 },
    hasTouch: touch, isMobile: touch, reducedMotion: 'reduce',
  })
  page.setDefaultTimeout(20_000)
  page.on('pageerror', e => errors.push(e.message))
  page.on('response', r => {
    if (r.status() >= 400) errors.push(r.status() + ' ' + r.url())
  })
  await page.goto(base)
  await page.waitForSelector('#connection.online')
  const press = selector => touch ? page.tap(selector) : page.click(selector)
  const shot = async name => {
    if (output) await page.screenshot({ path: join(output, (touch ? 'touch-' : 'desktop-') + name + '.png'), scale: 'css' })
  }
  async function useCan() {
    if (touch) await page.tap('#pixel-hand')
    else await page.keyboard.press('r')
    assert.equal(await page.isVisible('dialog[open] #pixel-talk'),false)
  }
  async function closePaint() {
    if (touch) await page.tap('#close')
    else await page.keyboard.press('Escape')
    await page.waitForSelector('#pixel-paint', { state: 'detached' })
    assert.equal(await page.isVisible('dialog[open]'), false)
  }
  return { page, touch, press, shot, useCan, closePaint }
}

// This runs in the page. Sample actual rendered pixels, including the room's
// lighting and vignette, rather than the unshaded paint atlas.
function redPixels({ selector, area, minimum }) {
  const el = document.querySelector(selector)
  const ctx = el.getContext('2d')
  const pixels = ctx.getImageData(...(area ?? [0, 0, el.width, el.height])).data
  let count = 0
  for (let i = 0; i < pixels.length; i += 4) {
    const r = pixels[i], g = pixels[i + 1], b = pixels[i + 2]
    if (r > 90 && r > 1.8 * g && r > 1.8 * b) count++
  }
  return minimum === undefined ? count : count >= minimum
}

// Keep the mark inside a small patch alongside the north doorway. Opposite
// sides make each player's contribution distinguishable after a refresh.
function line(game, floor, side) {
  const { room } = game
  const wall = floor ? FLOOR : walls(room).findIndex(edge => edge.yaw === 0)
  const [width, height] = paintSize(room, wall)
  const shape = floor ? [[1, .78], [1.64, .78], [1.15, 1.45]] : [[1, .4], [1.64, .4], [1.15, .7]]
  const points = shape.map(([x, y]) => [.5 + side * x / width, floor ? 1 - y / height : y])
  for (const [u, v] of points) assert.ok(paintTarget(game, wall, u, v))
  return { wall, points }
}

async function region(player, mark) {
  const { page, touch } = player
  const { game } = await state(page)
  const [w, h] = await page.locator('#pixel-view').evaluate(el => [el.clientWidth, el.clientHeight])
  const view = fieldView(game.room, game.me, w, h, touch)
  const positions = mark.points.map(([u, v]) => markPosition(game.room, mark.wall, u, v))
  const xs = positions.map(p => view.x + p.x), ys = positions.map(p => view.y + p.y)
  const x = Math.min(...xs) - 3, y = Math.min(...ys) - 3
  const area = [x, y, Math.max(...xs) - x + 4, Math.max(...ys) - y + 4]
  const box = { selector: '#pixel-view', area }
  const before = await page.evaluate(redPixels, box)
  return () => page.waitForFunction(redPixels, { ...box, minimum: before + 12 })
}

async function drag(player, mark, game) {
  const { page, touch } = player
  const { wall, points } = mark
  assert.equal(Number(await page.getAttribute(canvas, 'data-wall')), wall)
  const sheet = paintSurfaces(game, game.me.yaw).find(s => s.wall === wall)
  const box = await page.locator(canvas).boundingBox()
  const cdp = touch ? await page.context().newCDPSession(page) : null
  for (const [i, point] of points.entries()) {
    const [u, v] = sheet.map(point)
    assert.ok(u > 0 && u < 1 && v > 0 && v < 1)
    const x = box.x + u * box.width, y = box.y + v * box.height
    if (cdp) {
      await cdp.send('Input.dispatchTouchEvent', {
        type: i ? 'touchMove' : 'touchStart', touchPoints: [{ x, y, id: 1 }],
      })
    } else {
      await page.mouse.move(x, y, { steps: i ? 4 : 1 })
      if (!i) await page.mouse.down()
    }
  }
  if (cdp) {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    await cdp.detach()
  } else await page.mouse.up()

  // The pen batches points and may send more than one packet per gesture.
  // Only accept a poll that contains the final endpoint or an exhausted can.
  const [w, h] = paintSize(game.room, wall)
  const near = ([a, b], [c, d]) => Math.hypot((a - c) * w, (b - d) * h) < .09
  const response = await page.waitForResponse(async r => {
    if (r.url() !== base + '/api/state' || !r.ok()) return false
    const { game: next } = await r.json()
    const last = next.room.paint.at(-1)
    return next.room.paintVersion > game.room.paintVersion && last.wall === wall &&
      (!next.me.held.remaining || near(last.points.at(-1), points.at(-1)))
  })
  const { game: next } = await response.json()
  const fresh = next.room.paint.slice(game.room.paint.length)
  assert.ok(fresh.every(s => s.wall === wall))
  assert.ok(near(fresh[0].points[0], points[0]))
  assert.ok(next.me.held.remaining < game.me.held.remaining)
  return next
}

async function paint(player, observer) {
  const { page, press, shot, useCan, closePaint } = player
  await page.bringToFront()
  let { game } = await state(page)
  assert.equal(game.me.held.remaining, 12)
  const [wall, floor] = [false, true].map(f => line(game, f, player.touch ? 1 : -1))
  const checks = await Promise.all([player, observer].flatMap(p => [region(p, wall), region(p, floor)]))
  await shot('room-before')
  await useCan()
  await page.waitForSelector(canvas)
  for (const mark of [wall, floor]) {
    const surface = mark.wall === FLOOR ? 'floor' : 'wall'
    await press('#pixel-paint [data-surface=' + surface + ']')
    await shot(surface + '-before')
    game = await drag(player, mark, game)
    assert.ok(game.me.held.remaining > 0)
    await page.waitForFunction(redPixels, { selector: canvas, minimum: 12 })
    await shot(surface + '-after')
  }
  await closePaint()
  await Promise.all(checks.map(check => check()))
  await shot('room-after')
  await observer.page.reload()
  await observer.page.waitForSelector(ready)
  assert.deepEqual((await state(observer.page)).game.room.paint, game.room.paint)
  await Promise.all(checks.slice(2).map(check => check()))
  await observer.shot('peer-reloaded')

  await page.bringToFront()
  await useCan()
  await page.waitForSelector(canvas)
  await press('#pixel-paint [data-surface=floor]')
  await page.waitForFunction(redPixels, { selector: canvas, minimum: 12 })
  for (let i = 0; i < 12 && game.me.held.remaining; i++) game = await drag(player, floor, game)
  assert.equal(game.me.held.remaining, 0)
  await page.waitForFunction(() => document.getElementById('pixel-paint-level').textContent === '0%')
  await shot('empty')
  await closePaint()
  await useCan()
  await page.locator('#toast').filter({ hasText: '스프레이가 비었다' }).waitFor()
  assert.equal(await page.locator(canvas).count(), 0)
  assert.deepEqual((await state(page)).game.room.paint, game.room.paint)
}

try {
  if (output) await mkdir(output, { recursive: true })
  await new Promise((resolve, reject) => server.on('error', reject).listen(0, '127.0.0.1', resolve))
  base = 'http://127.0.0.1:' + server.address().port
  const desktop = await open(false), mobile = await open(true)
  const { lobby } = await act(desktop.page, 'create')
  await act(desktop.page, 'settings', { seed: 'rewards/239', count: 5, minutes: 0, pixel: true })
  await act(mobile.page, 'join', { code: lobby.code })
  await act(mobile.page, 'buy', { kind: 'spray' })
  await act(mobile.page, 'loadout', { items: ['spray'] })
  const { game } = await act(desktop.page, 'start')
  await act(desktop.page, 'pickup', { id: '0-spray' })
  await act(mobile.page, 'deploy', { slot: 0 })
  await Promise.all([desktop, mobile].map(async ({ page, touch }) => {
    await walkTo(page, 0, 0)
    await walkTo(page, touch ? .38 : -.38, 2.4 - game.room.d / 2)
    await act(page, 'move', { dx: 0, dz: 0, yaw: 0 })
    await page.reload()
    await page.waitForSelector(ready)
  }))
  await paint(desktop, mobile)
  await paint(mobile, desktop)
  assert.deepEqual(errors, [])
  console.log('Mouse and touch wall/floor marks, peer reloads, colour, editor cleanup and empty cans passed.')
} finally {
  await browser.close()
  server.close()
}
