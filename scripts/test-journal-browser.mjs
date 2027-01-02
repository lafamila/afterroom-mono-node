import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { gameServer } from '../server/http.mjs'
import { kinds } from '../public/rules.mjs'
import { act, reloadGame, state } from './browser-walk.mjs'

const { chromium } = await import(process.env.PLAYWRIGHT_CORE_PATH || 'playwright-core')
const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader'] })
const server = gameServer({})
const output = process.env.SHOT_DIR
const errors = []
let base

async function player(mobile) {
  const p = await browser.newPage({
    viewport: mobile ? { width: 390, height: 844 } : { width: 1280, height: 800 },
    hasTouch: mobile, isMobile: mobile,
  })
  p.setDefaultTimeout(20000)
  p.on('pageerror', e => errors.push(e.message))
  p.on('response', r => { if (r.status() >= 400) errors.push(r.status() + ' ' + r.url()) })
  await p.goto(base)
  await p.waitForSelector('#connection.online')
  return p
}

async function shot(p, name) {
  if (output) await p.screenshot({ path: join(output, name + '.png'), scale: 'css' })
}

async function drag(p, mobile, x, y, dx, dy, { during = null, cancel = false } = {}) {
  if (mobile) {
    const cdp = await p.context().newCDPSession(p)
    try {
      for (let i = 0; i <= 6; i++) await cdp.send('Input.dispatchTouchEvent', {
        type: i ? 'touchMove' : 'touchStart',
        touchPoints: [{ x: x + dx * i / 6, y: y + dy * i / 6, id: 1 }],
      })
      if (during) await during()
      await cdp.send('Input.dispatchTouchEvent', { type: cancel ? 'touchCancel' : 'touchEnd', touchPoints: [] })
    } finally {
      await cdp.detach()
    }
  } else {
    await p.mouse.move(x, y)
    await p.mouse.down()
    await p.mouse.move(x + dx, y + dy, { steps: 6 })
    if (during) await during()
    if (cancel) await p.keyboard.press('Escape')
    await p.mouse.up()
  }
}

async function pinch(p, board) {
  const cdp = await p.context().newCDPSession(p)
  for (const gap of [35, 43, 50, 56, 62]) {
    await cdp.send('Input.dispatchTouchEvent', {
      type: gap === 35 ? 'touchStart' : 'touchMove',
      touchPoints: [-1, 1].map((sign, id) => ({
        x: board.x + board.width / 2 + gap * sign, y: board.y + board.height / 2, id,
      })),
    })
  }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  await cdp.detach()
}

async function checkRoomTools(p) {
  const room = await p.locator('.jn-room.is-selected').boundingBox()
  const tools = p.locator('#jn-board .jn-room-tools')
  const bar = await tools.boundingBox()
  const board = await p.locator('#jn-board').boundingBox()
  assert.ok(bar && room && bar.y + bar.height <= room.y)
  assert.ok(Math.abs(bar.x - room.x) < 2 && room.y - bar.y - bar.height < 12)
  assert.ok(bar.x >= board.x && bar.y >= board.y && bar.x + bar.width <= board.x + board.width)
  assert.deepEqual(await tools.locator('button').allTextContents(), ['사물 추가', '문 추가'])
  assert.equal(await p.locator('#jn-foot [data-action=object],#jn-foot [data-action=door]').count(), 0)
}

async function tapRoute(p, mobile) {
  const point = await p.locator('.jn-route .jn-stroke').first().evaluate(path => {
    const { x, y } = path.getPointAtLength(path.getTotalLength() / 2).matrixTransform(path.getScreenCTM())
    return { x, y }
  })
  if (mobile) await p.touchscreen.tap(point.x, point.y)
  else await p.mouse.click(point.x, point.y)
  const bar = p.locator('#jn-board .jn-route-tools')
  await bar.waitFor()
  assert.deepEqual(await bar.locator('button').allTextContents(), ['과거', '현재'])
  assert.equal(await p.locator('#jn-foot [data-condition]').count(), 0)
  const box = await bar.boundingBox()
  const dx = Math.max(0, box.x - point.x, point.x - box.x - box.width)
  const dy = Math.max(0, box.y - point.y, point.y - box.y - box.height)
  assert.ok(Math.hypot(dx, dy) < 70, 'time controls should be near the selected arrow')
}

