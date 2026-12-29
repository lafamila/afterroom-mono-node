import test from 'node:test'
import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import {
  carriedPose,
  dyePalette,
  gait,
  grips,
  markPlayer,
  pivots,
  playerMaterial,
  playerPose,
  zones,
} from '../public/graphics/player.mjs'
import { kinds } from '../public/rules.mjs'

const { sockets } = JSON.parse(readFileSync(new URL('../public/models/player.json', import.meta.url), 'utf8'))
const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 0.0001, actual + ' ≠ ' + expected)

test('each portable prop meets the intended palm, fingers or handle at every facing', () => {
  const items = Object.keys(kinds).filter((k) => kinds[k].portable)
  assert.deepEqual(Object.keys(grips).sort(), items.sort())
  const contacts = {
    // Model-local contact Y and Z, then its required height in the hand.
    spray: [0.14179, 0, 1.105],
    mobile: [0.109375, 0, 1.105],
    notebook: [0, 0, 1.135],
    chalk: [0, 0, 1.135],
    clock: [0, 0.01, 1.135],
    radio: [0.387, -0.014, 1.105],
    chair: [0.89, -0.245, 1.105],
  }
  for (const kind of items)
    for (const yaw of [0, Math.PI / 2, Math.PI, -0.73]) {
      const body = { x: 1.7, y: 0.018, z: -2.1, yaw }
      const [x, y, z, direction, size] = carriedPose(body, grips[kind])
      assert.equal(direction, yaw)
      const [contactY, contactZ, handY] = contacts[kind]
      const dx = x - body.x,
        dz = z - body.z
      near(dx * Math.cos(yaw) - dz * Math.sin(yaw), kind === 'chair' ? -0.4 : -0.3)
      near(y + contactY * size - body.y, handY)
      near(dx * Math.sin(yaw) + dz * Math.cos(yaw) + contactZ * size, 0.345)
    }
})

test('swing alternates knees and the occupied right arm stays fixed through a full stride', () => {
  const a = gait(Math.PI / 2, 1, 1, true)
  const b = gait((3 * Math.PI) / 2, 1, 1, true)
  assert.ok(a[3] > a[1] && b[3] < b[1])
  for (let i = 0; i < 32; i++) {
    const phase = (i * Math.PI) / 16
    const held = gait(phase, 1, 0.4, true)
    const free = gait(phase, 1, 0.4, false)
    assert.deepEqual(held.slice(0, 6), free.slice(0, 6))
    assert.deepEqual(held.slice(6), [0, 0])
    assert.ok(held.every((angle) => Number.isFinite(angle) && Math.abs(angle) < 1.3))
  }
})

test('a long jump resets stride and the carried item uses the same smoothed origin as the player', () => {
  const person = { x: 1, z: 2, yaw: 0, held: { kind: 'radio' } }
  const still = playerPose(person, 1, undefined, sockets)
  const moving = playerPose({ ...person, z: 1.6 }, 1.07, still, sockets)
  assert.ok(moving.z > 1.6 && moving.z < 2)
  assert.ok(moving.weight > 0)
  const [x, y, z] = carriedPose(moving, moving.grip)
  near(x, moving.x + 0.3)
  near(y, moving.y + 0.7954)
  near(z, moving.z - 0.3562)
  const jumped = playerPose({ ...person, x: 8 }, 1.1, moving, sockets)
  assert.equal(jumped.x, 8)
  assert.equal(jumped.weight, 0)
  assert.equal(playerPose({ ...person, held: null }, 1.2, jumped, sockets).grip, undefined)
})

test('material and limb ranges address vertices independently and dyes leave hardware alone', () => {
  const vertices = new Float32Array(5 * 12)
  markPlayer(vertices, {
    dyeZones: {
      gloves: [
        [0, 2],
        [4, 1],
      ],
      metal: [[3, 1]],
    },
    limbs: { rightArm: [[0, 4]] },
  })
  assert.deepEqual(Array.from(vertices.filter((_, i) => i % 12 === 9)), [
    zones.gloves,
    zones.gloves,
    0,
    zones.metal,
    zones.gloves,
  ])
  assert.deepEqual(Array.from(vertices.filter((_, i) => i % 12 === 10)), [4, 4, 4, 4, 0])
  assert.ok(vertices.every((value, i) => i % 12 !== 11 || value === playerMaterial))
  const palette = dyePalette({ gloves: '#5299CC', suit: 'invalid', metal: '#ff0000' })
  const offset = (zones.gloves - 1) * 3
  near(palette[offset], 82 / 255)
  near(palette[offset + 1], 0.6)
  near(palette[offset + 2], 0.8)
  assert.ok(palette.slice(0, offset).every((v) => v === -1))
  assert.ok(dyePalette().every((v) => v === -1))
  assert.equal(palette.length, (zones.metal - 1) * 3)
})

test('joint uniforms use the authored sockets, ordered hip/knee and shoulder/elbow per side', () => {
  const names = [
    'leftHip',
    'leftKnee',
    'rightHip',
    'rightKnee',
    'leftShoulder',
    'leftElbow',
    'rightShoulder',
    'rightElbow',
  ]
  const sockets = Object.fromEntries(names.map((name, i) => [name, [i, 2 * i, 3 * i]]))
  assert.deepEqual(
    [...pivots(sockets)],
    names.flatMap((name) => sockets[name]),
  )
})

test('walk and run maintain a planted sole and replace stale same-frame poses', () => {
  let body
  for (let i = 0; i < 100; i++) {
    const x = i < 50 ? i * 0.05 : 2.5 + (i - 50) * 0.09
    body = playerPose({ x, z: 0, yaw: Math.PI / 2 }, i / 60, body, sockets)
    const heights = body.feet.map((foot) => foot.y + body.y)
    near(Math.min(...heights), 0)
    assert.ok(Math.max(...heights) < 0.2)
    assert.ok(Math.abs(body.y) < 0.06)
  }
  const frozen = playerPose({ x: body.x + 0.7, z: 0, yaw: 0 }, body.time, body, sockets)
  near(frozen.x, body.x + 0.7)
})

test('a steady run does not pause between network snapshots and settles when movement stops', () => {
  for (const interval of [1, 10, 12, 19]) {
    let body
    for (let frame = 0; frame < 150; frame++) {
      const x = Math.floor(frame / interval) * interval * 5.4 / 60
      body = playerPose({ x, z: 0, yaw: Math.PI / 2 }, frame / 60, body, sockets)
      if (frame > 60) {
        near(body.speed, 5.4)
        assert.ok(body.weight > .9, 'lost stride at ' + interval + ' frames per update')
      }
    }
    const stopped = { x: body.targetX, z: 0, yaw: Math.PI / 2 }
    for (let frame = 150; frame <= 195; frame++)
      body = playerPose(stopped, frame / 60, body, sockets)
    assert.ok(body.weight < .01)
  }
})
