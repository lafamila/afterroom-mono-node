import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { gameServer } from '../server/http.mjs'
import { act, previewPixelMenu, state, walkTo } from './browser-walk.mjs'
import { fieldView, px, py } from '../public/pixel/field.mjs'

const { chromium } = await import(process.env.PLAYWRIGHT_CORE_PATH || 'playwright-core')
const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader'] })
const output = process.env.SHOT_DIR
const errors = []
let base

async function shot(page, name) {
  if (output) await page.screenshot({ path: join(output, name + '.png'), scale: 'css' })
}

async function open(mobile = false, {mixed = false, preview = false} = {}) {
  const page = await browser.newPage({
    viewport: mobile ? { width: 390, height: 844 } : { width: 1366, height: 850 },
    hasTouch: mobile, isMobile: mobile,
  })
  page.setDefaultTimeout(25_000)
  page.on('pageerror', error => errors.push(error.message))
  page.on('response', r => {
    if (r.status() >= 400) errors.push(r.status() + ' ' + r.url())
  })
  // Observe real context creation across reloads without replacing the renderer.
  page.on('console', message => {
    if (!mixed && message.text() === 'pixel-test:webgl') errors.push('Unexpected WebGL context in pixel mode')
  })
  await page.addInitScript(() => {
    const get = HTMLCanvasElement.prototype.getContext
    HTMLCanvasElement.prototype.getContext = function (kind, ...args) {
      const ctx = get.call(this, kind, ...args)
      if (ctx && kind.includes('webgl')) console.debug('pixel-test:webgl')
      return ctx
    }
    window.glDraws = 0
    const gl = window.WebGL2RenderingContext?.prototype
    if (!gl) return
    const draw = gl.drawElements
    gl.drawElements = function (...args) {
      draw.apply(this, args)
      if (this.canvas.id === 'view' && !this.isContextLost()) window.glDraws++
    }
  })
  if (preview) await previewPixelMenu(page)
  await page.goto(base)
  await page.waitForSelector('#connection.online')
  return page
}

const menuReleased = async page => (await page.getAttribute('#shell', 'data-pixel-menu')) === 'true'

async function checkPublicMenu(page, device) {
  const released = await menuReleased(page)
  assert.equal(await page.innerText('#tutorial'), 'Tutorial')
  assert.equal(await page.isVisible('#pixel-tutorial'), released)
  await shot(page, device+'-home')
  await page.click('#create')
  await page.waitForSelector('#lobby:visible')
  assert.equal(await page.isVisible('#pixel-choice'), released)
  await page.reload()
  await page.waitForSelector('#connection.online')
  await page.waitForSelector('#lobby:visible')
  assert.equal(await page.isVisible('#pixel-setting'), released)
  assert.equal((await state(page)).lobby.settings.pixel, false)
  for (const id of ['seed','count','minutes','start']) assert.ok(await page.isVisible('#'+id))
  await shot(page, device+'-lobby')
  await page.click('#leave')
  await page.waitForSelector('#home:visible')
  assert.equal(await page.isVisible('#pixel-tutorial'), released)
  await page.close()
}

async function pixel(page) {
  await page.waitForSelector('body.pixel-mode #pixel-view[data-ready=true]:visible')
  await page.waitForFunction(() => {
    const canvas = document.getElementById('pixel-view')
    const ctx = canvas.getContext('2d')
    if (!ctx || !canvas.width || !canvas.height) return false
    const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data
    const colors = new Set()
    for (let i = 0; i < data.length; i += 4 * 97) {
      if (data[i + 3]) colors.add(data[i] * 65536 + data[i + 1] * 256 + data[i + 2])
      if (colors.size > 12) return true
    }
    return false
  })
  assert.equal((await state(page)).game.room.pixel, true)
}

async function face(page, x, z, yaw) {
  await walkTo(page, x, z)
  await act(page, 'move', { dx: 0, dz: 0, yaw })
  await page.reload()
  await pixel(page)
}

async function action(page, type, input, path = '/api/action') {
  const [response] = await Promise.all([
    page.waitForResponse(r => r.url() === base + path && r.request().postDataJSON()?.type === type),
    input(),
  ])
  assert.ok(response.ok(), type + ' returned HTTP ' + response.status())
  return response.json()
}

