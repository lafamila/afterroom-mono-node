import { gesturePose, waist } from './gestures.mjs'

// All offsets are in the Blender explorer's local frame (+Z forward, -X right).
// The radio hangs by its handle and the chair hangs by the top of its back.
export const grips = {
  spray: { mesh: 'gripCan', origin: [-0.3, 1.01, 0.345], scale: 0.67 },
  mobile: { mesh: 'gripMobile', origin: [-0.3, 1.035, 0.345], scale: 0.64 },
  notebook: { mesh: 'gripPalm', origin: [-0.3, 1.135, 0.345], scale: 0.7 },
  chalk: { mesh: 'gripPalm', origin: [-0.3, 1.135, 0.345], scale: 0.72 },
  clock: { mesh: 'gripPalm', origin: [-0.3, 1.135, 0.3392], scale: 0.58 },
  radio: { mesh: 'gripHandle', origin: [-0.3, 0.7954, 0.3562], scale: 0.8 },
  chair: { mesh: 'gripChair', origin: [-0.4, 0.5265, 0.50425], scale: 0.65 },
}

export function carriedPose(body, grip) {
  let [x, y, z] = grip.origin
  if (body.gesture?.amount) {
    const m = body.gesture.torso
    const dy = y - waist
    ;[x, y, z] = [
      m[0] * x + m[3] * dy + m[6] * z,
      m[1] * x + m[4] * dy + m[7] * z + waist,
      m[2] * x + m[5] * dy + m[8] * z,
    ]
  }
  const c = Math.cos(body.yaw),
    s = Math.sin(body.yaw)
  return [body.x + x * c + z * s, body.y + y, body.z - x * s + z * c, body.yaw, grip.scale]
}

// Zero is untreated. Hardware gets reflections but never accepts a dye.
export const playerMaterial = -9
export const zones = {
  suit: 1,
  pants: 2,
  hood: 3,
  visor: 4,
  mask: 5,
  straps: 6,
  boots: 7,
  pack: 8,
  trim: 9,
  gloves: 10,
  metal: 11,
}
const limbs = {
  leftLeg: ['leftHip', 'leftKnee'],
  rightLeg: ['rightHip', 'rightKnee'],
  leftArm: ['leftShoulder', 'leftElbow'],
  rightArm: ['rightShoulder', 'rightElbow'],
}

export function pivots(sockets) {
  return new Float32Array(Object.values(limbs).flatMap((pair) => pair.flatMap((name) => sockets[name])))
}

// Character meshes have no UV map. Use those two coordinates for material and limb IDs.
export function markPlayer(vertices, model) {
  const limbNames = Object.keys(limbs)
  for (let i = 11; i < vertices.length; i += 12) vertices[i] = playerMaterial
  for (const [name, ranges] of Object.entries(model.dyeZones ?? {})) {
    for (const [start, count] of ranges) {
      for (let i = start; i < start + count; i++) vertices[i * 12 + 9] = zones[name] ?? 0
    }
  }
  // The respirator is exported as one contiguous section, including its
  // unpainted filter rings. Keep it rigid, separate from the air tank.
  const hood = model.dyeZones?.hood?.[0][0]
  const pack = model.dyeZones?.pack?.[0][0]
  if (hood != null && pack != null)
    for (let i = hood; i < pack; i++) vertices[i * 12 + 10] = 5
  for (const [name, ranges] of Object.entries(model.limbs ?? {})) {
    for (const [start, count] of ranges) {
      for (let i = start; i < start + count; i++) vertices[i * 12 + 10] = limbNames.indexOf(name) + 1
    }
  }
}

export function dyePalette(dyes = {}) {
  const palette = new Float32Array(3 * (zones.metal - 1)).fill(-1)
  for (const [name, color] of Object.entries(dyes ?? {})) {
    const id = zones[name]
    if (
      !Number.isInteger(id) ||
      id === zones.metal ||
      typeof color !== 'string' ||
      !/^#[\da-f]{6}$/i.test(color)
    )
      continue
    const rgb = parseInt(color.slice(1), 16),
      index = 3 * (id - 1)
    palette[index] = (rgb >> 16) / 255
    palette[index + 1] = ((rgb >> 8) & 255) / 255
    palette[index + 2] = (rgb & 255) / 255
  }
  return palette
}

