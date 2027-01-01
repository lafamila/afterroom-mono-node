import assert from 'node:assert/strict'
import test from 'node:test'
import { Game } from '../server/game.mjs'
import { createSprayer, createSprayPen } from '../public/spray.mjs'
import { createPixelPaint, paintSurfaces, paintTarget } from '../public/pixel/paint.mjs'
import { FLOOR, paintPoint, walls } from '../public/walls.mjs'

function scene(w = 8, d = 8) {
  return {
    room: { id: 0, w, d, rects: [{ x: 0, z: 0, w, d }], doors: [], paint: [], paintVersion: 0 },
    me: { x: 0, z: 0, yaw: 0, held: { kind: 'spray', id: 'can', remaining: 12 } },
    objects: [],
  }
}

test('the nearest forward sheet has the same horizontal orientation as the physical wall', () => {
  const g = scene()
  const edges = walls(g.room)
  for (const [id, edge] of edges.entries()) {
    const [face] = paintSurfaces(g, edge.yaw)
    assert.equal(face.wall, id)
    const left = face.at(0.25, 0.25),
      right = face.at(0.75, 0.75)
    assert.ok(right.u > left.u && right.v < left.v)
    const a = paintTarget(g, id, left.u, left.v),
      b = paintTarget(g, id, right.u, right.v)
    assert.ok((b.x - a.x) * edge.c + (b.z - a.z) * edge.s > 0)
    assert.ok(a.y > b.y)
  }
})

test('the floor follows the map axes, and an empty wall list still offers a cropped floor', () => {
  const g = scene(28, 16)
  g.me.x = 5
  const sheets = paintSurfaces(g, 0)
  assert.equal(sheets.length, 1)
  const [floor] = sheets
  assert.equal(floor.wall, FLOOR)
  assert.ok(floor.width < g.room.w / 2)
  const at = (x, y) => {
    const { u, v } = floor.at(x, y)
    return paintTarget(g, FLOOR, u, v)
  }
  assert.ok(Math.abs(at(0.5, 0.5).x - 5) < 0.15)
  assert.ok(at(0.7, 0.3).x > at(0.3, 0.7).x)
  assert.ok(at(0.7, 0.3).z < at(0.3, 0.7).z)
  assert.equal(paintTarget(g, FLOOR, 0, 0), null)
})

test('a re-entrant corner, solid furniture, and a doorway cannot be painted through', () => {
  const g = scene(12, 12)
  g.room.rects = [
    { x: 0, z: 0, w: 12, d: 4 },
    { x: 0, z: 0, w: 4, d: 12 },
  ]
  g.me.x = -4
  const uv = [0.5 - 1.75 / 12, 0.5 + 3.4 / 12]
  assert.ok(paintPoint(g.room, FLOOR, ...uv))
  assert.equal(paintTarget(g, FLOOR, ...uv), null)
  g.me.x = 0
  g.objects = [{ kind: 'cabinet', x: 1, z: 0 }]
  assert.equal(paintTarget(g, FLOOR, 0.5 + 1 / 12, 0.5), null)
  const box = scene()
  box.room.doors = [{ x: 0, z: -4, yaw: 0 }]
  const north = walls(box.room).findIndex((w) => w.yaw === 0)
  assert.equal(paintTarget(box, north, 0.5, 0.5), null)
  assert.equal(paintTarget(box, FLOOR, 0.5, 0.99), null)
  assert.ok(paintTarget(box, north, 0.3, 0.5))
})

test('fast strokes split at door gaps and clip preview to the shared can budget', async () => {
  const g = scene()
  g.room.doors = [{ x: 0, z: -4, yaw: 0 }]
  const wall = walls(g.room).findIndex((w) => w.yaw === 0)
  const packets = []
  const pen = createSprayPen(g.me, { play() {} }, async (type, data) => packets.push({ type, ...data }))
  for (const u of [0.25, 0.75]) pen.sample(g, paintTarget(g, wall, u, 0.5), paintTarget)
  pen.lift()
  assert.ok(packets.length >= 2)
  for (const stroke of packets) {
    assert.equal(stroke.type, 'spray')
    assert.equal(stroke.id, 'can')
    assert.ok(stroke.points.length <= 32)
    assert.ok(stroke.points.every(([u]) => u < 0.5) || stroke.points.every(([u]) => u > 0.5))
    for (const [u, v] of stroke.points) assert.ok(paintTarget(g, wall, u, v))
  }
  const before = g.room.paint
  g.me.held.remaining = 0.1
  const preview = pen.snapshot(g.room)
  assert.equal(preview.remaining, 0)
  assert.equal(preview.room.paint.length, 1)
  assert.ok(Math.abs(preview.room.paint[0].points.at(-1)[0] - 0.2625) < 1e-5)
  assert.deepEqual(before, [])
  await Promise.resolve()
  assert.equal(pen.snapshot(g.room).room, g.room)
})

