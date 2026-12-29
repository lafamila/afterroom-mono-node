import assert from 'node:assert/strict'
import test from 'node:test'
import { Game } from '../server/game.mjs'
import { wallHit } from '../public/walls.mjs'

function session() {
  const game = new Game(
    { seed: 'paint1', count: 5, minutes: 0 },
    [
      { id: 'a', name: '하늘' },
      { id: 'b', name: '바다' },
    ],
    1000,
  )
  const [a, b] = game.players
  const hit = wallHit(game.world.rooms[0], { ...a, y: 1.59 }, { x: 0, y: 0, z: 1 })
  const mark = {
    type: 'spray',
    room: 0,
    wall: hit.wall,
    points: [
      [hit.u, hit.v],
      [hit.u + 0.01, hit.v + 0.02],
    ],
  }
  return { game, a, b, mark }
}

test('paint is attached to the room, visible to peers and survives carrying the can away and returning', () => {
  const { game: g, a, b, mark } = session()
  g.act(a.id, { type: 'pickup', id: '0-spray' }, 1000)
  g.act(a.id, mark, 1150)
  const wall = g.view(b.id, 1200).room
  assert.deepEqual(wall.paint, [{ wall: mark.wall, points: mark.points }])
  assert.equal(g.view(b.id, 1200).events.at(-1).event, 'spray')
  function enter(index) {
    const d = g.world.rooms[a.room].doors[index]
    Object.assign(a, { x: d.x * 0.9, z: d.z * 0.9 })
    g.act(a.id, { type: 'door', id: d.id }, 1500)
  }
  enter(1)
  assert.deepEqual(g.view(a.id, 1500).room.paint, [])
  enter(0)
  assert.equal(g.view(a.id, 1500).room.goal, true)
  assert.equal(a.held.id, '0-spray')
  enter(0)
  assert.deepEqual(g.view(a.id, 1500).room.paint, wall.paint)
  assert.equal(a.held.id, '0-spray')
  assert.ok(!g.objects(a).some((o) => o.id === '0-spray'))
})

test('spray crosses from past to present without disclosing the painter or future edits', () => {
  const { game: g, a, b, mark } = session()
  a.past = true
  g.act(a.id, { type: 'pickup', id: '0-spray' }, 1000)
  g.act(a.id, mark, 1100)
  assert.deepEqual(g.view(b.id, 1100).players, [])
  assert.deepEqual(g.view(b.id, 1100).room.paint, g.view(a.id, 1100).room.paint)
  g.act(a.id, { type: 'drop' }, 1150)
  const item = g.objects(b).find((o) => o.kind === 'spray')
  assert.ok(item)
  g.act(b.id, { type: 'pickup', id: item.id }, 1200)
  g.act(b.id, mark, 1300)
  assert.equal(g.view(b.id, 1300).room.paint.length, 2)
  assert.equal(g.view(a.id, 1300).room.paint.length, 1)
  assert.ok(!g.view(a.id, 1300).events.some((e) => e.event === 'spray'))
})

test('invalid, out-of-range and occluded spray commands leave no paint', () => {
  const { game: g, a, mark } = session()
  const paint = (changes) => g.act(a.id, { ...mark, ...changes }, 1000)
  assert.throws(() => paint({}))
  g.act(a.id, { type: 'pickup', id: '0-spray' }, 1000)
  for (const changes of [
    { room: 1 },
    { wall: 999 },
    { points: [[1.1, 0]] },
    { points: [[null, 0]] },
    { points: [] },
    {
      points: [
        [0.5, 0.5],
        [0.55, 0.5],
      ],
    },
    { points: Array(33).fill([0.5, 0.5]) },
  ]) {
    assert.throws(() => paint(changes))
  }
  const board = g.objects(a).find((o) => o.kind === 'board')
  Object.assign(board, { x: a.x, z: a.z + 1 })
  assert.throws(() => paint({}))
  a.z = -1
  assert.throws(() => paint({}))
  assert.equal(g.view(a.id, 1000).room.paint.length, 0)
})

