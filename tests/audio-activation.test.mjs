import assert from 'node:assert/strict'
import test from 'node:test'
import { Foley } from '../public/audio.mjs'

const touch = { type: 'touchend', isTrusted: true }
const camera = { x: 0, z: 0, yaw: 0 }

// Emulate policy decisions and OS interruptions without relying on a host audio device.
function setup(t, initial = 'suspended') {
  const contexts = []
  const original = globalThis.AudioContext
  t.after(() => {
    if (original) globalThis.AudioContext = original
    else delete globalThis.AudioContext
  })
  const param = () => ({
    value: 0,
    cancelScheduledValues() {},
    setTargetAtTime(value) {
      this.value = value
    },
    setValueAtTime(value) {
      this.value = value
    },
    linearRampToValueAtTime() {},
    exponentialRampToValueAtTime() {},
  })
  const node = () => ({
    gain: param(),
    threshold: param(),
    knee: param(),
    ratio: param(),
    delayTime: param(),
    frequency: param(),
    pan: param(),
    Q: param(),
    connect(next) {
      return next
    },
    start() {},
    stop(at) {
      this.stopTime = at
    },
  })
  globalThis.AudioContext = class {
    state = initial
    currentTime = 0
    sampleRate = 48
    resumes = 0
    suspends = 0
    constructor() {
      contexts.push(this)
    }
    createGain = node
    createDynamicsCompressor = node
    createDelay = node
    createBiquadFilter = node
    createBufferSource = node
    createStereoPanner = node
    createOscillator = node
    createBuffer() {
      return { getChannelData: () => new Float32Array(144), duration: 3 }
    }
    transition(state) {
      this.state = state
      this.onstatechange?.()
    }
    async resume() {
      this.resumes++
      this.transition('running')
    }
    async suspend() {
      this.suspends++
      this.transition('suspended')
    }
    async close() {
      this.transition('closed')
    }
  }
  return { audio: new Foley(), contexts }
}

test('initial mute, synthetic inputs and touch pointerdown do not create an audio context', async (t) => {
  const { audio, contexts } = setup(t)
  audio.setMuted(false)
  audio.unlock({ type: 'pointerdown', pointerType: 'touch', isTrusted: true })
  audio.unlock({ type: 'click', isTrusted: false })
  audio.setMuted(true)
  audio.unlock(touch)
  assert.equal(contexts.length, 0)
  const ready = audio.setMuted(false)
  assert.equal(contexts.length, 1)
  assert.equal(contexts[0].resumes, 1, 'resume must run in the activation callback')
  assert.equal(await ready, true)
  await audio.unlock(touch)
  assert.equal(contexts.length, 1)
  assert.equal(contexts[0].resumes, 1)
})

test('a pending or denied resume does not consume the next activation or retry on animation frames', async (t) => {
  const { audio, contexts } = setup(t)
  const realResume = globalThis.AudioContext.prototype.resume
  let finishFirst
  t.mock.method(globalThis.AudioContext.prototype, 'resume', function () {
    if (!finishFirst)
      return new Promise((resolve) => {
        finishFirst = resolve
      })
    if (!this.denied) {
      this.denied = true
      return Promise.reject(new Error('Denied'))
    }
    return realResume.call(this)
  })
  const pending = audio.unlock({ type: 'pointerup', pointerType: 'touch', isTrusted: true })
  assert.equal(await audio.unlock(touch), false)
  for (let i = 0; i < 50; i++) {
    audio.ambience({}, [], camera)
    audio.play('door')
  }
  assert.equal(globalThis.AudioContext.prototype.resume.mock.callCount(), 2)
  assert.equal(await audio.unlock(touch), true)
  assert.equal(contexts.length, 1)
  audio.setHidden(true)
  finishFirst()
  assert.equal(await pending, false)
  assert.equal(audio.master.gain.value, 0)
})

test('backgrounding silences ambience and prevents resume until the foreground, including late state changes', async (t) => {
  const { audio, contexts } = setup(t)
  await audio.unlock(touch)
  const [ctx] = contexts
  audio.ambience({ id: 1, alarms: [{ x: 1, z: 0 }] }, [{ kind: 'phone', id: 'p', ringing: true }], camera)
  assert.ok(audio.beds && audio.bell && audio.alarm)
  audio.setHidden(true)
  assert.equal(audio.master.gain.value, 0)
  assert.equal(ctx.state, 'suspended')
  assert.ok(!audio.beds && !audio.bell && !audio.alarm)
  ctx.transition('running')
  assert.equal(ctx.state, 'suspended', 'a delayed resume must not play behind another tab')
  assert.equal(await audio.unlock(touch), false)
  assert.equal(ctx.resumes, 1)
  audio.setHidden(false)
  assert.equal(ctx.state, 'running')
  assert.ok(audio.master.gain.value > 0)
  audio.ambience({ id: 1 }, [], camera)
  assert.ok(audio.beds)
  audio.setMuted(true)
  audio.setHidden(true)
  audio.setHidden(false)
  assert.equal(audio.master.gain.value, 0)
  assert.equal(ctx.resumes, 2)
  assert.equal(await audio.setMuted(false), true)
  assert.equal(ctx.resumes, 3)
})

