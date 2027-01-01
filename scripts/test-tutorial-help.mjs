import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { gameServer } from '../server/http.mjs'
import { kinds } from '../public/rules.mjs'
import { state } from './browser-walk.mjs'

const { chromium } = await import(process.env.PLAYWRIGHT_CORE_PATH || 'playwright-core')
const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader'] })
const server = gameServer({})
const output = process.env.SHOT_DIR
const errors = []
let base

async function open(context) {
  const page = await context.newPage()
  page.setDefaultTimeout(25_000)
  page.on('pageerror', error => errors.push(error.message))
  page.on('response', response => {
    if (response.status() >= 400) errors.push(response.status() + ' ' + response.url())
  })
  await page.goto(base)
  await page.waitForSelector('#connection.online')
  assert.equal((await state(page)).me.role, 'guest')
  return page
}

async function ready(page, tutorial = true) {
  await page.waitForSelector('#play:visible')
  await page.waitForFunction(() => document.getElementById('view').width !== 300 &&
    document.getElementById('graphics-status').hidden)
  const response = await page.waitForResponse(base + '/api/state')
  const { game } = await response.json()
  assert.equal(game.tutorial, tutorial)
  assert.equal(await page.isVisible('#tutorial-help'), false)
  assert.equal(await page.isVisible('#dialog'), false)
  return game.started
}

async function checkPage(page, tab, name) {
  const panel = page.locator('#tutorial-help [data-help-page=' + tab + ']')
  await panel.waitFor()
  await page.evaluate(() => document.fonts.ready)
  await panel.locator('img').evaluateAll(images => Promise.all(images.map(img => img.decode())))
  assert.equal(await page.locator('#tutorial-help [data-help-page]:visible').count(), 1)
  const fits = await panel.evaluate(el => {
    const box = el.closest('dialog').getBoundingClientRect()
    return box.left >= -1 && box.right <= innerWidth + 1 && box.top >= -1 && box.bottom <= innerHeight + 1 &&
      [el, el.closest('#tutorial-help'), el.closest('dialog'), document.documentElement]
        .every(node => node.scrollWidth <= node.clientWidth + 1)
  })
  assert.ok(fits, name + ' overflow')
  if (output) await page.screenshot({ path: join(output, name + '.png'), scale: 'css' })
  return panel
}

async function inspect(page, touch = false) {
  const device = touch ? 'touch-' : 'desktop-'
  const press = selector => touch ? page.tap(selector) : page.click(selector)
  const basics = await checkPage(page, 'basics', device + 'basics')
  assert.equal(await basics.locator('h3').innerText(), '방들을 탐사해서 탈출 가능한 마지막 방을 찾으세요')
  assert.deepEqual(await basics.locator('dt').allTextContents(), ['문과 방', '시간의 흔적', '탐사일지', '협동 탐사'])
  assert.match(await basics.locator('.help-notes dd').nth(2).innerText(), /^탐사일지에 내가 탐사한 방과 사물/)
  assert.doesNotMatch(await basics.innerText(), /수첩/)
  assert.equal(await page.locator('#help-items img').count(), 0)
  assert.ok(await page.evaluate(() => !performance.getEntriesByType('resource')
    .some(entry => entry.name.includes('/guide-items/'))))
  assert.equal(await page.isChecked('#help-skip'), false)
  await press('[data-help-tab=items]')
  const items = await checkPage(page, 'items', device + 'items')
  const cards = items.locator('[data-guide-item]')
  assert.equal(await cards.count(), 12)
  assert.equal(await cards.nth(5).locator('b').innerText(), '수첩')
  assert.equal(await cards.nth(5).locator('p').innerText(), '정보를 남겨둘 수 있습니다.')
  assert.deepEqual(await cards.evaluateAll(all => all.map(el => el.dataset.guideItem).sort()), Object.keys(kinds).sort())
  for (const [kind, spec] of Object.entries(kinds)) {
    const row = items.locator('[data-guide-item=' + kind + ']')
    assert.ok((await row.innerText()).includes(spec.name))
    const photos = await row.locator('img').evaluateAll(images => images.map(img => [
      img.dataset.era, img.getAttribute('src'), img.alt, img.naturalWidth, img.naturalHeight,
    ]))
    assert.deepEqual(photos, [
      ['current', '/guide-items/' + kind + '.png', '현재 ' + spec.name, 320, 240],
      ['past', '/guide-items/past/' + kind + '.png', '과거 ' + spec.name, 320, 240],
    ])
  }
  const bottom = cards.last()
  if (touch) {
    const before = await bottom.boundingBox()
    const { x, y, width, height } = await items.boundingBox()
    const top = Math.max(0, y)
    const visibleHeight = Math.min(y + height, page.viewportSize().height) - top
    const cdp = await page.context().newCDPSession(page)
    const swipe = (type, fraction) => cdp.send('Input.dispatchTouchEvent', {
      type, touchPoints: fraction ? [{ x: x + width / 2, y: top + visibleHeight * fraction }] : [],
    })
    await swipe('touchStart', .7)
    for (const fraction of [.6, .5, .4, .3, .2]) await swipe('touchMove', fraction)
    await swipe('touchEnd')
    await cdp.detach()
    await page.waitForFunction(top => [...document.querySelectorAll('[data-guide-item]')].at(-1)
      .getBoundingClientRect().top < top - 10, before.y)
  }
  await bottom.scrollIntoViewIfNeeded()
  assert.ok(await bottom.evaluate(el => {
    const r = el.getBoundingClientRect()
    return el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2))
  }), 'last item must be reachable')
  if (output) await page.screenshot({ path: join(output, device + 'phones.png'), scale: 'css' })
  await press('[data-help-tab=controls]')
  const controls = await checkPage(page, 'controls', device + 'controls')
  const copy = await controls.innerText()
  assert.doesNotMatch(copy, /가방|수첩/)
  assert.match(copy, /탐사일지/)
  if (touch) {
    assert.match(copy, /왼쪽 스틱/)
    assert.match(copy, /두 손가락/)
    await page.setViewportSize({ width: 844, height: 390 })
    await checkPage(page, 'controls', 'touch-landscape')
    await page.setViewportSize({ width: 390, height: 844 })
  } else {
    assert.match(copy, /마우스/)
    const keys = (await controls.locator('kbd').allTextContents()).join('')
    assert.doesNotMatch(keys, /[1-5]/)
    assert.match(await controls.locator('div').filter({ has: page.getByText('M', { exact: true }) }).innerText(), /탐사일지/)
    for (const key of 'WASD') assert.ok(keys.includes(key))
    await page.focus('[data-help-tab=controls]')
    await page.keyboard.press('ArrowLeft')
    await page.waitForSelector('[data-help-page=items]:visible')
    assert.equal(await page.locator('[data-help-tab=items]').getAttribute('aria-selected'), 'true')
  }
  await press('[data-help-tab=basics]')
  await page.waitForSelector('[data-help-page=basics]:visible')
}

