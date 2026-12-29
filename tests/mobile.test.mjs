import test from 'node:test'
import assert from 'node:assert/strict'
import { Game } from '../server/game.mjs'
import { generate } from '../server/world.mjs'
import { distance, fits } from '../public/rules.mjs'
const roster = [
  { id: 'a', name: '첫째' },
  { id: 'b', name: '둘째' },
  { id: 'c', name: '셋째' },
]
function setup() {
  const g = new Game({ seed: 'phone', count: 8, minutes: 0 }, roster, 1000)
  const [a, b, c] = g.players
  const item = g.world.origins.find((o) => o.kind === 'mobile')
  Object.assign(a, { x: item.x, z: item.z + 0.6, room: item.room })
  g.act('a', { type: 'pickup', id: item.id }, 1100)
  return { g, a, b, c, item }
}

test('each world contains an accessible field mobile independent of its exit phone', () => {
  for (let count = 5; count <= 30; count++) {
    const w = generate('reach/' + count, count)
    const field = w.origins.filter((o) => o.kind === 'mobile')
    assert.equal(field.length, 1)
    const [device] = field
    const room = w.rooms[device.room]
    assert.ok(!room.goal && room.id !== 0)
    assert.ok(
      fits(
        room,
        w.origins.filter((o) => o.room === room.id && o !== device),
        device,
        0.12,
      ),
    )
    assert.equal(w.origins.filter((o) => o.kind === 'phone').length, 1)
  }
})

test('a field phone moves the caller to a safe place beside the selected player, once across timelines', () => {
  const { g, a, b, c, item } = setup()
  Object.assign(b, { x: 0, z: 0, past: true, room: 0, yaw: 0 })
  Object.assign(c, { x: 0, z: -0.95, past: true })
  const request = { type: 'teleport', id: item.id, targetId: 'b', room: 7, x: -99, z: -99 }
  g.act('a', request, 1300)
  assert.equal(a.room, b.room)
  assert.equal(a.past, b.past)
  assert.ok(distance(a, b) > 0.5 && distance(a, b) <= 1.6)
  assert.ok(distance(a, c) > 0.5)
  assert.equal(a.held, null)
  assert.equal(a.stillSince, 1300)
  for (const layer of g.layers) assert.ok(layer.every((o) => o.id !== item.id))
  assert.ok(g.view('a', 1300).players.some((p) => p.id === 'b'))
  assert.throws(() => g.act('a', request, 1301))
})

test('same-room call refreshes the caller pose; a departed player cannot be called', () => {
  const { g, a, b, item } = setup()
  Object.assign(b, { room: a.room, x: 0, z: 0 })
  g.remove('c', 1200)
  assert.throws(() => g.act('a', { type: 'teleport', id: item.id, targetId: 'c' }, 1300))
  assert.equal(a.held.id, item.id)
  const before = g.view('a', 1300).me
  g.act('a', { type: 'teleport', id: item.id, targetId: b.id }, 1400)
  const after = g.view('a', 1400).me
  assert.equal(after.jumps, before.jumps + 1)
  assert.ok(distance(before, after) > 0.1)
})

test('no landing space leaves the handset and original arrival untouched', () => {
  const { g, a, b, item } = setup()
  const before = g.view('a', 1100).me
  g.world.rooms[b.room].rects = [{ x: b.x, z: b.z, w: 0.6, d: 0.6 }]
  assert.throws(() => g.act(a.id, { type: 'teleport', id: item.id, targetId: b.id }, 1200))
  assert.deepEqual(g.view('a', 1200).me, before)
})
