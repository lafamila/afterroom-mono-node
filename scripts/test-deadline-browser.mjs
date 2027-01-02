// Jump the clock only inside this isolated HTTP server. The browser still runs at real speed.
import assert from 'node:assert/strict'
import { AsyncLocalStorage } from 'node:async_hooks'
import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { gameServer } from '../server/http.mjs'
import { act, reloadGame } from './browser-walk.mjs'

const { chromium } = await import(process.env.PLAYWRIGHT_CORE_PATH || 'playwright-core')
const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader'] })
const server = gameServer({})
const clock = new AsyncLocalStorage()
const realTime = Date.now
let now
const errors = []
const output = process.env.SHOT_DIR
try {
  if (output) await mkdir(output, { recursive: true })
  await new Promise((resolve, reject) =>
    clock.run(true, () => server.on('error', reject).listen(0, '127.0.0.1', resolve)))
  const page = await browser.newPage({ viewport: { width: 1024, height: 660 }, reducedMotion: 'no-preference' })
  page.on('pageerror', err => errors.push(err.message))
  await page.addInitScript(() => {
    const gl = WebGL2RenderingContext.prototype
    const original = gl.getUniformLocation
    const write = gl.uniform2f
    const alarms = new WeakSet()
    gl.getUniformLocation = function(program, name) {
      const location = original.call(this, program, name)
      if (location && name === 'warning') alarms.add(location)
      return location
    }
    gl.uniform2f = function(location, red, roll) {
      if (alarms.has(location)) window.lastWarning = { red, roll }
      return write.call(this, location, red, roll)
    }
  })
  await page.goto('http://127.0.0.1:' + server.address().port)
  await page.waitForSelector('#connection.online')
  const shot = async name => {
    if (output) await page.screenshot({ path: join(output, name + '.png') })
  }
  await act(page, 'create')
  await act(page, 'settings', { seed: 'deadline', count: 6, minutes: 5 })
  const { game } = await act(page, 'start')
  await reloadGame(page)
  await page.waitForFunction(() => window.lastWarning?.red === 0)
  await shot('early')

  // Keep request limits and the client offset moving between artificial time jumps.
  let mark = realTime()
  Date.now = () => clock.getStore() ? now + (realTime() - mark) / 5 : realTime()
  function remaining(seconds) {
    mark = realTime()
    now = game.deadline - seconds * 1000
  }
  remaining(31)
  await page.waitForFunction(() => window.lastWarning?.red > .22 && window.lastWarning.red < .4)
  assert.equal(await page.evaluate(() => window.lastWarning.roll), 0)
  await shot('warning')
  remaining(4)
  await page.waitForFunction(() => window.lastWarning.red > .9 && Math.abs(window.lastWarning.roll) > .001)
  await page.waitForSelector('#progress.critical')
  await shot('final')
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.waitForFunction(() => window.lastWarning.red > .9 && window.lastWarning.roll === 0)
  await act(page, 'emote', {kind: 'cheer'})
  await page.waitForSelector('#my-emote:visible')
  await page.keyboard.press('m')
  await page.click('#jn-new')
  await page.click('#jn-picker [data-shape=rect]')
  await page.waitForSelector('.jn-room')
  remaining(0)
  await page.locator('#dialog').filter({ hasText: '제한 시간 종료' }).waitFor()
  assert.equal(await page.locator('#journal').count(), 0)
  await page.waitForFunction(() => window.lastWarning.red === 0 && window.lastWarning.roll === 0)
  assert.match(await page.innerText('#progress'), /^00:00/)
  assert.ok(await page.locator('#my-emote').isHidden())
  assert.equal(await page.locator('#progress.critical').count(), 0)
  await act(page, 'leave')
  await act(page, 'tutorial')
  await page.click('#help-start')
  await reloadGame(page)
  await page.waitForFunction(() => window.lastWarning?.red === 0 && !document.querySelector('#progress.critical'))
  await page.keyboard.press('m')
  await page.waitForSelector('#jn-intro:visible')
  assert.equal(await page.locator('.jn-room').count(), 0)
  assert.deepEqual(errors, [])
  console.log('Timed room: progressive light, roll, reduced motion, timeout and tutorial reset passed.')
} finally {
  Date.now = realTime
  await browser.close()
  server.close()
}
