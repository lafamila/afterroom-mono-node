// One Web Audio graph per game tab. All material, including the carpet and
// fluorescent noise, is synthesized locally after the first user gesture.
const clamp = (n, low, high) => Number.isFinite(n) ? Math.min(high, Math.max(low, n)) : 0
const jitter = () => .89 + Math.random() * .22

// A metal clapper alternates between two differently sized gongs. Bake one
// double ring so a slow frame never skips a strike or schedules it after pickup.
function telephoneBell(ctx) {
  const rate = ctx.sampleRate
  const buffer = ctx.createBuffer(1, rate * 3, rate)
  const output = buffer.getChannelData(0)
  for (const [side, hz] of [927, 1184].entries()) {
    const gong = new Float32Array(Math.floor(rate * .31))
    for (let i = 0; i < gong.length; i++) {
      const t = i / rate, phase = 2 * Math.PI * hz * t
      const shell = .54 * Math.sin(phase) + .18 * Math.sin(phase * 1.017)
      const rim = .28 * Math.sin(phase * 2.31) + .14 * Math.sin(phase * 3.73)
      const strike = .31 * (Math.random() * 2 - 1) * Math.exp(-510 * t)
      gong[i] = Math.min(1, t * 2000) * (strike + shell * Math.exp(-20 * t) + rim * Math.exp(-42 * t))
    }
    for (const start of [0, .56]) {
      for (let hit = side; hit < 8; hit += 2) {
        const offset = Math.round((start + hit * .043) * rate)
        const force = hit === 0 ? 1 : .86 * jitter()
        for (let i = 0; i < gong.length; i++) output[offset + i] += gong[i] * force
      }
    }
  }
  return buffer
}

// A wind-up clock rattles in long, rapid bursts. Both sides of a door use
// the same hammer strikes, with a low-pass filter on the far side.
function alarmClock(ctx) {
  const rate = ctx.sampleRate
  const buffer = ctx.createBuffer(1, rate, rate)
  const output = buffer.getChannelData(0)
  for (const [side, hz] of [1510, 1727].entries()) {
    const bell = new Float32Array(Math.floor(rate * .24))
    for (let i = 0; i < bell.length; i++) {
      const t = i / rate, phase = 2 * Math.PI * hz * t
      const ring = .55 * Math.sin(phase) + .17 * Math.sin(phase * 1.026)
      const edge = .27 * Math.sin(phase * 2.42) + .16 * Math.sin(phase * 3.55)
      const spring = .29 * Math.sin(phase * .39) + .4 * (Math.random() * 2 - 1)
      bell[i] = Math.min(1, t * 2600) * (ring * Math.exp(-22 * t)
        + edge * Math.exp(-30 * t) + spring * Math.exp(-109 * t))
    }
    for (let hit = side; hit < 20; hit += 2) {
      const offset = Math.round(hit * .036 * rate)
      const force = hit % 4 ? .8 * jitter() : 1
      for (let i = 0; i < bell.length; i++) output[offset + i] += bell[i] * force
    }
  }
  return buffer
}

// A short intake followed by a longer, darker exhale. Filtering the existing
// noise into one finite buffer keeps the pauses intact across slow frames.
function breathBuffer(ctx, noise) {
  const rate = ctx.sampleRate
  const buffer = ctx.createBuffer(1, rate * 3, rate)
  const input = noise.getChannelData(0), output = buffer.getChannelData(0)
  const low = 1 - Math.exp(-2 * Math.PI * 240 / rate)
  function puff(start, duration, hz, peak, gain) {
    const offset = Math.round(start * rate), count = Math.round(duration * rate)
    const high = 1 - Math.exp(-2 * Math.PI * hz / rate)
    let air = 0, bass = 0
    for (let i = 0; i < count; i++) {
      const t = i / count
      const flow = Math.min(t / peak, (1 - t) / (1 - peak))
      air += (input[offset + i] - air) * high * (1 - .38 * t)
      bass += (air - bass) * low
      output[offset + i] = (air - bass) * gain * flow * flow * (3 - 2 * flow)
    }
  }
  for (const [start, force] of [[0, 1], [1, .76], [2.08, .48]]) {
    puff(start, .24, 1680, .58, .145 * force)
    puff(start + .29, .52 + start * .032, 890, .19, .34 * force)
  }
  return buffer
}

