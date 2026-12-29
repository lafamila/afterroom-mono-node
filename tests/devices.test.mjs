import assert from 'node:assert/strict'
import test from 'node:test'
import { Game } from '../server/game.mjs'

function session(seed = 'alpha') {
  const members = ['a', 'b', 'c'].map((id) => ({ id, name: id, loadout: ['clock', 'radio'] }))
  return new Game({ seed, count: 8, minutes: 0 }, members, 1000)
}
function activate(g, p, slot) {
  g.act(p.id, { type: 'deploy', slot }, 1050)
  g.act(p.id, { type: 'toggle', id: p.held.id }, 1100)
}
function near(p, door, depth = 1) {
  p.x = door.x - Math.sin(door.yaw) * depth
  p.z = door.z + Math.cos(door.yaw) * depth
}
const alarms = (g, p) => g.view(p.id, 1200).room.alarms
const message = (text) => ({ type: 'chat', text })

test('a powered radio bridges both directions in one room across eras, not players or other rooms', () => {
  const g = session(),
    [a, b, c] = g.players
  a.past = true
  c.room = 4
  Object.assign(a, { x: -4, z: 3 })
  Object.assign(b, { x: 4, z: -3 })
  g.act(a.id, message('before'), 1000)
  assert.deepEqual(g.view(b.id, 1000).chat, [])
  activate(g, b, 1)
  g.act(a.id, message('과거에서'), 1600)
  g.act(b.id, message('현재에서'), 1800)
  assert.deepEqual(
    g.view(a.id, 1800).chat.map((m) => m.text),
    ['before', '과거에서', '현재에서'],
  )
  assert.deepEqual(
    g.view(b.id, 1800).chat.map((m) => m.text),
    ['과거에서', '현재에서'],
  )
  assert.deepEqual(g.view(c.id, 1800).chat, [])
  assert.deepEqual(g.view(a.id, 1800).players, [])
  g.act(b.id, { type: 'toggle', id: b.held.id }, 1900)
  g.act(a.id, message('off'), 2100)
  assert.equal(g.view(b.id, 2100).chat.length, 2)
  assert.equal(g.view(b.id, 11800).chat.length, 0)
})

test('a floor radio or a powered radio in a closed drawer still works; interference still applies', () => {
  const g = session('1'),
    [a, b] = g.players
  b.past = true
  activate(g, a, 1)
  const id = a.held.id
  Object.assign(a, { x: 0, z: 1.22, yaw: 0 })
  g.act(a.id, { type: 'drop' }, 1200)
  assert.ok(g.audible(b, a))
  g.act(a.id, { type: 'pickup', id }, 1300)
  const box = g.objects(a).find((o) => o.kind === 'cabinet')
  Object.assign(a, { x: box.x, z: box.z })
  g.act(a.id, { type: 'drawer', id: box.id }, 1400)
  if (g.view(a.id, 1400).objects.find((o) => o.id === box.id).content) {
    const c = g.players[2]
    Object.assign(c, { x: box.x, z: box.z })
    g.act(c.id, { type: 'take', id: box.id }, 1450)
  }
  g.act(a.id, { type: 'store', id: box.id }, 1500)
  g.act(a.id, { type: 'drawer', id: box.id }, 1600)
  assert.ok(!a.held && !box.open)
  g.world.interference.add(a.room)
  g.act(b.id, message('통신 확인'), 1700)
  assert.match(g.view(a.id, 1700).chat[0].text, /[░▒▓█]/)
  assert.equal(g.view(b.id, 1700).chat[0].text, '통신 확인')
})

test('an alarm is heard in the correct room and faintly only near the directed entrance to that era', () => {
  const g = session(),
    [a, b, c] = g.players
  const [door, other] = g.world.rooms[0].doors
  const dest = g.destination(a, 0)
  Object.assign(b, dest)
  Object.assign(c, dest, { past: !dest.past })
  activate(g, b, 0)
  assert.deepEqual(alarms(g, b), [{ x: b.x, z: b.z, throughDoor: false }])
  assert.deepEqual(alarms(g, c), [])
  near(a, other)
  assert.deepEqual(alarms(g, a), [])
  near(a, door, 2.51)
  assert.deepEqual(alarms(g, a), [])
  near(a, door)
  assert.deepEqual(alarms(g, a), [{ x: door.x, z: door.z, throughDoor: true }])
  g.act('b', { type: 'toggle', id: b.held.id }, 1300)
  assert.deepEqual(alarms(g, a), [])
  assert.deepEqual(alarms(g, b), [])
  g.act('b', { type: 'toggle', id: b.held.id }, 1400)
  g.act('a', { type: 'door', id: door.id }, 1500)
  assert.ok(alarms(g, a).some((o) => !o.throughDoor))
  assert.ok(!alarms(g, a).some((o) => o.throughDoor))
})

test('a hidden door is silent; reveals and held-item effects use the actual traversal route', () => {
  const g = session(),
    [a, b] = g.players
  const [id, [rule]] = [...g.world.gates].find(([, [gate]]) => gate.type === 'wait')
  a.room = id
  const doors = g.world.rooms[id].doors
  const index = doors.findIndex((d) => d.id === rule.door)
  near(a, doors[index])
  Object.assign(b, g.destination(a, index))
  activate(g, b, 0)
  assert.deepEqual(alarms(g, a), [])
  const time = 1000 + rule.delay
  const hint = () => g.view('a', time).room.alarms.filter((o) => o.throughDoor)
  assert.equal(hint().length, 1)
  g.act('a', { type: 'deploy', slot: 1 }, time)
  g.act('a', { type: 'toggle', id: a.held.id }, time)
  g.world.effects.set(a.held.id, 'redirect')
  assert.deepEqual(hint(), [])
  Object.assign(b, g.destination(a, index))
  assert.equal(hint().length, 1)
  g.act('a', { type: 'door', id: doors[index].id }, time)
  assert.equal(a.room, b.room)
  assert.equal(a.past, b.past)
})

test('clocks follow carriers, dropped positions and the drawer location without ghost sources', () => {
  const g = session(),
    [a, b] = g.players
  activate(g, a, 0)
  const clock = a.held.id
  Object.assign(a, { x: 0, z: 1.22, yaw: 0 })
  assert.deepEqual(alarms(g, b), [{ x: 0, z: 1.22, throughDoor: false }])
  g.act('a', { type: 'drop' }, 1200)
  assert.deepEqual(alarms(g, b), [{ x: 0, z: 0, throughDoor: false }])
  const box = g.objects(a).find((o) => o.kind === 'cabinet')
  Object.assign(b, { x: box.x, z: box.z })
  g.act('b', { type: 'drawer', id: box.id }, 1300)
  g.act('b', { type: 'take', id: box.id }, 1350)
  g.act('a', { type: 'pickup', id: clock }, 1400)
  Object.assign(a, { x: box.x, z: box.z })
  g.act('a', { type: 'store', id: box.id }, 1500)
  g.act('a', { type: 'drawer', id: box.id }, 1600)
  box.x += 0.15
  assert.deepEqual(alarms(g, b), [{ x: box.x, z: box.z, throughDoor: false }])
  g.act('a', { type: 'drawer', id: box.id }, 1700)
  g.act('a', { type: 'take', id: box.id }, 1800)
  const front = g.world.rooms[0].doors[0]
  near(a, front)
  g.act('a', { type: 'door', id: front.id }, 1900)
  assert.deepEqual(alarms(g, b), [])
  assert.equal(alarms(g, a).filter((o) => !o.throughDoor).length, 1)
})
