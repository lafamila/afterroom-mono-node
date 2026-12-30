// Split the union along all rectangle boundaries. Shared edges are internal,
// so no overlapping floors, phantom walls or gaps at a T-junction.
export function partition(rects) {
  const cuts = (axis, span) =>
    Array.from(new Set(rects.flatMap((r) => [r[axis] - r[span] / 2, r[axis] + r[span] / 2]))).sort(
      (a, b) => a - b,
    )
  const xs = cuts('x', 'w'),
    zs = cuts('z', 'd')
  const cells = [],
    edges = []
  const inside = (x, z) => rects.some((r) => Math.abs(x - r.x) < r.w / 2 && Math.abs(z - r.z) < r.d / 2)
  for (let i = 1; i < xs.length; i++) {
    const x = (xs[i] + xs[i - 1]) / 2,
      w = xs[i] - xs[i - 1]
    for (let j = 1; j < zs.length; j++) {
      const z = (zs[j] + zs[j - 1]) / 2,
        d = zs[j] - zs[j - 1]
      if (!inside(x, z)) continue
      cells.push({ x, z, w, d })
      for (const sign of [-1, 1]) {
        if (!inside(x + sign * (w / 2 + 0.001), z))
          edges.push({ x: x + (sign * w) / 2, z, yaw: (sign * Math.PI) / 2, length: d })
        if (!inside(x, z + sign * (d / 2 + 0.001)))
          edges.push({ x, z: z + (sign * d) / 2, yaw: sign < 0 ? 0 : Math.PI, length: w })
      }
    }
  }
  return { cells, edges, inside }
}

export function doorShape(room, door) {
  // A wall slot remains stable even when new doors appear.
  const slot = door.yaw === 0 ? 0 : door.yaw > 0 ? 1 : 2
  const style = room.goal ? 4 : (slot + (room.seed >>> 0)) % 4
  return { style, w: [1.03, 1.13, 1.04, 1.16, 1.18][style], h: [2.18, 2.12, 2.24, 2.14, 2.2][style] }
}

export function wallHeight(room) {
  return [2.85, 3.02, 2.88, 3.2, 2.82, 3.24][room.goal ? 5 : (room.theme ?? 0) % 5]
}

const layouts = new WeakMap()
export function walls(room) {
  if (!layouts.has(room.rects)) {
    const { edges } = partition(room.rects)
    layouts.set(
      room.rects,
      edges.map((edge) => ({
        ...edge,
        c: Math.round(Math.cos(edge.yaw)),
        s: Math.round(Math.sin(edge.yaw)),
      })),
    )
  }
  return layouts.get(room.rects)
}

function covered(room, edge, x, y, z) {
  return room.doors.some((door) => {
    if (door.yaw !== edge.yaw || Math.abs((x - door.x) * edge.s - (z - door.z) * edge.c) > 0.001) return false
    const { w, h } = doorShape(room, door)
    const offset = Math.abs((x - door.x) * edge.c + (z - door.z) * edge.s)
    return (offset <= w / 2 + 0.095 && y <= h + 0.106) || (offset <= 0.19 && Math.abs(y - h - 0.252) <= 0.075)
  })
}

// u runs left to right when facing the wall; v goes from floor to ceiling.
export function wallPoint(room, wall, u, v) {
  if (
    !Number.isInteger(wall) ||
    !Number.isFinite(u) ||
    !Number.isFinite(v) ||
    u < 0 ||
    u > 1 ||
    v < 0 ||
    v > 1
  )
    return null
  const edge = walls(room)[wall]
  if (!edge) return null
  const along = (u - 0.5) * edge.length
  const x = edge.x + edge.c * along,
    z = edge.z + edge.s * along
  const y = v * wallHeight(room)
  return covered(room, edge, x, y, z) ? null : { x, y, z }
}

export const FLOOR = -1

export function paintSize(room, wall) {
  if (wall === FLOOR) return [room.w, room.d]
  const edge = Number.isInteger(wall) && walls(room)[wall]
  return edge ? [edge.length, wallHeight(room)] : null
}

