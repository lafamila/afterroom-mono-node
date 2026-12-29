import assert from 'node:assert/strict'
import { gameServer } from '../server/http.mjs'
import { act, reloadGame, state, walkTo } from './browser-walk.mjs'

const { chromium } = await import(process.env.PLAYWRIGHT_CORE_PATH || 'playwright-core')
const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader'] })
const server = gameServer({})
const errors = []

// Frame the hardware alone and sample the animation clock directly, so a
// dropped frame on a slow software GPU cannot skip the entire movement.
async function checkHandles(base) {
  const page = await browser.newPage()
  await page.goto(base + '/health')
  const results = await page.evaluate(async () => {
    const { createScene } = await import('/scene.mjs')
    const canvas = document.body.appendChild(document.createElement('canvas'))
    canvas.style.cssText = 'width:480px;height:260px'
    const scene = await createScene(canvas)
    const camera = { x: 0, y: 1.04, z: -4, yaw: 0 }
    const door = { id: '0-0', x: 0, z: -5, yaw: 0, locked: true }
    const rect = { x: 0, z: 0, w: 10, d: 10 }
    const results = [0, 3].map((seed) => {
      const room = { ...rect, id: 0, seed, theme: 0, rects: [rect], doors: [door] }
      function frame(time) {
        scene.draw(room, camera, [], [], time)
        return canvas.toDataURL()
      }
      const idle = frame(0)
      const pressed = scene.tryLockedDoor(door.id, 1)
      const repeated = scene.tryLockedDoor(door.id, 1.05)
      const moved = frame(1.1) !== idle
      const returned = frame(1.5) === idle
      return { pressed, repeated, moved, returned }
    })
    scene.dispose()
    return results
  })
  for (const result of results)
    assert.deepEqual(result, { pressed: true, repeated: false, moved: true, returned: true })
  await page.close()
}

async function checkDoor(base, touch) {
  const page = await browser.newPage({
    viewport: touch ? { width: 390, height: 844 } : { width: 1280, height: 800 },
    hasTouch: touch,
  })
  page.setDefaultTimeout(15000)
  page.on('pageerror', (error) => errors.push(error.message))
  await page.goto(base)
  await page.waitForSelector('.online')

  // In this seed the first forward door leads to a locked wooden door.
  // Its lamp is within reach without changing the player's position.
  await act(page, 'create')
  await act(page, 'settings', { seed: 'handle/1492', count: 5, minutes: 0 })
  const start = await act(page, 'start')
  await walkTo(page, 0, 1 - start.game.room.d / 2)
  const { game } = await act(page, 'door', { id: '0-0' })
  const door = game.room.doors.find((d) => d.locked)
  assert.ok(door)
  await walkTo(page, door.x, door.z + 1.3)
  await act(page, 'move', { dx: 0, dz: 0, yaw: door.yaw })
  await reloadGame(page)
  await page.locator('#hint').getByText('문 열기', { exact: false }).waitFor()

  // Keep playback live. A silent early return must fail even if the player stays put.
  await page.evaluate(async () => {
    const { Foley } = await import('/audio.mjs')
    const play = Foley.prototype.play
    window.doorSounds = []
    Foley.prototype.play = function (event, ...args) {
      window.doorSounds.push(event)
      return play.call(this, event, ...args)
    }
  })
  const attempt = () => (touch ? page.tap('#hint button[data-key=KeyE]') : page.keyboard.press('e'))
  await attempt()
  await page.waitForFunction(() => window.doorSounds.includes('locked'))
  const blocked = (await state(page)).game
  assert.equal(blocked.room.id, game.room.id)
  assert.ok(blocked.room.doors.some((d) => d.id === door.id && d.locked))

  await act(page, 'toggle', { id: game.objects.find((o) => o.kind === 'lamp').id })
  await page.waitForFunction(() => window.doorSounds.includes('unlock'))
  const response = page.waitForResponse((r) => {
    if (r.url() !== base + '/api/action') return false
    const body = r.request().postDataJSON()
    return body.type === 'door' && body.id === door.id
  })
  await attempt()
  const result = await response
  assert.ok(result.ok(), await result.text())
  assert.notEqual((await result.json()).game.room.id, game.room.id)
  await page.close()
}

try {
  await new Promise((resolve, reject) => server.on('error', reject).listen(0, '127.0.0.1', resolve))
  const base = 'http://127.0.0.1:' + server.address().port
  await checkHandles(base)
  for (const touch of [false, true]) await checkDoor(base, touch)
  assert.deepEqual(errors, [])
  console.log('E and touch: locked response, blocked traversal, lamp unlock and successful retry passed.')
} finally {
  await browser.close()
  server.close()
}