async function overlap(p, mobile, hit, tool, open) {
  const saved = () => p.evaluate(() => JSON.parse(sessionStorage.getItem('afterroom.journal.v1')))
  const before = await saved()
  const [a, b] = before.data.rooms
  const selector = id => '.jn-room[data-room="' + id + '"]'
  const box = id => p.locator(selector(id) + ' .jn-box').boundingBox()
  const top = id => p.locator(selector(id) + ' .jn-box').evaluate(el => {
    const { x, y } = el.getBoundingClientRect()
    return +document.elementFromPoint(x + 8, y + 8).closest('.jn-room').dataset.room
  })
  const first = await box(a.id), second = await box(b.id)
  const dx = second.x - first.x, dy = second.y - first.y
  const active = p.locator(selector(a.id) + '.jn-dragging')
  const path = () => p.getAttribute('.jn-route .jn-stroke', 'd')
  const oldPath = await path()
  async function during() {
    await active.waitFor()
    await p.waitForFunction(old => document.querySelector('.jn-route .jn-stroke').getAttribute('d') !== old, oldPath)
    const opacity = await active.evaluate(el => Number(getComputedStyle(el).opacity))
    assert.ok(opacity > 0 && opacity < 1)
    assert.deepEqual(await saved(), before, 'the drag preview must not be persisted')
  }
  // Cancel from the interior, then drag the room number onto the other room.
  await drag(p, mobile, first.x + first.width * .25, first.y + first.height * .25, dx * .61, dy * .61, {
    cancel: true,
    during: async () => {
      await during()
      await shot(p, mobile ? 'touch-dragging' : 'desktop-dragging')
    },
  })
  await active.waitFor({ state: 'detached' })
  assert.ok(await p.isVisible('#journal'))
  assert.equal(await path(), oldPath)
  assert.deepEqual(await saved(), before)
  await drag(p, mobile, first.x + 8, first.y + 8, dx, dy, { during })
  await active.waitFor({ state: 'detached' })
  const dropped = await saved()
  assert.deepEqual(dropped.data.rooms, [{ ...a, x: b.x, y: b.y }, b])
  assert.deepEqual(dropped.data.links, before.data.links)
  assert.equal(dropped.data.stack.at(-1), a.id)
  assert.equal(await top(a.id), a.id)
  assert.deepEqual(await p.locator('.jn-tag text').allTextContents(), ['ON'])
  await shot(p, mobile ? 'touch-stacked' : 'desktop-stacked')
  await tool('undo')
  assert.deepEqual((await saved()).data, before.data)
  assert.equal(await path(), oldPath)
  await tool('redo')
  assert.deepEqual((await saved()).data, dropped.data)
  await reloadGame(p)
  await open()
  assert.equal(await top(a.id), a.id)
  await hit(selector(a.id) + ' .jn-stack')
  assert.equal(await top(b.id), b.id)
  assert.deepEqual(await p.locator('.jn-tag text').allTextContents(), ['소지'])
  // A temporary stacking override must also choose the destination of a drop.
  const icon = await p.locator(selector(b.id) + ' .jn-object').boundingBox()
  await drag(p,mobile,icon.x+icon.width/2,icon.y+icon.height/2,28,0)
  const stacked = (await saved()).data.rooms
  assert.deepEqual(stacked.map(r=>r.objects.length),[1,1])
  assert.ok(stacked[1].objects[0].x > 0)
  await tool('undo')
  assert.deepEqual((await saved()).data,dropped.data)
  await hit(selector(a.id) + ' .jn-stack')
  // Pull the previously hidden room out by its left border.
  const cover = await box(b.id)
  await drag(p, mobile, cover.x + 2, cover.y + cover.height * .3, -dx, -dy)
  await p.waitForSelector('.jn-stack', { state: 'detached' })
  const separated = await saved()
  assert.ok(Math.abs(separated.data.rooms[1].x - a.x) < 2 && Math.abs(separated.data.rooms[1].y - a.y) < 2)
  assert.equal(separated.data.stack.at(-1), b.id)
  assert.deepEqual(await p.locator('.jn-tag text').allTextContents(), ['ON', '과거', '소지'])
  if (mobile) {
    const board = await p.locator('#jn-board').boundingBox()
    const r = await box(b.id)
    const x = r.x + r.width * .25, y = r.y + r.height * .25
    const view = await p.locator('#jn-plane').evaluate(el => el.style.transform)
    await drag(p, true, x, y, board.x + board.width - x - 3, 0, {
      cancel: true,
      during: () => p.waitForFunction(prior => document.getElementById('jn-plane').style.transform !== prior, view),
    })
    assert.deepEqual(await saved(), separated)
    assert.equal(await p.locator('#jn-plane').evaluate(el => el.style.transform), view)
  }

  // Cross the entire other room, including at overview zoom on a narrow phone.
  for (let i = 0; i < 4; i++) await tool('out')
  const from = await box(b.id), via = await box(a.id)
  await drag(p, mobile, from.x + 10, from.y + 10, 2 * (via.x - from.x), 2 * (via.y - from.y))
  const beyond = await box(b.id)
  assert.ok(mobile ? beyond.y > via.y + via.height : beyond.x > via.x + via.width)
  assert.deepEqual((await saved()).data.links, before.data.links)
  await tool('fit')
  await shot(p, mobile ? 'touch-crossed' : 'desktop-crossed')
}

