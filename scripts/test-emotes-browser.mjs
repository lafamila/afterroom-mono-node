import assert from 'node:assert/strict'
import { AsyncLocalStorage } from 'node:async_hooks'
import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { emotes, emoteDuration } from '../public/emotes.mjs'
import { distance } from '../public/rules.mjs'
import { gameServer } from '../server/http.mjs'
import { act, reloadGame, state, walkTo } from './browser-walk.mjs'

const { chromium } = await import(process.env.PLAYWRIGHT_CORE_PATH || 'playwright-core')
const output = process.env.SHOT_DIR
if (output) await mkdir(output, { recursive: true })
const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader'] })
const server = gameServer({})
const errors = []
const bag = Array(5).fill('chalk')
const picker = '#emote-picker'

// Slow only the local game clock during input and capture. Keep polling and the
// request rate window advancing, and leave Playwright's own deadlines intact.
const clock = new AsyncLocalStorage()
const wallTime = Date.now
let origin, epoch, advance = 0

async function open(mobile, name) {
  const page = await browser.newPage({
    viewport: mobile ? { width: 390, height: 844 } : { width: 1280, height: 800 },
    isMobile: mobile,
    hasTouch: mobile,
  })
  page.setDefaultTimeout(25_000)
  page.on('pageerror', error => errors.push(error.message))
  page.on('console', message => {
    if (message.type() === 'error') errors.push(message.text())
  })
  page.on('response', response => {
    if (response.status() >= 400) errors.push(response.status() + ' ' + response.url())
  })
  await page.goto(origin)
  await page.locator('#connection.online').waitFor()
  await act(page, 'name', { name })
  for (const kind of bag) await act(page, 'buy', { kind })
  return page
}

async function shot(page, name) {
  if (!output) return
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
  const device = page.viewportSize().width < 600 ? 'mobile' : 'desktop'
  await page.screenshot({ path: join(output, device + '-' + name + '.png') })
}

async function stage(page, z, yaw) {
  await walkTo(page, 0, z)
  await act(page, 'move', { dx: 0, dz: 0, yaw })
  await reloadGame(page)
  await page.locator('#bag [data-slot="4"]').waitFor()
}

async function action(page, type, input) {
  const [response] = await Promise.all([
    page.waitForResponse(r => r.url() === origin + '/api/action' && r.request().postDataJSON()?.type === type),
    input(),
  ])
  assert.equal(response.status(), 200, type + ' failed')
  return response.json()
}

async function gestures(sender, receiver, mobile) {
  const { me, game } = await state(sender)
  assert.equal(me.role, 'guest')
  assert.equal(game.players.length, 1)
  assert.ok(Math.abs(distance(game.me, game.players[0]) - 2.6) < .05)
  for (const [i, { kind, label }] of emotes.entries()) {
    if (mobile) await sender.tap('#touchEmote')
    else await sender.keyboard.press('v')
    await sender.locator(picker).waitFor()
    const option = sender.locator(picker + ' [data-emote="' + kind + '"]')
    await option.waitFor()
    if (!i) {
      assert.equal(await sender.locator(picker + ' [data-emote]').count(), 5)
      await shot(sender, 'emote-picker')
    }
    const sent = await action(sender, 'emote', () =>
      mobile ? option.tap() : sender.keyboard.press(String(i + 1)),
    )
    const gesture = sent.game.me.emote
    assert.equal(sent.me.id, me.id)
    assert.equal(gesture.kind, kind)
    assert.ok(Number.isFinite(gesture.startedAt) && gesture.startedAt <= sent.now)
    assert.ok(Math.abs(Math.cos(gesture.yaw - game.me.yaw) - 1) < .001)
    assert.deepEqual(sent.game.me.bag, bag)
    assert.equal(sent.game.me.held, null)
    assert.equal(sent.wallet.items.chalk, 5)
    await sender.locator(picker).waitFor({ state: 'hidden' })
    await sender.locator('#my-emote').filter({ hasText: label }).waitFor()
    await sender.locator('#my-emote svg').waitFor()

    // Observe a real peer poll after the initial pose, not just the sender's response.
    advance += 800
    const poll = await receiver.waitForResponse(async r => {
      if (r.url() !== origin + '/api/state' || !r.ok()) return false
      const snapshot = await r.json()
      return snapshot.now >= gesture.startedAt + 800 &&
        snapshot.game?.players.some(player => player.id === me.id && player.emote?.kind === kind)
    })
    const received = await poll.json()
    assert.equal(received.me.id, game.players[0].id)
    assert.deepEqual(received.game.players.find(player => player.id === me.id).emote, gesture)
    assert.ok(!received.game.me.emote)
    if (i === 0 && !mobile) {
      // Opening the selector again before expiry must never use an inventory item.
      await sender.keyboard.press('v')
      await sender.locator(picker).waitFor()
      await sender.keyboard.press('1')
      await sender.keyboard.press('Escape')
      assert.equal((await state(sender)).game.me.held, null)
    }
    await Promise.all([shot(sender, 'sent-' + kind), shot(receiver, 'received-' + kind)])
    const keepPickerOpen = i === 1 && !mobile
    if (keepPickerOpen) {
      await sender.keyboard.press('v')
      await sender.locator(picker + ' [data-emote]:disabled').first().waitFor()
    }
    advance += emoteDuration
    await sender.locator('#my-emote').waitFor({ state: 'hidden' })
    if (keepPickerOpen) {
      await sender.locator(picker + ' [data-emote]:enabled').first().waitFor()
      await sender.keyboard.press('v')
    }
    assert.ok(!(await state(sender)).game.me.emote)
    assert.ok(!(await state(receiver)).game.players.find(player => player.id === me.id).emote)
  }
}

