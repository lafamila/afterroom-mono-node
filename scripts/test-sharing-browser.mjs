import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { gameServer } from '../server/http.mjs'
import { createMap } from '../public/journal-map.mjs'
import { act, reloadGame, state, walkTo } from './browser-walk.mjs'

const { chromium } = await import(process.env.PLAYWRIGHT_CORE_PATH || 'playwright-core')
const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader'] })
const server = gameServer({})
const output = process.env.SHOT_DIR
const errors = [], journalRequests = []
let base, host, peer

async function shot(page, name) {
  if (output) await page.screenshot({ path:join(output, name + '.png'), scale:'css' })
}

async function player(name, mobile = false) {
  const p = await browser.newPage({
    viewport: mobile ? { width:390, height:844 } : { width:1366, height:850 },
    hasTouch:mobile, isMobile:mobile,
  })
  p.setDefaultTimeout(20000)
  p.on('pageerror', e => errors.push(e.message))
  p.on('request', req => {
    if (req.url() === base + '/api/journal') journalRequests.push(req.postDataJSON())
  })
  p.on('response', r => {
    if (r.status() < 400) return
    const action = r.url() === base + '/api/journal' ? r.request().postDataJSON().type : ''
    errors.push([r.status(), r.url(), action].join(' ').trim())
  })
  await p.goto(base)
  await p.waitForSelector('#connection.online')
  await act(p, 'name', { name })
  return p
}

async function roomCount(p, own, other) {
  await p.waitForFunction(([a, b]) =>
    document.querySelectorAll('#jn-plane .jn-room').length === a &&
    document.querySelectorAll('#jn-peer-plane .jn-room').length === b, [own, other])
}

async function add(p, kind, shape = 'rect') {
  const touch = p === peer
  const press = selector => touch ? p.tap(selector) : p.click(selector)
  await press('#jn-new')
  await press('#jn-picker [data-shape=' + shape + ']')
  await press('#jn-context [data-action=object]')
  await press('#jn-picker [data-kind=' + kind + ']')
}

async function closeJournal(p) {
  if (p === peer) await p.tap('#close')
  else await p.keyboard.press('m')
  await p.waitForSelector('#journal', { state:'detached' })
}

async function orient(p, yaw) {
  await act(p, 'move', { dx:0, dz:0, yaw })
  await reloadGame(p)
}

const transform = (p, sheet) => p.locator(sheet).evaluate(el => el.style.transform)
const personal = p => p.evaluate(() => JSON.parse(sessionStorage.getItem('afterroom.journal.v1')).data)
const hint = (p, label) => p.locator('#hint').filter({ hasText:label }).waitFor()

async function expectCursor(p, sheet, item) {
  await p.waitForFunction(([sheet, item]) => {
    const cursor = document.querySelector(sheet + ' .jn-cursor:not([hidden])')?.getBoundingClientRect()
    const target = document.querySelector(sheet + ' ' + item)?.getBoundingClientRect()
    return cursor && target && Math.hypot(cursor.x - target.x - target.width / 2,
      cursor.y - target.y - target.height / 2) < 4
  }, [sheet, item])
}

async function connectRooms(page, mobile) {
  const hit = (selector, index = 0) => {
    const element = page.locator(selector).nth(index)
    return mobile ? element.tap() : element.click()
  }
  const [a, b] = (await personal(page)).rooms
  const sides = Math.abs(a.x - b.x) > Math.abs(a.y - b.y)
    ? (a.x < b.x ? ['right', 'left'] : ['left', 'right'])
    : (a.y < b.y ? ['bottom', 'top'] : ['top', 'bottom'])
  for (const [index, side] of sides.entries()) {
    await hit('#jn-zoom [data-action=fit]')
    await hit('#jn-plane .jn-box span', index)
    await hit('#jn-context [data-action=door]')
    await hit('#jn-plane [data-side=' + side + ']')
  }
  await hit('#jn-zoom [data-action=fit]')
  await hit('#jn-plane .jn-object')
  await hit('#jn-plane .jn-door')
  await hit('#jn-actions [data-condition=' + (mobile ? 'off' : 'on') + ']')
  await hit('#jn-plane .jn-door')
  await hit('#jn-plane .jn-door', 1)
  await hit('#jn-context [data-condition=' + (mobile ? 'present' : 'past') + ']')
  await hit('#jn-actions [data-action=cancel]')
}