// The same controls and normal game endpoints are used on both devices.
async function draw(p, mobile) {
  const hit = (selector, i = 0) => {
    const node = p.locator(selector).nth(i)
    return mobile ? node.tap() : node.click()
  }
  const tool = async action => {
    await hit('[data-action="' + action + '"]')
    if (action === 'room') await hit('#jn-picker [data-shape=rect]')
  }
  const addDoor = async side => {
    await tool('door')
    await hit('[data-side=' + side + ']')
  }
  const check = async (rooms, lines) => {
    assert.equal(await p.locator('.jn-room').count(), rooms)
    assert.equal(await p.locator('.jn-link').count(), lines)
  }
  const snapshot = await state(p)
  const actions = []
  const watch = r => {
    if (r.url() === base + '/api/action') actions.push(r.postDataJSON().type)
  }
  p.on('request', watch)
  const device = mobile ? 'touch' : 'desktop'
  const open = async () => {
    if (mobile) await hit('#touchJournal')
    else await p.keyboard.press('m')
    await p.waitForSelector('#journal')
  }

  await shot(p, device + '-play')
  if (mobile) {
    assert.equal((await p.innerText('#touchJournal')).trim(), '탐사일지')
    assert.equal(await p.getAttribute('#touchJournal', 'aria-label'), '탐사일지')
  } else {
    assert.match(await p.innerText('#keys'), /M\s*탐사일지/)
  }
  await open()
  assert.equal(await p.innerText('#jn-title h2'), '탐사일지')
  await check(0, 0)
  assert.equal(await p.innerText('#jn-new'), '방 추가')
  assert.ok(await p.isHidden('#jn-context'))
  await p.waitForFunction(() => /^\d\d:\d\d$/.test(document.querySelector('#jn-time').textContent))
  assert.equal(await p.locator('#journal input, #journal textarea').count(), 0)
  await p.keyboard.press('1')
  await p.keyboard.press('v')
  await p.keyboard.press('w', { delay: 160 })
  await shot(p, device + '-empty')
  await tool('room')
  await check(1, 0)
  await checkRoomTools(p)
  assert.equal(await p.innerText('#jn-new'), '방 추가')
  await shot(p, device + '-room-tools')
  // The toolbar must not steal a drag from a room parked in the top-left corner.
  const paper = await p.locator('#jn-board').boundingBox()
  const first = await p.locator('.jn-box').boundingBox()
  await drag(p, mobile, paper.x + paper.width - 15, paper.y + paper.height - 15,
    paper.x + 10 - first.x, paper.y + 10 - first.y)
  assert.ok(await p.locator('.jn-box span').evaluate(number => {
    const r = number.getBoundingClientRect()
    return document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2) === number
  }))
  await shot(p, device + '-corner')
  await tool('fit')
  await tool('door')
  assert.ok(await p.isHidden('#jn-context'))
  assert.equal(await p.locator('.jn-side').count(), 4)
  await shot(p, device + '-sides')
  await hit(mobile ? '[data-side=bottom]' : '[data-side=right]')
  await tool('object')
  assert.deepEqual(await p.locator('[data-kind]').evaluateAll(nodes => nodes.map(n => n.dataset.kind)), Object.keys(kinds))
  await shot(p, device + '-objects')
  await hit(mobile ? '[data-kind=radio]' : '[data-kind=fridge]')
  await hit('.jn-object')
  await hit('.jn-door')
  await check(1, 1)
  assert.ok(await p.isHidden('#jn-context'))
  assert.equal(await p.locator('[data-condition=carry]').count(), +mobile)
  await hit('[data-condition=off]')
  assert.equal(await p.textContent('.jn-tag text'), 'OFF')
  await tool('cancel')
  await hit('.jn-tag')
  await hit('[data-condition=on]')
  assert.equal(await p.textContent('.jn-tag text'), 'ON')
  await shot(p, device + '-condition')
  await tool('room')
  await checkRoomTools(p)
  await addDoor(mobile ? 'top' : 'left')
  await tool('object')
  await hit('[data-kind=chalk]')
  await hit('.jn-door')
  await hit('.jn-door', 1)
  await check(2, 2)
  assert.match(await p.getAttribute('.jn-route', 'aria-label'), /방 01 .+ → 방 02/)
  const eras = () => p.locator('.jn-route .jn-tag text').allTextContents()
  const era = value => hit('.jn-route-tools [data-condition=' + value + ']')
  await tool('cancel')
  assert.deepEqual(await eras(), [])
  await tapRoute(p, mobile)
  await shot(p, device + '-route')
  await era('past')
  assert.deepEqual(await eras(), ['과거'])
  await tool('cancel')
  await hit('.jn-route .jn-tag')
  await era('present')
  assert.deepEqual(await eras(), ['현재'])
  await era('present')
  assert.deepEqual(await eras(), [])
  await era('past')
  assert.equal(await p.textContent('.jn-condition .jn-tag text'), 'ON')
  // The return is an independent observation. A duplicate cannot add a third copy.
  await hit('.jn-door', 1)
  await hit('.jn-door')
  await era('present')
  assert.deepEqual(await eras(), ['과거', '현재'])
  await shot(p, device + '-round-trip')
  await hit('.jn-door', 1)
  await hit('.jn-door')
  await check(2, 3)
  await tool('remove')
  await check(2, 2)
  await hit('.jn-object', 1)
  await hit('.jn-door', 1)
  assert.equal(await p.locator('[data-condition=on]').count(), 0)
  await hit('[data-condition=carry]')
  assert.deepEqual(await p.locator('.jn-tag text').allTextContents(), ['ON', '과거', '소지'])
  await shot(p, device + '-connected')
  const path = () => p.getAttribute('.jn-route .jn-stroke', 'd')
  const before = await path()
  const grip = await p.locator('.jn-box span').last().boundingBox()
  await drag(p, mobile, grip.x + 7, grip.y + 7, mobile ? 32 : 48, mobile ? 0 : 64)
  await p.waitForFunction(old => document.querySelector('.jn-route .jn-stroke').getAttribute('d') !== old, before)
  const moved = await path()
  const board = await p.locator('#jn-board').boundingBox()
  const transform = () => p.locator('#jn-plane').evaluate(n => n.style.transform)
  const beforePan = await transform()
  await drag(p, mobile, board.x + 14, board.y + 19, 74, 65)
  assert.notEqual(await transform(), beforePan)
  assert.equal(await path(), moved)
  await tool('in')
  assert.ok(parseInt(await p.textContent('#jn-scale')) > 100)
  await tool('fit')
  const scale = parseInt(await p.textContent('#jn-scale'))
  if (mobile) await pinch(p, board)
  else {
    await p.mouse.move(board.x + board.width / 2, board.y + board.height / 2)
    await p.mouse.wheel(0, -100)
  }
  await p.waitForFunction(prior => parseInt(document.querySelector('#jn-scale').textContent) > prior, scale)
  assert.equal(await path(), moved)
  await tool('fit')
  await shot(p, device + '-moved')
  await hit('.jn-box span')
  await tool('remove')
  await check(1, 1)
  if (mobile) await tool('undo')
  else await p.keyboard.press('Control+z')
  await check(2, 3)
  await tool('redo')
  await check(1, 1)
  await tool('undo')
  await check(2, 3)
  assert.equal(await path(), moved)
  const camera = await transform()
  if (mobile) await hit('#close')
  else await p.keyboard.press('m')
  await p.waitForSelector('#dialog', { state: 'hidden' })
  await p.waitForSelector('#journal', { state: 'detached' })
  await open()
  await check(2, 3)
  assert.equal(await transform(), camera)
  p.off('request', watch)
  assert.deepEqual(actions, [], 'private map changes and game shortcuts must not reach the server')
  const after = await state(p)
  assert.deepEqual(after.wallet, snapshot.wallet)
  assert.deepEqual(after.game.me, snapshot.game.me)
  await reloadGame(p)
  await open()
  await check(2, 3)
  assert.equal(await transform(), camera)
  assert.equal(await path(), moved)
  assert.deepEqual(await p.locator('.jn-tag text').allTextContents(), ['ON', '과거', '소지'])
  await hit('.jn-box span')
  await addDoor('top')
  await addDoor('left')
  assert.ok(await p.isDisabled('[data-action=door]'))
  await hit('.jn-door', 1)
  await tool('remove')
  assert.equal(await p.locator('.jn-door').count(), 3)
  await tool('undo')
  await tool('undo')
  await tool('undo')
  await check(2, 3)
  await shot(p, device + '-restored')
  await overlap(p, mobile, hit, tool, open)
  console.log(device, 'room, door, object, route, condition, pan, move, zoom, undo, reload and isolation passed.')
}

