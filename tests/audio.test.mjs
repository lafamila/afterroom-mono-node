import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { Foley } from '../public/audio.mjs'

test('game controls are safe before a gesture or without Web Audio', () => {
  const sound = new Foley()
  sound.setMuted(true)
  sound.unlock()
  sound.play('door')
  sound.step(true)
  sound.ambience(null)
  sound.setMuted(false)
  sound.dispose()
  assert.equal(sound.muted, false)
})

test('blocked audio does not suspend gameplay or retry on every frame', t => {
  let requests = 0
  class Blocked {
    constructor() {
      requests++
      throw new Error('Audio device unavailable')
    }
  }
  const original = globalThis.AudioContext
  t.after(() => {
    if (original) globalThis.AudioContext = original
    else delete globalThis.AudioContext
  })
  globalThis.AudioContext = Blocked
  const sound = new Foley()
  sound.unlock()
  sound.ambience({}, [], { x: 0, z: 0, yaw: 0 })
  sound.play('win')
  assert.equal(requests, 1)
})

// Uses an existing local Playwright installation. No browser dependency in production.
const driver = process.env.PLAYWRIGHT_CORE_PATH
if (driver) test('Chromium renders distinct impacts, spatial audio and silence', async t => {
  const { chromium } = await import(driver)
  const browser = await chromium.launch({ headless: true })
  t.after(() => browser.close())
  const page = await browser.newPage()
  const source = await readFile(new URL('../public/audio.mjs', import.meta.url), 'base64')
  const result = await page.evaluate(async url => {
    const { Foley } = await import(url)
    const render = async run => {
      const sound = new Foley()
      // Offline contexts start suspended until startRendering. Allow scheduling
      // the same voices that would be scheduled after the player's gesture.
      const ctx = new OfflineAudioContext(2, 44100, 44100)
      Object.defineProperty(ctx, 'state', { value: 'running' })
      sound.init(ctx)
      run(sound)
      const buffer = await ctx.startRendering()
      return [0, 1].map(channel => {
        const data = buffer.getChannelData(channel)
        let peak = 0, energy = 0
        for (const value of data) {
          peak = Math.max(peak, Math.abs(value))
          energy += value * value
        }
        return { peak, energy }
      })
    }
    const shots = {}
    for (const [event, kind] of [
      ['door'], ['pickup', 'notebook'], ['drop', 'clock'], ['toggleOn', 'radio'],
      ['toggleOff', 'fridge'], ['write', 'board'], ['chat'], ['invite'], ['win'], ['timeout'],
    ]) shots[event] = await render(s => s.play(event, kind))
    shots.walk = await render(s => s.step(false))
    shots.run = await render(s => s.step(true))
    const radio = [{ x: 1, z: 0, kind: 'radio', on: true }]
    const room = (s, yaw) => s.ambience({}, radio, { x: 0, z: 0, yaw })
    const right = await render(s => room(s, 0))
    const left = await render(s => room(s, Math.PI))
    const held = await render(s => s.ambience({}, [], { held: radio[0], x: 0, z: 0, yaw: 0 }))
    const empty = await render(s => s.ambience({}, [], { x: 0, z: 0, yaw: 0 }))
    const quiet = await render(s => {
      room(s, 0)
      s.ambience(null)
      if (s.beds) throw new Error('Mixer retained ambient sources in lobby')
      s.setMuted(true)
      s.step(false)
      s.play('door')
    })
    return { shots, left, right, held, empty, quiet }
  }, 'data:text/javascript;base64,' + source)
  for (const [name, channels] of Object.entries(result.shots)) {
    for (const { peak, energy } of channels) {
      assert.ok(peak > .005 && peak < 1 && energy > .01, name)
    }
  }
  assert.ok(result.shots.run[0].energy > result.shots.walk[0].energy)
  assert.ok(result.right[1].energy > result.right[0].energy * 1.3)
  assert.ok(result.left[0].energy > result.left[1].energy * 1.3)
  assert.ok(result.held[1].energy > result.empty[1].energy * 1.3)
  assert.equal(result.quiet[0].peak, 0)
})
