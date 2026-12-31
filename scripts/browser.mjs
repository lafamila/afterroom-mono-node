import assert from 'node:assert/strict'
import { gameServer } from '../server/http.mjs'
const { chromium } = await import(process.env.PLAYWRIGHT_CORE_PATH || 'playwright-core')
const server = gameServer({})
await new Promise((resolve, reject) => server.on('error', reject).listen(0, '127.0.0.1', resolve))
const base = 'http://127.0.0.1:' + server.address().port
const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader'] })
const errors = []
import { state, walkTo, act } from './browser-walk.mjs'
async function page(width, height) {
  const p = await browser.newPage({ viewport: { width, height }, hasTouch: width < 500 })
  p.on('pageerror', (e) => errors.push(e.message))
  p.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text())
  })
  p.setDefaultTimeout(18000)
  await p.goto(base)
  await p.waitForSelector('.online')
  await p.evaluate(() => document.fonts.ready)
  return p
}
async function shot(p, file) {
  if (process.env.SHOT_DIR)
    await p.screenshot({ path: process.env.SHOT_DIR + '/' + file + '.png', fullPage: true })
}
async function cross(p) {
  const current = (await state(p)).game
  if (current.room.id !== 0) {
    const d = current.room.doors.find((d) => d.yaw === 0)
    if (Math.abs(current.me.x) > 1) await walkTo(p, 0, 0)
    await walkTo(p, 0, d.z + 1)
    const next = await act(p, 'door', { id: d.id })
    assert.ok(
      next.game.room.doors.some(
        (door) => Math.hypot(door.x - next.game.me.x, door.z - next.game.me.z) <= 1.6,
      ),
    )
    return
  }
  await p.keyboard.down('Shift')
  await p.keyboard.down('w')
  try {
    await p.waitForFunction(() => document.getElementById('hint').textContent.includes('문 열기'))
    if (p.viewportSize().width > 760) assert.equal(await p.innerText('#hint kbd'), 'E')
    else assert.equal(await p.innerText('#hint button'), '문 열기')
  } finally {
    await p.keyboard.up('w')
    await p.keyboard.up('Shift')
  }
  const from = (await state(p)).game.room.id
  const response = p.waitForResponse(
    (r) => r.url() === base + '/api/action' && r.request().postDataJSON()?.type === 'door',
  )
  if (from === 0) await shot(p, p.viewportSize().width > 760 ? 'key-door' : 'touch-door')
  if (p.viewportSize().width > 760) await p.keyboard.press('e')
  else await p.tap('#hint button')
  const result = await response
  assert.ok(result.ok(), await result.text())
  assert.notEqual((await result.json()).game.room.id, from)
  await p.waitForFunction(() => !document.getElementById('hint').textContent.includes('문 열기'))
}