// Run on an empty page to keep this independent of the sample route above.
async function observations(p,mobile) {
  const device = mobile ? 'touch' : 'desktop'
  const hit = selector => mobile ? p.tap(selector) : p.click(selector)
  const entry = () => p.evaluate(() => JSON.parse(sessionStorage.getItem('afterroom.journal.v1')).data)
  const add = async shape => {
    await hit('#jn-new')
    await hit('#jn-picker [data-shape='+shape+']')
  }
  const press = state => hit('#jn-context [data-state='+state+']')
  const scroll = () => p.locator('#jn-plane').evaluate(el => new DOMMatrix(getComputedStyle(el).transform).a)
  const pin = p.locator('#jn-plane .jn-object').first()
  async function shift(x,y,cancel = false) {
    const icon = await pin.boundingBox(), zoom = await scroll()
    const before = await entry()
    await drag(p,mobile,icon.x+icon.width/2,icon.y+icon.height/2,x*zoom,y*zoom,{
      cancel,
      during:async()=>{
        await p.waitForSelector('#jn-plane .jn-object.jn-dragging')
        assert.equal(await p.locator('.jn-room.jn-dragging').count(),0)
        assert.deepEqual(await entry(),before)
      },
    })
    await p.waitForSelector('.jn-dragging',{state:'detached'})
  }
  await hit('#jn-new')
  const choices=p.locator('#jn-picker [data-shape]')
  assert.deepEqual(await choices.evaluateAll(nodes=>nodes.map(n=>n.dataset.shape)),['rect','cross','left','top'])
  assert.equal(new Set(await choices.evaluateAll(nodes=>nodes.map(n=>n.querySelector('polygon').getAttribute('points')))).size,4)
  await shot(p,device+'-shapes')
  if(mobile) await hit('#jn-picker [data-action=cancel]')
  else await p.keyboard.press('Escape')
  await p.waitForSelector('#jn-picker',{state:'hidden'})
  assert.equal(await p.locator('.jn-room').count(),0)

  await add('cross')
  await hit('#jn-context [data-action=door]')
  await hit('[data-side=right]')
  await hit('#jn-context [data-action=object]')
  await hit('#jn-picker [data-kind=fridge]')
  await hit('#jn-plane .jn-object')
  await press('on')
  assert.equal(await pin.locator('.jn-state').innerText(),'ON')
  await press('on')
  assert.equal(await pin.locator('.jn-state').count(),0)
  await press('off')
  const before=await entry()
  await shift(-44,0,true)
  assert.deepEqual(await entry(),before)
  await shift(80,72)
  assert.deepEqual(await entry(),before,'empty corners of a cross cannot receive an object')
  await shift(-54,0)
  const moved=await entry()
  const [first]=moved.rooms, [item]=first.objects
  assert.equal(first.shape,'cross')
  assert.equal(first.x,before.rooms[0].x)
  assert.equal(first.y,before.rooms[0].y)
  assert.ok(Math.abs(item.x+54)<=1 && Math.abs(item.y-6)<=1)
  assert.equal(item.state,'off')
  if (!mobile) {
    await p.keyboard.press('ArrowRight')
    assert.equal((await entry()).rooms[0].objects[0].x,item.x+1)
    await p.keyboard.press('Control+z')
    assert.deepEqual(await entry(),moved)
    await hit('#jn-plane .jn-object')
  }
  await hit('#jn-plane .jn-door')
  await hit('#jn-actions [data-condition=on]')
  assert.equal(await pin.locator('.jn-state').innerText(),'OFF')
  assert.equal(await p.textContent('.jn-condition .jn-tag text'),'ON')
  await shot(p,device+'-observation')

  await add('top')
  await hit('#jn-zoom [data-action=fit]')
  const original=await entry()
  const [,second]=original.rooms
  const old = await p.getAttribute('.jn-condition .jn-stroke','d')
  await shift(second.x-first.x-item.x+15,second.y-first.y-item.y+12)
  const updated=await entry()
  assert.equal(updated.rooms[0].objects.length,0)
  assert.equal(updated.rooms[1].shape,'top')
  const [arrived]=updated.rooms[1].objects
  assert.ok(Math.abs(arrived.x-15)<=1 && Math.abs(arrived.y-12)<=1)
  assert.equal(arrived.id,item.id)
  assert.equal(arrived.state,'off')
  assert.deepEqual(updated.links,original.links)
  assert.notEqual(await p.getAttribute('.jn-condition .jn-stroke','d'),old)
  await hit('#jn-foot [data-action=undo]')
  assert.deepEqual(await entry(),original)
  await hit('#jn-foot [data-action=redo]')
  assert.deepEqual(await entry(),updated)
  await shot(p,device+'-transfer')
  await p.reload()
  await p.waitForSelector('#play:visible')
  if (mobile) await hit('#touchJournal')
  else await p.keyboard.press('m')
  await p.waitForSelector('#jn-plane .jn-object .jn-state')
  assert.deepEqual(await entry(),updated)
  assert.equal(await pin.locator('.jn-state').innerText(),'OFF')
  await hit('#jn-plane .jn-room[data-shape=top] .jn-box span')
  await hit('#jn-context [data-action=object]')
  await hit('#jn-picker [data-kind=cabinet]')
  await hit('#jn-plane .jn-object:last-child')
  await press('open')
  assert.equal(await p.innerText('.jn-object.is-selected .jn-state'),'열림')
  await press('closed')
  assert.equal(await p.innerText('.jn-object.is-selected .jn-state'),'닫힘')
  await add('left')
  await add('rect')
  await hit('#jn-zoom [data-action=fit]')
  assert.equal(await p.locator('.jn-room').count(),4)
  await shot(p,device+'-shapes-map')
  console.log(device,'four shapes, cancelled and cross-room object drops, independent states, undo and reload passed.')
}

