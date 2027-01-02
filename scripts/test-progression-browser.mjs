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
// Sample the journal emblem on the board itself, without the HUD.
async function boardInk(page) {
  return page.evaluate(
    () =>
      new Promise((resolve) =>
        requestAnimationFrame(() => {
          const canvas = document.getElementById('view')
          const gl = canvas.getContext('webgl2')
          const w = Math.floor(canvas.width * 0.34),
            h = Math.floor(canvas.height * 0.25)
          const pixels = new Uint8Array(w * h * 4)
          gl.readPixels(
            Math.floor(canvas.width * 0.33),
            Math.floor(canvas.height * 0.29),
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
  const hint = page.locator('#hint')
  const records = page.locator('#board-records')
  const entries = async () => (await state(page)).game.objects.find(o => o.kind === 'board').entries
  await hint.filter({ hasText: '칠판 읽기' }).waitFor()
  assert.doesNotMatch(await hint.innerText(), /기록/)
  assert.equal(await entries(), 1)
  assert.ok((await boardInk(page)) > 100, 'the example journal has a visible chalk mark')
  await shot(page, 'board-example')
  await page.keyboard.press('e')
  await records.waitFor()
  assert.doesNotMatch(await records.innerText(), /기록되었습니다/)
  await shot(page, 'board-authors')
  await records.getByRole('button', { name:'탐사원 서윤' }).click()
  await page.waitForSelector('#jn-peer-plane .jn-room')
  assert.equal(await page.locator('#jn-peer-plane .jn-room').count(), 4)
  assert.equal(await page.locator('#jn-peer-plane .jn-route').count(), 7)
  assert.equal(await page.locator('#jn-peer-plane .jn-condition').count(), 2)
  assert.equal(await page.locator('#jn-plane .jn-room').count(), 0)
  await shot(page, 'board-compare')
  await page.click('#jn-new')
  await page.click('#jn-picker [data-shape=rect]')
  await page.click('#jn-context [data-action=object]')
  await page.click('[data-kind=lamp]')
  await shot(page, 'board-notes')
  await page.keyboard.press('m')
  await page.waitForSelector('#dialog[open]', { state:'hidden' })
  assert.equal(await entries(), 1)
  await act(page, 'pickup', { id: '0-chalk' })
  await hint.filter({ hasText: '탐사일지 기록' }).waitFor()
  assert.match(await hint.innerText(), /칠판 읽기/)
  await shot(page, 'board-chalk')
  await page.keyboard.press('f')
  await page.getByText('기록되었습니다.', { exact:true }).waitFor()
  assert.equal((await state(page)).game.me.held.id, '0-chalk')
  assert.equal(await entries(), 2)
  await page.waitForResponse(async r => r.url() === base + '/api/state' &&
    (await r.json()).game.objects.some(o => o.kind === 'board' && o.entries === 2))
  await shot(page, 'board-written')
  assert.ok((await boardInk(page)) > 100, 'the journal mark must remain on the 3D board')
  await page.keyboard.press('e')
  await records.getByRole('button', { name:'내 기록' }).click()
  await page.waitForSelector('#jn-plane .jn-object')
  await page.waitForSelector('#jn-peer-plane .jn-object')
  assert.equal(await page.locator('#jn-peer-plane .jn-room').count(), 1)
  await page.selectOption('#jn-authors', { label:'탐사원 서윤' })
  await page.waitForFunction(() => document.querySelectorAll('#jn-peer-plane .jn-room').length === 4)
  assert.equal(await page.locator('#jn-peer-plane .jn-room').count(), 4)
  await page.keyboard.press('Escape')
  await walkTo(page, 0, -3.65)
}
async function startTutorial(page) {
  await page.click('#tutorial')
  await page.click('#help-start')
  await page.waitForFunction(() => document.getElementById('view').width !== 300)
  const { game } = await state(page)
  assert.deepEqual(
    game.room.doors.map((d) => [d.id, !!d.locked]),
    [
      ['0-0', false],
      ['0-1', true],
    ],
  )
  const practice = Object.keys(kinds).filter((kind) => kind !== 'phone')
  assert.deepEqual(game.objects.map((o) => o.kind).sort(), practice.sort())
}

async function tutorial(a) {
  const wallet = (await state(a)).wallet
  await startTutorial(a)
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

async function tutorialDoors(page) {
  await startTutorial(page)
  const pass = async (id, destination) => {
    const { game } = await act(page, 'door', { id })
    assert.equal(game.room.id, destination, id)
    assert.ok(!('past' in game.room) && !('past' in game.me))
    assert.ok(game.room.doors.every((d) => !('label' in d) && !('to' in d)))
    return game
  }

  // Either device can control either side. Check the other doors stay untouched
  // and that reversing the switch restores a lock or removes the hidden door.
  async function cycle(id, x, z) {
    const before = await walkTo(page, x, z)
    const wasOn = before.objects.find((o) => o.id === id).on
    async function toggle(open) {
      const { game } = await act(page, 'toggle', { id })
      assert.equal(game.objects.find((o) => o.id === id).on, open ? !wasOn : wasOn)
      assert.equal(game.events.at(-1).event, open ? 'unlock' : 'lock')
      return game
    }
    const opened = await toggle(true)
    const changed = opened.room.doors.filter(
      (d) => !d.locked && !before.room.doors.some((old) => old.id === d.id && !old.locked),
    )
    assert.equal(changed.length, 1)
    const others = (game) => game.room.doors.filter((d) => d.id !== changed[0].id)
    assert.deepEqual(others(opened), others(before))
    assert.deepEqual((await toggle(false)).room.doors, before.room.doors)
    assert.deepEqual((await toggle(true)).room.doors, opened.room.doors)
    return changed[0].id
  }
  const first = await cycle('0-fridge', 1, 3.6)
  await walkTo(page, 1, 0)
  const second = await cycle('0-lamp', 4.6, 0)
  assert.deepEqual([first, second].sort(), ['0-1', '0-2'])

  // Come through the hidden door first, leaving a mark only in the present.
  await walkTo(page, -8, 0)
  await pass('0-2', 3)
  const lampOn = (game) => game.objects.find((o) => o.id === '2-lamp').on
  const original = lampOn(await pass('3-0', 2))
  await act(page, 'toggle', { id: '2-lamp' })
  await pass('2-0', 0)

  // Returning puts the player beside the other door. Past edits must flow forward.
  const past = await pass('0-1', 2)
  assert.equal(lampOn(past), original)
  async function faceDrawer(game, label) {
    const drawer = game.objects.find((o) => o.id === '2-cabinet')
    const yaw = Math.atan2(drawer.x - game.me.x, game.me.z - drawer.z)
    await act(page, 'move', { dx: 0, dz: 0, yaw })
    await reloadGame(page)
    await page.locator('#hint').getByText(label, { exact: false }).waitFor()
    assert.ok(await page.isHidden('#room'))
    assert.equal(await page.locator('#era').count(), 0)
    assert.doesNotMatch(await page.innerText('#play'), /과거|현재|ROOM [0-9]/)
  }
  await faceDrawer(past, '열기')
  await shot(page, 'tutorial-closed-drawer')
  await use(page, 'e', 'drawer')
  await pass('2-0', 3)
  const present = await pass('3-0', 2)
  assert.equal(lampOn(present), !original)
  await faceDrawer(present, '닫기')
  await shot(page, 'tutorial-returned-drawer')
  await pass('2-0', 0)
  await page.close()
  console.log('Tutorial: both side routes and one-way propagation of the open drawer passed.')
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
  const [a, explorer] = await Promise.all([open(1100, 720), open(1100, 720)])
  await Promise.all([tutorial(a), tutorialDoors(explorer)])
  const b = await open(390, 844)
  await vote(a, b)
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
  server.close()
}