async function menu(page, touch = false) {
  if (touch) {
    const cdp = await page.context().newCDPSession(page)
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchStart', touchPoints: [{ x: 100, y: 320, id: 1 }, { x: 270, y: 320, id: 2 }],
    })
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    await cdp.detach()
  } else await page.keyboard.press('Escape')
  await page.waitForSelector('#resume:visible')
}

async function leave(page) {
  await menu(page)
  await page.click('#quit')
  await page.waitForSelector('#home:visible')
}

try {
  if (output) await mkdir(output, { recursive: true })
  await new Promise((resolve, reject) => server.on('error', reject).listen(0, '127.0.0.1', resolve))
  base = 'http://127.0.0.1:' + server.address().port
  const context = await browser.newContext({ viewport: { width: 1366, height: 850 } })
  const first = await open(context)
  const guest = (await state(first)).me.id
  await first.click('#tutorial')
  await inspect(first)
  await first.click('#help-start')
  const started = await ready(first)
  assert.equal(await first.locator('#help-items img').count(), 0)
  await first.reload()
  assert.equal(await ready(first), started)
  await leave(first)
  await first.click('#tutorial')
  await first.waitForSelector('#tutorial-help:visible')
  await first.check('#help-skip')
  await first.click('#help-start')
  assert.notEqual(await ready(first), started)
  await leave(first)
  await first.close()

  const next = await open(context)
  assert.equal((await state(next)).me.id, guest)
  await next.click('#tutorial')
  await ready(next)
  // Retain the first user's preferences while giving the touch guest a new identity.
  const { origins } = await context.storageState()
  await menu(next)
  await next.click('#tutorial-help-open')
  assert.equal(await next.isChecked('#help-skip'), true)
  await next.uncheck('#help-skip')
  await next.click('#help-start')
  await ready(next)
  await leave(next)
  await next.click('#tutorial')
  await next.click('#help-start')
  await ready(next)
  await leave(next)
  await next.click('#create')
  await next.click('#start')
  await ready(next, false)
  await menu(next)
  assert.equal(await next.locator('#tutorial-help-open').count(), 0)
  await next.click('#quit')
  await next.waitForSelector('#home:visible')
  await context.close()

  const mobile = await browser.newContext({
    viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, storageState: { cookies: [], origins },
  })
  const phone = await open(mobile)
  assert.notEqual((await state(phone)).me.id, guest)
  await phone.tap('#tutorial')
  await inspect(phone, true)
  await phone.tap('#help-start')
  await ready(phone)
  await menu(phone, true)
  await phone.tap('#tutorial-help-open')
  await phone.tap('#help-skip')
  assert.equal(await phone.isChecked('#help-skip'), true)
  await phone.tap('#help-start')
  await ready(phone)
  assert.deepEqual(errors, [])
  console.log('Tutorial guide tabs, items, controls, guest preferences, re-entry and regular game isolation passed.')
} finally {
  await browser.close()
  server.close()
}