async function move(page, key) {
  try {
    return (await action(page, 'move', () => page.keyboard.down(key))).game.me
  } finally {
    await page.keyboard.up(key)
  }
}

const choice = key => '#pixel-talk button[data-key=Key' + key + ']'
async function talk(page, key = 'e') {
  if (key === 'touch') await page.tap('#hint button[data-key=KeyE]')
  else await page.keyboard.press(key)
  await page.waitForSelector('dialog[open] #pixel-talk')
  assert.ok(await page.locator('#pixel-talk').evaluate(root => {
    const rect = root.closest('dialog').getBoundingClientRect()
    return rect.bottom > innerHeight * .8 && rect.bottom <= innerHeight &&
      getComputedStyle(document.getElementById('pixel-speech')).fontFamily.includes('PixelText')
  }), 'the dialogue must sit at the bottom and use the Korean pixel face')
}

async function select(page, key, type) {
  return (await action(page, type, () => page.click(choice(key)))).game
}

async function immediate(page, type, input) {
  const { game } = await action(page, type, input)
  assert.equal(await page.isVisible('dialog[open] #pixel-talk'), false, type + ' should take one input')
  return game
}

async function practice(page, button) {
  await page.click(button)
  await page.waitForSelector('#tutorial-help')
  if (button === '#pixel-tutorial') {
    await page.click('[data-help-tab=controls]')
    assert.match(await page.innerText('#help-controls'), /Space/)
    await shot(page, 'pixel-controls')
    await page.click('[data-help-tab=items]')
    await page.waitForFunction(() => {
      const sheets = [...document.querySelectorAll('#help-items canvas')]
      return sheets.length === 24 && sheets.every(c => c.getContext('2d')
        .getImageData(0,0,c.width,c.height).data.some(n => n > 0))
    })
    await shot(page, 'pixel-items')
  }
  await page.click('#help-start')
  await page.waitForSelector('#dialog', { state: 'hidden' })
}

async function tutorial(page) {
  await shot(page, 'home')
  await practice(page, '#pixel-tutorial')
  await pixel(page)
  await shot(page, 'desktop-pixel')
  const first = (await state(page)).game.me
  assert.ok((await move(page, 'w')).z < first.z)
  assert.ok((await move(page, 'ArrowRight')).x > first.x)
  await walkTo(page, 0, 3.6)
  await face(page, -.95, 3.6, -Math.PI / 2)
  await talk(page)
  await shot(page, 'desktop-dialog')
  await page.keyboard.press('Shift+Tab')
  assert.ok(await page.locator('#close').evaluate(el => document.activeElement === el))
  await page.keyboard.press('Enter')
  await page.waitForSelector('dialog[open]', { state:'hidden' })
  assert.equal((await state(page)).game.objects.find(o => o.kind === 'cabinet').open, false)
  await talk(page, 'Space')
  await page.keyboard.press('ArrowDown')
  assert.ok(await page.locator(choice('G')).evaluate(el => document.activeElement === el))
  await page.keyboard.press('ArrowUp')
  const opened = (await action(page,'drawer',() => page.keyboard.press('Enter'))).game
  assert.equal(opened.objects.find(o => o.kind === 'cabinet').content.kind, 'clock')
  await talk(page, 'Space')
  assert.equal((await select(page, 'F', 'take')).me.held.kind, 'clock')
  assert.equal((await immediate(page, 'toggle', () => page.keyboard.press('r'))).me.held.on, true)
  await talk(page)
  const stored = await select(page, 'F', 'store')
  assert.equal(stored.me.held, null)
  assert.equal(stored.objects.find(o => o.kind === 'cabinet').content.on, true)
  await talk(page)
  await select(page, 'E', 'drawer')
  await talk(page)
  const pushed = await select(page, 'G', 'push')
  await page.keyboard.press('Space')
  assert.ok(pushed.objects.find(o => o.kind === 'cabinet').x < -2.3)

  await walkTo(page, 0, 3.6)
  await walkTo(page, 0, .6)
  await face(page, 1.45, .6, Math.PI / 2)
  assert.equal((await immediate(page, 'pickup', () => page.keyboard.press('e'))).me.held.kind, 'spray')
  await face(page, 5.05, .6, Math.PI / 2)
  await page.keyboard.press('r')
  await page.waitForSelector('#pixel-paint-canvas:visible')
  await page.keyboard.press('Escape')
  await page.waitForSelector('#pixel-paint-canvas', { state: 'hidden' })
  const dropped = await action(page, 'drop', () => page.keyboard.press('q'))
  assert.equal(dropped.game.me.held, null)
  await walkTo(page, 0, .6)
  await face(page, 0, -8, 0)
  await talk(page)
  assert.equal((await select(page, 'E', 'door')).room.goal, true)
  await face(page, 0, 0, Math.PI)
  await page.getByRole('button',{name:'전화 받기'}).waitFor()
  await shot(page, 'desktop-phone')
  assert.equal((await immediate(page, 'answer', () => page.keyboard.press('e'))).result, 'win')
  await page.getByText('Tutorial 완료').waitFor()
  await page.click('#quit')
  await page.waitForSelector('#home:visible')
  console.log('2D tutorial, movement, drawer, held device, push, spray canvas and telephone passed.')
}