function position(source, camera) {
  const dx = (source.x ?? 0) - camera.x, dz = (source.z ?? 0) - camera.z
  const distance = Math.hypot(dx, dz)
  const right = dx * Math.cos(camera.yaw ?? 0) + dz * Math.sin(camera.yaw ?? 0)
  return {distance, pan: .87 * right / Math.max(1, distance)}
}

export class Foley {
  muted = false
  hidden = !!globalThis.document?.hidden
  shots = new Set()
  foot = 1
  nextStep = 0
  nextMix = 0

  // iOS WebKit may route Web Audio through the muted ringer. Borrow the
  // document's media category only when we own the change, never a call's.
  playback(enabled) {
    try {
      if (!enabled) {
        const prior = this.session
        this.session = null
        if (prior?.target.type === 'playback') prior.target.type = prior.type
      } else if (!this.session) {
        const nav = /** @type {Navigator & {audioSession?: {type: string}}} */ (globalThis.navigator)
        const target = nav?.audioSession
        const type = target?.type
        if (type === 'auto' || type === 'ambient') {
          target.type = 'playback'
          this.session = { target, type }
        }
      }
    } catch {
      // Audio Session is optional; keep ordinary Web Audio on unsupported hosts.
    }
  }

  // Touch activation is granted on release. A previous resume promise may
  // remain pending until that moment, so each real gesture gets its own try.
  async unlock(event) {
    if (this.muted || this.hidden || (event && !event.isTrusted)) return false
    if (event?.type === 'pointerdown' && event.pointerType !== 'mouse') return false
    const Context = globalThis.AudioContext || globalThis.webkitAudioContext
    const needsContext = !this.ctx || this.ctx.state === 'closed'
    if (needsContext && !Context) return false
    this.playback(true)
    if (needsContext) {
      try {
        this.init(new Context())
      } catch {
        this.dispose()
        return false
      }
    }
    const ctx = this.ctx
    if (ctx.state !== 'running') {
      try {
        await ctx.resume()
      } catch {
        if (this.ctx === ctx && ctx.state !== 'running') this.playback(false)
        return false
      }
    }
    return this.ctx === ctx && ctx.state === 'running' && !this.muted && !this.hidden
  }

  async suspend(ctx) {
    // The master is already silent even when the browser refuses suspension.
    try { await ctx.suspend() } catch {}
  }

  init(ctx) {
    this.ctx = ctx
    this.master = ctx.createGain()
    this.master.gain.value = this.muted || this.hidden ? 0 : .78
    const limiter = ctx.createDynamicsCompressor()
    limiter.threshold.value = -14
    limiter.knee.value = 12
    limiter.ratio.value = 8
    limiter.connect(this.master).connect(ctx.destination)
    this.direct = limiter
    this.bus = ctx.createGain()
    this.bus.connect(limiter)
    // A short, damped reflection gives impacts a hollow indoor character.
    const delay = ctx.createDelay()
    delay.delayTime.value = .054
    const wall = ctx.createBiquadFilter()
    wall.frequency.value = 2400
    const wet = ctx.createGain()
    wet.gain.value = .15
    this.bus.connect(delay).connect(wall).connect(wet).connect(limiter)
    this.noise = ctx.createBuffer(1, ctx.sampleRate * 3, ctx.sampleRate)
    const samples = this.noise.getChannelData(0)
    for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1
    this.beds = null
    this.bell = this.bellBuffer = this.answered = null
    this.alarm = this.doorAlarm = this.alarmBuffer = null
    this.breath = this.breathBuffer = null
    this.nextStep = this.nextMix = 0
    let previous = ctx.state
    ctx.onstatechange = () => {
      if (this.ctx !== ctx) return
      const wasRunning = previous === 'running'
      previous = ctx.state
      if (ctx.state === 'closed') this.dispose()
      else if (ctx.state === 'running') {
        if (this.hidden) void this.suspend(ctx)
      } else if (wasRunning && !this.hidden && !this.muted) {
        this.setBreath(0)
        // Recover once from an OS interruption. A denied resume can be
        // retried by the next gesture without a statechange/resume loop.
        void this.unlock()
      }
    }
  }

