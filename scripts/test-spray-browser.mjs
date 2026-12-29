import assert from 'node:assert/strict'
import { gameServer } from '../server/http.mjs'
const { chromium } = await import(process.env.PLAYWRIGHT_CORE_PATH || 'playwright-core')
const server = gameServer({})
await new Promise((resolve, reject) => server.on('error', reject).listen(0, '127.0.0.1', resolve))
const base = 'http://127.0.0.1:' + server.address().port
const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader'] })
const errors = []
const state = (p) => p.evaluate(() => fetch('/api/state').then((r) => r.json()))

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
async function aim(p, angle) {
  const initial = (await state(p)).game.me.yaw
  if (initial >= angle) return
  const turn = p.waitForRequest(
    (r) =>
      r.url() === base + '/api/action' && r.postDataJSON().type === 'move' && r.postDataJSON().yaw >= angle,
  )
  await p.keyboard.down('ArrowRight')
  try {
    await turn
  } finally {
    await p.keyboard.up('ArrowRight')
  }
  await p.waitForTimeout(320)
  if (await p.locator('canvas.painting').count()) {
    const current = (await state(p)).game.me.yaw
    const shift = (Math.PI - current) / 0.006
    const x = p.viewportSize().width / 2
    await p.mouse.move(x, 30)
    await p.mouse.down({ button: 'right' })
    await p.mouse.move(x + shift, 30, { steps: 6 })
    await p.mouse.up({ button: 'right' })
    await p.waitForTimeout(250)
  }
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
    await aim(p, 2.96)
    await aim(observer, 2.96)
    await shot(p, prefix + '-before')
    await drawLine(p, mobile)
    // Use the last acknowledged stroke, even on the software renderer.
    await p.waitForResponse(async (r) => {
      if (r.url() !== base + '/api/state') return false
      const ink = (await r.json()).game.room.paint
      if (!ink.length) return false
      const points = ink.flatMap((stroke) => stroke.points)
      return (
        points.length >= 10 &&
        Math.hypot(points[0][0] - points.at(-1)[0], points[0][1] - points.at(-1)[1]) < 0.004
      )
    })
    const room = (await state(p)).game.room
    const points = room.paint.flatMap((s) => s.points)
    console.log(prefix, 'points', points.length, 'batches', room.paint.length)
    assert.ok(points.length >= 10)
    assert.ok(
      Math.hypot(points[0][0] - points.at(-1)[0], points[0][1] - points.at(-1)[1]) < 0.004,
      'closed stroke',
    )
    assert.ok(
      room.paint.every(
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
