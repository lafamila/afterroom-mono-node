import assert from 'node:assert/strict'
import test from 'node:test'
import { createMap } from '../public/journal-map.mjs'
import { Game } from '../server/game.mjs'

const now = 1000
function match() {
  const game = new Game({ count:8, seed:'board/1' }, ['a','b','c'].map(id => ({ id, name:id.toUpperCase() })), now)
  const [a,b,c] = game.players
  function visit(p, room = 0, past = false) {
    const board = game.origins.find(o => o.room === room && o.kind === 'board')
    Object.assign(p, { room, past, x:board.x - Math.sign(board.x) * 1.6, z:board.z })
  }
  const save = (p, map, authorId = p.id) =>
    game.act(p.id, { type:'saveBoard', id:p.room + '-board', map, authorId }, now)
  const read = (p, authorId) =>
    game.act(p.id, { type:'readBoard', id:p.room + '-board', authorId }, now).map
  return { game, a, b, c, visit, save, read }
}

test('boards store independent copies per actual author, without putting the drawings in room state', () => {
  const { game, a, b, c, visit, save, read } = match()
  const map = createMap()
  const room = map.addRoom(480, -62)
  map.addObject(room, 'fridge')
  const before = structuredClone(map.data)
  const empty = createMap().data
  Object.assign(a, { x:0, z:0 })
  assert.throws(() => save(a, before), /가까이/)
  for (const p of [a, b, c]) visit(p)
  assert.deepEqual(save(a, before, b.id), { authors:[] })
  before.rooms[0].x = 123
  assert.throws(() => read(c, a.id))
  assert.deepEqual(save(b, empty).authors, [{ id:a.id, name:a.name }])
  assert.deepEqual(read(b, a.id), map.data)
  assert.deepEqual(save(c, empty).authors, [{ id:a.id, name:a.name }, { id:b.id, name:b.name }])
  assert.throws(() => read(b, 'ghost'))
  const view = game.view(c.id, now)
  assert.equal(view.objects.find(o => o.kind === 'board').entries, 3)
  assert.ok(!JSON.stringify(view).includes('nextNumber'))
  map.addObject(room, 'clock')
  assert.equal(read(b, a.id).rooms[0].objects.length, 1)
  save(a, map.data)
  assert.deepEqual(read(c, a.id), map.data)
  assert.deepEqual(read(c, b.id), empty)
  visit(c, 2)
  assert.deepEqual(save(c, empty).authors, [])
  assert.throws(() => read(c, a.id))
  assert.throws(() => game.act(c.id, { type:'readBoard', id:'0-board', authorId:a.id }, now))
  visit(c)
  assert.deepEqual(read(c, a.id), map.data)
  Object.assign(c, { x:0, z:0 })
  assert.throws(() => read(c, a.id), /가까이/)
})

test('past records reach the present without sending later records back in time', () => {
  const { game, a, b, c, visit, save, read } = match()
  visit(a, 2, true)
  visit(b, 2)
  visit(c, 2, true)
  const map = createMap()
  map.addRoom(10, 10)
  save(b, map.data)
  assert.deepEqual(save(a, map.data).authors, [])
  assert.throws(() => read(a, b.id))
  assert.deepEqual(read(b, a.id), map.data)
  assert.equal(game.view(a.id, now).objects.find(o => o.kind === 'board').entries, 1)
  assert.equal(game.view(b.id, now).objects.find(o => o.kind === 'board').entries, 2)
  save(c, map.data)
  visit(a, 2)
  const old = map.data
  map.addRoom(300, 220)
  save(a, map.data)
  assert.deepEqual(read(c, a.id), old)
  assert.deepEqual(read(b, a.id), map.data)
})

test('invalid snapshots cannot replace a saved journal or inject arbitrary markup', () => {
  const { game, a, b, visit, save, read } = match()
  visit(a)
  visit(b)
  const map = createMap()
  const room = map.addRoom(0, 0)
  const item = map.addObject(room, 'lamp')
  const door = map.addDoor(room, 'right')
  const link = map.connect(item, door)
  map.setCondition(link, 'on')
  save(a, map.data)
  save(b, createMap().data)
  const [first] = map.data.rooms
  for (const invalid of [
    null, {}, { ...map.data, view:{ zoom:1 } }, { ...map.data, stack:[-1] },
    { ...map.data, rooms:[{ ...first, x:1e9 }] },
    { ...map.data, rooms:[{ ...first, objects:[{ id:item, kind:'<img>' }] }] },
    { ...map.data, links:[{ id:link, from:item, to:door, condition:'<script>' }] },
  ]) {
    assert.throws(() => save(a, invalid), { status:400 })
  }
  assert.deepEqual(read(b, a.id), map.data)
  const book = game.objects(a).find(o => o.kind === 'notebook')
  Object.assign(a, { x:book.x, z:book.z })
  assert.throws(() => game.act(a.id, { type:'saveBoard', id:book.id, map:map.data }, now))
})

test('each tutorial board has an example journal but no phantom teammate or prefilled player map', () => {
  const game = new Game({ tutorial:true, seed:'practice' }, [{ id:'p', name:'나' }], now)
  const [p] = game.players
  const empty = createMap().data
  for (const board of game.origins.filter(o => o.kind === 'board')) for (const past of [true, false]) {
    Object.assign(p, { room:board.room, past, x:board.x + 1.5, z:board.z })
    const view = game.view(p.id, now)
    assert.deepEqual(view.players, [])
    assert.equal(view.objects.find(o => o.id === board.id).entries, past ? 1 : 2)
    assert.ok(!JSON.stringify(view).includes('tutorial-guide'))
    const { authors } = game.act(p.id, { type:'saveBoard', id:board.id, map:empty }, now)
    assert.deepEqual(authors, [{ id:'tutorial-guide', name:'탐사원 서윤' }])
    const { map } = game.act(p.id, { type:'readBoard', id:board.id, authorId:authors[0].id }, now)
    assert.equal(map.rooms.length, 4)
    assert.equal(empty.rooms.length, 0)
  }
})