async function multiplayer(host, peer) {
  await act(host, 'name', { name: '선우' })
  await act(peer, 'name', { name: '한별' })
  await host.click('#create')
  await host.waitForSelector('#pixel-setting:enabled')
  assert.equal(await host.isChecked('#pixel-setting'), false)
  await peer.tap('#join')
  await peer.fill('#joinCode', await host.innerText('#code'))
  await peer.tap('#entry button')
  await peer.waitForSelector('#pixel-setting:disabled')
  const updated = await action(host, 'settings', () => host.check('#pixel-setting'))
  assert.equal(updated.lobby.settings.pixel, true)
  await peer.waitForFunction(() => document.getElementById('pixel-setting').checked)
  await shot(host, 'desktop-lobby')
  await act(peer, 'buy', { kind: 'chalk' })
  await act(peer, 'loadout', { items: ['chalk'] })
  // Hold a settings write while the host changes their mind and starts.
  const barrier = Promise.withResolvers()
  await host.route('**/api/action', async route => {
    await barrier.promise
    await route.continue()
  }, { times:1 })
  try {
    await host.uncheck('#pixel-setting')
    await host.check('#pixel-setting')
    await host.click('#start')
  } finally {
    barrier.resolve()
  }
  await Promise.all([pixel(host), pixel(peer)])
  await Promise.all([face(host, -.62, 1.6, Math.PI / 2), face(peer, 0, 1.6, -Math.PI / 2)])
  await shot(peer, 'touch-pixel')
  await peer.tap('#touchChat')
  await peer.fill('#message', '같은 방에서 만났어요')
  await peer.tap('#chat button')
  await host.locator('#chats').filter({ hasText: '같은 방에서 만났어요' }).waitFor()
  await peer.tap('#touchJournal')
  await peer.tap('#jn-new')
  await peer.tap('#jn-picker [data-shape=left]')
  await peer.tap('#jn-context [data-action=object]')
  await peer.tap('#jn-picker [data-kind=radio]')
  await peer.tap('#jn-plane .jn-room[data-shape=left] .jn-object')
  await peer.tap('#jn-context [data-state=on]')
  assert.equal(await peer.innerText('#jn-plane .jn-object .jn-state'), 'ON')
  await peer.tap('#close')
  await talk(peer, 'touch')
  await shot(peer, 'touch-dialog')
  await action(peer, 'invite', () => peer.tap(choice('E')), '/api/journal')
  await host.click('#request-accept')
  const radio = host.locator('#jn-peer-plane .jn-room[data-shape=left] .jn-object')
  await radio.locator('span').filter({ hasText: '라디오' }).waitFor()
  assert.equal(await radio.locator('.jn-state').innerText(), 'ON')
  await peer.waitForSelector('#jn-peer-name')
  assert.equal(await peer.innerText('#jn-peer-name'), '선우')
  await shot(host, 'desktop-sharing')
  await host.keyboard.press('m')
  await peer.waitForSelector('#journal', { state: 'detached' })
  const deployed = await action(peer, 'deploy', () => peer.tap('#bag [data-slot="0"]'))
  assert.equal(deployed.game.me.held.kind, 'chalk')
  assert.equal(deployed.wallet.items.chalk, 0)
  await peer.waitForSelector('#pixel-hand:visible')
  await shot(peer, 'touch-held')
  await peer.tap('#touchEmote')
  await peer.tap('[data-emote=cheer]')
  await host.waitForResponse(async r => r.url() === base + '/api/state' &&
    (await r.json()).game?.players.some(p => p.emote?.kind === 'cheer'))
  await shot(host, 'desktop-emote')
  console.log('Host-only lobby choice, peer pixel mode, touch, chat, sharing and inventory passed.')
}

