import assert from 'node:assert/strict'
import test from 'node:test'
import { kinds } from '../public/rules.mjs'
import { Game } from '../server/game.mjs'
import { generate } from '../server/world.mjs'

const start = 60_000
function game(seed, count = 8, players = 2) {
  const members = Array.from({ length: players }, (_, i) => ({ id: String(i), name: '탐사원 ' + i }))
  return new Game({ seed, count, minutes: 0 }, members, start)
}

function at(p, target) {
  const radius = target.kind ? kinds[target.kind].radius : 0
  const length = Math.hypot(target.x, target.z)
  if (length < radius + .4) return Object.assign(p, { x: target.x, z: target.z + radius + .4 })
  const fraction = 1 - (radius + .4) / length
  Object.assign(p, { x: target.x * fraction, z: target.z * fraction })
}

function interact(g, p, item, type, time = start) {
  at(p, item)
  return g.act(p.id, { type, id: item.id }, time)
}

function visitGate(g, type) {
  const [room, [gate]] = [...g.world.gates].find(([, [rule]]) => rule.type === type)
  const door = g.world.rooms[room].doors.find(d => d.id === gate.door)
  const item = g.world.origins.find(o => o.id === gate.item)
  for (const p of g.players) p.room = room
  return { gate, door, item }
}

function doorIn(view, door) {
  return view.room.doors.find(d => d.id === door.id)
}

test('seeded gate conditions stay private and always have a matching door and usable key', () => {
  const delays = new Set(), layouts = new Set()
  for (let count = 5; count <= 30; count++) {
    const seed = 'locks/' + count
    const g = game(seed, count)
    const { rooms, origins, gates, links, route } = g.world
    assert.deepEqual(gates, generate(seed, count).gates)
    assert.equal(gates.has(0), false)
    assert.equal(gates.has(count - 1), false)
    const [p] = g.players
    for (const [room, rules] of gates) {
      assert.equal(rules.length, 1)
      const [gate] = rules
      p.room = room
      const view = g.view(p.id, start)
      const index = rooms[room].doors.findIndex(d => d.id === gate.door)
      assert.ok(index >= 0)
      const forward = links[room][index].to === route[route.indexOf(room) + 1]
      assert.doesNotMatch(JSON.stringify(view), /"(gate|gates|openWhen|delay|stillSince|effect|opened|past|links|route|guide|to)":/)
      const candidate = view.room.doors.find(d => d.id === gate.door)
      if (gate.type === 'wait') {
        assert.ok(forward)
        assert.equal(candidate, undefined)
        assert.equal(view.room.doors.length, rooms[room].doors.length - 1)
        assert.ok(gate.delay >= 6000 && gate.delay <= 10000)
        delays.add(gate.delay)
      } else {
        const item = origins.find(o => o.id === gate.item)
        assert.equal(item.room, room)
        const kind = kinds[item.kind]
        if (gate.state === 'on') assert.equal(!!candidate.locked, item.on !== gate.openWhen)
        else assert.equal(candidate.locked, true)
        if (gate.type === 'carry') {
          assert.ok(kind.portable)
          assert.equal(forward, false)
        } else {
          assert.ok(!kind.portable && (kind.switchable || item.kind === 'board' || item.kind === 'cabinet'))
        }
      }
    }
    assert.deepEqual(new Set(Array.from(gates.values(), ([gate]) => gate.type)), new Set(['wait', 'carry', 'use']))
    layouts.add(JSON.stringify([...generate(seed, 8).gates]))
  }
  assert.ok(delays.size > 1 && layouts.size > 1)
})

test('a visible lock rejects direct traversal, remote or unrelated interactions and forged unlock requests', () => {
  const g = game('alpha'), [p] = g.players
  const { gate, door, item } = visitGate(g, 'use')
  if (!g.closedGate(p)) interact(g, p, item, 'toggle')
  assert.equal(doorIn(g.view(p.id, start), door).locked, true)
  assert.throws(() => interact(g, p, door, 'door'), { status: 400 })
  assert.throws(() => g.act(p.id, { type: 'unlock', id: gate.door }, start), { status: 400 })
  Object.assign(p, { x: 0, z: 0 })
  assert.throws(() => g.act(p.id, { type: 'toggle', id: item.id }, start), { status: 400 })
  const other = g.objects(p).find(o => o.kind === 'fridge')
  interact(g, p, other, 'toggle')
  assert.equal(doorIn(g.view(p.id, start), door).locked, true)
  assert.throws(() => interact(g, p, item, 'read'), { status: 400 })
  assert.equal(g.closedGate(p), gate)
})

