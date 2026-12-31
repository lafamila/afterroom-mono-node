import assert from 'node:assert/strict'
import test from 'node:test'
import { Game } from '../server/game.mjs'
import { distance, fits, kinds, reachable } from '../public/rules.mjs'
import { FLOOR } from '../public/walls.mjs'

function tutorial(seed = 'practice') {
  let now = 1000
  const g = new Game({ tutorial: true, seed }, [{ id: 'solo', name: '연습생' }], now, {
    finish: () => assert.fail('tutorial should never settle rewards'),
  })
  const [p] = g.players
  function view() {
    const state = g.view(p.id, now)
    assert.doesNotMatch(JSON.stringify(state), /"(past|fromPast|era|timeline|route|links|to|gates|openWhen|effect)":/)
    return state
  }
  const item = kind => view().objects.find(o => o.kind === kind)
  const act = (type, id, fields) => g.act(p.id, { type, id, ...fields }, ++now)
  function use(target, type) {
    const gap = target.kind ? kinds[target.kind].radius + .35 : .65
    const angle = Math.atan2(target.x, target.z)
    p.x = target.x - gap * Math.sin(angle)
    p.z = target.z - gap * Math.cos(angle)
    act(type, target.id)
  }
  const toggle = kind => use(item(kind), 'toggle')
  const enter = id => {
    const door = view().room.doors.find(d => d.id === id)
    assert.ok(door, 'missing door ' + id)
    use(door, 'door')
  }
  // No repositioning between the two threshold crossings.
  function backThrough(expected) {
    const { room, me, objects } = view()
    assert.equal(room.doors.length, 1)
    assert.ok(fits(room, objects, me))
    assert.ok(reachable(room, me, room.doors[0]))
    act('door', room.doors[0].id)
    assert.equal(p.room, expected)
  }
  return { g, p, view, item, use, act, toggle, enter, backThrough }
}

function openDoors(view) {
  return view.room.doors.filter(d => !d.locked).map(d => d.id).sort()
}

test('the tutorial reserves the telephone for the goal and keeps every prop clear of the walls and doors', () => {
  const { g, view } = tutorial()
  const { rooms, origins } = g.world
  const practice = Object.keys(kinds).filter(kind => kind !== 'phone')
  assert.deepEqual(view().objects.map(o => o.kind).sort(), practice.sort())
  for (const room of rooms) {
    const items = origins.filter(o => o.room === room.id)
    assert.equal(items.filter(o => o.kind === 'phone').length, room.goal ? 1 : 0)
    for (const item of items) {
      const radius = kinds[item.kind].radius
      assert.ok(fits(room, items.filter(o => o !== item), item, radius), 'overlap at ' + item.id)
      assert.ok(room.doors.every(d => distance(d, item) > radius + 1.6), 'blocked door near ' + item.id)
    }
  }
})

test('tutorial side exits cannot be guessed, reached remotely or opened by unrelated appliances', () => {
  const { g, p, view, item, use, act, toggle } = tutorial()
  const initial = view()
  assert.deepEqual(openDoors(initial), ['0-0'])
  assert.deepEqual(initial.room.doors.filter(d => d.locked).map(d => d.id), ['0-1'])
  assert.ok(!JSON.stringify(initial).includes('0-2'))
  assert.throws(() => act('toggle', '0-lamp'), { status: 400 })
  assert.throws(() => act('toggle', '0-fridge'), { status: 400 })
  for (const id of ['0-1', '0-2']) {
    const door = g.world.rooms[0].doors.find(d => d.id === id)
    assert.equal(Math.sign(door.x), id === '0-1' ? 1 : -1)
    assert.throws(() => use(door, 'door'), { status: 400 })
    assert.equal(p.room, 0)
  }
  toggle('radio')
  toggle('clock')
  use(item('cabinet'), 'drawer')
  assert.deepEqual(g.view(p.id, 120_000).room.doors, initial.room.doors)
})

test('seeded switches independently open, close and reopen their door in either order', () => {
  const assignments = new Set()
  const powers = new Map(['0-lamp', '0-fridge', '2-lamp', '3-fridge'].map(id => [id, new Set()]))
  for (let i = 0; i < 32; i++) {
    const seed = 'practice/' + i
    const firstExit = []
    let initialPower
    for (const [first, second] of [['lamp', 'fridge'], ['fridge', 'lamp']]) {
      const { g, p, view, toggle, item, use, enter } = tutorial(seed)
      const power = g.world.origins.filter(o => powers.has(o.id)).map(o => [o.id, o.on])
      initialPower ??= power
      assert.deepEqual(power, initialPower)
      for (const [id, on] of power) powers.get(id).add(on)
      const before = item(first).on
      const initial = view().room.doors
      assert.deepEqual(initial.map(d => [d.id, !!d.locked]), [['0-0', false], ['0-1', true]])
      toggle(first)
      assert.equal(item(first).on, !before)
      const opened = openDoors(view())
      assert.equal(opened.length, 2)
      assert.equal(opened[0], '0-0')
      firstExit.push(opened[1])
      const door = view().room.doors.find(d => d.id === opened[1])
      toggle(second)
      assert.deepEqual(openDoors(view()), ['0-0', '0-1', '0-2'])
      toggle(first)
      assert.equal(item(first).on, before)
      assert.deepEqual(view().room.doors.find(d => d.id === door.id), initial.find(d => d.id === door.id))
      assert.deepEqual(openDoors(view()), ['0-0', door.id === '0-1' ? '0-2' : '0-1'])
      assert.throws(() => use(door, 'door'), { status: 400 })
      assert.equal(p.room, 0)
      toggle(first)
      assert.deepEqual(openDoors(view()), ['0-0', '0-1', '0-2'])
      assert.deepEqual(view().events.map(e => [e.event, e.x]), [
        ['unlock', door.x], ['unlock', -door.x], ['lock', door.x], ['unlock', door.x],
      ])
      enter(door.id)
      assert.equal(p.room, door.id === '0-1' ? 2 : 3)
    }
    assert.notEqual(firstExit[0], firstExit[1])
    assignments.add(firstExit[0])
  }
  assert.deepEqual(assignments, new Set(['0-1', '0-2']))
  for (const [id, observed] of powers) assert.deepEqual(observed, new Set([false, true]), id)
})