  setHidden(hidden) {
    if (this.hidden === !!hidden) return
    this.hidden = !!hidden
    this.syncOutput()
    if (!this.ctx) return
    if (this.hidden) void this.suspend(this.ctx)
    else if (!this.muted) void this.unlock()
  }

  setMuted(muted) {
    if (this.muted === !!muted) return
    this.muted = !!muted
    this.syncOutput()
    if (!this.muted) return this.unlock()
  }

  syncOutput() {
    if (!this.ctx || this.ctx.state === 'closed') return
    const now = this.ctx.currentTime
    const gain = this.master.gain
    gain.cancelScheduledValues?.(now)
    if (!this.hidden && !this.muted) {
      gain.setTargetAtTime(.78, now, .008)
      return
    }
    gain.value = 0
    this.playback(false)
    this.setBreath(0)
    // Drop stale cues before pausing the clock. Only the next live room
    // snapshot may restart alarms, the exit phone and environmental beds.
    for (const name of ['bell', 'alarm', 'doorAlarm']) this.stopLoop(name)
    for (const bed of Object.values(this.beds ?? {})) bed.source.stop(now)
    this.beds = null
    for (const source of this.shots) source.stop(now)
    this.shots.clear()
    this.nextMix = this.nextStep = 0
  }

  dispose() {
    this.setBreath(0)
    this.breathBuffer = null
    this.playback(false)
    if (this.ctx) {
      this.ctx.onstatechange = null
      if (this.ctx.state !== 'closed') void this.ctx.close?.()?.catch(() => {})
    }
    this.shots.clear()
    this.ctx = this.master = this.direct = this.bus = this.noise = this.beds = null
    this.bell = this.bellBuffer = this.answered = null
    this.alarm = this.doorAlarm = this.alarmBuffer = null
  }

  stopLoop(name) {
    if (!this[name]) return
    const now = this.ctx.currentTime
    this[name].level.setTargetAtTime(0, now, .001)
    this[name].source.stop(now + .006)
    this[name] = null
  }

  // Narrow-band filtered noise, or a mechanical resonance with a pitch sweep.
  voice(wave, hz, pan, at, gain, duration, endHz, hold = 0) {
    const ctx = this.ctx
    const loop = wave === 'bell' || wave === 'alarm' || wave === 'doorAlarm'
    const source = wave === 'noise' || loop ? ctx.createBufferSource() : ctx.createOscillator()
    const channel = ctx.createStereoPanner()
    const envelope = ctx.createGain()
    channel.pan.value = pan
    envelope.connect(channel).connect(loop ? this.direct : this.bus)
    if (loop) {
      source.buffer = wave === 'bell' ? (this.bellBuffer ??= telephoneBell(ctx)) : (this.alarmBuffer ??= alarmClock(ctx))
      source.loop = true
      if (wave === 'doorAlarm') {
        const door = ctx.createBiquadFilter()
        door.type = 'lowpass'
        door.frequency.value = 1120
        source.connect(door).connect(envelope)
      } else source.connect(envelope)
      source.start(at)
    } else if (wave === 'noise') {
      source.buffer = this.noise
      source.loop = true
      const band = ctx.createBiquadFilter()
      band.type = 'bandpass'
      band.frequency.value = hz
      band.Q.value = 1.1
      source.connect(band).connect(envelope)
      source.start(at, Math.random() * this.noise.duration)
    } else {
      source.type = wave
      source.frequency.setValueAtTime(hz, at)
      if (endHz) source.frequency.exponentialRampToValueAtTime(endHz, at + duration)
      source.connect(envelope)
      source.start(at)
    }
    const level = envelope.gain
    if (duration) {
      level.setValueAtTime(0, at)
      level.linearRampToValueAtTime(gain, at + Math.min(.016, duration * .12))
      if (hold) {
        level.setValueAtTime(gain, at + hold)
        level.linearRampToValueAtTime(0, at + duration)
      } else level.exponentialRampToValueAtTime(.00001, at + duration)
      this.shots.add(source)
      source.onended = () => this.shots.delete(source)
      source.stop(at + duration + .005)
    } else level.value = 0
    return { level, pan: channel.pan, source }
  }

  step(running) {
    if (this.hidden || this.muted || this.ctx?.state !== 'running' || this.ctx.currentTime < this.nextStep) return
    this.nextStep = this.ctx.currentTime + .12
    this.foot *= -1
    this.play('step', 'carpet', this.foot * .12, running ? 1 : .65)
  }