test('reading an empty board or picking up a key unlocks once, including repeat reads and key drops', () => {
  for (const [seed, count, type, action] of [
    ['test/53', 5, 'use', 'readBoard'],
    ['alpha', 8, 'carry', 'pickup'],
  ]) {
    const g = game(seed, count), [p, peer] = g.players
    const { door, item } = visitGate(g, type)
    if (type === 'carry') {
      interact(g, p, item, 'read')
    } else {
      assert.equal(item.kind, 'board')
      assert.throws(() => interact(g, p, item, 'read'), { status: 400 })
      assert.throws(() => interact(g, p, item, 'write'), { status: 400 })
      const map = { rooms: [], links: [], stack: [], nextId: 1, nextNumber: 1 }
      assert.throws(() => g.act(p.id, { type: 'saveBoard', id: item.id, map }, start), { status: 400 })
      assert.deepEqual(peer.events, [])
    }
    assert.equal(doorIn(g.view(p.id, start), door).locked, true)
    interact(g, p, item, action)
    if (type === 'carry') {
      Object.assign(p, { x: 0, z: 1.6, yaw: 0 })
      g.act(p.id, { type: 'drop' }, start)
    } else {
      assert.deepEqual(interact(g, p, item, action), { authors: [] })
      assert.equal(g.view(peer.id, start).objects.find(o => o.id === item.id).entries ?? 0, 0)
      assert.ok(!peer.events.some(e => e.event === 'write'))
    }
    for (const listener of g.players) {
      const view = g.view(listener.id, start)
      assert.deepEqual(doorIn(view, door), door)
      const chimes = view.events.filter(e => e.event === 'unlock')
      assert.equal(chimes.length, 1)
      assert.equal(chimes[0].x, door.x)
      assert.equal(chimes[0].z, door.z)
      assert.deepEqual(g.view(listener.id, start + 1200).events, [])
    }
    const before = peer.room
    interact(g, peer, door, 'door', start + 1300)
    assert.notEqual(peer.room, before)
  }
})

test('both appliance types can start on or off, independently opening or locking their door', () => {
  const cases = { lamp: new Set(), fridge: new Set() }
  for (let i = 0; i < 96; i++) {
    const seed = 'power/' + i
    const g = game(seed, 5), [actor, peer] = g.players
    const { door, item } = visitGate(g, 'use')
    if (!kinds[item.kind].switchable) continue
    const snapshot = () => doorIn(g.view(peer.id, start), door)
    const initial = snapshot()
    cases[item.kind].add([item.on, !!initial.locked].join('/'))
    const copy = game(seed, 5)
    const replay = visitGate(copy, 'use')
    assert.equal(replay.item.on, item.on)
    assert.deepEqual(doorIn(copy.view('1', start), door), initial)
    for (let n = 0; n < 4; n++) {
      const wasLocked = !!snapshot().locked
      interact(g, actor, item, 'toggle')
      assert.equal(!!snapshot().locked, !wasLocked)
      for (const p of [actor, peer]) {
        assert.equal(p.events.at(-1).event, wasLocked ? 'unlock' : 'lock')
      }
      if (!wasLocked) assert.throws(() => interact(g, peer, door, 'door'), { status: 400 })
    }
    assert.deepEqual(snapshot(), initial)
    if (initial.locked) interact(g, actor, item, 'toggle')
    interact(g, peer, door, 'door')
    assert.notEqual(peer.room, actor.room)
  }
  for (const states of Object.values(cases)) assert.equal(states.size, 4)
})

test('a drawer lock follows opening and closing the drawer without paying twice', () => {
  const g = game('test/15', 5), [p] = g.players
  const { door, item } = visitGate(g, 'use')
  interact(g, p, item, 'drawer')
  const coins = g.coins
  assert.deepEqual(doorIn(g.view(p.id, start), door), door)
  interact(g, p, item, 'drawer')
  assert.throws(() => interact(g, p, door, 'door'), { status: 400 })
  interact(g, p, item, 'drawer')
  assert.equal(g.coins, coins)
  assert.deepEqual(p.events.map(e => e.event), ['unlock', 'lock', 'unlock'])
})

