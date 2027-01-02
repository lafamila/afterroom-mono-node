import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { gameServer } from '../server/http.mjs'
import { act, approachSpray, state } from './browser-walk.mjs'

const { chromium } = await import(process.env.PLAYWRIGHT_CORE_PATH || 'playwright-core')
const output = process.env.SHOT_DIR
if (output) await mkdir(output, { recursive: true })
const server = gameServer({})
const browser = await chromium.launch({
  args: ['--enable-unsafe-swiftshader', '--autoplay-policy=user-gesture-required'],
})
const errors = []
try {
  await new Promise((ok, fail) => server.on('error', fail).listen(0, '127.0.0.1', ok))
  const base = 'http://127.0.0.1:' + server.address().port
  const page = await browser.newPage({
    isMobile: true, hasTouch: true, deviceScaleFactor: 3, viewport: { width: 390, height: 844 },
  })
  page.setDefaultTimeout(25000)
  page.on('pageerror', e => errors.push(e.message))
  await page.addInitScript(() => {
    window.probe = { restored: 0, previews: 0, nullShaders: 0, contexts: 0, programs: 0 }
    const probe = window.probe
    // Sample the master output, not a synthetic replacement for the audio graph.
    const connect = AudioNode.prototype.connect
    AudioNode.prototype.connect = function (to, ...rest) {
      if (to === this.context.destination) {
        probe.contexts++
        probe.ctx = this.context
        probe.meter = this.context.createAnalyser()
        connect.call(this, probe.meter)
        const data = new Float32Array(probe.meter.fftSize)
        probe.peak = () => {
          probe.meter.getFloatTimeDomainData(data)
          return Math.max(...data.map(Math.abs))
        }
      }
      return connect.call(this, to, ...rest)
    }
    document.addEventListener('webglcontextlost', event => {
      probe.lastLoss = event // Inspect after the canvas listener, not during capture.
      probe.programs = 0 // A lost context invalidates every GL object.
    }, true)
    document.addEventListener('webglcontextrestored', () => probe.restored++, true)
    const webgl = WebGL2RenderingContext.prototype
    for (const [method, delta] of [['createProgram', 1], ['deleteProgram', -1]]) {
      const original = webgl[method]
      webgl[method] = function (...args) {
        probe.programs += delta
        return original.apply(this, args)
      }
    }
    const shader = webgl.createShader
    webgl.createShader = function (type) {
      const remaining = Number(sessionStorage.getItem('failShaders'))
      if (remaining > 0) {
        sessionStorage.setItem('failShaders', String(remaining - 1))
        probe.nullShaders++
        return null
      }
      return shader.call(this, type)
    }
    const viewport = webgl.viewport
    webgl.viewport = function (x, y, w, h) {
      if (w < this.drawingBufferWidth) probe.previews++
      return viewport.call(this, x, y, w, h)
    }
    // Check pixels in the real back buffer while the frame is still valid.
    const draw = webgl.drawElements
    webgl.drawElements = function (...args) {
      draw.apply(this, args)
      if (!probe.sample || this.isContextLost()) return
      // Sample from ceiling to floor. A uniform clear color (31, 28, 18)
      // or a dark frame with just a small overlay must not count as a room.
      const h = this.drawingBufferHeight
      const column = new Uint8Array(h * 4)
      this.readPixels(this.drawingBufferWidth >> 1, 0, 1, h, this.RGBA, this.UNSIGNED_BYTE, column)
      let low = 255, high = 0, lit = 0
      for (let i = 0; i < column.length; i += 4) {
        const light = (column[i] + column[i + 1] + column[i + 2]) / 3
        low = Math.min(low, light)
        high = Math.max(high, light)
        if (light > 35) lit++
      }
      if (high - low > 25 && lit > h / 3) probe.sample = false
    }
  })

  async function visibleRoom(label) {
    await page.waitForFunction(() => document.getElementById('view').width !== 300 &&
      document.getElementById('graphics-status').hidden)
    await page.evaluate(() => { window.probe.sample = true })
    await page.waitForFunction(() => !window.probe.sample)
    const result = await page.evaluate(() => {
      const gl = document.getElementById('view').getContext('webgl2')
      return { width: gl.drawingBufferWidth, height: gl.drawingBufferHeight, error: gl.getError(),
        antialias: gl.getContextAttributes().antialias, previews: window.probe.previews }
    })
    assert.equal(result.error, 0)
    assert.equal(result.antialias, false)
    assert.ok(result.width * result.height <= 762000)
    assert.equal(result.previews, 0)
    if (output) await page.screenshot({ path: join(output, label + '.png'), scale: 'css' })
    console.log(label, result)
  }

  await page.goto(base)
  await page.waitForSelector('#connection.online')
  assert.equal(await page.evaluate(() => window.probe.contexts), 0)
  await page.tap('#tutorial')
  await page.check('#help-skip')
  await page.tap('#help-start')
  await visibleRoom('start')
  await page.waitForFunction(() => window.probe.ctx?.state === 'running' && window.probe.peak() > .0001)
  const peak = await page.evaluate(() => window.probe.peak())
  console.log('trusted touch produced nonzero master audio', peak)
  await page.keyboard.press('Escape')
  await page.tap('#mute')
  await page.waitForFunction(() => window.probe.peak() === 0)
  await page.tap('#mute')
  await page.tap('#resume')
  await page.waitForFunction(() => window.probe.peak() > .0001)
  await page.evaluate(() => window.dispatchEvent(new Event('pagehide')))
  await page.waitForFunction(() => window.probe.ctx.state === 'suspended')
  await page.evaluate(() => window.dispatchEvent(new Event('pageshow')))
  await page.tap('#touchEmote')
  await page.tap('[data-emote=point]')
  await page.waitForSelector('#my-emote')
  await page.waitForFunction(() => window.probe.peak() > .0001)
  assert.equal(await page.evaluate(() => window.probe.contexts), 1)
  assert.ok(await page.isHidden('#emote-preview'))
  await visibleRoom('point')
  await approachSpray(page)
  await page.tap('[data-key=KeyF]')
  await page.waitForSelector('canvas.painting')
  const before = await state(page)
  assert.equal(before.game.me.held.kind, 'spray')
  const lose = () => page.evaluate(() => {
    const gl = document.getElementById('view').getContext('webgl2')
    window.lose = gl.getExtension('WEBGL_lose_context')
    window.lose.loseContext()
  })
  await page.tap('#touchJournal')
  await page.tap('#jn-new')
  await page.tap('#jn-picker [data-shape=top]')
  await page.waitForSelector('.jn-room')
  await lose()
  await page.waitForSelector('#graphics-status')
  assert.ok(await page.isHidden('#journal'))
  assert.ok(await page.evaluate(() => window.probe.lastLoss.defaultPrevented))
  await page.evaluate(() => window.lose.restoreContext())
  await page.waitForFunction(() => window.probe.restored === 1)
  await visibleRoom('restored')
  const after = await state(page)
  assert.equal(after.lobby.code, before.lobby.code)
  assert.equal(after.game.started, before.game.started)
  assert.equal(after.game.me.x, before.game.me.x)
  assert.equal(after.game.me.z, before.game.me.z)
  assert.deepEqual(after.game.me.held, before.game.me.held)
  await page.tap('#touchJournal')
  await page.waitForSelector('.jn-room[data-shape=top]')
  assert.equal(await page.locator('.jn-room').count(), 1)
  await page.tap('#close')
  // A driver that never restores the old surface should not require a reload.
  await page.evaluate(() => { window.oldView = document.getElementById('view') })
  await page.tap('#touchEmote')
  await page.waitForSelector('#emote-picker')
  await lose()
  await page.waitForSelector('#graphics-status')
  assert.equal(await page.isVisible('#emote-picker'), false)
  await page.waitForFunction(() => window.oldView !== document.getElementById('view'))
  await visibleRoom('new-canvas')
  // The replacement canvas needs fresh touch handlers and the same held object.
  assert.deepEqual((await state(page)).game.me.held, before.game.me.held)
  await page.touchscreen.tap(295, 652)
  await page.waitForSelector('canvas:not(.painting)')
  const cdp = await page.context().newCDPSession(page)
  const turn = page.waitForResponse(r => r.url() === base + '/api/action' &&
    r.request().postDataJSON().type === 'move' && r.ok())
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 175, y: 360 }] })
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 245, y: 360 }] })
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  assert.ok(Math.abs((await (await turn).json()).game.me.yaw - before.game.me.yaw - .42) < .02)
  await cdp.detach()
  await page.tap('#touchEmote')
  await page.tap('[data-emote=cheer]')
  await page.waitForSelector('#my-emote')

  await page.evaluate(() => sessionStorage.setItem('failShaders', '1'))
  await page.reload()
  await visibleRoom('shader-retry')
  assert.equal(await page.evaluate(() => window.probe.nullShaders), 1)
  assert.equal((await state(page)).lobby.code, before.lobby.code)
  await page.evaluate(() => sessionStorage.setItem('failShaders', '2'))
  await page.reload()
  await page.waitForSelector('#graphics-retry')
  if (output) await page.screenshot({ path: join(output, 'retry.png'), scale: 'css' })
  assert.equal(await page.evaluate(() => window.probe.nullShaders), 2)
  assert.doesNotMatch(await page.innerText('body'), /WebGLShader|shaderSource|TypeError/)
  await page.tap('#graphics-retry')
  await visibleRoom('manual-retry')
  assert.equal((await state(page)).game.started, before.game.started)
  await act(page, 'leave')
  await page.waitForSelector('#home:visible')
  // Leave while models are still in flight, then start over on the same WebGL context.
  async function interruptLoading(action) {
    // Hold exactly one fetch until the renderer cancels its own signal. Browser
    // request interception can race with a retry of the same URL after abort.
    await page.evaluate(() => {
      const fetch = window.fetch
      window.probe.stalled = null
      window.fetch = (url, options) => {
        if (url !== '/models/player.json') return fetch(url, options)
        window.fetch = fetch
        const signal = window.probe.stalled = options.signal
        return new Promise((resolve, reject) => {
          signal.addEventListener('abort', () => reject(signal.reason), { once: true })
        })
      }
    })
    await page.tap('#tutorial')
    await page.waitForFunction(() => !!window.probe.stalled)
    assert.equal(await page.evaluate(() => window.probe.programs), 1)
    await action()
    assert.ok(await page.evaluate(() => window.probe.stalled.aborted))
  }
  await interruptLoading(async () => {
    await act(page, 'leave')
    await page.waitForSelector('#home:visible')
  })
  assert.equal(await page.evaluate(() => window.probe.programs), 0)
  await interruptLoading(async () => {
    await lose()
    await page.waitForSelector('#graphics-status')
    await page.evaluate(() => window.lose.restoreContext())
    await page.waitForFunction(() => window.probe.restored === 1)
  })
  await visibleRoom('reentered')
  assert.equal(await page.evaluate(() => window.probe.programs), 1)
  await act(page, 'leave')
  await page.waitForSelector('#home:visible')
  assert.equal(await page.evaluate(() => window.probe.programs), 0)
  // A stalled asset response cannot leave a black canvas indefinitely.
  await page.clock.install()
  await interruptLoading(async () => {
    await page.evaluate(() => { window.oldView = document.getElementById('view') })
    await page.clock.fastForward(31000)
    await page.waitForFunction(() => window.oldView !== document.getElementById('view'))
  })
  await visibleRoom('stalled-asset')
  assert.equal(await page.evaluate(() => window.probe.programs), 1)
  await act(page, 'leave')
  await page.waitForSelector('#home:visible')
  assert.deepEqual(errors, [])
  console.log('PASS mobile audio, emote, context restoration, canvas replacement, null shader and retry')
} finally {
  await browser.close()
  server.close()
}
