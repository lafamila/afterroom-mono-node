import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { Foley } from '../public/audio.mjs'

const actions = ['answer', 'drawerOpen', 'drawerClose', 'coins', 'push', 'purchase', 'vote', 'drawTick', 'drawWin']

test('game controls are safe before a gesture or without Web Audio', () => {
  const sound = new Foley()
  sound.setMuted(true)
  sound.unlock()
  sound.play('unlock')
  sound.play('lock')
  sound.play('locked')
  sound.play('door')
  sound.play('spray', 'spray')
  sound.play('empty', 'spray')
  for (const event of actions) sound.play(event)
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

test('a ringing snapshot cannot restart an answered phone before the server acknowledges pickup', () => {
  const sound = new Foley()
  const param = { setTargetAtTime() {} }
  const calls = []
  sound.ctx = { state: 'running', currentTime: 0 }
  sound.master = { gain: param }
  sound.voice = wave => {
    if (wave === 'bell') calls.push('ring')
    return { level: param, pan: param, source: { stop() { if (wave === 'bell') calls.push('stop') } } }
  }
  const mix = ringing => sound.ambience({ id: 2 }, [{ id: 'phone', kind: 'phone', ringing }], { x: 0, z: 0 })
  mix(true)
  sound.play('answer')
  sound.ctx.currentTime = .25
  mix(true)
  assert.deepEqual(calls, ['ring', 'stop'])
  mix(false)
  mix(true)
  sound.setMuted(true)
  assert.deepEqual(calls, ['ring', 'stop', 'ring', 'stop'])
})

test('only server-projected clock alarms play, including carried clocks and sources behind doors', () => {
  const sound = new Foley()
  const param = { setTargetAtTime() {} }
  const calls = []
  sound.ctx = { state: 'running', currentTime: 0 }
  sound.master = { gain: param }
  sound.voice = wave => {
    calls.push(wave)
    return { level: param, pan: param, source: { stop() { calls.push('stop ' + wave) } } }
  }
  const held = { kind: 'clock', on: true, x: 0, z: 0 }
  const mix = alarms => sound.ambience({id: 1, alarms}, [held], {x: 0, z: 0, held})
  mix([])
  assert.ok(!calls.includes('alarm') && !calls.includes('doorAlarm'))
  calls.length = 0
  const clock = {x: 12, z: 0, throughDoor: false}
  const door = {x: 1, z: 0, throughDoor: true}
  mix([clock, door])
  mix([clock, clock, door, door])
  assert.deepEqual(calls, ['alarm', 'doorAlarm'])
  mix([{...door, x: 2.5}])
  assert.deepEqual(calls.slice(2), ['stop alarm', 'stop doorAlarm'])
  mix([door])
  sound.setMuted(true)
  assert.deepEqual(calls.slice(4).filter(call => /alarm/i.test(call)), ['doorAlarm', 'stop doorAlarm'])
  assert.equal(sound.beds, null)
})

// Uses an existing local Playwright installation. No browser dependency in production.
const driver = process.env.PLAYWRIGHT_CORE_PATH
if (driver) test('Chromium renders distinct impacts, spatial audio and silence', async t => {
  const { chromium } = await import(driver)
  const browser = await chromium.launch({ headless: true })
  t.after(() => browser.close())
  const page = await browser.newPage()
  const source = await readFile(new URL('../public/audio.mjs', import.meta.url), 'base64')
  const result = await page.evaluate(async ({ url, actions }) => {
    const { Foley } = await import(url)
    const advance = (ctx, time) => Object.defineProperty(ctx, 'currentTime', { value: time, configurable: true })
    const render = async (run, seconds = 1) => {
      const sound = new Foley()
      // Offline contexts start suspended until startRendering. Allow scheduling
      // the same voices that would be scheduled after the player's gesture.
      const ctx = new OfflineAudioContext(2, 44100 * seconds, 44100)
      Object.defineProperty(ctx, 'state', { value: 'running' })
      // Reset noise, sample offsets and pitch variation for every scenario so
      // stereo, movement and timeline comparisons use the same source sound.
      let seed = 0x41667472
      const random = Math.random
      Math.random = () => {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
        return seed / 2 ** 32
      }
      try {
        sound.init(ctx)
        run(sound)
      } finally {
        Math.random = random
      }
      const buffer = await ctx.startRendering()
      return [0, 1].map(channel => {
        const data = buffer.getChannelData(channel)
        let peak = 0, energy = 0, changes = 0
        const bands = [0, 0, 0, 0]
        const tenths = Array(seconds * 10).fill(0)
        for (let i = 0; i < data.length; i++) {
          const value = data[i]
          peak = Math.max(peak, Math.abs(value))
          energy += value * value
          if (i) changes += (value - data[i-1]) ** 2
          const time = i / buffer.sampleRate
          bands[time < .04 ? 0 : time < .076 ? 1 : time < .23 ? 2 : 3] += value * value
          tenths[Math.floor(time * 10)] += value * value
        }
        return { peak, energy, bands, tenths, brightness: changes / (energy || 1) }
      })
    }
    const shots = {}
    for (const [event, kind] of [
      ['pickup', 'notebook'], ['drop', 'clock'], ['toggleOn', 'radio'],
      ['toggleOff', 'fridge'], ['write', 'board'], ['chat'], ['invite'], ['win'], ['timeout'],
    ]) shots[event] = await render(s => s.play(event, kind))
    for (const event of actions) shots[event] = await render(s => s.play(event))
    shots.draw = await render(s => {
      for (const time of [0, .27, .47, .62, .72, .79, .84, .88]) {
        advance(s.ctx, time)
        s.play('drawTick')
      }
    })
    shots.unlock = await render(s => s.play('unlock', 'door', .68))
    shots.lock = await render(s => s.play('lock'))
    shots.farLock = await render(s => s.play('lock', 'door', .6, .45))
    shots.locked = await render(s => s.play('locked'))
    shots.door = await render(s => s.play('door', 'door', -.68))
    shots.spray = await render(s => s.play('spray', 'spray'))
    shots.emptyCan = await render(s => s.play('empty', 'spray'))
    shots.emptyWithoutNoise = await render(s => {
      s.noise.getChannelData(0).fill(0)
      s.play('empty', 'spray')
    })
    shots.stroke = await render(s => {
      for (const time of [0, .125, .25, .375]) {
        advance(s.ctx, time)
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
    const alarm = (x, throughDoor, action) => render(s => {
      const camera = { x: 0, z: 0, yaw: 0 }
      const mix = (id, alarms) => s.ambience({id, alarms}, [], camera)
      mix(1, [{ x, z: 0, throughDoor }])
      advance(s.ctx, .027)
      if (action === 'leave') s.ambience(null)
      if (action === 'change') mix(2, [])
      if (action === 'mute') s.setMuted(true)
      if (action === 'off') mix(1, [])
      if (action === 'away') mix(1, [{x: 3, z: 0, throughDoor: true}])
    }, action === 'loop' ? 2 : 1)
    const alarms = {
      room: await alarm(1, false), far: await alarm(15, false), repeat: await alarm(1, false, 'loop'),
      door: await alarm(1, true), left: await alarm(-1, true), back: await alarm(1.9, true),
      edge: await alarm(2.5, true), away: await alarm(1, true, 'away'),
      off: await alarm(1, false, 'off'), change: await alarm(1, false, 'change'),
      mute: await alarm(1, false, 'mute'), leave: await alarm(1, false, 'leave'),
      hidden: await render(s => {
        const clock = {kind: 'clock', on: true, x: 0, z: 0}
        s.ambience({}, [clock], {x: 0, z: 0, held: clock})
      }),
    }
    const bells = {}
    for (const action of ['ring', 'off', 'leave', 'change', 'mute', 'answer', 'again']) {
      bells[action] = await render(s => {
        const camera = { x: 0, z: 0, yaw: 0 }
        const phone = { id: 'p1', x: 1, z: 0, kind: 'phone', ringing: true }
        const mix = () => s.ambience({ id: 1 }, [phone], camera)
        mix()
        if (action === 'ring') return
        // Pickup can happen between spatial mix updates (50 ms).
        advance(s.ctx, .027)
        if (action === 'leave') s.ambience(null)
        if (action === 'change') s.ambience({ id: 2 }, [], camera)
        if (action === 'off') { phone.ringing = false; mix() }
        if (action === 'mute') s.setMuted(true)
        if (action === 'answer' || action === 'again') {
          s.play('answer')
          advance(s.ctx, .11)
          mix() // Late server snapshot must not restart the bell.
        }
        if (s.bell) throw new Error('Bell still active after ' + action)
        if (action === 'again') {
          phone.ringing = false
          mix()
          advance(s.ctx, .31)
          phone.ringing = true
          mix()
        }
      }, action === 'ring' ? 4 : 1)
    }
    const quiet = await render(s => {
      room(s, 0)
      s.ambience(null)
      if (s.beds) throw new Error('Mixer retained ambient sources in lobby')
      s.setMuted(true)
      s.step(false)
      s.play('unlock')
      s.play('lock')
      s.play('locked')
      s.play('door')
      s.play('spray', 'spray')
      s.play('empty', 'spray')
      for (const event of actions) s.play(event)
    })
    return { shots, left, right, held, empty, quiet, presentHum, pastHum, bells, alarms }
  }, { url: 'data:text/javascript;base64,' + source, actions })
  for (const [name, channels] of Object.entries(result.shots)) {
    for (const { peak, energy } of channels) {
      assert.ok(peak > .005 && peak < 1 && energy > .01, name)
    }
  }
  // Biquad filters can leave tiny residuals beyond 230 ms. Require that
  // interval to contain less than -120 dB of the shot's total energy.
  const faded = ({ bands, energy }) => bands[3] < energy * 1e-12
  const [first, gap, bolt] = result.shots.unlock[1].bands
  assert.ok(first > .01 && bolt > .01 && Math.min(first, bolt) > gap * 5)
  assert.ok(faded(result.shots.unlock[1]), 'unlock stops after the two impacts')
  const lock = result.shots.lock[0]
  // The damped 54 ms room reflection follows the initial impact.
  assert.ok(lock.bands[0] > lock.energy * .8 && lock.bands[2] < lock.energy * .1 && faded(lock),
    'relocking produces a single immediate metallic snap without the later unlock strike')
  const [farLeft, farRight] = result.shots.farLock
  assert.ok(farRight.energy > farLeft.energy * 3 && farRight.energy < lock.energy * .6,
    'relocking follows the door position and distance attenuation')
  assert.ok(result.shots.door[0].bands[0] > .01 && result.shots.door[0].bands[3] > .01,
    'traversal has both a latch and an opening sound')
  assert.ok(result.shots.unlock[1].energy > result.shots.unlock[0].energy * 3)
  assert.ok(result.shots.door[0].energy > result.shots.door[1].energy * 3)
  const locked = result.shots.locked[0]
  const [press, impact, rattle, spring, release] = locked.tenths
  assert.ok(press > .01 && impact > press * 3 && rattle > .01 && spring > .01 && release > .001,
    'locked handle hits the bolt, rattles and springs back')
  assert.ok(locked.brightness < result.shots.unlock[1].brightness / 2,
    'blocked lever has a duller impact than a successful unlock')
  assert.ok(locked.tenths.slice(5).every(power => power < locked.energy * 1e-12),
    'locked handle falls silent after its short return')
  const spray = result.shots.spray[0]
  assert.ok(spray.bands.slice(0, 3).every(value => value > .01), 'single spray lasts one stroke')
  assert.ok(faded(spray), 'single spray fades by 230 ms')
  const emptyCan = result.shots.emptyCan[0]
  assert.ok(emptyCan.bands[0] > emptyCan.energy * .95 && emptyCan.tenths[1] < emptyCan.energy * 1e-10,
    'an empty nozzle clicks immediately and falls silent within 100 ms')
  assert.deepEqual(result.shots.emptyCan, result.shots.emptyWithoutNoise, 'empty nozzle has no spray hiss')
  assert.ok(result.shots.stroke[0].bands[3] > .01, 'continued drawing sustains the hiss')
  assert.deepEqual(result.pastHum, result.presentHum, 'ambient sound does not reveal the era')
  const alarms = result.alarms
  const far = alarms.far[1], door = alarms.door[1]
  assert.ok(alarms.room[1].peak < 1 && far.energy > alarms.room[1].energy * .4)
  assert.ok(far.energy > door.energy * 8 && door.energy > result.empty[1].energy * 2,
    'alarm remains strong across a room and faint but audible beside a connected door')
  // First differences emphasize high frequencies, independent of signal level.
  assert.ok(door.brightness < far.brightness / 2, 'door filters the sharp upper partials')
  assert.ok(door.energy > alarms.door[0].energy * 2 && alarms.left[0].energy > alarms.left[1].energy * 2)
  assert.ok(door.energy > alarms.back[1].energy && alarms.back[1].energy > alarms.edge[1].energy)
  assert.deepEqual(alarms.edge, result.empty, 'no doorway sound at 2.5 metres')
  assert.deepEqual(alarms.hidden, result.empty, 'raw clock flags cannot produce sound')
  const cycle = alarms.repeat[1].tenths
  assert.ok(cycle[4] > cycle[9] * 8 && cycle[14] > cycle[9] * 8, 'alarm repeats after a short pause')
  for (const event of ['away', 'off', 'change', 'mute', 'leave']) {
    assert.ok(alarms[event][1].tenths[4] < result.empty[1].tenths[4] * 1.3, 'alarm stopped on ' + event)
  }
  assert.ok(faded(result.shots.drawTick[0]) && result.shots.drawWin[0].bands[3] > .01)
  assert.ok(result.shots.draw[0].tenths[8] > .01 && result.shots.push[0].tenths[2] > .01)
  const ring = result.bells.ring[1].tenths
  assert.ok(ring[1] > ring[4] * 4 && ring[7] > ring[4] * 4, 'two rings with a short gap')
  assert.ok(ring[31] > ring[20] * 4, 'bell repeats after a pause')
  assert.ok(ring[1] > result.bells.ring[0].tenths[1] * 3, 'bell pans toward the phone')
  for (const action of ['off', 'leave', 'change', 'mute', 'answer']) {
    assert.ok(result.bells[action][1].tenths[7] < ring[7] / 4, 'second ring cancelled by ' + action)
  }
  assert.ok(result.bells.again[1].tenths[5] > ring[4] * 4, 'new call can ring after pickup')
  assert.ok(result.shots.run[0].energy > result.shots.walk[0].energy)
  assert.ok(result.right[1].energy > result.right[0].energy * 1.3)
  assert.ok(result.left[0].energy > result.left[1].energy * 1.3)
  assert.ok(result.held[1].energy > result.empty[1].energy * 1.3)
  assert.equal(result.quiet[0].peak, 0)
  assert.equal(result.quiet[1].peak, 0)
})
