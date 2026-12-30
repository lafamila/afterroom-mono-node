import { FLOOR, partition, doorShape, wallHeight, walls } from '../walls.mjs'
import { randomFrom, Tiles } from './surfaces.mjs'

export const Material = { plain: -1, lit: -2, shadow: -3, glow: -4, beam: -5, diffuser: -6, spill: -7, paint: -8 }
const { plain, lit, glow, beam, diffuser, spill } = Material
const UP = [0, 1, 0]
const X = [1, 0, 0]
const Z = [0, 0, 1]
const scale = (v, k) => v.map(c => c * k)
export const rgb = hex => [hex >> 16, (hex >> 8) & 255, hex & 255].map(value => value / 255)

export class Mesh {
  vertices = []
  indices = []

  // Origin is the centre of the face, u points right, v points up.
  face(center, u, v, normal, color, layer = plain, repeat = [1, 1], offset = [0, 0], shade = null) {
    const start = this.vertices.length / 12
    const [nx, ny] = shade
      ? [Math.ceil(Math.hypot(...u) * 3.5), Math.ceil(Math.hypot(...v) * 3.5)]
      : [1, 1]
    for (let iy = 0; iy <= ny; iy++) {
      for (let ix = 0; ix <= nx; ix++) {
        const a = ix / nx, b = iy / ny
        const p = center.map((x, i) => x + u[i] * (a - .5) + v[i] * (b - .5))
        const factor = shade ? shade(...p) : 1
        this.vertices.push(...p, ...normal, ...scale(color, factor),
          a * repeat[0] + offset[0], (1 - b) * repeat[1] + offset[1], layer)
        if (!ix || !iy) continue
        const k = start + iy * (nx + 1) + ix
        this.indices.push(k - nx - 2, k - nx - 1, k, k - nx - 2, k, k - 1)
      }
    }
  }
}

// Local +Z points into the room. This works for doors on any orthogonal wall.
function frame(mesh, x, z, yaw = 0) {
  const c = Math.cos(yaw), s = Math.sin(yaw)
  const right = [c, 0, s], normal = [-s, 0, c]
  const point = (u, y, v) => [x + c * u - s * v, y, z + s * u + c * v]
  const face = (u, y, v, w, h, color, layer, repeat, offset, shade) => {
    mesh.face(point(u, y, v), scale(right, w), scale(UP, h), normal, color, layer, repeat, offset, shade)
  }
  const flat = (u, y, v, w, d, color, layer) => {
    mesh.face(point(u, y, v), scale(right, w), scale(normal, -d), UP, color, layer)
  }
  const box = (u, y, v, w, h, d, color, layer) => {
    const a = scale(right, w), b = scale(UP, h), t = scale(normal, d)
    face(u, y, v + d / 2, w, h, color, layer)
    mesh.face(point(u, y, v - d / 2), scale(a, -1), b, scale(normal, -1), color, layer)
    for (const side of [-1, 1]) {
      mesh.face(point(u + side * w / 2, y, v), scale(t, -side), b, scale(right, side), color, layer)
      mesh.face(point(u, y + side * h / 2, v), a, scale(t, -side), scale(UP, side), color, layer)
    }
  }
  return { point, face, flat, box }
}

const themes = [
  // paper, floor, ceiling, skirting, light, wall material, floor material
  [0xf5da89, 0xa68c58, 0xbcb89e, 0x514531, 0xffebb3, Tiles.paper, Tiles.carpet],
  [0xc0c9ac, 0x929883, 0xbec0b4, 0x434c42, 0xe6f6dc, Tiles.stripe, Tiles.vinyl],
  [0xe1af82, 0x97705b, 0xbdac97, 0x58362a, 0xffdda1, Tiles.stripe, Tiles.carpet],
  [0xc4c9c1, 0x828b8c, 0xb4b8ad, 0x374545, 0xd4ebf5, Tiles.metal, Tiles.vinyl],
  [0xd0b576, 0x8c7949, 0xb9ac91, 0x423021, 0xffedae, Tiles.paper, Tiles.carpet],
  [0xdcece2, 0xb9d4c2, 0xd6e5df, 0x385754, 0xe1fff0, Tiles.stripe, Tiles.vinyl],
]

const brass = rgb(0xc9ae6a), steel = rgb(0xa9aaa0)
const recess = .5