async function meet() {
  await Promise.all([orient(host, Math.PI / 2), orient(peer, -Math.PI / 2)])
  await host.keyboard.press('m')
  await peer.tap('#touchJournal')
  await add(host, 'fridge', 'cross')
  await add(peer, 'radio')
  await Promise.all([closeJournal(host), closeJournal(peer)])
  assert.equal(journalRequests.length, 0)
  await Promise.all([hint(host, '탐사일지 공유'), hint(peer, '탐사일지 공유')])
  await shot(host, 'nearby')
  await peer.tap('#hint [data-key=KeyE]')
  await host.waitForSelector('#request-accept:visible')
  await shot(host, 'incoming')
  await host.keyboard.press('n')
  await peer.waitForSelector('#journal-request', { state:'hidden' })
  await peer.tap('#touchJournal')
  await peer.waitForSelector('#journal')
  await hint(host, '탐사일지 공유')
  await host.keyboard.press('e')
  await peer.waitForSelector('#dialog #request-accept:visible')
  await shot(peer, 'incoming-reading')
  assert.ok(!journalRequests.some(entry => entry.map || entry.cursor))
  const accepting = peer.waitForResponse(r => r.url() === base + '/api/journal' && r.request().postDataJSON().type === 'accept')
  await peer.tap('#request-accept')
  const accepted = await accepting
  assert.ok(accepted.ok(), await accepted.text())
  await Promise.all([roomCount(host, 1, 1), roomCount(peer, 1, 1)])
  assert.equal(await host.innerText('#jn-peer-name'), '한별')
  assert.equal(await peer.innerText('#jn-peer-name'), '선우')
  assert.match(await host.innerText('#jn-plane'), /냉장고/)
  assert.match(await host.innerText('#jn-peer-plane'), /라디오/)
  assert.deepEqual((await personal(peer)).rooms[0].objects.map(o => o.kind), ['radio'])
  console.log('Nearby interaction, decline, consent and mirrored ownership passed.')
}

// Read the peer's rendered pin in paper coordinates, independent of zoom and pan.
async function fridgeCopy(label, preview = false) {
  await peer.waitForFunction(([label, preview]) => {
    const plane = document.getElementById('jn-peer-plane')
    const pin = plane.querySelector('.jn-room[data-shape=cross] .jn-object')
    if (!pin?.closest('[inert]') || pin.classList.contains('jn-dragging') !== preview ||
        pin.querySelector('.jn-state')?.textContent !== label) return false
    const room = pin.closest('.jn-room').getBoundingClientRect()
    const icon = pin.getBoundingClientRect()
    const zoom = new DOMMatrix(getComputedStyle(plane).transform).a
    const x = (icon.x - room.x + (icon.width - room.width) / 2) / zoom
    const y = (icon.y - room.y + (icon.height - room.height) / 2) / zoom
    return Math.hypot(x - 42, y - 12) < 2
  }, [label, preview])
}

async function moveFridge() {
  await host.click('#jn-zoom [data-action=fit]')
  const icon = host.locator('#jn-plane .jn-room[data-shape=cross] .jn-object')
  await icon.click()
  await host.click('#jn-context [data-state=off]')
  const before = await personal(host)
  const zoom = await host.locator('#jn-plane').evaluate(el => new DOMMatrix(getComputedStyle(el).transform).a)
  const box = await icon.boundingBox()
  const x = box.x + box.width / 2, y = box.y + box.height / 2
  await host.mouse.move(x, y)
  await host.mouse.down()
  await host.mouse.move(x + 42 * zoom, y + 6 * zoom, { steps:5 })
  await fridgeCopy('OFF', true)
  assert.deepEqual(await personal(host), before, 'a live preview must not commit an edit')
  await shot(peer, 'live-object-drag')
  await host.mouse.up()
  await fridgeCopy('OFF')
  const room = (await personal(host)).rooms[0]
  assert.deepEqual([room.x, room.y], [before.rooms[0].x, before.rooms[0].y])
  const [item] = room.objects
  assert.equal(item.state, 'off')
  assert.ok(Math.hypot(item.x - 42, item.y - 12) < 2, 'pin saved relative to the room centre')
}

