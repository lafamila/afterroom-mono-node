import test from 'node:test'
import assert from 'node:assert/strict'
import { kinds } from '../public/rules.mjs'
import { objectIcon } from '../public/journal-art.mjs'
import { half, freePlace, canPlace, fitView, ports, trace, walls, zoomAt } from '../public/journal-layout.mjs'

test('the palette represents every game object without using a room or seed', () => {
  const icons = Object.keys(kinds).map(objectIcon)
  assert.equal(new Set(icons).size, icons.length)
  for (const svg of icons) assert.match(svg, /^<svg .*<\/svg>$/s)
  assert.equal(objectIcon('not-a-game-object'), '')
})

test('a blank page accommodates both timelines in any viewport, without overlapping rooms', () => {
  for (const [width, height] of [[360, 610], [925, 476], [682, 192]]) {
    const rooms = []
    let view = { x: 0, y: 0, zoom: 1 }
    for (let i = 0; i < 60; i++) {
      const p = freePlace(rooms, view, height > width)
      assert.ok(canPlace(rooms, p))
      rooms.push({ ...p, id: i + 1 })
      assert.equal(canPlace(rooms, p), false)
      view = fitView(rooms, width, height)
      for (const room of rooms) {
        assert.ok((Math.abs(view.x - room.x) + half) * view.zoom < width / 2)
        assert.ok((Math.abs(view.y - room.y) + half) * view.zoom < height / 2)
      }
    }
  }
})

test('zoom keeps the world point underneath a cursor in place', () => {
  const before = { x: 230, y: -320, zoom: .72 }
  const after = zoomAt(before, 1.4, { x: -110, y: 175 })
  assert.equal(after.zoom, 1.4)
  assert.ok(Math.abs(after.x - 110 / after.zoom - before.x + 110 / before.zoom) < .001)
  assert.ok(Math.abs(after.y + 175 / after.zoom - before.y - 175 / before.zoom) < .001)
  const pinch = zoomAt(before, 1.4, { x: -110, y: 175 }, { x: 30, y: -10 })
  assert.ok(Math.abs(pinch.x + 30 / pinch.zoom - before.x + 110 / before.zoom) < .001)
  assert.ok(Math.abs(pinch.y - 10 / pinch.zoom - before.y - 175 / before.zoom) < .001)
})

function room(id, x, y, side, count = 1) {
  return { id, x, y, doors: [{ id: id + 1, side }], objects: Array.from({ length: count }, (_, i) =>
    ({ id: id + 2 + i, kind: 'fridge' })) }
}

test('all sixteen wall combinations have distinct anchored routes to the other room', () => {
  for (const start of Object.keys(walls)) for (const end of Object.keys(walls)) {
    const rooms = [room(1, 0, 0, start), room(20, 312, 0, end)]
    const pins = ports(rooms)
    const a = pins.get(2), b = pins.get(21)
    const { d } = trace(a, b, rooms)
    assert.match(d, /^M/)
    assert.doesNotMatch(d, /NaN|undefined/)
    assert.notEqual(trace(a, b, rooms, true).d, trace(b, a, rooms, true).d)
    const moved = [rooms[0], { ...rooms[1], y: -360 }]
    assert.notEqual(trace(a, ports(moved).get(21), moved).d, d)
    const local = trace(pins.get(3), a, rooms)
    assert.ok(Number.isFinite(local.x) && Number.isFinite(local.y))
  }
})

test('a packed square keeps each item and door independently selectable', () => {
  for (let count = 1; count <= 16; count++) {
    const r = room(1, -312, 432, 'bottom', count)
    const items = [...ports([r]).values()]
    for (const p of items.filter(p => p.kind)) {
      assert.ok(Math.abs(p.x - r.x) + p.size / 2 < half)
      assert.ok(Math.abs(p.y - r.y) + p.size / 2 < half)
      for (const q of items.filter(q => q !== p))
        assert.ok(Math.max(Math.abs(p.x - q.x), Math.abs(p.y - q.y)) >= (p.size + q.size) / 2)
    }
  }
})