async function sideRooms(page) {
  await page.click('#pixel-tutorial')
  await page.click('#help-start')
  await pixel(page)
  // Start at the locked side door, then operate both randomly assigned
  // switches. Click the fridge sprite directly and use the keyboard on the lamp.
  await walkTo(page,0,0)
  await face(page,8,0,Math.PI/2)
  await talk(page)
  await page.click(choice('E'))
  await page.getByText('철컥. 문이 열리지 않는다.').waitFor()
  assert.equal((await state(page)).game.room.id, 0)
  await walkTo(page,0,0)
  await face(page,1,3.6,0)
  const {game} = await state(page)
  const fridge = game.objects.find(item => item.kind === 'fridge')
  const box = await page.locator('#pixel-view').boundingBox()
  const view = fieldView(game.room,game.me,box.width,box.height,false)
  await page.mouse.click((view.x+px(fridge.x))*box.width/view.w,(view.y+py(fridge.z)-17)*box.height/view.h)
  await page.getByRole('heading',{name:'냉장고'}).waitFor()
  await select(page,'E','toggle')
  await walkTo(page,1,0)
  await face(page,4.6,0,Math.atan2(1.2,1))
  await shot(page,'tutorial-lamp')
  const unlocked = await immediate(page,'toggle',() => page.keyboard.press('Space'))
  assert.equal(unlocked.room.doors.length,3)
  assert.ok(unlocked.room.doors.every(door => !door.locked))
  await face(page,8,0,Math.PI/2)
  await shot(page,'tutorial-unlocked')
  for (const [room, set] of [[2,1],[3,1],[2,0],[0,0]]) {
    await talk(page)
    const next = await select(page,'E','door')
    assert.deepEqual([next.room.id,next.room.propSet],[room,set])
    assert.ok(next.room.pixel && !next.room.goal)
    assert.doesNotMatch(await page.innerText('#play'), /과거|현재/)
    await shot(page,'travel-'+room+'-'+set)
    if (room) await move(page,'ArrowUp')
  }
  await act(page,'leave')
  await page.waitForSelector('#home:visible')
  console.log('Locked door, click-to-interact, both switches and four transitions through two eras passed.')
}

async function radio(page, touch) {
  await page.click('#pixel-tutorial')
  await page.click('#help-start')
  await pixel(page)
  await walkTo(page,0,.6)
  await face(page,-1.55,.6,-Math.PI/2)
  const use = '#hint [data-key=KeyE]', pickup = '#hint [data-key=KeyF]'
  await page.locator(use).filter({hasText:'전원'}).waitFor()
  await page.locator(pickup).filter({hasText:'들기'}).waitFor()
  await shot(page, touch ? 'touch-radio' : 'desktop-radio')
  const findRadio = g => g.objects.find(o => o.kind === 'radio')
  const before = findRadio((await state(page)).game).on
  const requests = []
  const record = r => {
    if (r.url() === base+'/api/action') requests.push(r.postDataJSON().type)
  }
  page.on('request', record)
  const toggled = await immediate(page, 'toggle', () => touch ? page.tap(use) : page.keyboard.press('e'))
  page.off('request', record)
  assert.equal(requests[0],'toggle','a stationary switch needs no preliminary move request')
  assert.equal(findRadio(toggled).on, !before)
  assert.equal(toggled.me.held,null)
  const box = await page.locator('#pixel-view').boundingBox()
  const view = fieldView(toggled.room,toggled.me,box.width,box.height,touch)
  const item = findRadio(toggled)
  const x = (view.x+px(item.x))*box.width/view.w, y = (view.y+py(item.z)-7)*box.height/view.h
  const tap = () => touch ? page.touchscreen.tap(x,y) : page.mouse.click(x,y)
  assert.equal(findRadio(await immediate(page,'toggle',tap)).on,before)
  const taken = await immediate(page,'pickup',() => touch ? page.tap(pickup) : page.keyboard.press('f'))
  assert.equal(taken.me.held.kind,'radio')
  const held = await immediate(page,'toggle',() => touch ? page.tap('#pixel-hand') : page.keyboard.press('r'))
  assert.equal(held.me.held.on,!before)
  assert.equal((await immediate(page,'drop',() => touch ? page.tap('#drop') : page.keyboard.press('q'))).me.held,null)
  await act(page,'leave')
  await page.waitForSelector('#home:visible')
}

