import { emoteDuration } from '../emotes.mjs'
import { gesturePose, waist } from '../graphics/gestures.mjs'
import { gait } from '../graphics/player.mjs'

// Shared by the offline mesh baker and this two-blit renderer. Leg cells come
// first, then eight headings with and without a grip for each upper-body pose.
const signals = { point: 7, despair: 10, cheer: 18, confused: 10, follow: 17 }
const frames = Array(17).fill(null)
const starts = new Map()
for (const [kind, count] of Object.entries(signals)) {
  starts.set(kind, frames.length)
  for (let i = 0; i < count; i++) frames.push({ kind, time: (i + .5) / count * emoteDuration })
}
export const explorerAtlas = { width: 64, height: 44, columns: 32, upper: 192, poses: frames.length }
const colors = ['#ffe593', '#70e7df', '#fa7f6d', '#c7a2ff', '#a2dc67', '#7cbaff']

export function explorerMotion(frame, held) {
  const walking = frame > 0 && frame <= 16
  const angles = gait((frame - 1) * Math.PI / 4, +walking, +(walking && frame > 8), !!held)
  const pose = frames[frame]
  const gesture = gesturePose(pose && { kind: pose.kind, startedAt: 0 }, pose?.time, angles, +walking, !!held)
  if (gesture.kind === 'despair') {
    // The enlarged hood would swing through the forearms at full extension.
    for (const m of [gesture.torso, gesture.head]) {
      const tilt = .42 * Math.atan2(m[5], m[4]), c = Math.cos(tilt), s = Math.sin(tilt)
      for (const i of [1, 4, 7]) {
        const y = m[i], z = m[i + 1]
        m[i] = y * c + z * s
        m[i + 1] = z * c - y * s
      }
    }
  }
  return { angles, gesture }
}

function around(m, x, y, z, pivot) {
  y -= pivot
  return [x*m[0]+y*m[3]+z*m[6], x*m[1]+y*m[4]+z*m[7]+pivot, x*m[2]+y*m[5]+z*m[8]]
}

// Return the palm even when called without a canvas, for items behind the suit.
export function drawExplorer(ctx, image, pose, x, y) {
  const direction = Math.round(pose.yaw * 4 / Math.PI) & 7
  const step = Math.round(pose.phase * 4 / Math.PI) & 7
  const stride = pose.moving ? 1 + step + (pose.running ? 8 : 0) : 0
  const signal = starts.get(pose.emote)
  const upper = signal && pose.progress > 0 && pose.progress < 1
    ? signal + Math.floor(pose.progress * signals[pose.emote]) : stride
  const { angles, gesture } = explorerMotion(upper, pose.held)
  const bend = !stride && signal ? Math.round(angles[1] * 4) : 0
  const legs = stride || (bend ? 16 + bend : 0)
  const rise = stride ? [0, 1, 0, -1][step % 4] * (pose.running ? 2 : 1) : -Math.round(bend * bend * .19)
  const cx = Math.round(x), cy = Math.round(y) - rise
  const sin = Math.sin(direction * Math.PI / 4), cos = Math.cos(direction * Math.PI / 4)
  function project(p) {
    const [a, b, c] = around(gesture.torso, ...p, waist)
    const depth = -a * sin - c * cos
    return { x: cx + Math.round(35 * (-a * cos + c * sin)), y: cy + Math.round(11 * depth - 19 * b) }
  }
  const hand = project(pose.held ? [-.3, 1.105, .345] : [-.296, .82, .07])
  if (ctx) {
    const { width, height, columns } = explorerAtlas
    const smoothing = ctx.imageSmoothingEnabled
    ctx.imageSmoothingEnabled = false
    function blit(i, base) {
      ctx.drawImage(image, i % columns * width, Math.floor(i / columns) * height,
        width, height, cx - width / 2, base, width, height)
    }
    blit(legs * 8 + direction, Math.round(y) - 28)
    blit(explorerAtlas.upper + upper * 16 + (pose.held ? 8 : 0) + direction, cy - 48)
    ctx.imageSmoothingEnabled = smoothing
    const patch = project(around(gesture.head, 0, 1.978, 0, 1.495))
    // The tilted face shield rises under the patch during the arm pump.
    if (gesture.kind === 'cheer' && direction >= 3 && direction <= 5) patch.y -= 2
    const color = ctx.fillStyle
    ctx.fillStyle = '#784528'
    ctx.fillRect(patch.x - 3, patch.y - 1, 6, 3)
    ctx.fillStyle = colors[pose.tint] ?? colors[0]
    ctx.fillRect(patch.x - 2, patch.y - 1, 4, 2)
    ctx.fillStyle = '#fff6c5'
    ctx.fillRect(patch.x - 2, patch.y - 1, 1, 1)
    ctx.fillStyle = color
  }
  return { handX: hand.x, handY: hand.y, behind: direction === 0 || direction >= 6 }
}