try {
  if (output) await mkdir(output, { recursive: true })
  await new Promise((ok, fail) => server.on('error', fail).listen(0, '127.0.0.1', ok))
  base = 'http://127.0.0.1:' + server.address().port
  const a = await player(false), b = await player(true)
  await act(a, 'buy', { kind: 'notebook' })
  for (let i = 0; i < 5; i++) await act(b, 'buy', { kind: 'chalk' })
  const { lobby } = await act(a, 'create')
  await act(b, 'join', { code: lobby.code })
  await act(a, 'loadout', { items: ['notebook'] })
  await act(b, 'loadout', { items: Array(5).fill('chalk') })
  await act(a, 'start')
  await Promise.all([reloadGame(a), reloadGame(b)])
  await b.tap('#touchJournal')
  await b.waitForSelector('#jn-intro')
  await draw(a, false)
  assert.equal(await b.locator('.jn-room').count(), 0)
  await b.tap('#close')
  await draw(b, true)
  assert.equal(await a.locator('.jn-object span').first().textContent(), '냉장고')
  await b.setViewportSize({ width: 844, height: 390 })
  await b.tap('[data-action=fit]')
  await shot(b, 'landscape')
  await b.locator('.jn-overview .jn-box').first().waitFor()
  await b.locator('.jn-box span').first().tap()
  assert.ok(!await b.locator('#jn-plane.jn-overview').count())
  await shot(b, 'landscape-detail')
  await a.keyboard.press('Escape')
  await a.waitForSelector('#dialog', { state: 'hidden' })
  await a.keyboard.press('Enter')
  await a.keyboard.type('map')
  assert.equal(await a.inputValue('#message'), 'map')
  await a.keyboard.press('Escape')
  await a.keyboard.press('1')
  await a.waitForFunction(() => document.querySelector('#held').textContent.includes('읽기'))
  await a.keyboard.press('m')
  await a.waitForSelector('#journal')
  await a.keyboard.press('q')
  assert.equal((await state(a)).game.me.held.kind, 'notebook')
  await a.keyboard.press('m')
  await a.keyboard.press('r')
  await a.fill('#memo textarea', 'map')
  await a.keyboard.type('m')
  assert.equal(await a.inputValue('#memo textarea'), 'mapm')
  await a.click('#memo button')
  await a.waitForSelector('#dialog', { state: 'hidden' })
  await a.keyboard.press('m')
  await a.waitForSelector('#journal')
  assert.equal(await a.locator('.jn-room').count(), 2)
  await act(a, 'leave')
  await act(b, 'leave')
  for (const p of [a, b]) await p.waitForSelector('#home:visible')
  await b.setViewportSize({width:390,height:844})
  await b.tap('#tutorial')
  await b.tap('#help-start')
  await b.tap('#touchJournal')
  await b.waitForSelector('#jn-intro')
  assert.equal(await b.locator('.jn-room').count(), 0)
  await observations(b,true)
  await act(b,'leave')
  await a.click('#tutorial')
  await a.click('#help-start')
  await a.keyboard.press('m')
  await a.waitForSelector('#jn-intro')
  await observations(a,false)
  assert.deepEqual(errors, [])
  console.log('Separate player records, text notebook, chat, gear and fresh tutorial passed.')
} finally {
  await browser.close()
  server.close()
}