function makeDoor(mesh, effects, door, room, lights) {
  const { style, w, h } = doorShape(room, door)
  const { x, z, yaw } = door
  const { box, face, point, flat } = frame(mesh, x, z, yaw)
  const halo = frame(effects, x, z, yaw)
  const plate = rgb(0x24251c)
  const [body, trim, signal] = [
    [0xaf3020, 0x58271b, 0xff3913],
    [0x547373, 0x253d3e, 0x57d4c1],
    [0x965731, 0x563928, 0xffaa39],
    [0x707c88, 0x394351, 0x85cdff],
    [0x347c67, 0x264b3e, 0x85ffd5],
  ][style].map(rgb)
  const wooden = style === 2
  box(0, h + .052, .078, w + .19, .107, .155, trim, Tiles.metal)
  for (const side of [-1, 1]) {
    box(side * (w / 2 + .046), h / 2, .082, .092, h, .153, trim, Tiles.metal)
    box(side * (w / 2 + .069), h / 2, .161, .012, h, .009, scale(trim, 1.35))
  }
  if (door.locked) {
    box(0, h / 2, .037, w + .025, h, .074, plate)
  } else {
    // The floor continues to an opaque light well, sealed even at grazing angles.
    const core = signal.map(c => .23 + c * 1.1)
    face(0, h / 2, -recess, w, h, core, lit)
    for (const side of [-1, 1]) {
      const [sx, , sz] = point(side * w / 2, 0, -recess / 2)
      const jamb = frame(mesh, sx, sz, yaw + side * Math.PI / 2)
      jamb.face(0, h / 2, 0, recess + .02, h, signal, lit)
    }
    flat(0, h, -recess / 2, w, recess + .02, signal, lit)
    halo.face(w / 2 - .04, h / 2, .17, .49, h + .45, scale(signal, .46), glow)
    halo.flat(0, .008, .6, 2.3 * w, 2.2, scale(signal, .83), spill)
    halo.flat(w / 2 - .23, .008, 1.68, 1.65, 4.2, scale(signal, 1.23), beam)
  }

  // Swing away from the player around the left hinge. The door and all its
  // fittings share a frame, so even the widest leaf clears the camera.
  const swing = door.locked ? 0 : -.38
  const [cx, , cz] = point((Math.cos(swing) - 1) * w / 2, 0, .1 + Math.sin(swing) * w / 2)
  const leaf = frame(mesh, cx, cz, yaw + swing)
  leaf.box(0, h / 2 + .01, 0, w - .022, h - .046, .046, body, wooden ? Tiles.wood : Tiles.metal)
  if (!door.locked) leaf.face(0, .017, .015, w - .022, .034, signal.map(c => .33 + c * .9), lit)
  for (const y of [.25, 1.09, h - .24]) box(-w / 2 + .011, y, .145, .032, .125, .042, brass)
  if (wooden) {
    for (const [y, height] of [[.58, .66], [1.58, .87]]) {
      for (const side of [-1, 1]) {
        leaf.box(side * .372, y, .035, .037, height, .03, trim, Tiles.wood)
        leaf.box(0, y + side * height / 2, .035, .782, .037, .03, trim, Tiles.wood)
      }
    }
  } else if (style === 1) {
    leaf.box(0, .41, .034, .68, .32, .027, plate)
    for (let i = 0; i < 8; i++) leaf.box(0, .275 + i * .039, .052, .646, .023, .027, body)
  }
  const bar = style >= 3
  const latch = w / 2 - .115
  if (bar) {
    leaf.box(0, 1.72, .037, .77, .49, .033, trim)
    leaf.face(0, 1.72, .055, .69, .408, scale(signal, 1.38), Tiles.glass)
    leaf.box(0, .19, .036, .98, .24, .019, steel, Tiles.metal)
    for (const side of [-1, 1]) leaf.box(side * .44, .98, .053, .074, .204, .068, trim)
  } else {
    leaf.box(latch, 1, .037, .087, .223, .029, trim)
    leaf.box(latch, .934, .057, .015, .034, .019, plate)
  }
  const lampY = h + .252
  box(0, lampY, .085, .38, .15, .16, plate)
  box(0, lampY, .164, .304, .103, .06, signal, lit)
  face(0, lampY, .196, .266, .075, signal.map(c => .58 + c * .42), lit)
  halo.face(0, lampY, .206, 1.25, .82, scale(signal, .5), glow)
  lights.push([...point(.02, lampY, .38), .52, ...signal])
  const [hx, hy, hz] = bar ? leaf.point(0, 1.01, .112) : leaf.point(latch, 1.04, .117)
  return { id: door.id, locked: door.locked, bar, x: hx, y: hy, z: hz, yaw: yaw + swing }
}

export function roomGeometryKey(room) {
  let key = room.seed + ':' + room.id + ':' + room.goal
  for (const door of room.doors) key += ':' + door.id + (door.locked ? '!' : '')
  return key
}