test('era tags on facing and return routes leave the doors and both arrowheads exposed', () => {
  for (const [side, x, y, other] of [['right', 312, 0, 'left'], ['bottom', 0, 312, 'top']]) {
    const rooms = [room(1, 0, 0, side), room(10, x, y, other)]
    const pins = ports(rooms)
    const a = pins.get(2), b = pins.get(11)
    const out = trace(a, b, rooms, true)
    const back = trace(b, a, rooms, true, [out])
    assert.ok(Math.abs(out.x - back.x) >= 40 || Math.abs(out.y - back.y) >= 26)
    for (const tag of [out, back, trace(a, b, rooms)]) {
      for (const pin of [a, b])
        assert.ok(Math.abs(tag.x - pin.x) >= 40 || Math.abs(tag.y - pin.y) >= 33)
      assert.ok(Math.abs(tag.x - x / 2) < 42 && Math.abs(tag.y - y / 2) < 42)
    }
  }
})

test('fit view includes both era notes even when a route runs around the outside walls', () => {
  for (const [width, height, x, y] of [[620, 268, 312, 0], [346, 610, 0, 312], [520, 550, 250, 350]]) {
    for (const start of Object.keys(walls)) for (const end of Object.keys(walls)) {
      const rooms = [room(1, 0, 0, start), room(10, x, y, end)]
      const pins = ports(rooms)
      const a = pins.get(2), b = pins.get(11)
      const view = fitView(rooms, width, height)
      const first = trace(a, b, rooms, true)
      const second = trace(b, a, rooms, true, [first])
      for (const tag of [first, second, trace(a, b, rooms)]) {
        assert.ok((Math.abs(tag.x - view.x) + 18) * view.zoom <= width / 2)
        assert.ok((Math.abs(tag.y - view.y) + 11) * view.zoom <= height / 2)
      }
      assert.ok(Math.abs(first.x - second.x) >= 38 || Math.abs(first.y - second.y) >= 24)
    }
  }
})

test('a condition badge does not cover the selected item, other items or a door', () => {
  for (const count of [1, 2, 3, 4, 5, 9, 12, 16]) {
    for (const side of Object.keys(walls)) {
      const r = room(1, -120, 360, side, count)
      const pins = ports([r])
      for (const item of r.objects) {
        const label = trace(pins.get(item.id), pins.get(2), [r])
        for (const p of pins.values()) {
          assert.ok(Math.abs(label.x - p.x) >= 18 + p.size / 2 || Math.abs(label.y - p.y) >= 11 + p.size / 2,
            count + ' items, ' + side + ' door, label of ' + item.id + ' overlaps ' + p.id)
        }
      }
    }
  }
})

test('items linked to a shared remote door get separate readable labels', () => {
  for (const [x, y, side] of [[312, 0, 'left'], [0, 312, 'top'], [-312, 0, 'right'], [0, -312, 'bottom']]) {
    const rooms = [room(1, 0, 0, 'right', 2), room(10, x, y, side)]
    const pins = ports(rooms)
    const first = trace(pins.get(3), pins.get(11), rooms)
    const second = trace(pins.get(4), pins.get(11), rooms, false, [first])
    assert.ok(Math.abs(first.x - second.x) > 36 || Math.abs(first.y - second.y) > 22)
  }
})

test('successive observations pack around the page even if the editor zooms into each new room', () => {
  for (const portrait of [false, true]) {
    const rooms = []
    let view = { x: 0, y: 0 }
    for (let i = 0; i < 12; i++) {
      view = freePlace(rooms, view, portrait)
      rooms.push({ ...view, id: i + 1 })
    }
    const fit = fitView(rooms, portrait ? 350 : 1076, portrait ? 640 : 564)
    assert.ok(fit.zoom > (portrait ? .3 : .5))
  }
})