test('oldest batches expire when a wall gets full without mixing the two timelines', () => {
  const { game: g, a, b, mark } = session()
  b.past = true
  g.act(a.id, { type: 'pickup', id: '0-spray' }, 1000)
  for (let i = 0; i < 55; i++) {
    g.act(a.id, { ...mark, points: Array(32).fill([0.5, 0.5]) }, 1100 + 100 * i)
  }
  const view = g.view(a.id, 7000)
  assert.equal(view.room.paint.length, 48)
  assert.equal(g.view(b.id, 7000).room.paint.length, 0)
})

test('a fixed supply clips the last stroke and emits one empty click, without accepting extra paint', () => {
  const { game: g, a, b, mark } = session()
  g.act(a.id, { type: 'pickup', id: '0-spray' }, 1000)
  assert.equal(a.held.remaining, 12)
  assert.throws(() => g.act(a.id, { ...mark, id: 'different-can' }, 1100))
  assert.throws(() => g.act(a.id, { ...mark, points: [...mark.points, [1, 1]] }, 1100))
  assert.equal(a.held.remaining, 12)
  // This room is 14 metres wide. Draw 11.90 m with 85 segments of 14 cm.
  const line = (n) => Array.from({ length: n + 1 }, (_, i) => [0.5 + (i % 2) * 0.01, 0.5])
  for (let i = 0; i < 5; i++) g.act(a.id, { ...mark, points: line(17) }, 1200 + i * 150)
  assert.ok(Math.abs(a.held.remaining - 0.1) < 1e-7)
  g.act(a.id, { ...mark, points: line(4) }, 2700)
  assert.equal(a.held.remaining, 0)
  const { paint, paintVersion } = g.view(a.id, 2700).room
  const final = paint.at(-1).points
  assert.equal(final.length, 2)
  assert.ok(Math.abs((final[1][0] - 0.5) * 14 - 0.1) < 1e-7)
  g.act(a.id, mark, 2750)
  assert.equal(g.view(a.id, 2800).room.paintVersion, paintVersion)
  for (const p of [a, b]) {
    const view = g.view(p.id, 2800)
    assert.equal(view.events.filter((e) => e.event === 'empty').length, 1)
  }
  assert.equal(g.view(b.id, 2800).players[0].held.remaining, 0)
  g.act(a.id, { type: 'drop' }, 2850)
  assert.equal(g.objects(b).find((o) => o.id === '0-spray').remaining, 0)
  g.act(b.id, { type: 'pickup', id: '0-spray' }, 2900)
  g.act(b.id, mark, 3000)
  assert.equal(g.view(b.id, 3000).room.paintVersion, paintVersion)
  g.remove(b.id, 3100)
  assert.equal(g.objects(a).find((o) => o.id === '0-spray').remaining, 0)
})

test('each packed can has its own budget and an empty field can is ineligible for salvage', () => {
  const { game: g, a, b, mark } = session()
  a.bag = ['spray']
  g.act(a.id, { type: 'deploy', slot: 0 }, 1000)
  g.act(a.id, { ...mark, points: [[0.5, 0.5]] }, 1010)
  assert.equal(a.held.remaining, 11.96)
  g.act(b.id, { type: 'pickup', id: '0-spray' }, 1020)
  assert.equal(b.held.remaining, 12)
  b.held.remaining = 0
  for (const p of [a, b]) Object.assign(p, { room: 4, x: 0, z: 0 })
  g.act(a.id, { type: 'answer', id: '4-phone' }, 1200)
  assert.deepEqual(g.loot, [])
})

test('a drawer conceals the spent model, then exposes it without refilling when reopened', () => {
  const { game: g, a } = session()
  g.act(a.id, { type: 'pickup', id: '0-spray' }, 1000)
  a.held.remaining = 0
  const box = g.objects(a).find((o) => o.kind === 'cabinet')
  Object.assign(a, { x: box.x - 1.25, z: box.z })
  const use = (type) => g.act(a.id, { type, id: box.id }, 1200)
  use('drawer')
  use('store')
  use('drawer')
  const cabinet = () => g.view(a.id, 1200).objects.find((o) => o.kind === 'cabinet')
  assert.ok(!('content' in cabinet()))
  use('drawer')
  assert.equal(cabinet().content.remaining, 0)
  use('take')
  assert.equal(a.held.remaining, 0)
})