try {
  assert.deepEqual(emotes.map(e => e.kind), ['point', 'despair', 'cheer', 'confused', 'follow'])
  assert.equal(emoteDuration, 3200)
  await new Promise((resolve, reject) =>
    clock.run(true, () => server.on('error', reject).listen(0, '127.0.0.1', resolve)),
  )
  origin = 'http://127.0.0.1:' + server.address().port
  const [desktop, mobile] = await Promise.all([open(false, '다온'), open(true, '하루')])
  const { lobby } = await act(desktop, 'create')
  await act(mobile, 'join', { code: lobby.code })
  await act(desktop, 'settings', { seed: 'emote-stage', count: 5, minutes: 0 })
  for (const page of [desktop, mobile]) await act(page, 'loadout', { items: bag })
  await act(desktop, 'start')
  await Promise.all([stage(desktop, 1.3, 0), stage(mobile, -1.3, Math.PI)])

  epoch = wallTime()
  Date.now = () => clock.getStore() ? epoch + Math.floor((wallTime() - epoch) / 4) + advance : wallTime()
  await desktop.evaluate(() => document.dispatchEvent(new KeyboardEvent('keydown', { code: 'Digit1', ctrlKey: true })))
  await desktop.keyboard.press('v')
  await desktop.locator(picker).waitFor()
  await desktop.evaluate(() => document.dispatchEvent(new KeyboardEvent('keydown', { code: 'Digit1', metaKey: true })))
  assert.ok(await desktop.locator(picker).isVisible())
  await desktop.keyboard.press('Escape')
  await desktop.locator(picker).waitFor({ state: 'hidden' })
  assert.ok(!await desktop.locator('#dialog').isVisible())
  assert.ok(!(await state(desktop)).game.me.emote)
  await gestures(desktop, mobile, false)
  await gestures(mobile, desktop, true)

  await desktop.keyboard.press('Enter')
  await desktop.locator('#message').waitFor()
  await desktop.keyboard.type('v12345')
  assert.ok(!await desktop.locator(picker).isVisible())
  await action(desktop, 'chat', () => desktop.keyboard.press('Enter'))
  await mobile.locator('#chats').filter({ hasText: 'v12345' }).waitFor()
  for (const page of [desktop, mobile]) {
    const used = await action(page, 'deploy', () =>
      page === desktop ? page.keyboard.press('1') : page.tap('#bag [data-slot="0"]'),
    )
    assert.equal(used.game.me.held.kind, 'chalk')
    assert.deepEqual(used.game.me.bag, [null, ...bag.slice(1)])
    assert.equal(used.wallet.items.chalk, 4)
  }
  await desktop.keyboard.press('v')
  await desktop.locator(picker).waitFor()
  const carrying = await action(desktop, 'emote', () => desktop.click('[data-emote="point"]'))
  assert.equal(carrying.game.me.held.kind, 'chalk')
  await desktop.locator('#my-emote').waitFor()
  await mobile.waitForResponse(async r => r.url() === origin + '/api/state' &&
    (await r.json()).game?.players[0]?.emote?.kind === 'point')
  advance += 900
  await shot(mobile, 'point-with-chalk')
  assert.deepEqual(errors, [])
  console.log('All five gestures passed from keyboard and touch, including receipt, expiry, cancel, chat and inventory.')
} finally {
  Date.now = wallTime
  await browser.close()
  server.close()
}