  setBreath(remainingMs) {
    const ctx = this.ctx
    const remaining = clamp(remainingMs, 0, 3000)
    if (!remaining || this.hidden || this.muted || ctx?.state !== 'running') {
      this.breath?.stop(ctx.currentTime)
      this.breath = null
      return
    }
    // Keep one source per recovery. A late activation joins at the live offset.
    if (this.breath) return
    const source = ctx.createBufferSource()
    source.buffer = this.breathBuffer ??= breathBuffer(ctx, this.noise)
    source.connect(this.direct)
    source.start(ctx.currentTime, source.buffer.duration - remaining / 1000)
    this.breath = source
  }

  play(event, kind, pan = 0, volume = 1) {
    const ctx = this.ctx
    if (event === 'answer' && this.bell) {
      this.answered = this.bell.key
      this.stopLoop('bell')
    }
    volume = clamp(volume, 0, 1)
    if (!ctx || ctx.state !== 'running' || this.hidden || this.muted || !volume) return
    pan = clamp(pan, -1, 1)
    const now = ctx.currentTime
    const tone = (delay, hz, end, seconds, gain, wave = 'sine') =>
      this.voice(wave, hz, pan, now + delay, gain * volume, seconds, end)
    const air = (delay, hz, seconds, gain) => tone(delay, hz, 0, seconds, gain, 'noise')
    const click = (delay, hz) => {
      air(delay, hz, .052, .27)
      tone(delay, hz / 4, hz / 7, .045, .084, 'triangle')
    }
    // A spring snaps against the strike plate, then the heavier bolt settles.
    const latch = delay => {
      air(delay, 4850, .023, .44)
      tone(delay, 2690, 2560, .084, .068)
      tone(delay + .004, 680, 335, .058, .145, 'triangle')
      air(delay + .007, 1120, .074, .36)
    }
    const coin = (delay, force) => {
      const hz = 2780 * jitter()
      air(delay, 4750, .029, .15 * force)
      tone(delay, hz, hz * .989, .24, .074 * force)
      tone(delay, hz * 1.61, hz * 1.6, .13, .045 * force)
    }
    switch (event) {
      case 'answer':
        click(0, 990)
        tone(.006, 273, 117, .12, .16, 'triangle')
        click(.055, 2260)
        air(.08, 2050, .29, .14)
        break
      case 'drawerOpen':
      case 'drawerClose': {
        const open = event === 'drawerOpen'
        if (open) click(0, 1420)
        this.voice('noise', open ? 850 : 590, pan, now + .02, .23 * volume, .27, 0, .16)
        tone(.035, open ? 194 : 369, open ? 368 : 170, .42, .045, 'triangle')
        click(.231, open ? 2240 : 1140)
        tone(.234, open ? 197 : 139, 56, .24, open ? .095 : .23)
        break
      }
      case 'coins':
        coin(0, 1)
        coin(.047, .75)
        coin(.125, .84)
        coin(.209, .43)
        break
      case 'push':
        this.voice('noise', 226 * jitter(), pan, now, .5 * volume, .29, 0, .217)
        this.voice('noise', 1080 * jitter(), pan, now, .15 * volume, .27, 0, .19)
        tone(.013, 107 * jitter(), 68, .32, .087, 'triangle')
        break
      case 'purchase':
        click(0, 1420)
        click(.041, 2670)
        coin(.086, .79)
        tone(.089, 1710, 1695, .61, .073)
        air(.13, 660, .27, .29)
        break
      case 'vote':
        air(0, 2740, .18, .14)
        air(.065, 508, .11, .47)
        tone(.066, 217, 75, .14, .18)
        click(.081, 1330)
        break
      case 'drawTick':
        // A short ratchet tooth leaves space even at the fastest draw speed.
        air(0, 3200 * jitter(), .026, .28)
        tone(.001, 1080 * jitter(), 364, .042, .125, 'triangle')
        break
      case 'drawWin':
        latch(0)
        tone(.008, 157, 38, .71, .32)
        air(.02, 410, .74, .55)
        air(.04, 3760, 1.16, .31)
        for (const t of [.058, .108, .148, .217, .311, .45, .614]) coin(t, 1 - t)
        break
      case 'step':
        // A muffled heel, a short carpet scrape and the weight rolling forward.
        tone(0, 133 * jitter(), 46, .19, .21)
        air(0, 520 * jitter(), .18, .54)
        air(.047, 2200 * jitter(), .22, .18)
        tone(.06, 78 * jitter(), 51, .14, .075)
        break
      case 'unlock':
        click(0, 3840)
        tone(0, 3590, 3370, .053, .061)
        latch(.079)
        break
      case 'lock':
        // The catch snaps shut, followed almost immediately by the bolt seating.
        air(0, 4390, .026, .56)
        tone(0, 2310, 2060, .052, .135)
        tone(.008, 491, 192, .056, .25, 'triangle')
        air(.009, 850, .052, .52)
        break
      case 'locked':
        // Lever travel, deadbolt impact, two short rattles and spring return.
        // Keep the last contact at 380 ms so its reflection ends with the motion.
        air(0, 860, .117, .22)
        tone(.007, 412, 202, .124, .048, 'triangle')
        tone(.10, 172, 63, .188, .33)
        air(.10, 370, .144, .66)
        tone(.104, 596, 372, .085, .088, 'triangle')
        click(.17, 1370)
        click(.22, 1950)
        tone(.30, 382, 780, .095, .066, 'triangle')
        air(.303, 1420, .085, .15)
        tone(.38, 664, 244, .056, .135, 'triangle')
        air(.38, 2160, .052, .25)
        break
      case 'door':
        latch(0)
        tone(.09, 430 * jitter(), 159, .56, .045, 'triangle')
        air(.11, 900, .55, .21)
        tone(.36, 111, 35, .51, .32)
        air(.36, 270, .38, .65)
        click(.4, 940)
        break
      case 'empty':
        // Only the plastic plunger striking its stop and the spring rebounding.
        tone(0, 2140, 817, .015, .145, 'triangle')
        tone(.001, 607, 260, .026, .13, 'triangle')
        tone(.021, 1520, 930, .013, .07, 'triangle')
        break
      case 'spray':
        // The nozzle hiss overlaps the next 125 ms stroke, without a repeated click.
        this.voice('noise', 6300 * jitter(), pan, now, .14 * volume, .158, 0, .123)
        this.voice('noise', 1830 * jitter(), pan, now, .096 * volume, .16, 0, .119)
        break
      case 'toggleOn':
      case 'toggleOff': {
        const on = event === 'toggleOn'
        click(0, on ? 3200 : 2200)
        click(.034, on ? 1660 : 1120)
        if (kind === 'radio') air(.042, 1900, .49, .42)
        if (kind === 'fridge') tone(.045, on ? 37 : 104, on ? 104 : 37, .81, .14, 'triangle')
        if (kind === 'lamp') air(.06, 5500, .2, .17)
        if (kind === 'clock') tone(.036, 2240, 2210, .28, .039)
        break
      }
      case 'drop':
      case 'pickup': {
        const down = event === 'drop'
        const paper = kind === 'notebook'
        air(0, paper ? 3600 : 1350, .25, paper ? .24 : .2)
        air(.05, paper ? 2050 : 530, .2, .19)
        tone(down ? 0 : .04, down ? 163 : 88, down ? 60 : 135, .19, down ? .19 : .09)
        if (!paper) click(down ? .084 : 0, kind === 'clock' ? 3900 : 1540)
        if (kind === 'chair') {
          air(.03, 390, .33, .45)
          tone(.05, 295, 156, .25, .081, 'triangle')
        }
        break
      }
      case 'write':
        if (kind === 'cabinet') {
          air(.01, 520, .32, .38)
          click(.23, 1600)
        }
        for (const t of [0, .092, .15, .28]) {
          air(t, (kind === 'board' ? 3100 : 4400) * jitter(), .15, .17)
          if (kind === 'board') tone(t, 1220 * jitter(), 920, .1, .019, 'triangle')
        }
        break
      case 'chat':
      case 'invite':
        air(0, 3300, .13, .095)
        tone(0, 1100, 710, .104, .061)
        if (event === 'invite') tone(.142, 1100, 710, .17, .066)
        break
      case 'win':
        click(0, 1330)
        air(.08, 690, 1.6, .46)
        tone(.09, 91, 54, 1.1, .14)
        tone(.13, 1440, 1436, 1.32, .044)
        tone(.13, 1445, 1441, 1.28, .03)
        break
      case 'timeout':
        click(0, 940)
        air(0, 410, .57, .62)
        tone(.016, 188, 31, 1.6, .21, 'triangle')
        break
    }
  }