test('running → interrupted/suspended recovers once and closed contexts are rebuilt on a trusted gesture', async (t) => {
  const { audio, contexts } = setup(t, 'running')
  await audio.unlock(touch)
  const [first] = contexts
  first.transition('interrupted')
  assert.equal(first.resumes, 1)
  first.transition('suspended')
  assert.equal(first.resumes, 2)
  audio.setMuted(true)
  first.transition('interrupted')
  assert.equal(first.resumes, 2)
  const stale = first.onstatechange
  first.transition('closed')
  assert.equal(await audio.setMuted(false), true)
  assert.equal(contexts.length, 2)
  stale()
  assert.equal(audio.ctx, contexts[1])
  audio.dispose()
  assert.equal(contexts[1].state, 'closed')
  assert.equal(audio.ctx, null)
})

test('mute and visibility silence current and scheduled effects even when suspension fails', async (t) => {
  const { audio, contexts } = setup(t, 'running')
  await audio.unlock(touch)
  const [ctx] = contexts
  ctx.suspend = async () => {
    throw new Error('Cannot suspend')
  }
  ctx.currentTime = 3
  audio.play('door')
  const shots = [...audio.shots]
  assert.ok(shots.length > 1 && shots.every((s) => s.stopTime > ctx.currentTime))
  audio.setHidden(true)
  assert.ok(shots.every((s) => s.stopTime === ctx.currentTime))
  assert.equal(audio.master.gain.value, 0)
  audio.play('door')
  audio.step(false)
  audio.ambience({ id: 1 }, [], camera)
  assert.ok(!audio.beds && !audio.shots.size)
  audio.setMuted(true)
  audio.setHidden(false)
  audio.play('door')
  assert.ok(!audio.shots.size)
  assert.equal(await audio.setMuted(false), true)
  audio.play('door')
  assert.ok(audio.shots.size > 1)
  for (const source of audio.shots) source.onended()
  assert.equal(audio.shots.size, 0)
})

test('a rejected automatic restart does not spin or suppress a later gesture', async (t) => {
  const { audio, contexts } = setup(t, 'running')
  await audio.unlock(touch)
  const [ctx] = contexts
  const resume = ctx.resume
  ctx.resume = async function () {
    this.resumes++
    this.transition('interrupted')
    throw new Error('The host still needs the audio device')
  }
  ctx.transition('suspended')
  assert.equal(ctx.resumes, 1)
  ctx.resume = resume
  assert.equal(await audio.unlock({ type: 'click', isTrusted: true }), true)
  assert.equal(ctx.resumes, 2)
  assert.equal(contexts.length, 1)
})

function withSession(t, session) {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'navigator')
  Object.defineProperty(globalThis, 'navigator', { value: { audioSession: session }, configurable: true })
  t.after(() => {
    if (original) Object.defineProperty(globalThis, 'navigator', original)
    else delete globalThis.navigator
  })
}

test('the media session is claimed only while foreground sound is enabled and restores its previous type', async (t) => {
  const session = { type: 'auto' }
  withSession(t, session)
  const { audio } = setup(t)
  audio.setMuted(false)
  await audio.unlock({ type: 'click', isTrusted: false })
  assert.equal(session.type, 'auto')
  const activation = audio.unlock(touch)
  assert.equal(session.type, 'playback')
  assert.equal(await activation, true)
  audio.setHidden(true)
  assert.equal(session.type, 'auto')
  audio.setHidden(false)
  assert.equal(session.type, 'playback')
  audio.setMuted(true)
  assert.equal(session.type, 'auto')
  session.type = 'ambient'
  assert.equal(await audio.setMuted(false), true)
  assert.equal(session.type, 'playback')
  audio.dispose()
  assert.equal(session.type, 'ambient')
})

test('an existing exclusive session or unsupported session API never blocks the normal audio graph', async (t) => {
  const session = { type: 'play-and-record' }
  withSession(t, session)
  const { audio } = setup(t)
  assert.equal(await audio.unlock(touch), true)
  assert.equal(session.type, 'play-and-record')
  session.type = 'auto'
  await audio.unlock(touch)
  assert.equal(session.type, 'playback')
  session.type = 'transient'
  audio.setMuted(true)
  assert.equal(session.type, 'transient')
  Object.defineProperty(session, 'type', {
    get() {
      return 'auto'
    },
    set() {
      throw Error('read-only')
    },
  })
  assert.equal(await audio.setMuted(false), true)
  audio.dispose()
})

test('a failed audio device releases the requested playback type for the next gesture', async (t) => {
  const session = { type: 'ambient' }
  withSession(t, session)
  const { audio } = setup(t)
  const resume = t.mock.method(globalThis.AudioContext.prototype, 'resume', async () => {
    throw Error('blocked')
  })
  assert.equal(await audio.unlock(touch), false)
  assert.equal(session.type, 'ambient')
  resume.mock.restore()
  assert.equal(await audio.unlock(touch), true)
  assert.equal(session.type, 'playback')
  audio.ctx.transition('closed')
  assert.equal(session.type, 'ambient')
})
