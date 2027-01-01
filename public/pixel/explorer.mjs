// Two registered layers let the explorer keep walking during a hand signal.
// Poses use a shared floor origin. Only the source cells change at runtime.
const stride = 12
const signals = {
  point:    '12345555555555555555555555554321',
  despair:  '12345554555455545554555455554321',
  cheer:    '12345432123455432123455432123321',
  confused: '12233455555443222334555554433211',
  follow:   '12345432123454321234543212345431',
}
const names = Object.keys(signals)
export const explorerAtlas = {
  width:64, height:48, columns:32, stride,
  upper:(1 + stride*2 + 3)*8,
  poses:1 + stride*2 + names.length*5,
  top:51, hips:32,
}
export const explorerBounds = { width:30, height:47, below:2 }
const colors = ['#ffea98', '#70e7df', '#ff8068', '#d5a1ff', '#a5ec62', '#7cbaff']

// Shared attachment points for the sprite packer, the carried item and the
// strip of coloured tape. The hand belongs to the wearer in all eight views.
export function explorerPose(index, direction) {
  const walk = index > 0 && index <= stride*2
  const step = walk ? (index-1) % stride : 0
  const run = walk && index > stride
  const signal = index - 1 - stride*2
  const kind = names[Math.floor(signal/5)]
  const level = kind ? signal%5 + 1 : 0
  const view = Math.abs(direction-4)
  const facing = Math.sign(4-direction)
  const bob = walk ? (run ? [0,-2,-1,1,3,2] : [0,-1,-1,0,1,1])[step%6] : 0
  const bend = kind === 'despair' ? Math.round(level * .6) : 0
  const sway = walk && view !== 2 && step%6 !== 0 ? (step < 6 ? 1 : -1) * Math.sign(view-2) : 0
  const lift = bob - bend + (kind === 'cheer' ? Math.round(level/3) : 0)
  const lean = run ? facing*2 : 0
  const hx = sway + facing + lean + (kind === 'confused' ? Math.round(level/3) : 0)
  const hy = -45 - lift + (bend ? 2 : 0)
  const gripX = [13,13,12,-6,-12,-13,-15,-14][direction] + sway
  const gripY = [-18,-17,-16,-15,-15,-16,-17,-18][direction] - lift
  return { kind, level, view, facing, walk, run, step, bend, lift, sway, lean, hx, hy, gripX, gripY }
}

export function drawExplorer(ctx, image, pose, x, y) {
  const direction = Math.round(pose.yaw * 4 / Math.PI) & 7
  const step = Math.round((pose.phase || 0) * stride / (2*Math.PI)) % stride
  const motion = pose.moving ? 1 + (step + stride) % stride + (pose.running ? stride : 0) : 0
  const sequence = signals[pose.emote]
  const upper = sequence && pose.progress > 0 && pose.progress < 1
    ? 2*stride + names.indexOf(pose.emote)*5 + Number(sequence[Math.floor(pose.progress*sequence.length)])
    : motion
  const frame = explorerPose(upper, direction)
  const cx = Math.round(x), cy = Math.round(y)
  if (ctx) {
    const { width, height, columns } = explorerAtlas
    const smoothing = ctx.imageSmoothingEnabled
    ctx.imageSmoothingEnabled = false
    function blit(i, base) {
      ctx.drawImage(image, i % columns * width, Math.floor(i / columns) * height,
        width, height, cx - width/2, cy - base, width, height)
    }
    const legs = motion || (frame.bend ? 2*stride + frame.bend : 0)
    blit(legs * 8 + direction, explorerAtlas.hips)
    blit(explorerAtlas.upper + upper*16 + (pose.held ? 8 : 0) + direction, explorerAtlas.top)
    ctx.imageSmoothingEnabled = smoothing
    const patchX = cx + frame.hx + (frame.facing || 1)*4
    const patchY = cy + frame.hy + 6 + (frame.kind === 'confused' && frame.level>3 ? frame.facing || 1 : 0)
    const original = ctx.fillStyle
    ctx.fillStyle = '#7c351e'
    ctx.fillRect(patchX-3, patchY-1, 6, 4)
    ctx.fillStyle = colors[pose.tint] ?? colors[0]
    ctx.fillRect(patchX-2, patchY, 4, 2)
    ctx.fillStyle = '#fff6c5'
    ctx.fillRect(patchX-2, patchY, 1, 1)
    ctx.fillStyle = original
  }
  return { handX:cx+frame.gripX, handY:cy+frame.gripY, behind:direction === 0 || direction >= 6 }
}
