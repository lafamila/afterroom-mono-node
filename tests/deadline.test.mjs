import test from 'node:test'
import assert from 'node:assert/strict'
import { deadlineEffects } from '../public/graphics/deadline.mjs'
import { aimAtSurface } from '../public/walls.mjs'
import { buildRoom } from '../public/graphics/architecture.mjs'
import { Game } from '../server/game.mjs'

const game = { deadline: 300000 }
const at = (seconds, reduced = false) => deadlineEffects(game, game.deadline - seconds * 1000, reduced)

test('only a live timed escape can trigger the red lighting and the last ten seconds of roll', () => {
  const quiet = { intensity: 0, roll: 0, critical: false }
  for (const state of [null, { deadline: null }, { ...game, tutorial: true }, { ...game, result: 'win' }, { ...game, result: 'timeout' }])
    assert.deepEqual(deadlineEffects(state, game.deadline - 1500), quiet)
  assert.deepEqual(at(300), quiet)
  assert.deepEqual(at(60), quiet)
  let last = 0, peak = 0
  for (let ms = 59980; ms >= 0; ms -= 20) {
    const left = ms / 1000
    const { intensity, roll, critical } = at(left)
    assert.ok(intensity >= last && intensity <= 1)
    last = intensity
    assert.equal(critical, left <= 10)
    assert.ok(Math.abs(roll) < .012)
    peak = Math.max(peak, Math.abs(roll))
    if (left >= 10) assert.equal(roll, 0)
    assert.deepEqual(at(left, true), { intensity, critical, roll: 0 })
  }
  assert.equal(last, 1)
  assert.ok(peak > .005)
})

test('seeded rooms include at least one warning fixture independent of their door lamps', () => {
  const match = new Game({ seed: 'warning fixtures', count: 18, minutes: 5 }, [{ id: 'one' }], 1000)
  for (const room of match.world.rooms) {
    const { lights, fixtureCount } = buildRoom(room)
    assert.ok(fixtureCount > 0)
    assert.equal(lights.length, fixtureCount + room.doors.length)
  }
})

test('roll preserves the centre ray and transforms touch paint back into the correct plane', () => {
  const room = { w: 8, d: 8, rects: [{ w: 8, d: 8, x: 0, z: 0 }], doors: [] }
  const camera = { x: 0, z: 0, yaw: 0, pitch: -.25 }
  const roll = at(1.2).roll
  for (const aspect of [.48, 1.8]) {
    for (const [x, y] of [[0, 0], [.2, .1], [-.24, -.61]]) {
      const original = aimAtSurface(room, camera, aspect, x, y)
      const turned = aimAtSurface(room, { ...camera, roll }, aspect,
        x * Math.cos(roll) - y * Math.sin(roll) / aspect, y * Math.cos(roll) + x * Math.sin(roll) * aspect)
      assert.equal(turned.wall, original.wall)
      assert.ok(Math.hypot(turned.u - original.u, turned.v - original.v) < 1e-8)
    }
  }
})