test('both loops return to the start with no era or route hints, even while carrying a powered device', () => {
  for (const source of ['clock', 'radio', 'cabinet']) {
    const { g, p, view, item, act, toggle, use, enter, backThrough } = tutorial(source)
    toggle('fridge')
    toggle('lamp')
    if (source === 'cabinet') {
      use(item(source), 'drawer')
      use(item(source), 'take')
      assert.equal(p.held.kind, 'clock')
    } else use(item(source), 'pickup')
    const device = p.held.id
    act('toggle', device)
    assert.ok(p.held.on)
    assert.ok(!g.effect(p))
    for (const side of ['0-1', '0-2']) {
      enter(side)
      if (side === '0-1') {
        assert.equal(p.room, 2)
        assert.equal(p.past, true)
        backThrough(3)
        assert.equal(p.past, true)
      }
      assert.equal(p.room, 3)
      backThrough(2)
      assert.equal(p.past, false)
      backThrough(0)
      assert.equal(p.past, false)
      assert.deepEqual(openDoors(view()), ['0-0', '0-1', '0-2'])
      assert.equal(p.held.id, device)
    }
    enter('0-0')
    assert.equal(p.room, 1)
    use(item('phone'), 'answer')
    assert.equal(g.result, 'win')
    assert.deepEqual(g.loot, [])
    assert.equal(g.coins, 0)
  }
})

test('a trip through two past rooms cannot refill a can already spent in the present', () => {
  const { p, item, use, act, toggle, enter, backThrough } = tutorial()
  toggle('fridge')
  toggle('lamp')
  enter('0-2')
  backThrough(2)
  use(item('spray'), 'pickup')
  const id = p.held.id
  Object.assign(p, { x: 0, z: 1.22, yaw: 0 })
  const points = Array.from({ length: 32 }, (_, i) => [i % 2 ? .51 : .49, .5])
  for (let i = 0; i < 3 && p.held.remaining; i++) act('spray', id, { room: 2, wall: FLOOR, points })
  assert.equal(p.held.remaining, 0)
  act('drop')
  enter('2-0')
  enter('0-1')
  use(item('spray'), 'pickup')
  assert.equal(p.held.id, id)
  assert.equal(p.held.remaining, 12)
  enter('2-0')
  assert.equal(p.past, true)
  assert.equal(p.held.remaining, 12)
  backThrough(2)
  assert.equal(p.past, false)
  assert.equal(p.held.remaining, 0)
})

test('past light, chair, paint and a stored note survive the loop, but present changes do not flow backward', () => {
  const { g, p, view, item, use, act, toggle, enter, backThrough } = tutorial()
  toggle('fridge')
  toggle('lamp')
  enter('0-1')
  const lamp = item('lamp')
  const light = lamp.on
  const box = item('cabinet')
  act('toggle', lamp.id)
  act('drawer', box.id)
  assert.equal(item('cabinet').content, null)
  use(item('chair'), 'pickup')
  Object.assign(p, { x: 0, z: 1.22, yaw: 0 })
  act('drop')
  assert.equal(item('chair').z, 0)

  const book = item('notebook')
  use(book, 'pickup')
  act('write', book.id, { text: '전등 옆에서 만나요' })
  use(box, 'store')
  use(box, 'drawer')
  use(item('spray'), 'pickup')
  Object.assign(p, { x: 0, z: 1.6 })
  const points = [[.5, .5 - p.z / view().room.d]]
  act('spray', p.held.id, { room: 2, wall: FLOOR, points })
  const remaining = p.held.remaining
  enter('2-0')
  assert.deepEqual(view().room.paint, [])
  backThrough(2)
  assert.equal(p.past, false)
  assert.equal(item('lamp').on, !light)
  assert.equal(item('chair').z, 0)
  assert.deepEqual(view().room.paint, [{ wall: FLOOR, points }])
  assert.equal(p.held.remaining, remaining)
  Object.assign(p, { x: 0, z: -1.4 })
  act('spray', p.held.id, { room: 2, wall: FLOOR, points: [[.5, .5 - p.z / view().room.d]] })
  assert.equal(view().room.paint.length, 2)
  Object.assign(p, { x: 0, z: .5, yaw: Math.PI })
  act('drop')
  assert.ok(!JSON.stringify(view()).includes('전등 옆에서 만나요'))
  use(item('cabinet'), 'drawer')
  assert.equal(item('cabinet').content.id, book.id)
  use(item('cabinet'), 'take')
  assert.equal(p.held.text, '전등 옆에서 만나요')
  act('write', book.id, { text: '현재에서' })
  use(item('cabinet'), 'store')
  toggle('lamp')
  enter('2-0')
  enter('0-1')
  assert.equal(p.past, true)
  assert.deepEqual(view().room.paint, [{ wall: FLOOR, points }])
  assert.equal(item('lamp').on, !light)
  use(item('cabinet'), 'drawer')
  use(item('cabinet'), 'take')
  assert.equal(p.held.text, '전등 옆에서 만나요')
  assert.equal(g.coins, 0)
})
