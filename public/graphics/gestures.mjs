import { emoteDuration } from '../emotes.mjs'

// Column-major local rotations, in the same frame as the Blender joint sockets.
// Flex, then spread, then turn. Normals use the same orthogonal matrices.
function rotation(pitch, yaw, roll) {
  const c = Math.cos(pitch), s = Math.sin(pitch)
  const cy = Math.cos(yaw), sy = Math.sin(yaw)
  const cr = Math.cos(roll), sr = Math.sin(roll)
  return [
    cy * cr, sr, -sy * cr,
    sy * s - cy * sr * c, cr * c, cy * s + sy * sr * c,
    sy * c + cy * sr * s, -cr * s, cy * c - sy * sr * s,
  ]
}

const straight = rotation(0, 0, 0)
const rest = { torso: straight, head: straight, left: straight, right: straight, amount: 0, kind: '' }
export const waist = .94

function ease(value) {
  const t = Math.min(1, Math.max(0, value))
  return t * t * (3 - 2 * t)
}

// Each action has its own preparation, accent and recovery. Use server time so
// a teammate arriving mid-gesture catches up instead of replaying the beginning.
export function gesturePose(emote, now, angles, walking, carrying) {
  if (!emote) return rest
  const elapsed = now - emote.startedAt
  if (elapsed <= 0 || elapsed >= emoteDuration) return rest
  const t = elapsed / 1000
  const amount = ease(elapsed / 360) * ease((emoteDuration - elapsed) / 460)
  const breath = Math.sin(5 * t)
  let left = straight, right = straight, torso = straight, head = straight
  function arm(side, pitch, elbow, yaw, roll) {
    if (side < 0 && carrying) return
    const i = side > 0 ? 4 : 6
    angles[i] += (pitch - angles[i]) * amount
    angles[i + 1] += (elbow - angles[i + 1]) * amount
    const joint = rotation(0, side * yaw * amount, side * roll * amount)
    if (side > 0) left = joint
    else right = joint
  }
  function body(lean, turn, tilt, knee = 0) {
    // Limit bowing with a carried object to avoid swinging a chair through the floor.
    const flex = amount * (carrying ? .48 : 1)
    torso = rotation(flex * lean, flex * turn, flex * tilt)
    const bend = knee * amount * (1 - walking)
    for (const hip of [0, 2]) {
      angles[hip] -= bend * .52
      angles[hip + 1] += bend
    }
  }
  function look(pitch, yaw, roll) {
    head = rotation(amount * pitch, amount * yaw, amount * roll)
  }
  switch (emote.kind) {
    case 'point': {
      // Fold toward the shoulder, then extend the forearm along the sightline.
      const reach = ease((t - .19) / .31) * ease((3.05 - t) / .4)
      arm(1, -.56 - .91 * reach, -1.3 + 1.25 * reach, .06, .02)
      arm(-1, .2, -.23, 0, .06)
      body(.105, -.18, .03, .25)
      look(-.1 + .03 * breath, .18, 0)
      break
    }
    case 'despair': {
      const sag = ease((t - .08) / .62)
      const droop = .76 + .24 * Math.cos(6 * t) * Math.exp(-t)
      for (const side of [1, -1]) arm(side, -.78 + .19 * sag, -2.34, -.32, .19)
      body(.61 * sag, 0, -.055 * droop, 1.04 * sag)
      look(.42 * sag, .14 * Math.sin(7 * t), -.08)
      break
    }
    case 'cheer': {
      // Anticipate the first lift at the knees, then pump the arms overhead.
      const up = ease((t - .16) / .28) * (.5 + .5 * Math.cos(8.2 * (t - .5)))
      for (const side of [1, -1]) arm(side, -1.38 - 1.44 * up, -1.25 + 1.02 * up, .04, -.47)
      body(-.11, .07 * breath, .05 * breath, .66 * (1 - up))
      look(-.24 - .1 * up, -.12 * breath, 0)
      break
    }
    case 'confused': {
      const tilt = 1 - 1.78 * ease((t - 1.36) / .62)
      for (const side of [1, -1]) arm(side, -.29, -1.43 - .15 * side * tilt, .8, .75)
      body(.025, .1 * tilt, .08 * tilt, .19)
      look(.06, -.24 * tilt, .37 * tilt)
      break
    }
    case 'follow': {
      // A repeated inward sweep with a pause at the far end of the reach.
      const beckon = ease(.5 - .56 * Math.cos(7.25 * (t - .28)))
      arm(1, -1.21 + .35 * beckon, -.25 - 1.96 * beckon, -.29, -.08)
      arm(-1, .06, -.27, 0, .13)
      body(.1 * (1 - beckon), -.2, -.036, .28 * (1 - beckon))
      look(.13 * beckon, .22, .07)
      break
    }
    default: return rest
  }
  return { torso, head, left, right, amount, kind: emote.kind }
}
