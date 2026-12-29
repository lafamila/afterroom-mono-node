import assert from 'node:assert/strict'
import { gameServer } from '../server/http.mjs'
import { state } from './browser-walk.mjs'
const { chromium } = await import(process.env.PLAYWRIGHT_CORE_PATH || 'playwright-core')
const live = process.argv.includes('--local')
const server = live ? null : gameServer({})
if (server) await new Promise((resolve, reject) => server.on('error', reject).listen(0, '127.0.0.1', resolve))
const base = 'http://127.0.0.1:' + (server ? server.address().port : 3055)
const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader'] })
const page = await browser.newPage({ viewport: { width: 1100, height: 720 } })
page.setDefaultTimeout(18000)
const errors = []
page.on('pageerror', (error) => errors.push(error.message))
async function shoot(name) {
  if (process.env.SHOT_DIR) await page.screenshot({ path: process.env.SHOT_DIR + '/' + name + '.png' })
}
async function move(key, until) {
  const done = page.waitForResponse(
    async (r) =>
      r.url() === base + '/api/action' &&
      r.request().postDataJSON().type === 'move' &&
      until((await r.json()).game.me),
  )
  await page.keyboard.down(key)
  try {
    await done
  } catch (error) {
    console.error('Blocked moving', key, (await state(page)).game?.me, await page.innerText('#hint'))
    throw error
  } finally {
    await page.keyboard.up(key)
  }
}
try {
  await page.goto(base)
  await page.waitForSelector('.online')
  const button = await page.locator('#tutorial').boundingBox()
  const x = Math.round(button.x + button.width / 2),
    y = Math.round(button.y + button.height / 2)
  await page.mouse.click(x, y)
  await page.waitForFunction(() => document.getElementById('view').width !== 300)
  // No extra click on the canvas. Confirm movement even in Chromium configurations
  // that refuse pointer lock when using an emulated viewport.
  const turn = async (to, check) => {
    const moved = page.waitForResponse(
      async (r) =>
        r.url() === base + '/api/action' &&
        r.request().postDataJSON().type === 'move' &&
        check((await r.json()).game.me.yaw),
    )
    await page.mouse.move(to, y)
    await moved
  }
  await turn(x + 40, (yaw) => yaw > 0.05)
  await turn(x, (yaw) => Math.abs(yaw) < 0.015)
  await move('w', (me) => me.z <= 2.25)
  await move('d', (me) => me.x >= 2.14)
  await page.waitForFunction(() => document.getElementById('hint').textContent.includes('들기'))
  await page.keyboard.press('f')
  await page.waitForSelector('canvas.painting')
  await move('d', (me) => me.x >= 8.3)
  await move('ArrowRight', (me) => me.yaw >= 1.22)
  await page.waitForTimeout(350)
  const first = (await state(page)).game
  console.log(
    'At tutorial wall',
    first.me.x,
    first.me.z,
    first.me.yaw,
    first.me.held.kind,
    first.me.held.remaining,
  )
  assert.equal(first.me.held.kind, 'spray')
  assert.ok(9 - first.me.x < 1)
  await page.keyboard.press('r')
  await page.waitForResponse(
    async (r) => r.url() === base + '/api/state' && (await r.json()).game.room.paint.length > 0,
  )
  const after = (await state(page)).game
  console.log('First mark', after.room.paint.length, await page.locator('#toast').innerText())
  await shoot('first')
  assert.ok(after.room.paint.length > 0)
  if (!live) assert.ok(after.me.held.remaining < first.me.held.remaining)
  await page.mouse.down()
  await page.mouse.move(x + 180, y - 80, { steps: 10 })
  await page.mouse.up()
  await page.waitForResponse(
    async (r) =>
      r.url() === base + '/api/state' && (await r.json()).game.room.paint.some((s) => s.points.length >= 2),
  )
  await shoot('stroke')
  assert.deepEqual(errors, [])
  console.log('Tutorial pickup and close-range drawing passed without reload or injected player state.')
} finally {
  if (page.url().startsWith(base))
    await page.request.post(base + '/api/action', { headers: { origin: base }, data: { type: 'leave' } })
  await browser.close()
  server?.close()
}
