import assert from 'node:assert/strict'
import { gameServer } from '../server/http.mjs'
import { state, act, walkTo, reloadGame } from './browser-walk.mjs'
import { kinds } from '../public/rules.mjs'
const { chromium } = await import(process.env.PLAYWRIGHT_CORE_PATH || 'playwright-core')
const server = gameServer({})
await new Promise((resolve, reject) => server.on('error', reject).listen(0, '127.0.0.1', resolve))
const base = 'http://127.0.0.1:' + server.address().port
const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader'] })
const errors = []
async function open(width, height) {
  const page = await browser.newPage({ viewport: { width, height }, hasTouch: width < 600 })
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text())
  })
  page.setDefaultTimeout(25000)
  await page.goto(base)
  await page.waitForSelector('.online')
  return page
}
async function shot(p, name) {
  if (process.env.SHOT_DIR)
    await p.screenshot({ path: process.env.SHOT_DIR + '/' + name + '.png', fullPage: true })
}
async function use(page, key, action) {
  const response = page.waitForResponse(
    (r) => r.url() === base + '/api/action' && r.request().postDataJSON()?.type === action,
  )
  await page.keyboard.press(key)
  const r = await response
  assert.ok(r.ok(), await r.text())
  return r.json()
}
// Count light chalk pixels on the upper part of the board itself, without the HUD.
async function boardInk(page) {
  return page.evaluate(
    () =>
      new Promise((resolve) =>
        requestAnimationFrame(() => {
          const canvas = document.getElementById('view')
          const gl = canvas.getContext('webgl2')
          const w = Math.floor(canvas.width * 0.36),
            h = Math.floor(canvas.height * 0.12)
          const pixels = new Uint8Array(w * h * 4)
          gl.readPixels(
            Math.floor(canvas.width * 0.28),
            Math.floor(canvas.height * 0.48),
            w,
            h,
            gl.RGBA,
            gl.UNSIGNED_BYTE,
            pixels,
          )
          let count = 0
          for (let i = 0; i < pixels.length; i += 4)
            if (pixels[i] > 150 && pixels[i + 1] > 150 && pixels[i + 2] > 115) count++
          resolve(count)
        }),
      ),
  )
}
async function chalkboard(page) {
  await walkTo(page, 0, -3.65)
  await walkTo(page, -3.6, -3.65)
  await act(page, 'move', { dx: 0, dz: 0, yaw: 0 })
  await reloadGame(page)
  await page.waitForFunction(() => document.getElementById('hint').textContent.includes('읽기'))
  await use(page, 'e', 'read')
  await page.waitForSelector('#memo textarea[readonly]')
  assert.equal(await page.locator('#memo button').count(), 0)
  await page.keyboard.press('Escape')
  await act(page, 'pickup', { id: '0-chalk' })
  await page.waitForFunction(() => document.getElementById('hint').textContent.includes('쓰기'))
  const before = await boardInk(page)
  await use(page, 'e', 'read')
  await page.fill('#memo textarea', '분필로 남긴 기록')
  await page.click('#memo button')
  await page.waitForSelector('#dialog', { state: 'hidden' })
  const { game } = await state(page)
  assert.equal(game.objects.find((o) => o.kind === 'board').text, '분필로 남긴 기록')
  await page.waitForTimeout(400)
  await shot(page, 'board-written')
  assert.ok((await boardInk(page)) > before + 100, 'writing must be rendered on the 3D board')
  await walkTo(page, 0, -3.65)
}
async function tutorial(a) {
  const wallet = (await state(a)).wallet
  await a.click('#tutorial')
  await a.waitForFunction(() => document.getElementById('view').width !== 300)
  const { game } = await state(a)
  assert.equal(game.room.doors.length, 1)
  assert.deepEqual(new Set(game.objects.map((o) => o.kind)), new Set(Object.keys(kinds)))
  await shot(a, 'tutorial')
  await walkTo(a, -1.45, 4.65)
  await act(a, 'move', { dx: 0, dz: 0, yaw: -0.68 })
  await reloadGame(a)
  await a.getByText('열기', { exact: false }).first().waitFor()
  const first = await use(a, 'e', 'drawer')
  assert.equal(first.game.objects.find((o) => o.kind === 'cabinet').content.kind, 'clock')
  await a.waitForFunction(() => document.getElementById('hint').textContent.includes('꺼내기'))
  await shot(a, 'drawer')
  const taken = await use(a, 'f', 'take')
  assert.equal(taken.game.me.held.kind, 'clock')
  await a.waitForFunction(() => document.getElementById('hint').textContent.includes('넣기'))
  await use(a, 'f', 'store')
  await use(a, 'e', 'drawer')
  await a.keyboard.down('g')
  await a.waitForResponse(
    (r) => r.url() === base + '/api/action' && r.request().postDataJSON()?.type === 'push',
  )
  await a.keyboard.up('g')
  assert.ok((await state(a)).game.objects.find((o) => o.kind === 'cabinet').x < -2.3)
  await walkTo(a, 0, 3.5)
  await chalkboard(a)
  await walkTo(a, 0, -8)
  await act(a, 'door', { id: '0-0' })
  await a.waitForSelector('#room:visible')
  await shot(a, 'tutorial-goal')
  const solo = await state(a)
  assert.ok(solo.game.objects.find((o) => o.kind === 'phone').ringing)
  assert.equal(solo.game.result, null)
  // The player may decline the call and return through the same threshold.
  await act(a, 'door', { id: '1-0' })
  assert.ok(!(await state(a)).game.room.goal)
  await act(a, 'door', { id: '0-0' })
  await walkTo(a, 0, 0)
  await reloadGame(a)
  await a.waitForFunction(() => document.getElementById('hint').textContent.includes('전화 받기'))
  await use(a, 'e', 'answer')
  await a.getByText('Tutorial 완료').waitFor()
  assert.deepEqual((await state(a)).wallet, wallet)
  await a.click('#quit')
  await a.waitForSelector('#home:visible')
  console.log(
    'Tutorial: drawer, take/store, slow push, return through exit, solo phone and no payout passed.',
  )
}
async function vote(a, b) {
  const host = await act(a, 'create')
  await act(b, 'join', { code: host.lobby.code })
  await act(a, 'settings', { seed: 'rewards/239', count: 5, minutes: 0 })
  await act(a, 'start')
  await act(a, 'pickup', { id: '0-spray' })
  await walkTo(a, 0, 3)
  const first = await act(a, 'drawer', { id: '0-cabinet' })
  assert.equal(first.game.coins, 7)
  for (const id of [0, 3, 1]) {
    await Promise.all(
      [a, b].map(async (p) => {
        const game = await walkTo(p, 0, 0)
        assert.equal(game.room.id, id)
        await walkTo(p, 0, 1 - game.room.d / 2)
        if (id === 1)
          await p.waitForResponse(
            async (r) =>
              r.url() === base + '/api/state' && (await r.json()).game?.room.doors.some((d) => d.yaw === 0),
          )
        await act(p, 'door', { id: id + '-0' })
      }),
    )
  }
  await walkTo(a, 0, 0)
  await reloadGame(a)
  await a.waitForFunction(() => document.getElementById('hint').textContent.includes('전화 받기'))
  const win = await use(a, 'e', 'answer')
  assert.equal(win.settlement.total, 2)
  assert.equal(win.settlement.share, 4)
  for (const p of [a, b]) await p.waitForSelector('[data-candidate="0"]')
  await shot(a, 'vote')
  await shot(b, 'vote-mobile')
  await a.click('[data-candidate="0"]')
  await b.tap('[data-candidate="1"]')
  await a.waitForSelector('#ar-spin')
  await shot(a, 'drawing')
  await a.waitForSelector('[data-candidate="1"]')
  await b.waitForSelector('[data-candidate="1"]')
  const next = await state(a)
  assert.equal(next.settlement.prize, 'spray')
  assert.ok(next.settlement.results[0].tied)
  await shot(a, 'vote-item')
  await a.click('[data-candidate="1"]')
  await b.tap('[data-candidate="1"]')
  await a.waitForSelector('#again')
  await b.waitForSelector('#quit')
  await b.waitForTimeout(500)
  await shot(b, 'awarded')
  await shot(a, 'awarded-host')
  assert.equal((await state(b)).wallet.items.spray, 1)
  await a.click('#again')
  await b.waitForSelector('#loadout')
  await b.tap('#loadout')
  await b.tap('[data-pack=spray]')
  await b.waitForFunction(() => document.getElementById('ar-limit').textContent === '1 / 5')
  await b.tap('#ar-ready')
  await a.click('#start')
  await b.tap('#bag [data-slot="0"]')
  await b.waitForSelector('#drop:visible')
  assert.equal((await state(b)).wallet.items.spray, 0)
  console.log(
    'Real two-player settlement, tied coin draw, field spray award, next-match packing and touch deployment passed.',
  )
}
try {
  const a = await open(1100, 720)
  await tutorial(a)
  const b = await open(390, 844)
  await vote(a, b)
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
  server.close()
}
