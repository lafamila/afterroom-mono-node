import { walls, wallHeight } from './walls.mjs'

// Convert normalized wall coordinates to metres. A dot needs paint too.
// Clip the final segment so neither input frequency nor screen size changes its reach.
export function meterPaint(room, wall, points, remaining) {
  if (remaining <= 0) return { points: [], remaining: 0 }
  const width = walls(room)[wall].length
  const height = wallHeight(room)
  let used = 0
  for (let i = 1; i < points.length; i++) {
    const [u, v] = points[i - 1]
    const du = points[i][0] - u
    const dv = points[i][1] - v
    const length = Math.hypot(du * width, dv * height)
    if (used + length >= remaining) {
      const fraction = (remaining - used) / length
      return { points: [...points.slice(0, i), [u + fraction * du, v + fraction * dv]], remaining: 0 }
    }
    used += length
  }
  const left = remaining - Math.max(0.04, used)
  return { points, remaining: left < 1e-8 ? 0 : left }
}