test('a hidden door is indistinguishable from a nonexistent door before its stationary threshold', () => {
  const g = game('alpha', 8, 1), [p] = g.players
  const { gate, door } = visitGate(g, 'wait')
  const blocked = id => {
    at(p, door)
    try { g.act(p.id, { type: 'door', id }, start) }
    catch (error) { return { status: error.status, message: error.message } }
    assert.fail('traversed a hidden door')
  }
  assert.deepEqual(blocked(door.id), blocked('absent'))
  assert.equal(doorIn(g.view(p.id, start + gate.delay - 1), door), undefined)
  const moved = start + gate.delay - 1
  g.act(p.id, { type: 'move', dx: -Math.sign(door.x) * .2, dz: -Math.sign(door.z) * .2, yaw: 0 }, moved)
  g.act(p.id, { type: 'move', dx: 0, dz: 0, yaw: Math.PI }, moved + 250)
  assert.equal(doorIn(g.view(p.id, moved + gate.delay - 1), door), undefined)
  const opened = g.view(p.id, moved + gate.delay)
  assert.deepEqual(doorIn(opened, door), door)
  assert.deepEqual(opened.events.map(e => e.event), ['unlock'])
  assert.equal(g.view(p.id, moved + gate.delay + 1).events.length, 1)
  interact(g, p, door, 'door', moved + gate.delay + 2)
  assert.notEqual(p.room, opened.room.id)
})

test('a powered clock creates two eras and locks propagate only from the past to the present', () => {
  for (const first of [0, 1]) {
    const g = game('lab-40'), [past, future] = g.players
    const clock = g.objects(past).find(o => o.kind === 'clock')
    interact(g, past, clock, 'pickup')
    g.act(past.id, { type: 'toggle', id: clock.id }, start)
    const next = g.world.route[1]
    const door = g.world.rooms[0].doors[g.world.links[0].findIndex(e => e.to === next)]
    for (const p of g.players) interact(g, p, door, 'door')
    assert.equal(past.room, future.room)
    assert.equal(past.past, true)
    assert.equal(future.past, false)
    const gate = g.closedGate(past)
    const item = g.objects(past).find(o => o.id === gate.item)
    interact(g, g.players[first], item, 'toggle')
    assert.equal(g.closedGate(future), undefined)
    assert.equal(g.closedGate(past), first === 0 ? undefined : gate)
    for (const p of g.players) {
      const view = g.view(p.id, start)
      assert.deepEqual(view.players, [])
      assert.equal(view.events.some(e => e.event === 'unlock'), first === 0 || p === future)
    }
    // The past catches up to a switch already flipped in the present.
    if (first === 1) interact(g, past, item, 'toggle', start + 10)
    interact(g, past, item, 'toggle', start + 20)
    for (const p of g.players) {
      assert.equal(g.closedGate(p), gate)
      const sounds = p.events.filter(e => e.event === 'unlock' || e.event === 'lock')
      assert.deepEqual(sounds.map(e => e.event), ['unlock', 'lock'])
    }
    interact(g, future, item, 'toggle', start + 30)
    assert.equal(g.closedGate(future), undefined)
    assert.equal(g.closedGate(past), gate)
  }
})

test('waiting before entry does not count, and a present-day reveal does not expose the past door', () => {
  const g = game('lab-32'), [past, future] = g.players
  const next = g.world.route[1], [gate] = g.world.gates.get(next)
  const entrance = g.world.rooms[0].doors[g.world.links[0].findIndex(e => e.to === next)]
  const hidden = g.world.rooms[next].doors.find(d => d.id === gate.door)
  const clock = g.objects(past).find(o => o.kind === 'clock')
  interact(g, past, clock, 'pickup')
  g.act(past.id, { type: 'toggle', id: clock.id }, start)
  const arrival = start + 20_000
  interact(g, future, entrance, 'door', arrival)
  interact(g, past, entrance, 'door', arrival + 1000)
  assert.equal(past.past, true)
  const reveal = arrival + gate.delay
  assert.equal(doorIn(g.view(future.id, reveal - 1), hidden), undefined)
  assert.deepEqual(doorIn(g.view(future.id, reveal), hidden), hidden)
  assert.equal(doorIn(g.view(past.id, reveal), hidden), undefined)
  assert.deepEqual(g.view(past.id, reveal).events, [])
  assert.deepEqual(doorIn(g.view(past.id, reveal + 1000), hidden), hidden)
  for (const p of g.players) {
    assert.deepEqual(g.view(p.id, reveal + 1000).events.map(e => e.event), ['unlock'])
  }
})

