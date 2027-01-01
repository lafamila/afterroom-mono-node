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
      // A teammate can relock and try the door in one network update.
      // The last visible frame is still open when the attempt arrives.
      room.doors = [{ ...door, locked: false }]
      frame(.9)
      room.doors = [door]
      const pressed = scene.tryLockedDoor(room, door.id, 1)
      const repeated = scene.tryLockedDoor(room, door.id, 1.05)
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

async function openGame(base, touch) {
  const page = await browser.newPage({
    viewport: touch ? { width: 390, height: 844 } : { width: 1280, height: 800 },
    hasTouch: touch,
  })
  page.setDefaultTimeout(15000)
  page.on('pageerror', (error) => errors.push(error.message))
  await page.goto(base)
  await page.waitForSelector('.online')
  return page
}

async function checkDoor(base) {
  // In this seed the first forward door leads to a lamp-controlled wooden door.
  // Its lamp is within reach without changing the player's position.
  const pages = await Promise.all([openGame(base, false), openGame(base, true)])
  const [host, peer] = pages
  const { lobby } = await act(host, 'create')
  await act(peer, 'join', { code: lobby.code })
  await act(host, 'settings', { seed: 'handle/1492', count: 5, minutes: 0 })
  const start = await act(host, 'start')
  await Promise.all(pages.map(async (p) => {
    await walkTo(p, 0, 1 - start.game.room.d / 2)
    await act(p, 'door', { id: '0-0' })
  }))
  const { game } = await state(host)
  const door = game.room.doors.find((d) => d.yaw === 0)
  assert.ok(door)
  await Promise.all(pages.map(async (page) => {
    await walkTo(page, door.x, door.z + 1.3)
    await act(page, 'move', { dx: 0, dz: 0, yaw: door.yaw })
  }))
  const { me, players:[other] } = (await state(host)).game
  assert.ok(Math.hypot(me.x - other.x, me.z - other.z) < .02)
  await Promise.all(pages.map(async page => {
    await reloadGame(page)
    await page.locator('#hint').getByText('문 열기', { exact: false }).waitFor()
    assert.doesNotMatch(await page.innerText('#hint'), /탐사일지 공유/)
    await page.evaluate(async () => {
      const { Foley } = await import('/audio.mjs')
      const play = Foley.prototype.play
      window.doorSounds = []
      Foley.prototype.play = function (event, ...args) {
        window.doorSounds.push(event)
        return play.call(this, event, ...args)
      }
    })
  }))
  const attempt = (page) => (page === peer ? peer.tap('#hint button[data-key=KeyE]') : host.keyboard.press('e'))
  const heard = { lock: 0, unlock: 0, locked: 0 }
  async function hearBoth(event) {
    const count = ++heard[event]
    await Promise.all(
      pages.map((page) =>
        page.waitForFunction(
          ([sound, n]) => window.doorSounds.filter((s) => s === sound).length === n,
          [event, count],
        ),
      ),
    )
  }

  const lamp = game.objects.find((o) => o.kind === 'lamp')
  async function toggle(page, locked) {
    await act(page, 'toggle', { id: lamp.id })
    await hearBoth(locked ? 'lock' : 'unlock')
    for (const p of pages) {
      const { game } = await state(p)
      const visible = game.room.doors.find((d) => d.id === door.id)
      assert.ok(visible)
      assert.equal(!!visible.locked, locked)
      assert.ok(!('past' in game.room) && !('past' in game.me))
      assert.deepEqual(Object.keys(visible).sort(), locked ? ['id', 'locked', 'x', 'yaw', 'z'] : ['id', 'x', 'yaw', 'z'])
      assert.equal(await p.locator('#era').count(), 0)
      assert.doesNotMatch(await p.innerText('#play'), /과거|현재|스탠드|켜짐|꺼짐/)
    }
    if (process.env.SHOT_DIR) {
      const name = locked ? 'relocked' : 'unlocked'
      await host.screenshot({ path: process.env.SHOT_DIR + '/desktop-' + name + '.png' })
      await peer.screenshot({ path: process.env.SHOT_DIR + '/touch-' + name + '.png' })
    }
  }

  // The initial power and opening condition are independent. First reach the
  // open state, then let the touch player lock it and the keyboard player reopen it.
  if (door.locked) await toggle(host, false)
  await toggle(peer, true)
  for (const [i, page] of pages.entries()) {
    if (i) await page.waitForTimeout(500)
    await attempt(page)
    // Both local and remote playback require a successful handle animation.
    await hearBoth('locked')
    const blocked = (await state(page)).game
    assert.equal(blocked.room.id, game.room.id)
    assert.ok(blocked.room.doors.some((d) => d.id === door.id && d.locked))
  }

  await toggle(host, false)
  for (const page of pages) {
    const response = page.waitForResponse((r) => {
      if (r.url() !== base + '/api/action') return false
      const body = r.request().postDataJSON()
      return body.type === 'door' && body.id === door.id
    })
    await attempt(page)
    const result = await response
    assert.ok(result.ok(), await result.text())
    assert.notEqual((await result.json()).game.room.id, game.room.id)
    await page.close()
  }
}

try {
  await new Promise((resolve, reject) => server.on('error', reject).listen(0, '127.0.0.1', resolve))
  const base = 'http://127.0.0.1:' + server.address().port
  await checkHandles(base)
  await checkDoor(base)
  assert.deepEqual(errors, [])
  console.log('E and touch: shared relock, blocked attempts, shared unlock and successful retries passed.')
} finally {
  await browser.close()
  server.close()
}
