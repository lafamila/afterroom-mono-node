import test from 'node:test'
import assert from 'node:assert/strict'
import { buildRoom, Material, roomGeometryKey } from '../public/graphics/architecture.mjs'
import { TextLayer } from '../public/graphics/surfaces.mjs'
import { doorShape } from '../public/walls.mjs'
import { handlePress } from '../public/scene.mjs'

const front = { id: '3-0', x: 0, z: -5, yaw: 0 }
const right = { id: '3-1', x: 5, z: 0, yaw: Math.PI / 2 }
const room = (doors) => ({
  id: 3,
  w: 10,
  d: 10,
  seed: 4,
  theme: 0,
  rects: [{ x: 0, z: 0, w: 10, d: 10 }],
  doors,
})

function vertices(mesh, match) {
  const points = []
  for (let i = 0; i < mesh.vertices.length; i += 12) {
    const [x, y, z] = mesh.vertices.slice(i, i + 3)
    if (match(mesh.vertices[i + 11], x, y, z)) points.push(mesh.vertices.slice(i, i + 12))
  }
  return points
}

test('only unlocked doors emit under-door and side light, across all five styles', () => {
  for (let i = 0; i < 5; i++) {
    const base = { ...room([front]), seed: i, goal: i === 4 }
    const unlocked = buildRoom(base)
    const locked = buildRoom({ ...base, doors: [{ ...front, locked: true }] })
    const seam = (layer, x, y) => layer === Material.lit && y < 2.25
    const spill = (layer, x, y) =>
      layer === Material.beam || layer === Material.spill || (layer === Material.glow && y < 1)
    const lamp = (layer, x, y) => layer === Material.lit && y >= 2.25
    assert.deepEqual(vertices(locked.mesh, seam), [])
    assert.deepEqual(vertices(locked.effects, spill), [])
    assert.ok(vertices(unlocked.mesh, seam).length >= 8)
    assert.ok(vertices(unlocked.effects, (layer) => layer === Material.spill).length)
    assert.ok(vertices(unlocked.effects, (layer) => layer === Material.beam).length)
    assert.deepEqual(vertices(locked.mesh, lamp), vertices(unlocked.mesh, lamp))
    assert.deepEqual(locked.lights, unlocked.lights)
    assert.equal(vertices(unlocked.mesh, (layer) => layer >= TextLayer.board).length, 0)
  }
})

test('the handle follows the leaf into a fully lit recess on every wall', () => {
  const left = { ...right, id: '3-2', x: -5, yaw: -Math.PI / 2 }
  for (const door of [front, right, left]) {
    const c = Math.cos(door.yaw), s = Math.sin(door.yaw)
    const depth = (x, z) => (z - door.z) * c - (x - door.x) * s
    for (let i = 0; i < 5; i++) {
      const base = { ...room([door]), seed: i, goal: i === 4 }
      const { w, h, style } = doorShape(base, door)
      const shut = buildRoom({ ...base, doors: [{ ...door, locked: true }] }).handles[0]
      const { mesh, handles: [ajar] } = buildRoom(base)
      assert.equal(shut.bar, style >= 3)
      assert.equal(shut.id, door.id)
      assert.equal(shut.yaw, door.yaw)
      assert.ok(ajar.yaw < door.yaw)
      assert.ok(depth(ajar.x, ajar.z) < depth(shut.x, shut.z) - .15)
      const light = vertices(mesh, (layer, x, y, z) => layer === Material.lit && depth(x, z) < -.4)
      for (const side of [-1, 1]) for (const end of [0, h]) {
        assert.ok(light.some(([x, y, z]) => Math.abs(y - end) < 1e-6 &&
          ((x - door.x) * c + (z - door.z) * s) * side >= w / 2 - 1e-6),
        'opaque light fills all four corners behind the leaf')
      }
    }
  }
})

test('a blocked lever hits the stop, rattles, then springs back to rest', () => {
  assert.equal(handlePress(-.01), 0)
  assert.equal(handlePress(0), 0)
  assert.ok(handlePress(.05) > 0 && handlePress(.05) < 1)
  assert.equal(handlePress(.1), 1)
  assert.ok(handlePress(.17) > .7 && handlePress(.17) < 1)
  assert.ok(handlePress(.34) < handlePress(.3))
  assert.ok(Math.abs(handlePress(.38)) < .001)
  assert.equal(handlePress(.46), 0)
  assert.equal(handlePress(3), 0)
})

test('revealing another door preserves the style of a visible side door and the ceiling illumination', () => {
  const before = buildRoom(room([right]))
  const after = buildRoom(room([front, right]))
  const jamb = (layer, x, y, z) => x > 4.7 && x < 4.95 && Math.abs(z) < 0.7 && y < 2.6
  assert.ok(vertices(before.mesh, jamb).length)
  assert.deepEqual(vertices(before.mesh, jamb), vertices(after.mesh, jamb))
  assert.deepEqual(before.lights.slice(0, -1), after.lights.slice(0, -2))
})

test('room geometry cache responds to reveals and lock changes but not to new snapshots of identical doors', () => {
  const a = room([right])
  const visible = roomGeometryKey(a)
  assert.equal(visible, roomGeometryKey(structuredClone(a)))
  assert.notEqual(visible, roomGeometryKey(room([front])))
  a.doors.push({ ...front, locked: true })
  const closed = roomGeometryKey(a)
  assert.notEqual(visible, closed)
  a.doors[1].locked = false
  assert.notEqual(closed, roomGeometryKey(a))
})
