import assert from 'node:assert/strict'
import { gameServer } from '../server/http.mjs'
import { act, state, walkTo } from './browser-walk.mjs'
import { distance } from '../public/rules.mjs'
import { FLOOR } from '../public/walls.mjs'
const { chromium } = await import(process.env.PLAYWRIGHT_CORE_PATH || 'playwright-core')
const local = process.argv.includes('--local')
const server = local ? null : gameServer({})
if (server) await new Promise((resolve, reject) => server.on('error', reject).listen(0, '127.0.0.1', resolve))
const base = 'http://127.0.0.1:' + (server ? server.address().port : 3055)
const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader'] })
const errors = []
async function open(mobile) {
  const p = await browser.newPage({
    viewport: mobile ? { width: 390, height: 844 } : { width: 1100, height: 720 },
    hasTouch: mobile,
  })
  p.setDefaultTimeout(22000)
  p.on('pageerror', (error) => errors.push(error.message))
  p.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text())
  })
  await p.goto(base)
  await p.waitForSelector('.online')
  return p
}
async function shot(p, name) {
  if (process.env.SHOT_DIR) await p.screenshot({ path: process.env.SHOT_DIR + '/' + name + '.png' })
}
async function move(p, key, until) {
  const moved = p.waitForResponse(
    async (r) =>
      r.url() === base + '/api/action' &&
      r.request().postDataJSON().type === 'move' &&
      until((await r.json()).game.me),
  )
  await p.keyboard.down(key)
  try {
    await moved
  } finally {
    await p.keyboard.up(key)
  }
}
async function floorPaint(mobile) {
  const p = await open(mobile)
  const name = mobile ? 'touch' : 'desktop'
  try {
    await p.click('#tutorial')
    await p.waitForFunction(() => document.getElementById('view').width !== 300)
    await move(p, 'w', (me) => me.z <= 2.25)
    await move(p, 'd', (me) => me.x >= 2.15)
    await p.waitForFunction(() => document.getElementById('hint').textContent.includes('들기'))
    if (mobile) await p.tap('[data-key=KeyF]')
    else await p.keyboard.press('f')
    await p.waitForSelector('#view.painting')
    assert.equal((await state(p)).game.me.held.remaining, 12)
    await p.keyboard.down('ArrowDown')
    await p.waitForTimeout(2300)
    await p.keyboard.up('ArrowDown')
    const waitForFloor = p.waitForResponse(
      async (r) =>
        r.url() === base + '/api/state' &&
        (await r.json()).game.room.paint.some((s) => s.wall === -1 && s.points.length > 1),
    )
    if (mobile) {
      const cdp = await p.context().newCDPSession(p)
      for (const [i, [x, y]] of [
        [70, 400],
        [140, 400],
        [210, 400],
        [280, 400],
        [215, 350],
        [280, 400],
        [215, 450],
      ].entries()) {
        await cdp.send('Input.dispatchTouchEvent', {
          type: i ? 'touchMove' : 'touchStart',
          touchPoints: [{ x, y, id: 1 }],
        })
      }
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    } else {
      await p.mouse.down()
      await move(p, 'w', (me) => me.z <= 0.85)
      await p.mouse.up()
    }
    await waitForFloor
    await p.waitForTimeout(400)
    const { game } = await state(p)
    assert.ok(game.me.held.remaining < 12 && game.me.held.remaining > 0)
    assert.ok(game.room.paint.every((mark) => mark.wall === FLOOR))
    await shot(p, 'floor-' + name)
    console.log(
      name,
      'tutorial floor points',
      game.room.paint.flatMap((s) => s.points).length,
      'remaining',
      game.me.held.remaining,
    )
  } finally {
    await act(p, 'leave')
    await p.close()
  }
}

async function mobilePhone() {
  const host = await open(false),
    peer = await open(true)
  await peer.tap('#shop')
  await peer.tap('[data-buy=mobile]')
  await peer.waitForFunction(() => document.getElementById('ar-owned-mobile').textContent.includes('1개'))
  await shot(peer, 'store-purchase')
  await peer.tap('#close')
  await host.click('#create')
  await host.fill('#seed', 'rewards/239')
  await host.locator('#count').press('Home')
  await peer.tap('#join')
  await peer.fill('#joinCode', await host.innerText('#code'))
  await peer.tap('#entry button')
  await peer.tap('#loadout')
  await peer.tap('[data-pack=mobile]')
  await peer.waitForFunction(() => document.getElementById('ar-limit').textContent === '1 / 5')
  await shot(peer, 'packed')
  await peer.tap('#ar-ready')
  await host.click('#start')
  await peer.tap('#bag [data-slot="0"]')
  await peer.waitForSelector('#drop:visible')
  await shot(peer, 'held')
  await peer.touchscreen.tap(290, 708)
  await peer.waitForSelector('#contacts button')
  assert.equal(await peer.locator('#contacts button').count(), 1)
  assert.equal(await peer.locator('#contacts button').getAttribute('data-peer'), (await state(host)).me.id)
  await shot(peer, 'contacts')
  const before = await state(peer)
  assert.equal(before.game.me.held.kind, 'mobile')
  assert.equal(before.wallet.coins, 0)
  await peer.tap('#hangup')
  assert.equal((await state(peer)).game.me.held.id, before.game.me.held.id)
  await peer.touchscreen.tap(290, 708)
  await peer.waitForSelector('#contacts button')
  const lead = await state(host)
  await walkTo(host, 0, 1 - lead.game.room.d / 2)
  const destination = await act(host, 'door', { id: '0-0' })
  assert.notEqual(destination.game.room.id, before.game.room.id)
  await peer.tap('#contacts button')
  await peer.waitForSelector('#dialog', { state: 'hidden' })
  await peer.waitForSelector('#drop', { state: 'hidden' })
  await peer.waitForTimeout(600)
  const after = await state(peer)
  assert.equal(after.game.room.id, destination.game.room.id)
  assert.equal(after.game.me.held, null)
  assert.equal(after.game.players[0].id, lead.me.id)
  assert.ok(distance(after.game.me, after.game.players[0]) <= 1.6)
  await shot(peer, 'arrival')
  await host.close()
  await peer.close()
  console.log('Mobile purchase, pack, cancel, moving target, teleport, consumption passed.')
}

try {
  await floorPaint(false)
  await floorPaint(true)
  // Never buy anything or open a multiplayer lobby on a running user's server.
  if (!local) await mobilePhone()
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
  server?.close()
}
