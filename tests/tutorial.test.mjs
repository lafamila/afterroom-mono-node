import assert from 'node:assert/strict'
import test from 'node:test'
import { Game } from '../server/game.mjs'
import { fits, kinds, reachable } from '../public/rules.mjs'
import { FLOOR } from '../public/walls.mjs'

function tutorial(seed = 'practice') {
  let now = 1000
  const g = new Game({ tutorial: true, seed }, [{ id: 'solo', name: '연습생' }], now, {
    finish: () => assert.fail('tutorial should never settle rewards'),
  })
  const [p] = g.players
  function view() {
    const state = g.view(p.id, now)
    assert.doesNotMatch(JSON.stringify(state), /"(past|era|timeline|route|links|to|gates|effect)":/)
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

test('each seed fixes the two independent unlocks, in either order, with one chime per door', () => {
  const assignments = new Set()
  for (let i = 0; i < 32; i++) {
    const seed = 'practice/' + i
    const firstExit = []
    for (const [first, second] of [['lamp', 'fridge'], ['fridge', 'lamp']]) {
      const { view, toggle } = tutorial(seed)
      toggle(first)
      const opened = openDoors(view())
      assert.equal(opened.length, 2)
      assert.equal(opened[0], '0-0')
      firstExit.push(opened[1])
      const once = view().room.doors
      toggle(first)
      assert.deepEqual(view().room.doors, once)
      assert.equal(view().events.filter(e => e.event === 'unlock').length, 1)
      toggle(second)
      toggle(second)
      assert.deepEqual(openDoors(view()), ['0-0', '0-1', '0-2'])
      assert.equal(view().events.filter(e => e.event === 'unlock').length, 2)
    }
    assert.notEqual(firstExit[0], firstExit[1])
    assignments.add(firstExit[0])
  }
  assert.deepEqual(assignments, new Set(['0-1', '0-2']))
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