test('redirect effects skip locked and invisible destinations even in two-door rooms', () => {
  for (const seed of ['lab-12', 'lab-61', 'lab-73']) {
    const g = game(seed), [p] = g.players
    const clock = g.objects(p).find(o => o.kind === 'clock')
    interact(g, p, clock, 'pickup')
    g.act(p.id, { type: 'toggle', id: clock.id }, start)
    assert.equal(g.effect(p), 'redirect')
    p.room = g.world.route[1]
    const gate = g.closedGate(p)
    const doors = g.world.rooms[p.room].doors
    const index = doors.findIndex(d => d.id !== gate.door)
    assert.equal(doors.length, 2)
    const destination = g.world.links[p.room][index].to
    interact(g, p, doors[index], 'door')
    assert.equal(p.room, destination)
  }
})

test('moving between rooms clears stale effects and sends the door sound only to co-located observers', () => {
  const g = game('alpha', 8, 4), [traveler, listener, past, far] = g.players
  past.past = true
  far.room = g.world.route[1]
  interact(g, listener, g.objects(listener).find(o => o.kind === 'fridge'), 'toggle')
  assert.ok(g.view(traveler.id, start).events.length)
  const door = g.world.rooms[0].doors[g.world.links[0].findIndex(e => e.to === far.room)]
  interact(g, traveler, door, 'door', start + 50)
  for (const p of [traveler, past, far]) assert.deepEqual(g.view(p.id, start + 50).events, [])
  const [sound] = g.view(listener.id, start + 50).events
  assert.equal(sound.event, 'door')
  assert.equal(sound.x, door.x)
  assert.equal(sound.z, door.z)
  assert.equal(g.view(listener.id, start + 1249).events.length, 1)
  assert.deepEqual(g.view(listener.id, start + 1250).events, [])
})

test('only a nearby attempt on a visible lock rattles the handle for others in the same era', () => {
  const g = game('lab-40', 8, 4), [actor, listener, past, far] = g.players
  const { door, gate, item } = visitGate(g, 'use')
  past.past = true
  far.room = 0
  const room = actor.room
  const tryDoor = (ms) => g.act(actor.id, { type: 'rattle', id: door.id }, start + ms)
  tryDoor(0)
  assert.deepEqual(listener.events, [])
  at(actor, door)
  tryDoor(10)
  tryDoor(60)
  assert.equal(listener.events.length, 1)
  assert.equal(listener.events[0].event, 'locked')
  assert.equal(listener.events[0].doorId, door.id)
  for (const p of [actor, past, far]) assert.deepEqual(p.events, [])
  assert.equal(actor.room, room)
  assert.equal(g.closedGate(actor), gate)
  interact(g, actor, item, 'toggle', start + 100)
  at(actor, door)
  tryDoor(600)
  assert.deepEqual(listener.events.map(e => e.event), ['locked', 'toggleOff', 'unlock'])
  assert.equal(actor.room, room, 'a delayed attempt must never take an unlocked door')
  const { door: hidden } = visitGate(g, 'wait')
  interact(g, actor, hidden, 'rattle', start + 700)
  assert.deepEqual(listener.events.map(e => e.event), ['locked', 'toggleOff', 'unlock'])
})

test('a solo explorer can complete every room count without carrying a side-route key', () => {
  for (let count = 5; count <= 30; count++) {
    const g = game('solo-' + count, count, 1), [p] = g.players
    const { route, links, rooms } = g.world
    let now = start
    for (const next of route.slice(1)) {
      const idx = links[p.room].findIndex(e => e.to === next)
      const door = rooms[p.room].doors[idx]
      const gate = g.closedGate(p)
      if (gate?.door === door.id) {
        if (gate.type === 'wait') now += gate.delay
        else {
          const item = g.objects(p).find(o => o.id === gate.item)
          const action = item.kind === 'cabinet' ? 'drawer' : item.kind === 'board' ? 'readBoard' : 'toggle'
          interact(g, p, item, action, now)
        }
      }
      assert.deepEqual(doorIn(g.view(p.id, now), door), door)
      interact(g, p, door, 'door', ++now)
      assert.equal(p.room, next)
      assert.equal(p.held, null)
    }
    const phone = g.view(p.id, now).objects.find(o => o.kind === 'phone')
    assert.equal(phone.ringing, true)
    assert.equal(g.result, null)
    interact(g, p, phone, 'answer', ++now)
    assert.equal(g.result, 'win')
  }
})
