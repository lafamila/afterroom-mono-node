import assert from 'node:assert/strict'
import test from 'node:test'
import { createMap } from '../public/journal-map.mjs'
import { distance, fits, kinds, reachable } from '../public/rules.mjs'
import { Game } from '../server/game.mjs'

const start = 30_000
function session(size, options = {}) {
  const members = Array.from({ length: size }, (_, i) => ({ id: 'p' + i, name: '탐사원 ' + i }))
  return new Game({ seed: 'alpha', count: 8, minutes: 0, ...options }, members, start)
}

function approach(p, item) {
  const gap = item.kind ? kinds[item.kind].radius + .35 : .55
  const angle = Math.atan2(item.x, item.z)
  p.x = item.x - gap * Math.sin(angle)
  p.z = item.z - gap * Math.cos(angle)
}

function use(g, p, item, type, now = start) {
  approach(p, item)
  g.act(p.id, { type, id: item.id, map: type === 'saveBoard' ? createMap().data : undefined }, now)
}

function phone(g, p, now = start) {
  const phones = g.view(p.id, now).objects.filter(o => o.kind === 'phone')
  assert.equal(phones.length, 1)
  return phones[0]
}

function verifyEntry(g, p, now) {
  const { room, me, objects, players } = g.view(p.id, now)
  const door = room.doors.find(d => distance(d, me) <= 1.6)
  assert.ok(door, 'no visible arrival door in ' + room.id)
  assert.ok(Math.cos(me.yaw - door.yaw) < -.8, 'not facing inward at ' + door.id)
  assert.ok(fits(room, objects, me), 'arrival inside a wall or object at ' + door.id)
  assert.ok(players.every(other => distance(me, other) >= .5), 'overlapping arrivals at ' + door.id)
}

test('six players spawn in the original formation, then enter every room beside a visible door facing inward', () => {
  for (const count of [5, 8, 15, 30]) {
    const g = session(6, { seed: 'entrance-' + count, count })
    const { rooms, route, links } = g.world
    for (const [i, p] of g.players.entries()) {
      assert.equal(p.x, (i % 3 - 1) * .62)
      assert.equal(p.z, 1.6 + Math.floor(i / 3) * .64)
      assert.equal(p.yaw, 0)
    }
    let now = start
    for (const next of [...route.slice(1), 0]) {
      const [leader] = g.players
      const room = rooms[leader.room]
      const door = room.doors[links[room.id].findIndex(e => e.to === next)]
      const gate = g.closedGate(leader)
      if (gate?.door === door.id) {
        if (gate.type === 'wait') now += gate.delay
        else {
          const item = g.objects(leader).find(o => o.id === gate.item)
          const action = item.kind === 'cabinet' ? 'drawer' : item.kind === 'board' ? 'saveBoard' : 'toggle'
          use(g, leader, item, action, now)
        }
      }
      for (const p of g.players) {
        use(g, p, door, 'door', ++now)
        assert.equal(p.room, next)
        verifyEntry(g, p, now)
      }
    }
    assert.equal(g.result, null)
  }
})

test('same-room arrivals in separate eras both use visible doors and stay mutually invisible', () => {
  const g = session(2, { seed: 'lab-32' })
  const [a, b] = g.players
  const clock = g.objects(a).find(o => o.kind === 'clock')
  use(g, a, clock, 'pickup')
  g.act(a.id, { type: 'toggle', id: clock.id }, start)
  const next = g.world.route[1]
  const entrance = g.world.rooms[0].doors[g.world.links[0].findIndex(e => e.to === next)]
  for (const p of [a, b]) use(g, p, entrance, 'door')
  assert.equal(a.room, b.room)
  assert.notEqual(a.past, b.past)
  for (const p of [a, b]) {
    assert.equal(g.closedGate(p).type, 'wait')
    assert.deepEqual(g.view(p.id, start).players, [])
    verifyEntry(g, p, start)
  }
})

// In this seed the penultimate room has an unlocked forward exit.
function enterGoal(g, p, now = start) {
  const { route, rooms, links } = g.world
  p.room = route.at(-2)
  p.past = g.world.goalPast
  const i = links[p.room].findIndex(e => e.to === route.at(-1))
  use(g, p, rooms[p.room].doors[i], 'door', now)
  assert.ok(rooms[p.room].goal)
}

test('the exit phone, count and answer require every explorer in the one valid goal era', () => {
  for (const seed of ['alpha', 'signals']) {
    const g = session(2, { seed }), [a, b] = g.players
    const { goalPast, route } = g.world
    const goal = route.at(-1)
    Object.assign(a, { room: goal, past: goalPast, x: 0, z: 0 })
    Object.assign(b, { room: goal, past: !goalPast, x: 0, z: 0 })
    assert.equal(g.view(a.id, start).reached, 1)
    assert.equal(g.view(b.id, start).room.goal, false)
    assert.ok(!g.objects(b).some(o => o.kind === 'phone'))
    const receiver = phone(g, a)
    assert.equal(receiver.ringing, false)
    for (const p of [a, b])
      assert.throws(() => g.act(p.id, { type: 'answer', id: receiver.id }, start), { status: 400 })
    b.past = goalPast
    assert.equal(phone(g, a).ringing, true)
    assert.equal(g.view(a.id, start).reached, 2)
    use(g, b, receiver, 'answer')
    assert.equal(g.result, 'win')
  }
})