async function compare() {
  const own = await transform(peer, '#jn-plane')
  const other = await transform(peer, '#jn-peer-plane')
  await peer.tap('#jn-peer-zoom [data-action=in]')
  assert.equal(await transform(peer, '#jn-plane'), own)
  assert.notEqual(await transform(peer, '#jn-peer-plane'), other)
  await host.hover('#jn-plane .jn-object')
  await expectCursor(peer, '#jn-peer-board', '.jn-object')
  await shot(peer, 'touch-cursor')
  const local = await host.locator('#jn-board').boundingBox()
  await host.mouse.move(local.x + 30, local.y + local.height / 2)
  await peer.waitForSelector('#jn-peer-board .jn-locate:visible')
  await shot(peer, 'cursor-direction')
  await peer.tap('#jn-peer-board .jn-locate')
  await peer.waitForSelector('#jn-peer-board .jn-cursor > svg:visible')
  const centered = await peer.locator('#jn-peer-board .jn-cursor').evaluate(el => {
    const box = el.parentElement.getBoundingClientRect()
    const p = el.getBoundingClientRect()
    return Math.hypot(box.x + box.width / 2 - p.x, box.y + box.height / 2 - p.y)
  })
  assert.ok(centered < 2)
  await shot(peer, 'cursor-centered')
  assert.equal(await transform(peer, '#jn-plane'), own)
  await peer.tap('#jn-peer-zoom [data-action=fit]')
  const radio = await host.locator('#jn-peer-plane .jn-object').boundingBox()
  await host.mouse.move(radio.x + radio.width / 2, radio.y + radio.height / 2)
  await expectCursor(peer, '#jn-board', '.jn-object')
  await peer.tap('#jn-peer-zoom [data-action=fit]')
  const icon = await peer.locator('#jn-peer-plane .jn-object').boundingBox()
  await peer.touchscreen.tap(icon.x + icon.width / 2, icon.y + icon.height / 2)
  await expectCursor(host, '#jn-board', '.jn-object')
  assert.equal(await peer.locator('#jn-peer .is-selected, #jn-context [data-state]').count(), 0)
  await shot(host, 'two-cursors')
  assert.equal(await host.locator('#jn-peer .is-selected').count(), 0)
  const saved = await personal(host)
  const peerSaved = await personal(peer)
  await host.focus('#jn-peer-zoom [data-action=in]')
  await host.keyboard.press('Delete')
  assert.deepEqual(await personal(host), saved)
  const left = await transform(host, '#jn-plane')
  const right = await transform(host, '#jn-peer-plane')
  const paper = await host.locator('#jn-peer-board').boundingBox()
  const x = paper.x + paper.width / 2, y = paper.y + paper.height / 2
  await host.mouse.move(x, y)
  await host.mouse.down()
  await host.mouse.move(x + 80, y + 47, { steps:5 })
  await host.mouse.up()
  assert.equal(await transform(host, '#jn-plane'), left)
  const panned = await transform(host, '#jn-peer-plane')
  assert.notEqual(panned, right)
  assert.equal(await transform(peer, '#jn-plane'), own)
  assert.deepEqual(await personal(host), saved)
  assert.deepEqual(await personal(peer), peerSaved)
  const box = await host.locator('#jn-plane .jn-box span').boundingBox()
  await host.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await host.mouse.down()
  await host.mouse.move(box.x + box.width / 2 + 39, box.y + box.height / 2 + 57, { steps:5 })
  await peer.waitForSelector('#jn-peer-plane .jn-dragging')
  await shot(peer, 'live-drag')
  await host.mouse.up()
  await peer.waitForSelector('#jn-peer-plane .jn-dragging', { state:'detached' })
  const moved = await personal(host)
  assert.notEqual(moved.rooms[0].x, saved.rooms[0].x)
  await moveFridge()
  assert.deepEqual(await personal(peer), peerSaved)
  await Promise.all([add(peer, 'lamp'), add(host, 'clock')])
  await Promise.all([roomCount(peer, 2, 2), roomCount(host, 2, 2)])
  await host.waitForSelector('#jn-peer-plane .jn-room:nth-child(2) .jn-object')
  assert.equal(await transform(host, '#jn-peer-plane'), panned)
  await host.click('#jn-peer-zoom [data-action=fit]')
  await peer.tap('#jn-peer-zoom [data-action=fit]')
  await shot(host, 'live-desktop')
  await shot(peer, 'live-touch')
  const detail = await peer.locator('#jn-peer-plane .jn-room').first().boundingBox()
  const overview = await transform(peer, '#jn-peer-plane')
  await peer.touchscreen.tap(detail.x + detail.width / 2, detail.y + detail.height / 2)
  assert.notEqual(await transform(peer, '#jn-peer-plane'), overview)
  await peer.tap('#jn-peer-zoom [data-action=fit]')
  await host.click('[data-action=undo]')
  await peer.waitForFunction(() => document.querySelectorAll('#jn-peer-plane .jn-object').length === 1)
  await host.click('[data-action=redo]')
  await peer.waitForFunction(() => document.querySelectorAll('#jn-peer-plane .jn-object').length === 2)
  await Promise.all([connectRooms(host, false), connectRooms(peer, true)])
  await fridgeCopy('OFF') // The fridge is off even though its door condition is ON.
  for (const [page, condition, era] of [[host, 'OFF', '현재'], [peer, 'ON', '과거']]) {
    await page.waitForFunction(([condition, era]) =>
      document.querySelector('#jn-peer-plane .jn-condition text')?.textContent === condition &&
      document.querySelector('#jn-peer-plane .jn-route text')?.textContent === era, [condition, era])
    assert.equal(await page.locator('#jn-peer-plane [data-link][tabindex]').count(), 0)
    assert.deepEqual(await page.locator('#journal marker').evaluateAll(list => list.map(m => m.id)),
      ['jn-arrow', 'jn-peer-arrow'])
  }
  await host.locator('#jn-plane .jn-object').first().hover()
  await shot(host, 'shared-routes')
  await shot(peer, 'shared-routes-touch')
  await peer.waitForSelector('#jn-peer-board .jn-idle > svg:visible')
  await shot(peer, 'cursor-idle')
  assert.ok(journalRequests.some(r => r.type === 'sync' && r.cursor && !r.map))
  assert.ok(!journalRequests.some(r => r.map?.view))
  await closeJournal(peer)
  await host.waitForSelector('#journal', { state:'detached' })
  assert.equal((await state(host)).game.sharing, null)
  assert.deepEqual((await personal(peer)).rooms.map(r => r.objects[0].kind), ['radio', 'lamp'])
  assert.deepEqual((await personal(host)).rooms.map(r => r.objects[0].kind), ['fridge', 'clock'])
  console.log('Independent views, cursor coordinates, live drag, simultaneous edits, undo/redo and exit passed.')
}