// Wall surfaces and spray share the same opening, including a door that
// appears after the player has already drawn across its location.
function wallPanels(room, edge) {
  const { x, z, yaw, length } = edge
  const height = wallHeight(room), c = Math.cos(yaw), s = Math.sin(yaw)
  for (const door of room.doors) {
    if (door.locked || door.yaw !== yaw) continue
    const dx = door.x - x, dz = door.z - z
    if (Math.abs(dx * s - dz * c) > .001) continue
    const { w, h } = doorShape(room, door)
    const center = length / 2 + dx * c + dz * s
    const left = Math.max(0, center - w / 2), right = Math.min(length, center + w / 2)
    if (left < right) return [[0, left, 0, height], [left, right, h, height], [right, length, 0, height]]
  }
  return [[0, length, 0, height]]
}

export function buildRoom(room) {
  const random = randomFrom(room.seed)
  const mesh = new Mesh(), effects = new Mesh()
  const { cells, edges, inside } = partition(room.rects)
  const theme = room.goal ? 5 : room.theme % 5
  const [wall, carpet, ceiling, border, tint, paper, flooring] = themes[theme]
  const height = wallHeight(room)
  const lights = []
  // Bake soft contact falloff into a subdivided shell. Materials line up
  // across the partition because their UV origin is in world space.
  function floorOcclusion(x, _y, z) {
    let distance = 1
    for (const edge of edges) {
      const dx = Math.abs(edge.x - x), dz = Math.abs(edge.z - z)
      const horizontal = edge.yaw === 0 || edge.yaw === Math.PI
      const along = Math.max(0, (horizontal ? dx : dz) - edge.length / 2)
      distance = Math.min(distance, Math.hypot(along, horizontal ? dz : dx))
    }
    return 1 - .43 * Math.exp(-distance * 4.7)
  }
  function tile(x, z, w, d, y, n, color, material, size) {
    mesh.face([x, y, z], scale(X, w), scale(Z, -d), n, rgb(color), material, [w / size, d / size],
      [(x - w / 2) / size, (z - d / 2) / size], floorOcclusion)
  }
  for (const { x, z, w, d } of cells) {
    tile(x, z, w, d, 0, UP, carpet, flooring, 1.8)
    tile(x, z, w, d, height, [0, -1, 0], ceiling, Tiles.ceiling, 1.2)
  }
  for (const door of room.doors) {
    if (door.locked) continue
    const { w } = doorShape(room, door)
    const x = door.x + Math.sin(door.yaw) * recess / 2, z = door.z - Math.cos(door.yaw) * recess / 2
    tile(x, z, door.yaw ? recess : w, door.yaw ? w : recess, 0, UP, carpet, flooring, 1.8)
  }
  for (const edge of edges) {
    const { x, z, yaw, length } = edge
    const { face, box } = frame(mesh, x, z, yaw)
    const along = x * Math.cos(yaw) + z * Math.sin(yaw)
    const corners = edges.filter(e => Math.abs(Math.sin(yaw - e.yaw)) > .5)
    function occlusion(px, y, pz) {
      const fade = 1 - .31 * Math.exp(-y * 3) - .4 * Math.exp((y - height) * 5)
      let nearest = 2
      for (const corner of corners) {
        const dx = Math.abs(px - corner.x), dz = Math.abs(pz - corner.z)
        const vertical = Math.abs(Math.sin(corner.yaw)) > .5
        const outside = Math.max(0, (vertical ? dz : dx) - corner.length / 2)
        nearest = Math.min(nearest, Math.hypot(outside, vertical ? dx : dz))
      }
      return fade * (1 - .32 * Math.exp(-nearest * 3.6))
    }
    for (const [left, right, bottom] of wallPanels(room, edge)) {
      const width = right - left, center = (left + right - length) / 2
      if (width <= 0) continue
      face(center, (height + bottom) / 2, 0, width, height - bottom, rgb(wall), paper,
        [width / 1.82, (height - bottom) / 1.82], [(along + left - length / 2) / 1.82, 0], occlusion)
      if (bottom > 0) continue
      box(center, .069, .017, width, .138, .034, rgb(border), Tiles.metal)
      box(center, .139, .021, width, .014, .047, rgb(0x988668))
      if (theme === 1 || theme === 3) {
        face(center, .516, .003, width, 1.028, rgb(theme === 1 ? 0x869b82 : 0x6e8383), Tiles.metal)
        box(center, 1.03, .02, width, .055, .048, rgb(border))
      }
    }
    box(0, height - .025, .015, length, .046, .039, rgb(border))
    const free = (u, clearance) => room.doors.every(door =>
      Math.hypot(door.x - x - Math.cos(yaw) * u, door.z - z - Math.sin(yaw) * u) > clearance)
    if (length > 2.4 && free(-.63, 1.1)) {
      box(-.63, .37, .016, .144, .099, .029, rgb(0xe6dba3))
      for (const dx of [-.026, .026]) box(-.63 + dx, .37, .034, .016, .041, .009, rgb(0x43372c))
    }
    if (length > 3.2 && random() < .57 && free(.76, 1.4)) {
      box(.76, 2.35, .012, .78, .29, .045, rgb(0x554f40))
      for (let n = 0; n < 8; n++) box(.76, 2.23 + n * .034, .035, .748, .018, .038, rgb(0xb9b29e))
    }
  }

  const fixtures = frame(mesh, 0, 0)
  const halos = frame(effects, 0, 0)
  const nx = Math.max(1, Math.round(room.w / 3.2)), nz = Math.max(1, Math.round(room.d / 3.2))
  for (let ix = 0; ix < nx; ix++) {
    for (let iz = 0; iz < nz; iz++) {
      const x = Math.round(((ix + .5) / nx - .5) * room.w / .6) * .6
      const z = Math.round((((iz + .5) / nz - .5) * room.d - .3) / .6) * .6 + .3
      if (![-1, 1].every(s => inside(x + .61 * s, z - .31) && inside(x + .61 * s, z + .31))) continue
      const active = !lights.length || room.goal || random() > .16
      fixtures.box(x, height - .031, z, 1.204, .062, .609, rgb(0x7d7664))
      fixtures.flat(x, height - .065, z, 1.15, .54, active ? rgb(tint) : rgb(0xa6a597), active ? diffuser : Tiles.metal)
      if (!active) continue
      halos.flat(x, height - .07, z, 2.42, 1.74, scale(rgb(tint), .21), glow)
      lights.push([x, height - .13, z, .92 + random() * .24, ...rgb(tint)])
    }
  }
  const fixtureCount = lights.length
  const handles = room.doors.map(door => makeDoor(mesh, effects, door, room, lights))
  return { mesh, effects, lights, handles, fixtureCount }
}

