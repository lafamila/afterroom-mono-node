// One Web Audio graph per game tab. All material, including the carpet and
// fluorescent noise, is synthesized locally after the first user gesture.
const clamp = (n, low, high) => Number.isFinite(n) ? Math.min(high, Math.max(low, n)) : 0
const jitter = () => .89 + Math.random() * .22

export class Foley {
  muted = false
  foot = 1
  nextStep = 0
  nextMix = 0
  nextTick = 0

  unlock() {
    const Context = globalThis.AudioContext || globalThis.webkitAudioContext
    if (!Context) return
    try {
      if (!this.ctx || this.ctx.state === 'closed') this.init(new Context())
      if (['suspended', 'interrupted'].includes(this.ctx.state)) this.ctx.resume().catch(() => {})
    } catch {
      // Browsers can deny audio even on a gesture. Keep gameplay available.
      this.dispose()
    }
  }

  init(ctx) {
    this.ctx = ctx
    this.master = ctx.createGain()
    this.master.gain.value = this.muted ? 0 : .78
    const limiter = ctx.createDynamicsCompressor()
    limiter.threshold.value = -14
    limiter.knee.value = 12
    limiter.ratio.value = 8
    limiter.connect(this.master).connect(ctx.destination)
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
    this.nextStep = this.nextTick = this.nextMix = 0
  }

  setMuted(muted) {
    this.muted = !!muted
    if (this.ctx) this.master.gain.setTargetAtTime(muted ? 0 : .78, this.ctx.currentTime, .008)
  }

  dispose() {
    if (this.ctx && this.ctx.state !== 'closed') void this.ctx.close?.().catch(() => {})
    this.ctx = this.master = this.bus = this.noise = this.beds = null
  }

  // Narrow-band filtered noise, or a mechanical resonance with a pitch sweep.
  voice(wave, hz, pan, at, gain, duration, endHz, hold = 0) {
    const ctx = this.ctx
    const source = wave === 'noise' ? ctx.createBufferSource() : ctx.createOscillator()
    const channel = ctx.createStereoPanner()
    const envelope = ctx.createGain()
    channel.pan.value = pan
    envelope.connect(channel).connect(this.bus)
    if (wave === 'noise') {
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
      source.stop(at + duration + .005)
    } else level.value = 0
    return { level, pan: channel.pan, source }
  }

  step(running) {
    if (!this.ctx || this.ctx.currentTime < this.nextStep) return
    this.nextStep = this.ctx.currentTime + .12
    this.foot *= -1
    this.play('step', 'carpet', this.foot * .12, running ? 1 : .65)
  }

  play(event, kind, pan = 0, volume = 1) {
    const ctx = this.ctx
    volume = clamp(volume, 0, 1)
    if (!ctx || ctx.state !== 'running' || this.muted || !volume) return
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
    switch (event) {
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
      case 'door':
        latch(0)
        tone(.09, 430 * jitter(), 159, .56, .045, 'triangle')
        air(.11, 900, .55, .21)
        tone(.36, 111, 35, .51, .32)
        air(.36, 270, .38, .65)
        click(.4, 940)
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
      case 'tick':
        click(0, 3400)
    }
  }

  ambience(room, objects = [], camera) {
    const ctx = this.ctx
    if (!ctx || ctx.state !== 'running') return
    const now = ctx.currentTime
    if (!room || !camera || this.muted) {
      if (this.beds) {
        for (const bed of Object.values(this.beds)) {
          bed.level.setTargetAtTime(0, now, .047)
          bed.source.stop(now + .35)
        }
        this.beds = null
      }
      return
    }
    if (this.beds && now < this.nextMix) return
    this.nextMix = now + .05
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
    for (const [kind, level] of Object.entries({radio:.13, fridge:.06, lamp:.014, clock:.26})) {
      let distance = Infinity, pan = 0
      if (camera.held?.kind === kind && camera.held.on) {
        distance = .4
        pan = .18
      }
      for (const obj of objects) {
        if (obj.kind !== kind || !obj.on) continue
        const dx = obj.x - camera.x, dz = obj.z - camera.z
        const d = Math.hypot(dx, dz)
        if (d < distance) {
          distance = d
          pan = .87 * (dx * Math.cos(camera.yaw ?? 0) + dz * Math.sin(camera.yaw ?? 0)) / Math.max(1, d)
        }
      }
      const gain = level / (1 + .18 * distance ** 2)
      if (kind !== 'clock') mix(this.beds[kind], gain, pan)
      else if (gain && now >= this.nextTick) {
        this.play('tick', kind, pan, gain)
        this.nextTick = now + 1
      }
    }
  }
}
