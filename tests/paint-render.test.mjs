import assert from 'node:assert/strict'
import test from 'node:test'
import {
  FLOOR,
  aimAtSurface,
  paintHit,
  paintPoint,
  paintSize,
  aimAtWall,
  wallHeight,
  wallHit,
  wallPoint,
  walls,
} from '../public/walls.mjs'
import { buildPaint, Material } from '../public/graphics/architecture.mjs'

const room = { w: 10, d: 8, rects: [{ x: 0, z: 0, w: 10, d: 8 }], doors: [], theme: 0, seed: 0 }
const eye = { x: 0, y: 1.62, z: 0 }
const nearly = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-8, actual + ' vs ' + expected)

test('four walls have distinct IDs, viewer-relative UVs and reversible world coordinates', () => {
  const visited = new Set()
  for (const edge of walls(room)) {
    const hit = wallHit(room, eye, { x: edge.s, y: 0, z: -edge.c })
    visited.add(hit.wall)
    nearly(hit.u, 0.5)
    nearly(hit.v, eye.y / wallHeight(room))
    const point = wallPoint(room, hit.wall, 0.8, 0.61)
    const projected = wallHit(room, eye, { x: point.x, y: point.y - eye.y, z: point.z })
    assert.equal(projected.wall, hit.wall)
    nearly(projected.u, 0.8)
    nearly(projected.v, 0.61)
    nearly(point.x, edge.x + edge.length * 0.3 * edge.c)
    nearly(point.z, edge.z + edge.length * 0.3 * edge.s)
  }
  assert.equal(visited.size, 4)
})

test('the closest visible wall blocks projections into other arms of a cross-shaped room', () => {
  const cross = {
    ...room,
    rects: [
      { x: 0, z: 0, w: 12, d: 4 },
      { x: 0, z: 0, w: 4, d: 12 },
    ],
  }
  const hit = wallHit(cross, { ...eye, x: -5 }, { x: 5, y: 0, z: -5 })
  nearly(hit.x, -3)
  nearly(hit.z, -2)
  assert.equal(wallHit(cross, { ...eye, x: -5 }, { x: 5, y: 18, z: -5 }), null)
})

test('visible doors, frames and lights reject paint, including after a reveal', () => {
  const stage = { ...room, doors: [] }
  const direction = { x: 0, y: 0, z: -1 }
  const hit = wallHit(stage, eye, direction)
  const mural = { wall: hit.wall, points: [[hit.u, hit.v]] }
  const initial = buildPaint({ ...stage, paint: [mural] })
  assert.ok(initial.indices.length)
  for (const locked of [true, false]) {
    stage.doors = [{ x: 0, z: -4, yaw: 0, locked }]
    assert.equal(wallHit(stage, eye, direction), null)
    assert.equal(wallPoint(stage, hit.wall, hit.u, hit.v), null)
    assert.equal(wallPoint(stage, hit.wall, 0.559, hit.v), null)
    assert.equal(wallPoint(stage, hit.wall, 0.5, 2.43 / wallHeight(room)), null)
    assert.ok(wallPoint(stage, hit.wall, 0.63, hit.v))
    const painted = buildPaint({ ...stage, paint: [mural] })
    if (locked) assert.deepEqual(painted, initial)
    else assert.equal(painted.indices.length, 0, 'old wall paint must not float in an open doorway')
  }
  const across = { wall: hit.wall, points: [[.35, .5], [.65, .5]] }
  const { vertices } = buildPaint({ ...stage, paint: [across] })
  const xs = vertices.filter((_, i) => i % 12 === 0)
  assert.ok(xs.some(x => x < -1) && xs.some(x => x > 1), 'paint remains on both sides of a reveal')
  assert.ok(xs.every(x => Math.abs(x) > .5))
})