// Each non-overlapping floor cell gets a clip rectangle in the same room-wide
// coordinates. This lets a stroke continue across seams but not an empty corner.
function floorBounds(room) {
  return partition(room.rects).cells.map(({ x, z, w, d }) => [
    (room.w - w) / 2 + x, (room.w + w) / 2 + x,
    (room.d - d) / 2 - z, (room.d + d) / 2 - z,
  ])
}

export function buildPaint(room) {
  const mesh = new Mesh(), edges = walls(room)
  const panels = edges.map(edge => wallPanels(room, edge))
  const radius = .073
  let floorCells
  for (const { wall, points } of room.paint) {
    const floor = wall === FLOOR
    const edge = edges[wall]
    if ((!floor && !edge) || !points.length) continue
    const length = floor ? room.w : edge.length
    const height = floor ? room.d : wallHeight(room)
    const normal = floor ? UP : [-edge.s, 0, edge.c]
    const bounds = floor ? (floorCells ??= floorBounds(room)) : panels[wall]
    let [u, v] = points[0]
    for (let i = points.length === 1 ? 0 : 1; i < points.length; i++) {
      const [nextU, nextV] = points[i]
      const x0 = u * length, x1 = nextU * length, y0 = v * height, y1 = nextV * height
      const dx = x1 - x0, dy = y1 - y0, size = Math.hypot(dx, dy)
      const tangent = size ? [dx/size, dy/size, size] : [1, 0, 0]
      const minX = Math.min(x0, x1) - radius, maxX = Math.max(x0, x1) + radius
      const minY = Math.min(y0, y1) - radius, maxY = Math.max(y0, y1) + radius
      for (const [a, b, low, high] of bounds) {
        if (maxX <= a || minX >= b || maxY <= low || minY >= high) continue
        const left = Math.max(a, minX), right = Math.min(b, maxX)
        const bottom = Math.max(low, minY), top = Math.min(high, maxY)
        const across = (left + right - length) / 2, up = (top + bottom) / 2
        const w = right - left, h = top - bottom
        // Sit just above carpet, or in front of the 3 mm metal wainscot
        // while staying behind trims and any doors revealed later.
        const center = floor
          ? [across, .003, height/2 - up]
          : [edge.x + across*edge.c - .007*edge.s, up, edge.z + across*edge.s + .007*edge.c]
        mesh.face(center,
          floor ? [w, 0, 0] : [edge.c*w, 0, edge.s*w],
          floor ? [0, 0, -h] : [0, h, 0],
          normal, tangent, Material.paint, [w, -h], [left - x0, top - y0])
      }
      u = nextU
      v = nextV
    }
  }
  return mesh
}
