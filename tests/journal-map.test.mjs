import assert from 'node:assert/strict'
import test from 'node:test'
import { conditions, createMap } from '../public/journal-map.mjs'
import { kinds } from '../public/rules.mjs'

function sample() {
  const map = createMap()
  const a = map.addRoom(-12, 45)
  const b = map.addRoom(8, 0)
  const left = map.addDoor(a, 'left')
  const top = map.addDoor(a, 'top')
  const right = map.addDoor(b, 'right')
  const radio = map.addObject(a, 'radio')
  return { map, a, b, left, top, right, radio }
}

test('rooms, doors, objects and links share IDs and keep their numbers across saves and deletion', () => {
  const { map, a, b, left, top, right, radio } = sample()
  const path = map.connect(left, right)
  const ids = [a, b, left, top, right, radio, path]
  assert.ok(ids.every(id => Number.isSafeInteger(id) && id > 0))
  assert.equal(new Set(ids).size, ids.length)
  assert.deepEqual(map.data.rooms.map(r => r.number), [1, 2])
  assert.equal(map.move(a, -42, -21), true)
  assert.equal(map.move(a, -42, -21), false)
  assert.deepEqual(map.data.rooms[0], {
    id: a, number: 1, x: -42, y: -21,
    doors: [{ id: left, side: 'left' }, { id: top, side: 'top' }],
    objects: [{ id: radio, kind: 'radio' }],
  })
  map.remove(a)
  map.remove(b)
  const restored = createMap(JSON.parse(JSON.stringify(map.data)))
  assert.deepEqual(restored.data, map.data)
  assert.deepEqual(restored.data.rooms, [])
  assert.deepEqual(restored.data.links, [])
  const c = restored.addRoom(0, 0)
  assert.ok(!ids.includes(c))
  assert.equal(restored.data.rooms[0].number, 3)
})

test('rejects invalid coordinates, slots, sides and kinds before recording a change', () => {
  const map = createMap()
  for (const value of [null, undefined, NaN, Infinity, 1.5, '2', Number.MAX_SAFE_INTEGER + 1]) {
    assert.equal(map.addRoom(value, 0), null)
    assert.equal(map.addRoom(0, value), null)
  }
  assert.equal(map.canUndo, false)
  const a = map.addRoom(0, 0)
  assert.equal(map.move(a, 0, NaN), false)
  assert.equal(map.move('1', 0, 5), false)
  assert.equal(map.addDoor(99, 'top'), null)
  assert.equal(map.addObject(99, 'radio'), null)
  for (const bad of ['door', 'constructor', '__proto__', null, ['radio']]) {
    assert.equal(map.addDoor(a, bad), null)
    assert.equal(map.addObject(a, bad), null)
  }
  const top = map.addDoor(a, 'top')
  assert.equal(map.addDoor(a, 'top'), null)
  assert.ok(map.addDoor(a, 'left'))
  assert.ok(map.addDoor(a, 'bottom'))
  assert.equal(map.addDoor(a, 'right'), null)
  map.remove(top)
  assert.ok(map.addDoor(a, 'right'))
  for (let i = 0; i < 16; i++) assert.ok(map.addObject(a, 'lamp'))
  assert.equal(map.addObject(a, 'lamp'), null)
  for (let i = 1; i < 60; i++) assert.ok(map.addRoom(i, -i))
  assert.equal(map.addRoom(61, 0), null)
  assert.equal(map.data.rooms.length, 60)
})

test('routes have a direction, support multiple destinations and reject bad endpoints', () => {
  const { map, a, left, top, right, radio } = sample()
  const path = map.connect(left, right)
  for (const [from, to] of [
    [left, left], [left, top], [radio, radio], [a, right], [left, radio], [right, a],
    [path, left], [null, right], [right, '3'], [300, 400],
  ]) assert.equal(map.connect(from, to), null)
  assert.equal(map.setCondition(path, 'use'), false)
  assert.ok(map.connect(right, left))
  assert.ok(map.connect(right, top))
  assert.ok(map.connect(radio, left))
  const remote = map.connect(radio, right)
  assert.equal(map.setCondition(remote, 'off'), true)
  assert.equal(map.connect(radio, right), remote)
  assert.equal(map.data.links.length, 5)
  assert.deepEqual(map.data.links.at(-1), { id: remote, from: radio, to: right, condition: 'off' })
})