export function gait(phase, weight, running, carrying) {
  // At heel strike the opposite leg pushes off. The swing knee flexes to
  // clear the floor, then extends before the next footfall.
  const reach = Math.cos(phase) * weight,
    lift = Math.sin(phase)
  const stride = (0.35 + 0.14 * running) * reach
  const left = weight * (0.04 + (0.75 + 0.36 * running) * Math.min(0, lift) ** 2)
  const right = weight * (0.04 + (0.75 + 0.36 * running) * Math.max(0, lift) ** 2)
  const swing = reach * (0.23 + 0.11 * running)
  const bend = -weight * (0.1 + 0.45 * running)
  return [
    -stride - left * 0.46,
    left,
    stride - right * 0.46,
    right,
    swing,
    bend,
    carrying ? 0 : -swing,
    carrying ? 0 : bend,
  ]
}

// Project the boot through the same hip/knee rotations as the GPU. The tread
// spans z = -.095 to .177 in the bind pose. Plant the lowest heel or toe.
function boot(hip, knee, thigh, bend) {
  const a = Math.cos(thigh),
    b = Math.sin(thigh)
  const c = Math.cos(thigh + bend),
    d = Math.sin(thigh + bend)
  const y = hip[1] + (knee[1] - hip[1]) * a - (knee[2] - hip[2]) * b
  const z = hip[2] + (knee[1] - hip[1]) * b + (knee[2] - hip[2]) * a
  const contact = d > 0 ? 0.177 : -0.095
  return {
    x: Math.sign(knee[0]) * 0.132,
    y: y - knee[1] * c - (contact - knee[2]) * d,
    z: z - knee[1] * d + (0.041 - knee[2]) * c,
  }
}

// Smooth sparse position snapshots without interpolating a teleport or room change.
export function playerPose(player, time, previous, sockets, now = time * 1000) {
  const dt = previous ? time - previous.time : 0
  let yaw = Math.PI - player.yaw
  const dx = player.x - (previous?.targetX ?? player.x),
    dz = player.z - (previous?.targetZ ?? player.z)
  const distance = Math.hypot(dx, dz)
  const fresh = !previous || dt < 0 || dt > 0.5 || distance > 1.8 || (!dt && distance > 0)
  const moved = !fresh && distance > 0.002
  const lastMotion = moved ? time : fresh ? -Infinity : previous.lastMotion
  // Position updates arrive less often than frames. Leave room for round-trip
  // time without keeping the walking cycle alive during a prolonged pause.
  const gap = moved ? time - previous.lastMotion : Infinity
  const interval = gap < .45 ? gap : fresh ? .16 : previous.interval
  const velocity = moved ? distance / interval : fresh ? 0 : previous.speed
  const running = Math.min(1, Math.max(0, (velocity - 3.1) / 1.8))
  const target = time - lastMotion < Math.max(.2, Math.min(.4, interval + .07)) ? 1 : 0
  const lag = fresh ? 0 : Math.exp(-dt * 17)
  const weight = fresh ? 0 : target + (previous.weight - target) * lag
  const phase = fresh ? 0 : previous.phase + dt * (10 + running * 3.4) * weight
  const grip = grips[player.held?.kind]
  const angles = gait(phase, weight, running, !!grip)
  const gesture = gesturePose(player.emote, now, angles, weight, !!grip)
  let pointTurn = 0
  if (gesture.kind === 'point') {
    // Preserve the original heading. During recovery unwrap against the
    // previous frame so crossing 180 degrees cannot flip the explorer.
    const prior = !fresh && previous.pointStart === player.emote.startedAt &&
      previous.gesture.amount < 1 ? previous.pointTurn : 0
    const turn = player.yaw - player.emote.yaw - prior
    pointTurn = prior + Math.atan2(Math.sin(turn), Math.cos(turn))
    yaw += pointTurn * gesture.amount
  }
  const left = boot(sockets.leftHip, sockets.leftKnee, angles[0], angles[1])
  const right = boot(sockets.rightHip, sockets.rightKnee, angles[2], angles[3])
  return {
    time,
    lastMotion,
    interval,
    targetX: player.x,
    targetZ: player.z,
    speed: velocity,
    weight,
    phase,
    grip,
    gesture,
    pointTurn,
    pointStart: player.emote?.startedAt,
    yaw,
    x: player.x - (player.x - (previous?.x ?? player.x)) * lag,
    z: player.z - (player.z - (previous?.z ?? player.z)) * lag,
    y: -Math.min(left.y, right.y),
    feet: [left, right],
    angles,
  }
}