test('aiming inverts the WebGL projection for portrait and landscape views', () => {
  for (const aspect of [390 / 844, 16 / 9]) {
    const camera = { ...eye, yaw: -0.48, pitch: 0.12 }
    const hit = aimAtWall(room, camera, aspect, 0.08, 0.09)
    const { yaw, pitch } = camera
    const dx = hit.x - camera.x,
      dy = hit.y - camera.y,
      dz = hit.z - camera.z
    const side = dx * Math.cos(yaw) + dz * Math.sin(yaw)
    const ahead = dx * Math.sin(yaw) - dz * Math.cos(yaw)
    const up = dy * Math.cos(pitch) - ahead * Math.sin(pitch)
    const depth = dy * Math.sin(pitch) + ahead * Math.cos(pitch)
    const lens = Math.min(1.5, 1.56 * aspect)
    nearly((side * lens) / aspect / depth, 0.08)
    nearly((up * lens) / depth, 0.09)
  }
})

test('invalid hits, points outside wall bounds and rays through floor or ceiling are rejected', () => {
  for (const values of [
    [-1, 0.5, 0.5],
    [0.3, 0.5, 0.5],
    [99, 0, 0],
    [0, NaN, 0.5],
    [1, 0.5, Infinity],
    [0, -0.01, 0.3],
    [0, 0.4, 1.01],
  ]) {
    assert.equal(wallPoint(room, ...values), null)
  }
  for (const y of [-1, 0, 1]) assert.equal(wallHit(room, eye, { x: 0, y, z: 0 }), null)
  assert.equal(wallHit(room, eye, { x: Infinity, y: 0, z: 1 }), null)
  assert.equal(aimAtWall(room, { ...eye, yaw: 0 }, 1, 0, -1.1), null)
})

test('paint capsules stay on the wall in front of the wainscot with no spill past corners', () => {
  const { wall } = wallHit(room, eye, { x: 0, y: 0, z: -1 })
  const points = [
    [0, 0],
    [0.2, 0.27],
    [0.2, 0.27],
    [1, 1],
  ]
  const mesh = buildPaint({
    ...room,
    paint: [
      { wall, points },
      { wall, points: [[0.8, 0.8]] },
    ],
  })
  assert.equal(mesh.indices.length, 4 * 6)
  assert.ok(mesh.vertices.every(Number.isFinite))
  for (let i = 0; i < mesh.vertices.length; i += 12) {
    const [x, y, z] = mesh.vertices.slice(i, i + 3)
    assert.ok(x >= -5 && x <= 5)
    assert.ok(y >= 0 && y <= wallHeight(room))
    nearly(z, -4 + 0.007)
    assert.equal(mesh.vertices[i + 11], Material.paint)
  }
})

const crossRoom = {
  ...room,
  w: 12,
  d: 12,
  rects: [
    { x: 0, z: 0, w: 12, d: 4 },
    { x: 0, z: 0, w: 4, d: 12 },
  ],
}

test('the floor is a separate paint surface with horizontal x and inverted z axes', () => {
  assert.equal(FLOOR, -1)
  assert.deepEqual(paintSize(room, FLOOR), [10, 8])
  const down = { x: 0, y: -1, z: 0 }
  assert.equal(wallHit(room, eye, down), null)
  const hit = paintHit(room, eye, down)
  assert.deepEqual(hit, { wall: FLOOR, u: 0.5, v: 0.5, x: 0, y: 0, z: 0 })
  assert.deepEqual(paintPoint(room, FLOOR, 0.25, 0.75), { x: -2.5, y: 0, z: -2 })
  assert.deepEqual(paintHit(room, eye, { x: -2.5, y: -1.62, z: -2 }), {
    wall: FLOOR,
    u: 0.25,
    v: 0.75,
    x: -2.5,
    y: 0,
    z: -2,
  })
  const wall = wallHit(room, eye, { x: 0, y: -0.1, z: -1 })
  assert.deepEqual(paintHit(room, eye, { x: 0, y: -0.1, z: -1 }), wall)
  assert.deepEqual(paintSize(room, wall.wall), [10, wallHeight(room)])
  assert.equal(paintHit(room, eye, { x: 0, y: 1, z: 0 }), null)
  for (const [u, v] of [
    [NaN, 0.5],
    [0.2, 1.1],
    [-0.1, 0.4],
    [0.5, Infinity],
  ])
    assert.equal(paintPoint(room, FLOOR, u, v), null)
})