  mixAlarms(room, camera) {
    // Server projections include carried and stowed clocks. Ignore raw object
    // flags, which could otherwise reveal a clock from the wrong room.
    let alarm, doorAlarm
    if (room && camera && this.ctx.state === 'running') {
      for (const source of room.alarms ?? []) {
        const pos = position(source, camera)
        if (source.throughDoor) {
          if (pos.distance < (doorAlarm?.distance ?? 2.5)) doorAlarm = pos
        } else if (pos.distance < (alarm?.distance ?? Infinity)) alarm = pos
      }
    }
    const now = this.ctx.currentTime
    for (const name of ['alarm', 'doorAlarm']) {
      const pos = name === 'alarm' ? alarm : doorAlarm
      if (!pos || this[name]?.room !== room.id) this.stopLoop(name)
      if (!pos || (this[name] && now < this.nextMix)) continue
      const { distance, pan } = pos
      this[name] ??= { room: room.id, ...this.voice(name, 0, pan, now) }
      const gain = name === 'alarm' ? .34 + .18 / (1 + .06 * distance ** 2)
        : .2 * (1 - distance / 2.5)
      this[name].level.setTargetAtTime(gain, now, .018)
      this[name].pan.setTargetAtTime(pan, now, .037)
    }
  }

  ambience(room, objects = [], camera) {
    if (!room) this.setBreath(0)
    const ctx = this.ctx
    if (!ctx || this.hidden || this.muted) return
    this.mixAlarms(room, camera)
    // Check pickup and room changes before throttling the spatial mix. The
    // server can send one last ringing snapshot after the local answer click.
    const phone = room && camera && objects.find(obj => obj.kind === 'phone' && obj.ringing)
    const key = phone && `${room.id}:${phone.id}`
    if (this.answered !== key) this.answered = null
    if (this.bell && this.bell.key !== key) this.stopLoop('bell')
    if (ctx.state !== 'running') return
    const now = ctx.currentTime
    if (!room || !camera) {
      if (this.beds) {
        for (const bed of Object.values(this.beds)) {
          bed.level.setTargetAtTime(0, now, .047)
          bed.source.stop(now + .35)
        }
        this.beds = null
      }
      return
    }
    const ringing = phone && this.answered !== key
    if (this.beds && now < this.nextMix && (!ringing || this.bell)) return
    this.nextMix = now + .05
    if (ringing) {
      const {distance, pan} = position(phone, camera)
      this.bell ??= {key, ...this.voice('bell', 0, pan, now)}
      this.bell.level.setTargetAtTime(.26 / (1 + .055 * distance ** 2), now, .012)
      this.bell.pan.setTargetAtTime(pan, now, .037)
    }
    this.beds ??= {
      hum: this.voice('sine', 120, 0, now),
      air: this.voice('noise', 490, 0, now),
      lamp: this.voice('triangle', 240, 0, now),
      radio: this.voice('noise', 2050, 0, now),
      fridge: this.voice('triangle', 71, 0, now),
    }
    const mix = (bed, level, pan = 0) => {
      bed.level.setTargetAtTime(level, now, .086)
      bed.pan.setTargetAtTime(pan, now, .037)
    }
    mix(this.beds.hum, room.goal ? .008 : .022)
    mix(this.beds.air, room.goal ? .034 : .083)
    // Mix the nearest powered device of each kind. Limiting the number of
    // continuous sources keeps moving dozens of props into one room cheap.
    for (const [kind, level] of Object.entries({radio:.13, fridge:.06, lamp:.014})) {
      let distance = Infinity, pan = 0
      if (camera.held?.kind === kind && camera.held.on) {
        distance = .4
        pan = .18
      }
      for (const obj of objects) {
        if (obj.kind !== kind || !obj.on) continue
        const pos = position(obj, camera)
        if (pos.distance < distance) {
          distance = pos.distance
          pan = pos.pan
        }
      }
      const gain = level / (1 + .18 * distance ** 2)
      mix(this.beds[kind], gain, pan)
    }
  }
}
