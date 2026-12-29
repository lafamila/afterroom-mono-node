import assert from 'node:assert/strict'
import { gameServer } from '../server/http.mjs'
const { chromium } = await import(process.env.PLAYWRIGHT_CORE_PATH || 'playwright-core')
const server = gameServer({})
await new Promise((resolve, reject) => server.on('error', reject).listen(0, '127.0.0.1', resolve))
const base = 'http://127.0.0.1:' + server.address().port
const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader'] })
const errors = []
const state = (p) => p.evaluate(() => fetch('/api/state').then((r) => r.json()))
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
  await p.keyboard.down('Shift')
  await p.keyboard.down('w')
  try {
    await p.waitForFunction(() => document.getElementById('hint').textContent.includes('문 열기'))
    assert.match(await p.innerText('#hint'), /^(?:\[E\]|사용 ·) 문 열기$/)
  } finally {
    await p.keyboard.up('w')
    await p.keyboard.up('Shift')
  }
  const from = (await state(p)).game.room.id
  const response = p.waitForResponse(
    (r) => r.url() === base + '/api/action' && r.request().postDataJSON()?.type === 'door',
  )
  await p.keyboard.press('e')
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
  await a.click('#guide')
  assert.doesNotMatch(await a.innerText('#content'), /시간대|라디오|자명종|단서|경로/)
  await a.keyboard.press('Escape')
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
  }
  await a.keyboard.press('Tab')
  assert.ok(await a.isHidden('#dialog'))
  await a.keyboard.press('Enter')
  await a.fill('#message', '앞으로 이동 <test>')
  await a.keyboard.press('Enter')
  await b.getByText('앞으로 이동 <test>', { exact: false }).waitFor()
  await shot(b, 'touch')
  await shot(a, 'first')
  await cross(a)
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
  for (let i = 1; i < 4; i++) await cross(a)
  assert.equal((await state(a)).game.reached, 1)
  assert.equal((await state(b)).game.result, null)
  await shot(a, 'goal')
  for (let i = 1; i < 4; i++) await cross(b)
  for (const p of [a, b]) await p.getByText('전원 탈출 성공').waitFor()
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
    await a.waitForFunction(() => document.getElementById('hint').textContent.includes('수첩'))
  } finally {
    await a.keyboard.up('ArrowLeft')
  }
  await a.keyboard.press('f')
  await a.waitForFunction(() => document.getElementById('held').textContent.includes('수첩'))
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
  await b.click('#pause')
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
