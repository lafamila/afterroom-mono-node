import assert from 'node:assert/strict'
import test from 'node:test'
import { canPlace, ports, trace } from '../public/journal-layout.mjs'
import { createMap } from '../public/journal-map.mjs'
import { initialItems } from '../server/interactions.mjs'
import { tutorialJournal } from '../server/tutorial-journal.mjs'
import { generate, passage, tutorialWorld } from '../server/world.mjs'

const side = door => door.x < 0 ? 'left' : door.x > 0 ? 'right' : door.z < 0 ? 'top' : 'bottom'

test('the example is a normal journal page with the four practice rooms, their doors and all props', () => {
  const world = tutorialWorld(42)
  const before = structuredClone(world)
  const page = tutorialJournal(world)
  assert.deepEqual(world, before)
  assert.deepEqual(Object.keys(page).sort(), ['id', 'map', 'name'])
  assert.equal(page.id, 'tutorial-guide')
  assert.equal(page.name, '탐사원 서윤')
  assert.deepEqual(createMap(JSON.parse(JSON.stringify(page.map))).data, page.map)
  assert.deepEqual(page.map.rooms.map(r => r.number), [1, 2, 3, 4])
  const items = initialItems(world)
  for (const room of page.map.rooms) {
    const actual = world.rooms[room.number - 1]
    assert.equal(room.shape ?? 'rect',actual.rects.length === 2 ? 'cross' : 'rect')
    assert.deepEqual(room.doors.map(d => d.side).sort(), actual.doors.map(side).sort())
    assert.deepEqual(room.objects.map(o => o.kind).sort(), items.filter(o => o.room === actual.id).map(o => o.kind).sort())
  }
  assert.throws(() => tutorialJournal(generate('normal', 8)), /tutorial/i)
})

test('both directions describe the arrival era, including the two exits through the same physical door', () => {
  const world = tutorialWorld(7)
  const { map } = tutorialJournal(world)
  const doors = new Map()
  for (const room of map.rooms) {
    for (const door of room.doors) {
      const actual = world.rooms[room.number - 1].doors.find(d => side(d) === door.side)
      doors.set(door.id, actual.id)
    }
  }
  const routes = map.links.filter(l => doors.has(l.from))
  assert.equal(routes.length, 7)
  for (const [from, to, wasPast] of [
    ['0-0', '1-0', false], ['1-0', '0-0', false],
    ['0-1', '2-0', false], ['2-0', '0-1', false],
    ['2-0', '3-0', true], ['3-0', '2-0', true], ['0-2', '3-0', false],
  ]) {
    const [room, index] = String(from).split('-').map(Number)
    const destination = passage(world, world.links[room][index], wasPast)
    const link = routes.find(l => doors.get(l.from) === from && doors.get(l.to) === to)
    assert.ok(link, from + ' → ' + to)
    assert.equal(destination.room, parseInt(String(to)))
    assert.equal(link.condition, destination.past ? 'past' : 'present')
  }
})

test('switch labels follow the two assignments and all four power combinations without covering other notes', () => {
  const variants = new Set()
  for (let i = 0; i < 32; i++) {
    const world = tutorialWorld(i)
    const { map } = tutorialJournal(world)
    const first = map.rooms[0]
    const gates = world.gates.get(0)
    variants.add(gates.map(g => g.item + g.openWhen).join())
    assert.equal(map.links.length, 9)
    for (const gate of gates) {
      const item = world.origins.find(o => o.id === gate.item)
      const wall = side(world.rooms[0].doors.find(d => d.id === gate.door))
      const recorded = first.objects.find(o => o.kind === item.kind)
      assert.equal(recorded.state, item.on ? 'on' : 'off')
      const from = recorded.id
      const to = first.doors.find(d => d.side === wall).id
      const link = map.links.find(l => l.from === from && l.to === to)
      assert.equal(link.condition, gate.openWhen ? 'on' : 'off')
      assert.notEqual(link.condition, item.on ? 'on' : 'off')
    }
    for (const room of map.rooms) assert.ok(canPlace(map.rooms, room))
    const pins = ports(map.rooms), labels = []
    for (const link of map.links) {
      const reciprocal = map.links.some(l => l.from === link.to && l.to === link.from)
      const label = trace(pins.get(link.from), pins.get(link.to), map.rooms, reciprocal, labels)
      for (const other of labels)
        assert.ok(Math.abs(label.x - other.x) >= 40 || Math.abs(label.y - other.y) >= 26)
      for (const pin of pins.values())
        assert.ok(Math.abs(label.x - pin.x) >= 18 + pin.size / 2 || Math.abs(label.y - pin.y) >= 11 + pin.size / 2)
      labels.push(label)
    }
  }
  assert.equal(variants.size, 8)
})