export function paintPoint(room, wall, u, v) {
  if (wall !== FLOOR) return wallPoint(room, wall, u, v)
  if (!Number.isFinite(u) || !Number.isFinite(v) || u < 0 || u > 1 || v < 0 || v > 1) return null
  const x = (u - 0.5) * room.w,
    z = (0.5 - v) * room.d
  if (!room.rects.some((r) => Math.abs(x - r.x) <= r.w / 2 && Math.abs(z - r.z) <= r.d / 2)) return null
  for (const door of room.doors) {
    const dx = x - door.x,
      dz = z - door.z
    const c = Math.cos(door.yaw),
      s = Math.sin(door.yaw)
    const depth = dz * c - dx * s
    if (depth >= 0 && depth <= 0.16 && Math.abs(dx * c + dz * s) <= doorShape(room, door).w / 2 + 0.095)
      return null
  }
  return { x, y: 0, z }
}

export function wallHit(room, origin, direction) {
  return cast(room, origin, direction, false)
}

export function paintHit(room, origin, direction) {
  return cast(room, origin, direction, true)
}

function cast(room, origin, direction, floor) {
  if (![origin.x, origin.y, origin.z, direction.x, direction.y, direction.z].every(Number.isFinite))
    return null
  // A rejected doorway must still occlude the surface behind it.
  let closest = floor && direction.y < 0 && origin.y > 0 ? -origin.y / direction.y : Infinity,
    wall = FLOOR,
    u = 0
  for (const [index, edge] of walls(room).entries()) {
    const facing = direction.x * edge.s - direction.z * edge.c
    if (facing <= 0) continue
    const t = ((edge.x - origin.x) * edge.s - (edge.z - origin.z) * edge.c) / facing
    if (t <= 0 || t >= closest) continue
    const along =
      (origin.x + direction.x * t - edge.x) * edge.c + (origin.z + direction.z * t - edge.z) * edge.s
    if (Math.abs(along) > edge.length / 2 + 1e-7) continue
    closest = t
    wall = index
    u = Math.max(0, Math.min(1, 0.5 + along / edge.length))
  }
  if (!Number.isFinite(closest)) return null
  let v
  if (wall === FLOOR) {
    u = 0.5 + (origin.x + direction.x * closest) / room.w
    v = 0.5 - (origin.z + direction.z * closest) / room.d
  } else {
    v = (origin.y + direction.y * closest) / wallHeight(room)
  }
  const point = paintPoint(room, wall, u, v)
  return point && { wall, u, v, ...point }
}

export const lensFor = (aspect) => Math.min(1.5, 1.56 * aspect)

export function aimAtWall(room, camera, aspect, ndcX, ndcY) {
  return aim(room, camera, aspect, ndcX, ndcY, wallHit)
}

export function aimAtSurface(room, camera, aspect, ndcX, ndcY) {
  return aim(room, camera, aspect, ndcX, ndcY, paintHit)
}

function aim(room, camera, aspect, ndcX, ndcY, hit) {
  if (!Number.isFinite(aspect) || aspect <= 0 || Math.abs(ndcX) > 1 || Math.abs(ndcY) > 1) return null
  const lens = lensFor(aspect)
  // Undo the final-seconds view roll before casting an off-centre touch ray.
  const x = (ndcX * aspect) / lens, y = ndcY / lens
  const roll = camera.roll ?? 0
  const right = x * Math.cos(roll) + y * Math.sin(roll),
    up = y * Math.cos(roll) - x * Math.sin(roll)
  const c = Math.cos(camera.yaw),
    s = Math.sin(camera.yaw)
  const cp = Math.cos(camera.pitch ?? 0),
    sp = Math.sin(camera.pitch ?? 0)
  const forward = cp - sp * up
  const origin = { x: camera.x, y: camera.y ?? 1.62, z: camera.z }
  return hit(room, origin, {
    x: c * right + s * forward,
    y: sp + cp * up,
    z: s * right - c * forward,
  })
}
