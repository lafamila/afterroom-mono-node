import assert from 'node:assert/strict'
import { act, reloadGame, state } from './browser-walk.mjs'
import { gameServer } from '../server/http.mjs'
const { chromium } = await import(process.env.PLAYWRIGHT_CORE_PATH || 'playwright-core')
const server = gameServer({})
await new Promise((resolve, reject) => server.on('error', reject).listen(0, '127.0.0.1', resolve))
const base = 'http://127.0.0.1:' + server.address().port
const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader'] })
const errors = []

async function open(mobile) {
  const p = await browser.newPage({
    viewport: mobile ? { width: 390, height: 844 } : { width: 1100, height: 720 },
    hasTouch: mobile,
  })
  p.on('pageerror', (e) => errors.push(e.message))
  p.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text())
  })
  p.setDefaultTimeout(20000)
  await p.goto(base)
  await p.waitForSelector('.online')
  return p
}
async function shot(p, name) {
  if (process.env.SHOT_DIR) await p.screenshot({ path: process.env.SHOT_DIR + '/' + name + '.png' })
}
async function aim(p) {
  await act(p, 'move', { dx: 0, dz: 0, yaw: Math.PI })
  await reloadGame(p)
}

// Reproduce the exact pickup → aim → first press path before the reload tests.
async function firstStroke(p, observer, mobile, prefix) {
  const turned = p.waitForRequest(
    (r) =>
      r.url() === base + '/api/action' && r.postDataJSON().type === 'move' && r.postDataJSON().yaw >= 2.77,
  )
  await p.keyboard.down('ArrowRight')
  try {
    await turned
  } finally {
    await p.keyboard.up('ArrowRight')
  }
  await p.waitForSelector('#view.in-range')
  const press = async (action) => {
    const response = p.waitForResponse(
      (r) => r.url() === base + '/api/action' && r.request().postDataJSON().type === 'spray',
    )
    await action()
    const res = await response
    assert.ok(res.ok(), await res.text())
    return (await res.json()).game
  }
  // Mouse movement now changes the camera immediately, even before a click.
  // Press at the current pointer position so the pre-aimed reticle stays on the wall.
  const click = async () => {
    await p.mouse.down()
    await p.mouse.up()
  }
  const first = await press(mobile ? () => p.touchscreen.tap(195, 422) : click)
  assert.ok(first.me.held.remaining < 12)
  assert.equal(first.room.paint.length, 1)
  assert.deepEqual((await state(observer)).game.room.paint, first.room.paint)
  if (!mobile) {
    const key = await press(() => p.keyboard.press('r'))
    assert.equal(key.room.paint.length, 2)
    const again = await press(click)
    assert.equal(again.room.paint.length, 3)
  }
  await shot(p, prefix + '-first')
}

async function emptyCan(p, mobile, room, prefix) {
  const wall = room.paint[0].wall
  const points = Array.from({ length: 32 }, (_, i) => [0.5 + i * 0.001, 0.47 + (i % 2) * 0.056])
  let snapshot = await state(p)
  for (let i = 0; i < 8 && snapshot.game.me.held.remaining > 0; i++) {
    snapshot = await act(p, 'spray', { room: room.id, wall, points })
  }
  assert.equal(snapshot.game.me.held.remaining, 0)
  await p.waitForResponse(
    async (r) => r.url() === base + '/api/state' && (await r.json()).game.me.held.remaining === 0,
  )
  await p.waitForTimeout(250)
  await shot(p, prefix + '-empty')
  const painted = snapshot.game.room.paint
  if (mobile) await p.touchscreen.tap(195, 420)
  else await p.mouse.click(550, 360)
  await p.waitForTimeout(350)
  assert.deepEqual((await state(p)).game.room.paint, painted)
}
async function drawLine(p, mobile) {
  const { width: w, height: h } = p.viewportSize()
  const path = [
    [0.46, 0.57],
    [0.405, 0.485],
    [0.42, 0.425],
    [0.46, 0.415],
    [0.5, 0.45],
    [0.54, 0.415],
    [0.58, 0.425],
    [0.595, 0.485],
    [0.5, 0.625],
    [0.46, 0.57],
  ]
  const cdp = mobile ? await p.context().newCDPSession(p) : null
  for (const [i, [u, v]] of path.entries()) {
    const x = Math.round(w * u),
      y = Math.round(h * v)
    if (mobile) {
      await cdp.send('Input.dispatchTouchEvent', {
        type: i ? 'touchMove' : 'touchStart',
        touchPoints: [{ x, y, id: 3 }],
      })
    } else {
      await p.mouse.move(x, y, { steps: i ? 5 : 1 })
      if (!i) await p.mouse.down()
    }
    await p.waitForTimeout(65)
  }
  if (mobile) await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  else await p.mouse.up()
}

