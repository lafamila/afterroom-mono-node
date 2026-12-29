import assert from 'node:assert/strict'
import test from 'node:test'
import { aimAtWall, wallHeight, wallHit, wallPoint, walls } from '../public/walls.mjs'
import { buildPaint, Material } from '../public/graphics/architecture.mjs'

const room = { rects: [{ x: 0, z: 0, w: 10, d: 8 }], doors: [], theme: 0, seed: 0 }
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
  for (const locked of [true, false]) {
    stage.doors = [{ x: 0, z: -4, yaw: 0, locked }]
    assert.equal(wallHit(stage, eye, direction), null)
    assert.equal(wallPoint(stage, hit.wall, hit.u, hit.v), null)
    assert.equal(wallPoint(stage, hit.wall, 0.559, hit.v), null)
    assert.equal(wallPoint(stage, hit.wall, 0.5, 2.43 / wallHeight(room)), null)
    assert.ok(wallPoint(stage, hit.wall, 0.63, hit.v))
    assert.deepEqual(buildPaint({ ...stage, paint: [mural] }), initial)
  }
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