test('packets round-trip through the unchanged server and are visible to another guest', () => {
  const game = new Game(
    { seed: 'paint1', count: 5, minutes: 0 },
    [
      { id: 'a', name: '나' },
      { id: 'b', name: '동료' },
    ],
    1000,
  )
  game.act('a', { type: 'pickup', id: '0-spray' }, 1000)
  const g = structuredClone(game.view('a', 1100))
  const packets = []
  const pen = createSprayPen(g.me, { play() {} }, async (type, data) => packets.push({ type, ...data }))
  for (const sheet of paintSurfaces(g, Math.PI)) {
    for (const x of [0.25, 0.75]) {
      const { u, v } = sheet.at(x, 0.5)
      pen.sample(g, paintTarget(g, sheet.wall, u, v), paintTarget)
    }
    pen.lift()
  }
  assert.ok(packets.some((s) => s.wall === FLOOR))
  assert.ok(packets.some((s) => s.wall >= 0))
  const preview = pen.snapshot(g.room)
  for (const packet of packets) game.act('a', packet, 1200)
  assert.deepEqual(game.view('b', 1300).room.paint, preview.room.paint)
  assert.equal(game.view('a', 1300).me.held.remaining, preview.remaining)
})

function editor(t) {
  const win = new EventTarget()
  globalThis.window = win
  t.after(() => {
    delete globalThis.window
  })
  const dialog = new EventTarget(),
    canvas = new EventTarget(),
    root = new EventTarget()
  const level = {},
    fill = { style: {} }
  const elements = {
    dialog,
    'pixel-paint': root,
    'pixel-paint-canvas': canvas,
    'pixel-paint-level': level,
    'pixel-paint-index': {},
    'pixel-paint-walls': {},
    'pixel-paint-fill': fill,
  }
  const packets = [],
    sounds = [],
    marks = []
  const context = {
    fillRect(x, y, width, height) {
      if (this.fillStyle === '#d12720') marks.push([x + width / 2, y + height / 2])
    },
    stroke() {},
    save() {},
    restore() {},
    beginPath() {},
    rect() {},
    clip() {},
    moveTo() {},
    lineTo(x, y) {
      if (this.strokeStyle === '#d12720') marks.push([x, y])
    },
  }
  let captured
  Object.assign(canvas, {
    style: { setProperty() {} },
    dataset: {},
    getContext: () => context,
    getBoundingClientRect: () => ({ left: 20, top: 60, width: 400, height: 300 }),
    setPointerCapture: (id) => {
      captured = id
    },
    releasePointerCapture: () => {
      captured = null
    },
    hasPointerCapture: (id) => id === captured,
  })
  root.querySelectorAll = () => []
  root.remove = () => {
    elements['pixel-paint'] = null
  }
  function pointer(type, x = 220, id = 1) {
    canvas.dispatchEvent(Object.assign(new Event(type), { pointerId: id, button: 0, clientX: x, clientY: 210 }))
  }
  function choose(dataset) {
    root.closest = () => ({ dataset, getAttribute: () => null })
    root.dispatchEvent(new Event('click'))
  }
  const overlay = createPixelPaint({
    $: (key) => elements[key],
    open: () => {
      dialog.open = true
    },
    close: () => {
      dialog.open = false
      dialog.dispatchEvent(new Event('close'))
    },
    send: async (type, stroke) => packets.push({ type, ...stroke }),
    audio: { play: (sound) => sounds.push(sound) },
    toast: (message) => assert.fail(message),
  })
  t.after(overlay.stop)
  return { overlay, canvas, level, dialog, sounds, packets, pointer, marks, choose }
}

test('a held can previews immediately and flushes only the captured pointer on release and close', (t) => {
  const g = scene()
  const { overlay, canvas, dialog, pointer, packets, marks } = editor(t)
  overlay.show(g, { yaw: 0 })
  assert.equal(dialog.open, true)
  const before = marks.length
  pointer('pointerdown')
  assert.ok(marks.length > before)
  assert.equal(packets.length, 0)
  pointer('pointerup', 220, 2)
  assert.equal(packets.length, 0)
  pointer('pointermove', 240)
  pointer('pointerup', 240)
  assert.equal(packets.length, 1)
  assert.ok(packets[0].points.length > 1)
  assert.equal(packets[0].wall, Number(canvas.dataset.wall))
  pointer('pointerdown', 200)
  dialog.open = false
  dialog.dispatchEvent(new Event('close'))
  assert.equal(packets.length, 2)
  assert.equal(canvas.hasPointerCapture(1), false)
  pointer('pointerdown')
  pointer('pointerup')
  assert.equal(packets.length, 2)
})