try {
  const a = await page(1280, 800),
    b = await page(390, 844)
  await shot(a, 'home')
  await shot(b, 'mobile')
  await a.click('#shop')
  assert.deepEqual(
    await a.locator('[data-buy]').evaluateAll((buttons) => buttons.map((b) => b.dataset.buy)),
    ['spray', 'notebook', 'chalk', 'clock', 'radio', 'mobile'],
  )
  await a.click('[data-buy=notebook]')
  await a.waitForFunction(() => document.getElementById('ar-owned-notebook').textContent.includes('1개'))
  await shot(a, 'shop')
  await a.click('#close')
  await a.click('#create')
  await a.fill('#seed', 'signal53')
  await a.locator('#count').press('Home')
  await a.selectOption('#minutes', '0')
  const code = await a.innerText('#code')
  await b.click('#join')
  await b.fill('#joinCode', code)
  await b.click('#entry button')
  await b.waitForSelector('#lobby:visible')
  await a.waitForFunction(() => document.getElementById('total').textContent === '2 / 6')
  assert.ok(await b.isDisabled('#start'))
  await a.click('#loadout')
  await a.click('[data-pack=notebook]')
  await a.waitForFunction(() => document.getElementById('ar-limit').textContent === '1 / 5')
  await shot(a, 'loadout')
  await a.click('#ar-ready')
  await shot(a, 'lobby')
  await a.click('#start')
  for (const p of [a, b]) {
    await p.waitForSelector('#play:visible')
    await p.waitForFunction(() => document.getElementById('view').width !== 300)
    const g = (await state(p)).game
    assert.equal(g.deadline, null)
    assert.equal(g.players.length, 1)
    assert.ok(!('clues' in g) && !('trail' in g))
    assert.ok(g.room.doors.every((d) => !('label' in d)))
    assert.ok(await p.isHidden('#room'))
    assert.ok(await p.isHidden('#drop'))
    assert.equal(await p.locator('#era,#pause').count(), 0)
    assert.ok(!('past' in g.me) && !('past' in g.room))
    assert.equal(await p.locator('#hint button').count(), 0)
    assert.deepEqual(await p.locator('#keys kbd').allTextContents(), ['W', 'A', 'S', 'D', 'Shift', 'Enter', 'V', 'M', 'Esc'])
  }
  await a.keyboard.press('1')
  await a.waitForFunction(() => document.getElementById('held').textContent.includes('읽기'))
  assert.equal((await state(a)).wallet.items.notebook, 0)
  // A carried shop item is consumed, and is never duplicated as a recovered prize.
  await a.keyboard.press('Tab')
  assert.ok(await a.isHidden('#dialog'))
  await a.keyboard.press('Enter')
  await a.fill('#message', '앞으로 이동 <test>')
  await a.keyboard.press('Enter')
  await b.getByText('앞으로 이동 <test>', { exact: false }).waitFor()
  await shot(b, 'touch')
  await shot(a, 'first')
  await cross(a)
  assert.ok(!(await state(a)).game.room.doors.some((d) => d.yaw === 0))
  await cross(b)
  const original = '창문 옆에서 기다릴게'
  await a.keyboard.press('Enter')
  await a.fill('#message', original)
  await a.keyboard.press('Enter')
  await a.getByText(original, { exact: false }).waitFor()
  await b.waitForFunction(() => /[░▒▓█]/.test(document.getElementById('chats').innerText))
  assert.ok(!(await b.innerText('#chats')).includes(original))
  assert.ok(!JSON.stringify((await state(b)).game.chat).includes(original))
  await shot(b, 'noise')
  await shot(a, 'clean')
  await a.waitForResponse(
    async (r) =>
      r.url() === base + '/api/state' && (await r.json()).game?.room.doors.some((d) => d.yaw === 0),
  )
  await shot(a, 'revealed')
  for (let i = 1; i < 4; i++) await cross(a)
  assert.equal((await state(a)).game.reached, 1)
  assert.equal((await state(b)).game.result, null)
  await shot(a, 'goal')
  for (let i = 1; i < 4; i++) await cross(b)
  assert.equal((await state(a)).game.result, null)
  // The client predicts the first frame inside the interaction radius. Walk a
  // little farther until the server also confirms the final approach.
  const nearPhone = a.waitForResponse(async response => {
    if (response.url() !== base + '/api/state') return false
    const { game } = await response.json()
    const phone = game.objects.find(item => item.kind === 'phone')
    return phone?.ringing && Math.hypot(phone.x - game.me.x, phone.z - game.me.z) < 1.85
  })
  await a.keyboard.down('w')
  try {
    await nearPhone
    await a.waitForFunction(() => document.getElementById('hint').textContent.includes('전화 받기'))
  } finally {
    await a.keyboard.up('w')
  }
  await shot(a, 'ring')
  await a.keyboard.press('e')
  for (const p of [a, b]) await p.getByText('전원 탈출 성공').waitFor()
  assert.equal((await state(a)).settlement.share, 1)
  assert.equal((await state(a)).wallet.coins, 12)
  await shot(a, 'won')
  await a.click('#again')
  await b.waitForSelector('#lobby:visible')
  // This seed places a notebook just left of the host. Use the actual
  // keyboard to aim, pick it up, edit it and confirm replication on drop.
  await a.fill('#seed', 'touch60')
  await a.click('#start')
  await a.waitForSelector('#play:visible')
  await a.keyboard.down('ArrowLeft')
  try {
    await a.waitForFunction(() => document.getElementById('hint').textContent.includes('읽기'))
  } finally {
    await a.keyboard.up('ArrowLeft')
  }
  assert.deepEqual(await a.locator('#hint kbd').allTextContents(), ['E', 'F'])
  assert.doesNotMatch(await a.innerText('#hint'), /수첩|켜짐|꺼짐|바닥/)
  await shot(a, 'keys-item')
  await a.keyboard.press('f')
  await a.waitForFunction(() => document.getElementById('held').textContent.includes('내려놓기'))
  await shot(a, 'keys-held')
  await a.keyboard.press('r')
  await a.fill('#memo textarea', '기록 07 · <방>')
  await a.click('#memo button')
  await a.waitForSelector('#dialog', { state: 'hidden' })
  await a.keyboard.press('q')
  await a.waitForFunction(() => !document.getElementById('held').textContent)
  const note = (await state(b)).game.objects.find((o) => o.kind === 'notebook' && o.text === '기록 07 · <방>')
  assert.ok(note)
  assert.notEqual(note.x, -1.9)
  await shot(a, 'notebook')
  await a.keyboard.press('Escape')
  await a.click('#quit')
  await b.waitForSelector('#play:visible')
  const cdp = await b.context().newCDPSession(b)
  const me = (await state(b)).game.me
  const yaw = Math.atan2(note.x - me.x, me.z - note.z)
  const swipe = (type, x) =>
    cdp.send('Input.dispatchTouchEvent', {
      type,
      touchPoints: [{ x, y: 280, id: 1 }],
    })
  await swipe('touchStart', 360)
  for (let i = 1; i <= 6; i++) await swipe('touchMove', 360 + ((yaw / 0.006) * i) / 6)
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  await b.locator('#hint button[data-key=KeyF]').waitFor()
  await shot(b, 'touch-item')
  await b.tap('#hint button[data-key=KeyF]')
  await b.waitForSelector('#drop:visible')
  await shot(b, 'touch-held')
  await b.touchscreen.tap(290, 720)
  await b.waitForSelector('#memo')
  assert.equal(await b.inputValue('#memo textarea'), '기록 07 · <방>')
  await b.tap('#close')
  await b.tap('#drop')
  await b.waitForSelector('#drop', { state: 'hidden' })
  await cdp.send('Input.dispatchTouchEvent', {
    type: 'touchStart',
    touchPoints: [
      { x: 120, y: 300, id: 1 },
      { x: 230, y: 305, id: 2 },
    ],
  })
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  await b.click('#quit')
  await b.waitForSelector('#home:visible')
  assert.deepEqual(errors, [])
  console.log(
    'Desktop + touch: joined, verified unmarked doors and recipient-only static, ran through 8 doors, escaped together, reset and replicated a carried notebook.',
  )
} finally {
  await browser.close()
  server.close()
}