async function toBoard(page) {
  await walkTo(page, 0, 0)
  const game = await walkTo(page, 2, 0)
  const board = game.objects.find(o => o.kind === 'board')
  await orient(page, Math.atan2(board.x - game.me.x, game.me.z - board.z))
  await hint(page, '칠판 읽기')
  assert.doesNotMatch(await page.innerText('#hint'), /탐사일지 기록/)
  assert.equal((await state(page)).game.me.bag[0], 'chalk')
}

async function saveBoard(page) {
  await hint(page, '탐사일지 기록')
  if (page === peer) await page.tap('#hint [data-key=KeyF]')
  else await page.keyboard.press('f')
  await page.getByText('기록되었습니다.', { exact:true }).waitFor()
  assert.equal((await state(page)).game.me.held.kind, 'chalk')
}

async function archive(third) {
  await toBoard(host)
  await host.keyboard.press('f')
  await host.keyboard.press('e')
  await host.getByText('아직 기록이 없습니다.', { exact:true }).waitFor()
  assert.ok(!journalRequests.some(r => r.type === 'saveBoard'))
  await host.keyboard.press('1')
  await saveBoard(host)
  await shot(host, 'board-first')
  await host.keyboard.press('m')
  await host.click('#jn-zoom [data-action=fit]')
  await host.click('#jn-plane .jn-room[data-shape=cross] .jn-object')
  await host.click('#jn-context [data-state=on]')
  await add(host, 'spray')
  await closeJournal(host)
  await toBoard(peer)
  await shot(peer, 'read-only')
  await peer.tap('#hint [data-key=KeyE]')
  await peer.getByRole('button', { name:'선우' }).tap()
  await roomCount(peer, 2, 2)
  assert.equal(await peer.innerText('#jn-source'), '칠판 기록')
  assert.equal(await peer.locator('.jn-cursor').count(), 0)
  await fridgeCopy('OFF')
  await closeJournal(peer)
  assert.equal(journalRequests.filter(r => r.type === 'saveBoard').length, 1)
  await peer.tap('#bag [data-slot="0"]')
  await hint(peer, '탐사일지 기록')
  await shot(peer, 'with-chalk')
  await saveBoard(peer)
  await peer.tap('#hint [data-key=KeyE]')
  await peer.getByRole('button', { name:'선우' }).tap()
  await roomCount(peer, 2, 2)
  await add(peer, 'cabinet')
  await roomCount(peer, 3, 2)
  await shot(peer, 'board-copy')
  await closeJournal(peer)
  // A third explorer records a different sheet, then leaves the room.
  const map = createMap()
  map.addObject(map.addRoom(0, 0), 'chair')
  await walkTo(third, 0, 0)
  const game = await walkTo(third, 2, 0)
  await act(third, 'deploy', { slot:0 })
  const response = await third.request.post(base + '/api/journal', {
    headers:{ origin:base }, data:{ type:'saveBoard', id:'0-board', map:map.data, started:game.started },
  })
  assert.ok(response.ok())
  await act(third, 'leave')
  await host.keyboard.press('e')
  await host.getByRole('button', { name:'한별' }).waitFor()
  await shot(host, 'authors')
  await host.getByRole('button', { name:'한별' }).click()
  await roomCount(host, 3, 2)
  const mine = await personal(host)
  await host.selectOption('#jn-authors', { label:'온유' })
  await roomCount(host, 3, 1)
  await shot(host, 'selected-author')
  assert.deepEqual(await personal(host), mine)
  await closeJournal(host)
  await saveBoard(host)
  await peer.tap('#hint [data-key=KeyE]')
  await peer.getByRole('button', { name:'선우' }).tap()
  await roomCount(peer, 3, 3)
  await fridgeCopy('ON')
  await peer.setViewportSize({ width:844, height:390 })
  await peer.tap('#jn-peer-zoom [data-action=fit]')
  await peer.tap('#jn-zoom [data-action=fit]')
  await shot(peer, 'board-landscape')
  await closeJournal(peer)
  assert.equal(journalRequests.filter(r => r.type === 'saveBoard').length, 3)
  assert.ok(journalRequests.filter(r => r.type === 'readBoard').every(r => !('map' in r)))
  console.log('Read without publishing, chalk-only saves, frozen copies and author switching passed.')
}