test('door routes have independent optional era notes and reject item conditions', () => {
  const { map, left, right, radio } = sample()
  const outgoing = map.connect(left, right), incoming = map.connect(right, left)
  const item = map.connect(radio, right)
  const values = () => map.data.links.map(l => l.condition)
  assert.deepEqual(values(), ['', '', ''])
  assert.equal(map.setCondition(outgoing, 'past'), true)
  assert.equal(map.setCondition(incoming, 'present'), true)
  assert.equal(map.setCondition(item, 'on'), true)
  for (const invalid of ['on', 'carry', 'open', 'invalid', null]) assert.equal(map.setCondition(outgoing, invalid), false)
  for (const invalid of ['past', 'present']) assert.equal(map.setCondition(item, invalid), false)
  assert.deepEqual(values(), ['past', 'present', 'on'])
  const restored = createMap(JSON.stringify(map.data))
  assert.deepEqual(restored.data, map.data)
  assert.equal(map.setCondition(outgoing, ''), true)
  assert.deepEqual(values(), ['', 'present', 'on'])
  assert.ok(map.undo())
  assert.deepEqual(values(), ['past', 'present', 'on'])
  assert.ok(map.redo())
  assert.deepEqual(values(), ['', 'present', 'on'])
})

test('a drop can cover another room without changing room numbers, links or drawing history', () => {
  const { map, a, b, left, right, radio } = sample()
  map.connect(left, right)
  map.setCondition(map.connect(radio, right), 'on')
  const before = map.data
  assert.deepEqual(before.stack, [a, b])
  assert.equal(map.move(a, 8, 0), true)
  const dropped = map.data
  assert.deepEqual(dropped.rooms, [{ ...before.rooms[0], x: 8, y: 0 }, before.rooms[1]])
  assert.deepEqual(dropped.links, before.links)
  assert.deepEqual(dropped.stack, [b, a])
  assert.equal(map.undo(), true)
  assert.deepEqual(map.data, before)
  assert.equal(map.redo(), true)
  assert.deepEqual(map.data, dropped)
  const loaded = createMap(JSON.stringify(dropped))
  assert.deepEqual(loaded.data, dropped)
  assert.equal(loaded.move(b, -200, 400), true)
  assert.deepEqual(loaded.data.stack, [a, b])
  assert.equal(loaded.remove(a), true)
  assert.deepEqual(loaded.data.stack, [b])
  loaded.undo()
  assert.deepEqual(loaded.data.stack, [a, b])
})

test('old or partial saves recover a unique stacking order for every existing room', () => {
  const { map, a, b, radio } = sample()
  const c = map.addRoom(-12, 45)
  const saved = { ...map.data }
  delete saved.stack
  assert.deepEqual(createMap(saved).data.stack, [a, b, c])
  saved.stack = [b, 1000, b, radio, null, a]
  const stack = createMap(saved).data.stack
  assert.equal(stack.length, 3)
  assert.deepEqual(new Set(stack), new Set([a, b, c]))
  assert.ok(stack.indexOf(b) < stack.indexOf(a))
})

test('conditions reflect the item, allow clearing and cannot be shared or forged', () => {
  const { map, a, left } = sample()
  for (const [kind, spec] of Object.entries(kinds)) {
    const allowed = ['', 'use']
    if (spec.switchable) allowed.push('on', 'off')
    if (spec.portable) allowed.push('carry')
    if (kind === 'cabinet') allowed.push('open', 'closed')
    assert.deepEqual(conditions(kind), allowed)
    const link = map.connect(map.addObject(a, kind), left)
    assert.equal(map.data.links.at(-1).condition, '')
    for (const condition of allowed.slice(1)) assert.equal(map.setCondition(link, condition), true)
    assert.equal(map.setCondition(link, ''), true)
    for (const bad of ['on', 'off', 'carry', 'open', 'closed', 'later', null, ['use']]) {
      if (typeof bad !== 'string' || !allowed.includes(bad)) assert.equal(map.setCondition(link, bad), false)
    }
  }
  for (const kind of ['door', 'constructor', ['radio'], null, undefined])
    assert.deepEqual(conditions(kind), [''])
  assert.equal(map.setCondition(a, 'use'), false)
  conditions('radio').push('open')
  assert.deepEqual(conditions('radio'), ['', 'use', 'on', 'off', 'carry'])
})

test('deletion removes all incident links in one undoable edit and leaves unrelated links alone', () => {
  const { map, a, b, left, top, right, radio } = sample()
  const first = map.connect(left, right)
  map.connect(right, left)
  map.connect(radio, left)
  map.connect(radio, right)
  const keep = map.connect(map.addObject(b, 'clock'), right)
  const saved = structuredClone(map.data)
  for (const [id, count] of [[first, 4], [left, 2], [radio, 3], [a, 1], [b, 1]]) {
    assert.equal(map.remove(id), true)
    assert.equal(map.remove(id), false)
    assert.equal(map.data.links.length, count)
    if (id === a) assert.deepEqual(map.data.links.map(l => l.id), [keep])
    if (id === left) assert.deepEqual(map.data.rooms[0].doors.map(d => d.id), [top])
    assert.equal(map.undo(), true)
    assert.deepEqual(map.data, saved)
  }
})