async function switching(page) {
  const downloads = []
  page.on('request', request => {
    const path = new URL(request.url()).pathname
    if (path.endsWith('/player.json') || path.endsWith('/explorer.png')) downloads.push(path)
  })
  async function webgl(name) {
    const before = await page.evaluate(() => window.glDraws)
    await page.waitForSelector('body:not(.pixel-mode) #view:visible')
    await page.waitForFunction(n => window.glDraws > n && document.getElementById('graphics-status').hidden, before)
    assert.equal((await state(page)).game.room.pixel, false)
    await shot(page, name)
  }
  await practice(page, '#tutorial')
  await webgl('switch-3d')
  await walkTo(page, 0, -8)
  const goal = await act(page, 'door', { id: '0-0' })
  assert.ok(goal.game.room.goal && goal.game.room.pixel)
  await pixel(page)
  await shot(page, 'switch-2d')
  await move(page, 'ArrowUp')
  await talk(page)
  assert.equal((await select(page, 'E', 'door')).room.id, 0)
  await webgl('switch-return')
  await act(page, 'door', { id:'0-0' })
  await pixel(page)
  await act(page, 'door', { id:'1-0' })
  await webgl('switch-second-return')
  assert.deepEqual(downloads, ['/models/player.json', '/pixel/explorer.png'])
  console.log('One live game returned from a pixel-only goal to WebGL rendering without reloading.')
}

async function run(env, exercise) {
  const server = gameServer(env)
  try {
    await new Promise((resolve, reject) => server.on('error', reject).listen(0, '127.0.0.1', resolve))
    base = 'http://127.0.0.1:' + server.address().port
    await exercise()
  } finally {
    await Promise.all(browser.contexts().map(context => context.close()))
    server.close()
  }
}

try {
  if (output) await mkdir(output, { recursive: true })
  await run({}, async () => {
    await checkPublicMenu(await open(), 'public-desktop')
    await checkPublicMenu(await open(true), 'public-touch')
    console.log('Home and lobby match the menu release setting, including after reload and leave.')
    const host = await open(false,{preview:true})
    await tutorial(host)
    await sideRooms(host)
    const peer = await open(true,{preview:true})
    await radio(host,false)
    await radio(peer,true)
    await multiplayer(host, peer)
  })
  await run({ AFTERROOM_PIXEL_ROOMS: '1' }, async () => switching(await open(false, {mixed:true})))
  await run({ AFTERROOM_PIXEL_EVENT:'on' }, async () => {
    const page = await open()
    assert.equal(await page.isVisible('#pixel-tutorial'), false)
    const released = await menuReleased(page)
    assert.equal(await page.innerText('#tutorial'), released ? '도트 튜토리얼' : 'Tutorial')
    await practice(page, '#tutorial')
    await pixel(page)
    const started = (await state(page)).game.started
    await page.route('**/pixel/room.png', route =>
      route.fulfill({ contentType:'image/png', body:'truncated' }), { times:1 })
    await page.reload()
    await page.click('#graphics-retry')
    await pixel(page)
    assert.equal((await state(page)).game.started, started)
    console.log('A failed room image recovered in the same pixel match.')
    await act(page, 'leave')
    await page.waitForSelector('#home:visible')
    await page.click('#create')
    await page.waitForSelector('#lobby:visible')
    assert.equal(await page.isVisible('#pixel-setting'), released)
    assert.equal(await page.isChecked('#pixel-setting'), true)
    assert.equal(await page.isDisabled('#pixel-setting'), true)
  })
  await run({ AFTERROOM_PIXEL_EVENT:'off' }, async () => {
    const page = await open()
    assert.equal(await page.isVisible('#pixel-tutorial'), false)
    await page.click('#create')
    await page.waitForSelector('#lobby:visible')
    assert.equal(await page.isVisible('#pixel-setting'), false)
  })
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
}
