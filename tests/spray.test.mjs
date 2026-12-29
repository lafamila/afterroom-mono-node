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