test('an empty can keeps existing and incoming strokes visible, clicks once and never sends paint', (t) => {
  const g = scene()
  const { overlay, level, pointer, marks, packets, sounds } = editor(t)
  g.me.held.remaining = 0
  const wall = walls(g.room).findIndex((e) => e.yaw === 0)
  g.room.paint = [{ wall, points: [[0.5, 0.5]] }]
  overlay.show(g, { yaw: 0 })
  assert.equal(level.textContent, '0%')
  const before = marks.length
  assert.ok(before > 0)
  pointer('pointerdown')
  pointer('pointermove', 245)
  pointer('pointerup')
  const next = structuredClone(g)
  next.room.paint.push({ wall, points: [[0.4, 0.6]] })
  next.room.paintVersion++
  overlay.update(next, { yaw: 0 })
  assert.ok(marks.length > before)
  assert.deepEqual(sounds, ['empty'])
  assert.deepEqual(packets, [])
  assert.equal(g.room.paint.length, 1)
  overlay.stop()
})

test('losing the can cancels an unsent stroke instead of painting on a different surface', (t) => {
  const g = scene()
  const { overlay, dialog, pointer, packets } = editor(t)
  overlay.show(g, { yaw: 0 })
  pointer('pointerdown')
  overlay.update({ ...g, me: { ...g.me, held: null } }, { yaw: 0 })
  assert.equal(dialog.open, false)
  assert.deepEqual(packets, [])
})

test('leaving a pixel room discards an unfinished batch while closing the editor normally sends it', (t) => {
  for (const ending of ['discard','stop']) {
    const { overlay, dialog, pointer, packets } = editor(t)
    overlay.show(scene(), { yaw:0 })
    pointer('pointerdown')
    overlay[ending]()
    assert.equal(dialog.open, false)
    assert.equal(packets.length, ending === 'discard' ? 0 : 1)
  }
})

test('entering a pixel room clears an unfinished first-person mark without sending it to the next room', () => {
  const g = scene()
  const camera = { ...g.me, y:1.59, z:-3, pitch:0 }
  const packets = []
  const spray = createSprayer({clientWidth:800, clientHeight:600}, camera, {play() {}},
    async (_, mark) => packets.push(mark))
  assert.ok(spray.sample(g, 400, 300))
  assert.equal(spray.preview(g.room).paint.length, 1)
  spray.discard()
  spray.lift()
  assert.equal(spray.preview(g.room).paint.length, 0)
  assert.deepEqual(packets, [])
  g.room.id = 1
  assert.ok(spray.sample(g, 400, 300))
  spray.lift()
  assert.deepEqual(packets.map(mark => mark.room), [1])
})

test('switching between walls and the floor commits separate packets at matching surface coordinates', (t) => {
  const g = scene()
  const { overlay, canvas, pointer, packets, choose } = editor(t)
  overlay.show(g, { yaw: 0 })
  const north = Number(canvas.dataset.wall)
  pointer('pointerdown')
  choose({ step: '1' })
  const next = Number(canvas.dataset.wall)
  assert.notEqual(next, north)
  pointer('pointerdown')
  choose({ surface: 'floor' })
  assert.equal(Number(canvas.dataset.wall), FLOOR)
  pointer('pointerdown')
  pointer('pointercancel')
  assert.deepEqual(
    packets.map((p) => p.wall),
    [north, next, FLOOR],
  )
  assert.ok(packets.every((p) => p.points.length === 1 && p.points[0].every((v) => v === 0.5)))
})

test('an out-of-paint preview cannot queue another stroke before the server reply', (t) => {
  const g = scene()
  g.me.held.remaining = 0.03
  const { overlay, level, pointer, packets, sounds } = editor(t)
  overlay.show(g, { yaw: 0 })
  pointer('pointerdown')
  pointer('pointerup')
  assert.equal(level.textContent, '0%')
  pointer('pointerdown')
  pointer('pointerup')
  assert.equal(packets.length, 1)
  assert.deepEqual(sounds, ['spray', 'empty'])
})
