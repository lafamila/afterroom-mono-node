import { clamp, distance, kinds, reachable } from '../rules.mjs'
import { FLOOR, paintPoint, walls } from '../walls.mjs'

export const tileX = 32, tileZ = 24, wallTop = 64
export const px = x => Math.round(x * tileX)
export const py = z => Math.round(z * tileZ)
export const wallDepth = edge => edge.c === 1 ? wallTop : edge.s ? 24 : 19

// Use one scale for the whole expedition, based on the 18 m practice hall.
// A room's own bounds only determine centring and camera travel.
const referenceSize = 18
export function fieldView(room, player, width, height, touch) {
  const fit = Math.min((width - 32) / (px(referenceSize) + 72), (height - 70) / (py(referenceSize) + 105))
  const scale = touch ? clamp(Math.min(width, height) / 212, 1.5, 2.5)
    : clamp(Math.round(fit * 8) / 8, Math.max(1.5, width / 970), 4)
  const w = Math.ceil(width / scale), h = Math.ceil(height / scale)
  const side = px(room.w / 2) + 36
  const top = -py(room.d / 2) - wallTop - 23
  const bottom = py(room.d / 2) + (touch ? 85 : 52)
  function offset(value, min, max, size) {
    return Math.round(size > max - min ? (size - max - min) / 2 : clamp(size / 2 - value, size - max, -min))
  }
  return {
    w, h,
    x:offset(px(player.x), -side, side, w),
    y:offset(py(player.z) - 15, top, bottom, h),
  }
}

// Walk in screen directions. Facing is independent of the previous FPS yaw.
export function pixelMotion(keys, stickX, stickY) {
  const down = (a, b) => +(keys.has(a) || keys.has(b))
  const x = clamp(down('KeyD', 'ArrowRight') - down('KeyA', 'ArrowLeft') + stickX, -1, 1)
  const z = clamp(down('KeyS', 'ArrowDown') - down('KeyW', 'ArrowUp') + stickY, -1, 1)
  if (Math.hypot(x, z) < .12) return { x:0, z:0, yaw:null }
  return { x, z, yaw:Math.atan2(x, -z) }
}

export function faceTarget(game, player) {
  let best = Infinity, target
  const s = Math.sin(player.yaw), c = Math.cos(player.yaw)
  for (const item of [...game.objects, ...game.room.doors, ...game.players]) {
    if (!reachable(game.room, player, item)) continue
    const peer = !item.kind && 'name' in item
    if (peer && game.sharing) continue
    const dx = item.x - player.x, dz = item.z - player.z
    const d = distance(item, player)
    const forward = dx * s - dz * c, across = Math.abs(dx * c + dz * s)
    const width = peer ? .35 : item.kind ? kinds[item.kind].radius : .62
    if (peer && d < .25 || forward < d * .54 || across > width + .32) continue
    const score = d + 1.7 * across - width * .45
    if (score < best) { best = score; target = item }
  }
  return target
}

// Place existing 3D spray coordinates on the floor or on a cutaway wall.
export function markPosition(room, wall, u, v) {
  const point = paintPoint(room, wall, u, v)
  if (!point) return null
  let x = px(point.x), y = py(point.z)
  if (wall !== FLOOR) {
    const edge = walls(room)[wall]
    const depth = Math.round(2 + v * (wallDepth(edge) - 5))
    x += depth * edge.s
    y -= depth * edge.c
  }
  return { x, y }
}