test('the goal call waits for everyone, stops on exit, and can be answered by a teammate on return', () => {
  const g = session(2), [a, b] = g.players
  enterGoal(g, a)
  const receiver = phone(g, a)
  const answer = { type: 'answer', id: receiver.id }
  assert.equal(receiver.ringing, false)
  assert.throws(() => use(g, a, receiver, 'answer'), { status: 400 })
  assert.throws(() => g.act(b.id, answer, start), { status: 400 })
  enterGoal(g, b, start + 1)
  for (const p of [a, b]) assert.equal(phone(g, p, start + 1).ringing, true)
  assert.equal(g.result, null)
  const back = g.view(b.id, start + 1).room.doors[0]
  use(g, b, back, 'door', start + 2)
  assert.equal(b.room, 0)
  assert.equal(phone(g, a, start + 2).ringing, false)
  assert.throws(() => g.act(a.id, answer, start + 2), { status: 400 })
  enterGoal(g, b, start + 3)
  assert.equal(phone(g, a, start + 3).ringing, true)
  assert.throws(() => g.act(a.id, { ...answer, id: back.id }, start + 3), { status: 400 })
  assert.ok(!reachable(g.world.rooms[b.room], b, receiver))
  assert.throws(() => g.act(b.id, answer, start + 3), { status: 400 })
  use(g, b, receiver, 'answer', start + 4)
  assert.equal(g.ended, start + 4)
  for (const p of [a, b]) {
    assert.equal(g.view(p.id, start + 5).result, 'win')
    assert.equal(phone(g, p, start + 5).ringing, false)
    assert.throws(() => g.act(p.id, answer, start + 5), { status: 400 })
  }
})

test('call at the exact deadline cannot win or grant salvage', () => {
  const g = session(1, { minutes: 5 }), [p] = g.players
  use(g, p, g.objects(p).find(o => o.kind === 'radio'), 'pickup')
  enterGoal(g, p)
  const receiver = phone(g, p, g.deadline - 1)
  assert.equal(receiver.ringing, true)
  assert.throws(() => use(g, p, receiver, 'answer', g.deadline), { status: 400 })
  assert.equal(g.result, 'timeout')
  assert.equal(phone(g, p, g.deadline).ringing, false)
  assert.deepEqual(g.loot, [])
})

test('all four types of salvaged portable items stay held until the call and are awarded once', () => {
  const g = session(5)
  const items = ['clock', 'notebook', 'radio', 'spray']
  for (const [i, kind] of items.entries()) {
    const p = g.players[i]
    use(g, p, g.objects(p).find(o => o.kind === kind), 'pickup')
    enterGoal(g, p)
    assert.equal(g.view(p.id, start).me.held.kind, kind)
    assert.deepEqual(g.loot, [])
  }
  const responder = g.players.at(-1)
  enterGoal(g, responder)
  const receiver = phone(g, responder)
  assert.equal(receiver.ringing, true)
  assert.deepEqual(g.loot, [])
  use(g, responder, receiver, 'answer')
  assert.deepEqual(g.loot.slice().sort(), items)
  assert.throws(() => use(g, responder, receiver, 'answer'), { status: 400 })
  assert.deepEqual(g.loot.slice().sort(), items)
})

test('a bulky chair returns to its original room and never enters the prize pool', () => {
  const g = session(2, { seed: 'chair-10' }), [a, b] = g.players
  const chair = g.world.origins.find(o => o.room === 0 && o.kind === 'chair')
  use(g, a, chair, 'pickup')
  enterGoal(g, a)
  assert.equal(a.held, null)
  assert.deepEqual(g.objects(b).find(o => o.id === chair.id), chair)
  enterGoal(g, b)
  use(g, b, phone(g, b), 'answer')
  assert.deepEqual(g.loot, [])
})

test('a departed explorer no longer blocks the call, but a phone answer is still required', () => {
  const g = session(2), [a, b] = g.players
  enterGoal(g, a)
  assert.equal(phone(g, a).ringing, false)
  g.remove(b.id, start + 1)
  assert.equal(g.result, null)
  const receiver = phone(g, a, start + 2)
  assert.equal(receiver.ringing, true)
  use(g, a, receiver, 'answer', start + 3)
  assert.equal(g.result, 'win')
})

test('tutorial completion requires answering the goal telephone, not using the portable mobile', () => {
  const g = session(1, { tutorial: true }), [p] = g.players
  g.ops.finish = () => assert.fail('practice cannot pay out rewards')
  const room = g.view(p.id, start).room
  const exit = room.doors.find(d => d.id === '0-0')
  assert.ok(exit && !exit.locked)
  const mobile = g.objects(p).find(o => o.kind === 'mobile')
  approach(p, mobile)
  for (const id of [mobile.id, '0-phone', '1-phone']) {
    assert.throws(() => g.act(p.id, { type: 'answer', id }, start), { status: 400 })
  }
  assert.equal(g.result, null)
  const can = g.objects(p).find(o => o.kind === 'spray')
  use(g, p, can, 'pickup', start + 2)
  use(g, p, exit, 'door', start + 3)
  verifyEntry(g, p, start + 3)
  const goal = g.view(p.id, start + 3).room
  assert.equal(goal.id, 1)
  assert.ok(goal.goal)
  assert.deepEqual(goal.doors.map(d => d.id), ['1-0'])
  const receiver = phone(g, p, start + 3)
  assert.equal(receiver.id, '1-phone')
  assert.equal(receiver.ringing, true)
  use(g, p, receiver, 'answer', start + 4)
  assert.equal(g.result, 'win')
  assert.equal(g.coins, 0)
  assert.deepEqual(g.loot, [])
})
