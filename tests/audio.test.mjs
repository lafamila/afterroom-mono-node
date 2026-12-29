import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { Foley } from '../public/audio.mjs'

test('game controls are safe before a gesture or without Web Audio', () => {
  const sound = new Foley()
  sound.setMuted(true)
  sound.unlock()
  sound.play('unlock')
  sound.play('door')
  sound.play('spray', 'spray')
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
        const bands = [0, 0, 0, 0]
        for (let i = 0; i < data.length; i++) {
          const value = data[i]
          peak = Math.max(peak, Math.abs(value))
          energy += value * value
          const time = i / buffer.sampleRate
          bands[time < .04 ? 0 : time < .076 ? 1 : time < .23 ? 2 : 3] += value * value
        }
        return { peak, energy, bands }
      })
    }
    const shots = {}
    for (const [event, kind] of [
      ['pickup', 'notebook'], ['drop', 'clock'], ['toggleOn', 'radio'],
      ['toggleOff', 'fridge'], ['write', 'board'], ['chat'], ['invite'], ['win'], ['timeout'],
    ]) shots[event] = await render(s => s.play(event, kind))
    shots.unlock = await render(s => s.play('unlock', 'door', .68))
    shots.door = await render(s => s.play('door', 'door', -.68))
    shots.spray = await render(s => s.play('spray', 'spray'))
    shots.stroke = await render(s => {
      for (const time of [0, .125, .25, .375]) {
        Object.defineProperty(s.ctx, 'currentTime', { value: time, configurable: true })
        s.play('spray', 'spray')
      }
    })
    shots.walk = await render(s => s.step(false))
    shots.run = await render(s => s.step(true))
    const radio = [{ x: 1, z: 0, kind: 'radio', on: true }]
    const room = (s, yaw) => s.ambience({}, radio, { x: 0, z: 0, yaw })
    const right = await render(s => room(s, 0))
    const left = await render(s => room(s, Math.PI))
    const held = await render(s => s.ambience({}, [], { held: radio[0], x: 0, z: 0, yaw: 0 }))
    const empty = await render(s => s.ambience({}, [], { x: 0, z: 0, yaw: 0 }))
    const hum = past => render(s => {
      // Isolate the stable fixture hum from the randomized ventilation noise.
      s.noise.getChannelData(0).fill(0)
      s.ambience({ past }, [], { x: 0, z: 0, yaw: 0 })
    })
    const presentHum = await hum(false), pastHum = await hum(true)
    const quiet = await render(s => {
      room(s, 0)
      s.ambience(null)
      if (s.beds) throw new Error('Mixer retained ambient sources in lobby')
      s.setMuted(true)
      s.step(false)
      s.play('unlock')
      s.play('door')
      s.play('spray', 'spray')
    })
    return { shots, left, right, held, empty, quiet, presentHum, pastHum }
  }, 'data:text/javascript;base64,' + source)
  for (const [name, channels] of Object.entries(result.shots)) {
    for (const { peak, energy } of channels) {
      assert.ok(peak > .005 && peak < 1 && energy > .01, name)
    }
  }
  const [first, gap, bolt, tail] = result.shots.unlock[1].bands
  assert.ok(first > .01 && bolt > .01 && Math.min(first, bolt) > gap * 5)
  assert.equal(tail, 0, 'unlock stops after the two impacts')
  assert.ok(result.shots.door[0].bands[0] > .01 && result.shots.door[0].bands[3] > .01,
    'traversal has both a latch and an opening sound')
  assert.ok(result.shots.unlock[1].energy > result.shots.unlock[0].energy * 3)
  assert.ok(result.shots.door[0].energy > result.shots.door[1].energy * 3)
  const spray = result.shots.spray[0].bands
  assert.ok(spray.slice(0, 3).every(value => value > .01) && spray[3] === 0,
    'a single spray hisses through one stroke and quickly fades')
  assert.ok(result.shots.stroke[0].bands[3] > .01, 'continued drawing sustains the hiss')
  assert.deepEqual(result.pastHum, result.presentHum, 'ambient sound does not reveal the era')
  assert.ok(result.shots.run[0].energy > result.shots.walk[0].energy)
  assert.ok(result.right[1].energy > result.right[0].energy * 1.3)
  assert.ok(result.left[0].energy > result.left[1].energy * 1.3)
  assert.ok(result.held[1].energy > result.empty[1].energy * 1.3)
  assert.equal(result.quiet[0].peak, 0)
  assert.equal(result.quiet[1].peak, 0)
})