try {
  for (const mobile of [false, true]) {
    const p = await open(mobile),
      observer = await open(false)
    const prefix = mobile ? 'spray-touch' : 'spray-mouse'
    await p.click('#create')
    await p.fill('#seed', 'paint1')
    await p.locator('#count').press('Home')
    await observer.click('#join')
    await observer.fill('#joinCode', await p.innerText('#code'))
    await observer.click('#entry button')
    await observer.waitForSelector('#lobby:visible')
    await p.click('#start')
    for (const q of [p, observer])
      await q.waitForFunction(() => document.getElementById('view').width !== 300)
    await p.keyboard.down('ArrowRight')
    try {
      await p.waitForFunction(() => document.getElementById('hint').textContent.includes('들기'))
    } finally {
      await p.keyboard.up('ArrowRight')
    }
    await shot(p, prefix + '-pickup')
    if (mobile) await p.tap('[data-key=KeyF]')
    else await p.keyboard.press('f')
    await p.waitForSelector('canvas.painting')
    assert.equal((await state(p)).game.me.held.kind, 'spray')
    await firstStroke(p, observer, mobile, prefix)
    if (!mobile) {
      await p.mouse.move(550, 360)
      await p.waitForTimeout(350)
    }
    await aim(p)
    await aim(observer)
    await p.bringToFront()
    if (!mobile) {
      const lockedStroke = p.waitForResponse(
        (r) => r.url() === base + '/api/action' && r.request().postDataJSON().type === 'spray',
      )
      await p.mouse.click(550, 360)
      await lockedStroke
      const initialCount = (await state(p)).game.room.paint.length
      const before = (await state(p)).game.me.yaw
      const moved = p.waitForRequest(
        (r) =>
          r.url() === base + '/api/action' &&
          r.postDataJSON().type === 'move' &&
          Math.abs(r.postDataJSON().yaw - before) > 0.05,
      )
      await p.mouse.move(610, 360)
      await moved
      await p.mouse.move(550, 360)
      await p.waitForTimeout(250)
      assert.equal((await state(p)).game.room.paint.length, initialCount)
    }
    await shot(p, prefix + '-before')
    const offset = (await state(p)).game.room.paint.length
    await drawLine(p, mobile)
    // Use the last acknowledged stroke, even on the software renderer.
    await p.waitForResponse(async (r) => {
      if (r.url() !== base + '/api/state') return false
      const ink = (await r.json()).game.room.paint.slice(offset)
      if (!ink.length) return false
      const points = ink.flatMap((stroke) => stroke.points)
      return (
        points.length >= 10 &&
        Math.hypot(points[0][0] - points.at(-1)[0], points[0][1] - points.at(-1)[1]) < 0.004
      )
    })
    const room = (await state(p)).game.room
    const drawing = room.paint.slice(offset)
    const points = drawing.flatMap((s) => s.points)
    console.log(prefix, 'points', points.length, 'batches', drawing.length)
    assert.ok(points.length >= 10)
    assert.ok(
      Math.hypot(points[0][0] - points.at(-1)[0], points[0][1] - points.at(-1)[1]) < 0.004,
      'closed stroke',
    )
    assert.ok(
      drawing.every(
        (stroke, i, strokes) =>
          !i || JSON.stringify(stroke.points[0]) === JSON.stringify(strokes[i - 1].points.at(-1)),
      ),
      'continuous stroke',
    )
    assert.ok(points.every(([u, v]) => u >= 0 && u <= 1 && v >= 0 && v <= 1))
    assert.deepEqual((await state(observer)).game.room.paint, room.paint)
    await shot(p, prefix + '-after')
    await shot(observer, prefix + '-observer')
    await p.reload()
    await p.waitForFunction(() => document.getElementById('view').width !== 300)
    assert.deepEqual((await state(p)).game.room.paint, room.paint)
    await shot(p, prefix + '-reload')
    await emptyCan(p, mobile, room, prefix)
    await p.close()
    await observer.close()
  }
  assert.deepEqual(errors, [])
  console.log(
    'Mouse and touch drew on shared walls. The observer and reloaded page received identical strokes.',
  )
} finally {
  await browser.close()
  server.close()
}