test('a nearer wall or door blocks paint aimed at a more distant floor', () => {
  const origin = { ...eye, x: -5 }
  const direction = { x: 5, y: -1.62, z: -5 }
  const hit = paintHit(crossRoom, origin, direction)
  assert.notEqual(hit.wall, FLOOR)
  nearly(hit.x, -3)
  nearly(hit.z, -2)
  assert.equal(paintPoint(crossRoom, FLOOR, 0.1, 0.1), null)
  const door = { x: -3, z: -2, yaw: 0, locked: true }
  const blocked = { ...crossRoom, doors: [door] }
  assert.equal(paintHit(blocked, origin, direction), null)
  assert.equal(paintPoint(blocked, FLOOR, 0.25, 0.5 + 1.97 / 12), null)
  assert.equal(paintHit(room, eye, { x: 0, y: -1, z: NaN }), null)
})

test('desktop and portrait floor targets round-trip through camera perspective', () => {
  for (const aspect of [390 / 844, 16 / 9]) {
    const camera = { ...eye, yaw: 0.39, pitch: -1.1 }
    const hit = aimAtSurface(room, camera, aspect, 0.18, -0.24)
    assert.equal(hit.wall, FLOOR)
    assert.equal(aimAtWall(room, camera, aspect, 0.18, -0.24), null)
    const { yaw, pitch } = camera
    const side = hit.x * Math.cos(yaw) + hit.z * Math.sin(yaw)
    const ahead = hit.x * Math.sin(yaw) - hit.z * Math.cos(yaw)
    const up = -camera.y * Math.cos(pitch) - ahead * Math.sin(pitch)
    const depth = -camera.y * Math.sin(pitch) + ahead * Math.cos(pitch)
    const lens = Math.min(1.5, 1.56 * aspect)
    nearly((side * lens) / aspect / depth, 0.18)
    nearly((up * lens) / depth, -0.24)
  }
})

test('floor strokes use the same metre-scale brush and clip at the actual concave boundary', () => {
  const mesh = buildPaint({ ...crossRoom, paint: [{ wall: FLOOR, points: [[0.25, 0.5 + 1.99 / 12]] }] })
  assert.ok(mesh.indices.length >= 6)
  const xs = [],
    zs = []
  for (let i = 0; i < mesh.vertices.length; i += 12) {
    const [x, y, z] = mesh.vertices.slice(i, i + 3)
    assert.ok(y > 0 && y < 0.005, 'above carpet and below shadows')
    assert.ok(z >= -2 && z <= 2)
    assert.deepEqual(mesh.vertices.slice(i + 3, i + 6), [0, 1, 0])
    assert.equal(mesh.vertices[i + 11], Material.paint)
    xs.push(x)
    zs.push(z)
  }
  nearly(Math.max(...xs) - Math.min(...xs), 0.146)
  nearly(Math.min(...zs), -2)
  nearly(Math.max(...zs), -1.99 + 0.073)
})

test('floor segments can cross internal seams without changing orientation or drawing outside the floor', () => {
  const points = [
    [0.2, 0.5],
    [0.65, 0.5],
    [0.65, 0.5],
  ]
  const mesh = buildPaint({ ...crossRoom, paint: [{ wall: FLOOR, points }] })
  assert.ok(mesh.indices.length >= 12)
  for (let i = 0; i < mesh.vertices.length; i += 12) {
    const [x, y, z] = mesh.vertices.slice(i, i + 3)
    const [u, v] = mesh.vertices.slice(i + 9, i + 11)
    const start = mesh.vertices[i + 8] === 0 ? 1.8 : -3.6
    nearly(u, x - start)
    nearly(v, -z)
    assert.ok(y > 0)
  }
})
