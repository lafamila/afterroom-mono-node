import { distance, speed, sprintMs, travelDistance, walk, windedMs, windedSpeed } from '../public/rules.mjs'
import { requireRule } from './validation.mjs'

// Movement credit absorbs uneven packet delivery. Gaps shorter than this
// window don't refill a sprint between consecutive movement updates.
const creditMs = 450

export function sprintView(p, now) {
  const s = p.sprint
  if (!s || s.windedUntil && s.windedUntil <= now) return { remaining:sprintMs, windedUntil:0 }
  if (s.windedUntil) return { remaining:0, windedUntil:s.windedUntil }
  const recovery = Math.max(0, now-s.at-creditMs)
  const left = Math.min(s.energy, s.deadline-s.at)
  return { remaining:Math.min(sprintMs, left+recovery), windedUntil:0 }
}

export function movePlayer(p, action, now, room, objects) {
  const { dx, dz, yaw } = action
  requireRule([dx,dz,yaw].every(Number.isFinite) && Math.hypot(dx,dz) <= 2, '잘못된 이동입니다.')
  const length = Math.hypot(dx,dz)
  const elapsed = Math.max(0,now-p.lastMove)
  const prior = p.sprint
  const restedAt = prior?.windedUntil ?? 0
  const recovered = p.lastMove < restedAt && now >= restedAt
  const run = action.run === true && now >= restedAt
  let available = Math.min(creditMs, recovered ? elapsed : p.budget+elapsed)
  // The reported step itself is time spent moving, not a rest between packets.
  const start = run ? now-Math.min(available,length*1000/speed(true)) : now
  const stamina = sprintView(p, recovered ? now : start)
  if (run && stamina.remaining < available) {
    // Credit saved while running cannot be spent at full speed after fatigue.
    available = Math.max(stamina.remaining, Math.min(elapsed,available))
  }
  const max = travelDistance(available,run,recovered ? prior : stamina,now)
  const scale = length ? Math.min(1,max/length) : 0
  const before = { x:p.x, z:p.z }
  walk(room, objects, p, dx*scale, dz*scale)
  const traveled = distance(before,p)
  if (traveled) p.stillSince = now
  p.yaw = yaw % (2*Math.PI)
  p.lastMove = now
  const pace = stamina.windedUntil ? windedSpeed : speed(run)
  const usable = recovered ? Math.min(available,now-restedAt) : available
  p.budget = Math.max(0, usable-length*1000/pace)
  if (!run || !traveled || !usable) {
    if (p.sprint?.running) p.sprint.running = false
    return
  }

  // Enforce both elapsed time (analog input) and travelled distance (bursts).
  // A stationary turn or a fully blocked step consumes neither.
  const continuous = prior?.running && start-prior.at <= creditMs
  const spent = Math.min(usable,stamina.remaining,traveled*1000/speed(true))
  const energy = (continuous ? prior.energy : stamina.remaining) - spent
  const deadline = continuous ? prior.deadline : now + energy
  if (energy <= 1e-6 || deadline <= now+1e-6) {
    p.sprint = { windedUntil:now+windedMs }
    p.budget = 0
  } else {
    p.sprint = { energy, deadline, at:now, running:true }
  }
}