test('the tutorial client can paint with a pre-meter server snapshot but never with an explicitly empty can', async () => {
  const { createSprayer } = await import('../public/spray.mjs')
  const g = new Game({ tutorial: true, minutes: 0 }, [{ id: 'a', name: '하늘' }], 1000)
  const [p] = g.players
  Object.assign(p, { x: 2.6, z: 1.4 })
  g.act(p.id, { type: 'pickup', id: '0-spray' }, 1100)
  Object.assign(p, { x: 8.7, z: 1.5, yaw: Math.PI / 2 })
  const game = structuredClone(g.view(p.id, 1200))
  delete game.me.held.remaining
  const camera = { ...game.me, y: 1.59, pitch: 0 }
  const packets = []
  const spray = createSprayer(
    { clientWidth: 1100, clientHeight: 720 },
    camera,
    { play() {} },
    async (type, data) => packets.push({ type, ...data }),
  )
  assert.ok(spray.sample(game, 550, 360))
  assert.equal(spray.preview(game.room).paint.length, 1)
  spray.lift()
  assert.equal(packets.length, 1)
  g.act('a', packets[0], 1300)
  assert.equal(g.view('a', 1300).room.paint.length, 1)
  assert.equal(p.held.remaining, 11.96)
  camera.held.remaining = 0
  assert.equal(spray.sample(game, 550, 360), false)
  spray.lift()
  assert.equal(packets.length, 1)
})

test('one 12m supply is shared between wall and floor, including mirrored historical paint', () => {
  const { game: g, a, b, mark } = session()
  a.past = true
  g.act(a.id, { type: 'pickup', id: '0-spray' }, 1000)
  assert.equal(a.held.remaining, 12)
  g.act(a.id, mark, 1100)
  const before = a.held.remaining
  const { w, d } = g.world.rooms[0]
  const points = [
    [0.5, 0.5],
    [0.5 + 0.12 / w, 0.5 + 0.16 / d],
  ]
  g.act(a.id, { type: 'spray', wall: -1, room: 0, points }, 1250)
  assert.ok(Math.abs(before - a.held.remaining - 0.2) < 1e-8)
  const visible = g.view(b.id, 1300).room.paint
  assert.deepEqual(visible, g.view(a.id, 1300).room.paint)
  assert.equal(visible.length, 2)
  assert.deepEqual(visible[1], { wall: -1, points })
  assert.equal(g.view(b.id, 1300).players.length, 0)
  const left = a.held.remaining
  for (const [wall, points] of [
    [-2, [[0.5, 0.5]]],
    [-1, [[0.5, 1]]],
    [
      -1,
      [
        [0.5, 0.5],
        [0.65, 0.5],
      ],
    ],
  ]) {
    assert.throws(() => g.act(a.id, { type: 'spray', room: 0, wall, points }, 1400))
    assert.equal(a.held.remaining, left)
  }
})

test('floor spray works at the feet but cannot go underneath a solid piece of furniture', () => {
  const { game: g, a } = session()
  g.act(a.id, { type: 'pickup', id: '0-spray' }, 1000)
  Object.assign(a, { x: 0, z: 0 })
  const dot = { type: 'spray', room: 0, wall: -1, points: [[0.5, 0.5]] }
  g.act(a.id, dot, 1200)
  assert.equal(a.held.remaining, 11.96)
  const cabinet = g.objects(a).find((o) => o.kind === 'cabinet')
  Object.assign(cabinet, { x: 1.5, z: 0 })
  const room = g.world.rooms[0]
  assert.throws(() => g.act(a.id, { ...dot, points: [[0.5 + 1.5 / room.w, 0.5]] }, 1300))
  assert.equal(a.held.remaining, 11.96)
})
