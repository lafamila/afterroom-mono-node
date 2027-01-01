import assert from 'node:assert/strict'
import { AsyncLocalStorage } from 'node:async_hooks'
import { gameServer } from '../server/http.mjs'
import { previewPixelMenu, state } from './browser-walk.mjs'

const { chromium } = await import(process.env.PLAYWRIGHT_CORE_PATH || 'playwright-core')
const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader'] })
const server = gameServer({})
const clock = new AsyncLocalStorage()
const realTime = Date.now
let now

function near(actual, expected, tolerance, label) {
  assert.ok(Math.abs(actual - expected) <= tolerance, `${label}: expected ${expected}, received ${actual}`)
}

async function exercise(pixel) {
  const page = await browser.newPage({ viewport: { width: 800, height: 500 } })
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  page.on('response', response => {
    if (response.status() >= 400) errors.push(response.status() + ' ' + response.url())
  })
  const base = 'http://127.0.0.1:' + server.address().port
  now = undefined
  await page.clock.install()
  if (pixel) await previewPixelMenu(page)
  await page.goto(base)
  await page.waitForSelector('#connection.online')
  await page.click(pixel ? '#pixel-tutorial' : '#tutorial')
  await page.click('#help-start')
  await page.waitForSelector('#dialog', { state: 'hidden' })
  if (pixel) await page.waitForSelector('#pixel-view[data-ready=true]:visible')
  else await page.waitForFunction(() => document.getElementById('view').width !== 300
    && document.getElementById('graphics-status').hidden)

  // Advance one input frame at a time on both clocks. Wait for its real HTTP
  // response before advancing again, regardless of renderer or network speed.
  now = realTime() + 1000
  await page.clock.pauseAt(now)
  const advance = ms => {
    now += ms
    return page.clock.fastForward(ms)
  }
  await page.keyboard.down('ShiftLeft')
  await advance(800)
  let { game: { me } } = await state(page)
  const full = { remaining: 5000, windedUntil: 0 }
  assert.deepEqual(me.sprint, full, 'holding Shift while stationary must not consume stamina')

  // The tutorial has a clear central aisle. Reverse before reaching either wall.
  let key = 'KeyW'
  await page.keyboard.down(key)
  const frame = 80
  async function move(slices = 1) {
    if (key === 'KeyW' ? me.z < -5 : me.z > 5) {
      await page.keyboard.up(key)
      key = key === 'KeyW' ? 'KeyS' : 'KeyW'
      await page.keyboard.down(key)
    }
    const [response] = await Promise.all([
      page.waitForResponse(r => r.url() === base + '/api/action' && r.request().postDataJSON()?.type === 'move',
        { timeout: 3000 }),
      (async () => {
        for (let i=0; i<slices; i++) await advance(frame/slices)
      })(),
    ])
    assert.ok(response.ok(), 'move returned HTTP ' + response.status())
    const snapshot = await response.json()
    assert.equal(snapshot.now, now)
    const before = me.z
    me = snapshot.game.me
    near(me.x, 0, .01, 'central aisle')
    const direction = key === 'KeyW' ? -1 : 1
    return {
      requested: direction * response.request().postDataJSON().dz,
      traveled: direction * (me.z - before),
    }
  }

  const speeds = []
  async function pace(frames, speed, label) {
    let requested = 0, traveled = 0
    for (let i = 0; i < frames; i++) {
      const step = await move()
      requested += step.requested
      traveled += step.traveled
    }
    const seconds = frames * frame / 1000
    near(requested / seconds, speed, .05, label + ' client m/s')
    near(traveled / seconds, speed, .05, label + ' server m/s')
    speeds.push(label + ' ' + (traveled / seconds).toFixed(2))
  }

  await pace(62, 5.4, 'sprint')
  near(me.sprint.remaining, 40, 1, 'sprint time left at 4.96s')
  // Five render frames share one move request. From 4.96s to 5.04s
  // only the first 40 ms are at sprint speed.
  const crossing = await move(5)
  const mixed = .04 * 5.4 + .04 * 1.71
  near(crossing.requested, mixed, .001, 'client distance across 5s')
  near(crossing.traveled, mixed, .001, 'server distance across 5s')
  const until = me.sprint.windedUntil
  assert.equal(until - now, 3000, 'forced recovery duration')
  assert.equal(me.sprint.remaining, 0)
  await pace(12, 1.71, 'exhausted with Shift')
  await page.keyboard.up('ShiftLeft')
  await pace(12, 1.71, 'exhausted without Shift')
  await page.keyboard.down('ShiftLeft')
  await pace(12, 1.71, 'exhausted after pressing Shift again')
  await page.keyboard.up(key)
  await advance(until - now - 1)
  assert.deepEqual((await state(page)).game.me.sprint, { remaining: 0, windedUntil: until })
  await advance(1)
  assert.deepEqual((await state(page)).game.me.sprint, full)
  await page.keyboard.down(key)
  await pace(8, 5.4, 'recovered sprint')
  await page.keyboard.up('ShiftLeft')
  await pace(8, 2.85, 'normal walk')
  assert.deepEqual(errors, [])
  await page.close()
  console.log((pixel ? 'Pixel' : 'First-person') + ' · 5s sprint / 3s recovery · m/s · ' + speeds.join(', '))
}

try {
  await new Promise((resolve, reject) =>
    clock.run(true, () => server.on('error', reject).listen(0, '127.0.0.1', resolve)))
  Date.now = () => clock.getStore() && now !== undefined ? now : realTime()
  await exercise(true)
  await exercise(false)
} finally {
  Date.now = realTime
  await browser.close()
  server.close()
}