try {
  if (output) await mkdir(output, { recursive:true })
  await new Promise((resolve, reject) => server.on('error', reject).listen(0, '127.0.0.1', resolve))
  base = 'http://127.0.0.1:' + server.address().port
  host = await player('선우')
  peer = await player('한별', true)
  // A third guest contributes an archive without running another 3D canvas.
  const third = await browser.newPage()
  await third.goto(base + '/health')
  await state(third)
  await act(third, 'name', { name:'온유' })
  const { lobby } = await act(host, 'create')
  await act(host, 'settings', { seed:'rewards/239', minutes:10, count:5 })
  await act(peer, 'join', { code:lobby.code })
  await act(third, 'join', { code:lobby.code })
  for (const page of [host, peer, third]) {
    await act(page, 'buy', { kind:'chalk' })
    await act(page, 'loadout', { items:['chalk'] })
  }
  await act(host, 'start')
  // The third player initially stands beside the two testers. Step back.
  await walkTo(third, .62, 3.4)
  await meet()
  await compare()
  await archive(third)
  assert.deepEqual(errors, [])
} catch (e) {
  if (host && peer) await Promise.all([shot(host, 'failure-host'), shot(peer, 'failure-peer')])
  console.error(errors)
  throw e
} finally {
  await browser.close()
  server.close()
}