test('undo and redo retain only 40 successful edits and loading starts with clean history', () => {
  const { map, a, left, radio } = sample()
  const id = map.connect(radio, left)
  for (let x = 1; x <= 45; x++) assert.equal(map.move(a, x, 0), true)
  for (let i = 0; i < 40; i++) assert.equal(map.undo(), true)
  assert.equal(map.data.rooms[0].x, 5)
  assert.equal(map.canUndo, false)
  assert.equal(map.undo(), false)
  assert.equal(map.move(a, 5, 0), false)
  assert.equal(map.connect(radio, left), id)
  assert.equal(map.setCondition(id, ''), false)
  assert.equal(map.remove(-1), false)
  assert.equal(map.canRedo, true)
  assert.equal(map.redo(), true)
  assert.equal(map.data.rooms[0].x, 6)
  assert.equal(map.setCondition(id, 'carry'), true)
  assert.equal(map.canRedo, false)
  assert.equal(map.redo(), false)
  const saved = JSON.parse(JSON.stringify(map.data))
  const restored = createMap(saved)
  assert.equal(restored.canUndo, false)
  assert.equal(restored.canRedo, false)
  assert.deepEqual(restored.data, map.data)
  saved.rooms[0].objects.length = 0
  assert.deepEqual(restored.data, map.data)
})

test('damaged saves discard malformed entries, duplicate IDs, illegal paths and stale counters', () => {
  for (const bad of [null, '', '{', 'oops', [], 12, { rooms: 'x', links: [null] }])
    assert.deepEqual(createMap(bad).data, createMap().data)
  const { map, a, left, top, right, radio } = sample()
  const path = map.connect(radio, right)
  const saved = structuredClone(map.data)
  saved.rooms.push(null, { ...saved.rooms[0], id: 60 }, { ...saved.rooms[1], id: -1, number: 5 })
  saved.rooms[0].doors.push({ id: 88, side: 'top' }, { id: a, side: 'bottom' })
  saved.rooms[0].objects.push({ id: left, kind: 'lamp' }, { id: 56, kind: '__proto__' }, null)
  saved.links.push(null, { id: a, from: right, to: left }, { id: 93, from: left, to: top },
    { id: 99, from: radio, to: right }, { id: 97, from: 404, to: right })
  saved.links[0].condition = 'open'
  saved.nextId = 1
  saved.nextNumber = Number.MAX_SAFE_INTEGER
  const restored = createMap(JSON.stringify(saved))
  assert.deepEqual(restored.data.rooms, map.data.rooms)
  assert.deepEqual(restored.data.links, [{ id: path, from: radio, to: right, condition: '' }])
  assert.ok(restored.addRoom(-1, 1) > path)
  assert.equal(restored.data.rooms.at(-1).number, 3)
})

test('loading enforces the same room capacities and exposes only immutable journal fields', () => {
  const rooms = Array.from({ length: 61 }, (_, i) => ({ id: i + 1, number: i + 1, x: i, y: -1, hidden: 'x' }))
  Object.assign(rooms[0], {
    doors: ['left', 'top', 'right', 'bottom'].map((side, i) => ({ id: 100 + i, side })),
    objects: Array.from({ length: 17 }, (_, i) => ({ id: 200 + i, kind: 'chair' })),
  })
  const map = createMap({ rooms, links: [{ id: 300, from: 200, to: 103 }], undo: [{}] })
  const saved = map.data
  assert.equal(saved.rooms.length, 60)
  assert.equal(saved.rooms[0].doors.length, 3)
  assert.equal(saved.rooms[0].objects.length, 16)
  assert.deepEqual(saved.links, [])
  assert.ok(!('hidden' in saved.rooms[0]) && !('undo' in saved))
  assert.equal(Reflect.set(map, 'data', {}), false)
  assert.equal(Reflect.set(saved.rooms[0].doors[0], 'side', 'bottom'), false)
  assert.equal(Reflect.deleteProperty(saved.rooms[0].objects, 0), false)
  assert.equal(map.remove(1), true)
  assert.equal(saved.rooms.length, 60)
  assert.equal(map.data.rooms.length, 59)
  assert.equal(map.undo(), true)
  assert.deepEqual(map.data, saved)
  assert.equal(map.redo(), true)
  assert.equal(map.data.rooms.length, 59)
})
