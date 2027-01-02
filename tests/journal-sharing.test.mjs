import assert from 'node:assert/strict'
import test from 'node:test'
import { createMap } from '../public/journal-map.mjs'
import { JournalSharing } from '../server/journal-sharing.mjs'

function setup() {
  let now = 1000
  const offline = new Set()
  const room = { rects: [{ x: 0, z: 0, w: 10, d: 10 }] }
  const players = ['a', 'b', 'c', 'd'].map((id, i) => ({
    id, name: '탐사원 ' + id, x: i * .4, z: 0, room: 0, past: false, held: { text: 'private' },
  }))
  const game = { players, world: { rooms: [room, room] }, ops: { online: id => !offline.has(id) }, result: null }
  const sharing = new JournalSharing()
  const act = (id, action) => sharing.act(game, id, action, now)
  const invite = (id = 'a', targetId = 'b') => {
    const sent = act(id, { type: 'invite', targetId })
    assert.deepEqual(sent, sharing.view(id))
    return sent.session
  }
  const live = () => {
    const session = invite()
    assert.deepEqual(act('b', { type: 'accept', session }), {})
    return session
  }
  const advance = ms => { now += ms; sharing.check(game, now) }
  return { game, players, sharing, act, invite, live, advance, offline }
}

function observation(x) {
  const map = createMap()
  const id = map.addRoom(x, -x)
  map.addDoor(id, 'left')
  return map.data
}

test('only a nearby recipient can accept, and ordinary views never contain a journal or cursor', () => {
  const { sharing, act, invite } = setup()
  const session = invite()
  assert.ok(typeof session === 'string' && session.length > 12)
  const sender = { id: 'a', name: '탐사원 a' }
  const peer = { id: 'b', name: '탐사원 b' }
  assert.deepEqual(sharing.view('a'), { session, phase: 'sent', peer })
  assert.deepEqual(sharing.view('b'), { session, phase: 'received', peer: sender })
  assert.equal(sharing.view('c'), null)
  for (const id of ['a', 'c', 'stranger']) assert.throws(() => act(id, { type: 'accept', session }))
  for (const id of ['a', 'b']) assert.throws(() => act(id, { type: 'sync', session, seen: 0, map: observation(2) }))
  assert.throws(() => act('b', { type: 'accept', session: 'wrong' }))
  act('b', { type: 'accept', session })
  assert.throws(() => act('b', { type: 'accept', session }))
  act('a', { type: 'sync', session, seen: 0, map: observation(8), cursor: { ownerId: 'b', x: 2, y: 3 } })
  assert.deepEqual(sharing.view('b'), { session, phase: 'live', peer: sender })
  assert.deepEqual(sharing.view('a'), { session, phase: 'live', peer })
  for (const type of ['sync', 'close']) assert.throws(() => act('c', { type, session, seen: 0 }))
})

test('one invitation per explorer, independent pairs, cancellation, rejection and stale nonce checks', () => {
  const { sharing, act, invite } = setup()
  for (const [a, b] of [['a', 'a'], ['a', 'missing'], ['x', 'b']]) assert.throws(() => invite(a, b))
  assert.throws(() => act('a', { type: 'invite', targetId: 'b', playerId: 'c' }))
  const first = invite()
  for (const [a, b] of [['b', 'a'], ['a', 'c'], ['c', 'a'], ['d', 'b']]) assert.throws(() => invite(a, b))
  const independent = invite('c', 'd')
  assert.notEqual(first, independent)
  assert.deepEqual(act('b', { type: 'close', session: first }), {})
  assert.equal(sharing.view('a'), null)
  const second = invite()
  assert.notEqual(first, second)
  for (const type of ['accept', 'close']) assert.throws(() => act('b', { type, session: first }))
  assert.deepEqual(act('a', { type: 'close', session: second }), {})
  assert.equal(sharing.view('b'), null)
  assert.equal(sharing.view('d').session, independent)
  act('d', { type: 'accept', session: independent })
  assert.throws(() => act('d', { type: 'close', session: second }))
  assert.throws(() => act('d', { type: 'sync', seen: 0, session: first }))
  act('c', { type: 'close', session: independent })
  assert.equal(sharing.view('d'), null)
})

test('map revisions are independent in both directions and cursor-only changes never resend maps', () => {
  const { sharing, live, act } = setup()
  const session = live()
  const sync = (id, seen, fields = {}) => act(id, { type: 'sync', session, seen, ...fields })
  const a = observation(7), b = observation(13)
  const drag = { ownerId: 'a', x: 1.5, y: -2, drag: { id: 1, x: 6.5, y: 8 } }
  const point = { ownerId: 'a', x: -1_000_000, y: 1_000_000 }
  assert.deepEqual(sync('a', 0, { map: a, cursor: drag }), { revision: 0, cursor: null })
  assert.deepEqual(sync('b', 0, { map: b, cursor: point }), { revision: 1, map: a, cursor: drag })
  assert.deepEqual(sync('a', 0), { revision: 1, map: b, cursor: point })
  assert.deepEqual(sync('b', 1, { cursor: null }), { revision: 1, cursor: drag })
  assert.deepEqual(sync('a', 1, { map: observation(-3), cursor: null }), { revision: 1, cursor: null })
  assert.deepEqual(sync('b', 1), { revision: 2, map: observation(-3), cursor: null })
  assert.deepEqual(sync('b', 2), { revision: 2, cursor: null })
  act('a', { type: 'close', session })
  assert.equal(sharing.view('b'), null)
  assert.deepEqual(sync('b', 0, { map:b }), { ended:true })
  assert.deepEqual(act('b', { type:'close', session }), { ended:true })
  assert.throws(() => act('c', { type:'sync', session, seen:0 }))
  const next = live()
  assert.throws(() => sync('b', 0))
  assert.deepEqual(act('b', { type: 'sync', session: next, seen: 0 }), { revision: 0, cursor: null })
})

test('a shared snapshot cannot be edited through the sent input or a returned reference', () => {
  const { game, live, act, sharing } = setup()
  delete game.ops
  const session = live()
  const map = structuredClone(observation(42))
  const cursor = { ownerId: 'a', x: 2, y: 3, drag: { id: 1, x: 42, y: 9 } }
  const read = () => act('b', { type: 'sync', session, seen: 0 })
  act('a', { type: 'sync', session, seen: 0, map, cursor })
  map.rooms[0].x = -123
  cursor.drag.y = 27
  const reply = read()
  assert.deepEqual(reply.map, observation(42))
  assert.equal(reply.cursor.drag.y, 9)
  assert.throws(() => { reply.map.rooms[0].x = 200 }, TypeError)
  assert.throws(() => { reply.cursor.drag.y = 200 }, TypeError)
  sharing.view('b').peer.name = 'forged'
  assert.equal(sharing.view('b').peer.name, '탐사원 a')
})

test('invalid updates are atomic and a player can drag only a room from their own map', () => {
  const { live, act } = setup()
  const session = live()
  const sync = (id, fields = {}) => act(id, { type: 'sync', session, seen: 0, ...fields })
  const map = observation(20)
  sync('b', { map })
  const cursor = { ownerId: 'a', x: 0, y: 0 }
  const drag = { id: 1, x: 10, y: 20 }
  assert.throws(() => sync('a', { cursor: { ...cursor, drag } }))
  for (const bad of [
    false, [], {}, { ...cursor, ownerId: 'c' }, { ...cursor, x: '0' }, { ...cursor, y: NaN },
    { ...cursor, x: -1_000_001 }, { ...cursor, y: Infinity }, { ...cursor, drag, ownerId: 'b' },
    { ...cursor, drag: { ...drag, id: 2 } }, { ...cursor, drag: { ...drag, id: '1' } },
    { ...cursor, drag: { ...drag, x: 1_000_001 } }, { ...cursor, drag: { ...drag, y: NaN } },
  ]) assert.throws(() => sync('a', { map, cursor: bad }))
  for (const seen of [null, -1, 1.1, Infinity, '1']) assert.throws(() => sync('a', { seen, map }))
  assert.throws(() => sync('a', { map: { rooms: 'bad' } }))
  assert.deepEqual(sync('b'), { revision: 0, cursor: null })
  sync('a', { map, cursor: { ...cursor, drag } })
  sync('a', { map: createMap().data })
  assert.equal(sync('b').cursor?.drag, undefined)
})

test('object drags use absolute paper coordinates and switch targets without changing the saved map', () => {
  const { live, act } = setup()
  const session = live()
  const sync = (id, fields = {}) => act(id, { type:'sync', session, seen:1, ...fields })
  const map = createMap()
  const id = map.addRoom(300, -220)
  const lamp = map.addObject(id, 'lamp'), radio = map.addObject(id, 'radio')
  const cursor = { ownerId:'a', x:-12.5, y:478 }
  const room = { id, x:-8.25, y:482.5 }
  const drag = { ...room, objectId:lamp }
  sync('a', { map:map.data, cursor:{ ...cursor, drag } })
  const first = sync('b', { seen:0 })
  assert.deepEqual(first, { revision:1, map:map.data, cursor:{ ...cursor, drag } })
  drag.x = 99
  assert.equal(first.cursor.drag.x, room.x)
  assert.throws(() => { first.cursor.drag.objectId = radio }, TypeError)

  for (const target of [{ ...room, objectId:radio }, room, { ...room, objectId:lamp }]) {
    sync('a', { cursor:{ ...cursor, drag:target } })
    assert.deepEqual(sync('b'), { revision:1, cursor:{ ...cursor, drag:target } })
  }
  sync('a', { cursor })
  assert.deepEqual(sync('b'), { revision:1, cursor })
  sync('a', { cursor:null })
  assert.deepEqual(sync('b'), { revision:1, cursor:null })
})

test('only an object from the specified room on the sender’s own paper can be dragged', () => {
  const { live, act } = setup()
  const session = live()
  const sync = (id, fields = {}) => act(id, { type:'sync', session, seen:0, ...fields })
  const map = createMap()
  const id = map.addRoom(0, 0), other = map.addRoom(0, 300)
  const door = map.addDoor(id, 'right')
  const lamp = map.addObject(id, 'lamp'), radio = map.addObject(other, 'radio')
  const cursor = { ownerId:'a', x:0, y:0 }
  const drag = { id, objectId:lamp, x:0, y:1 }
  sync('b', { map:map.data })
  assert.throws(() => sync('a', { cursor:{ ...cursor, drag } }))
  const invalid = [null, undefined, false, 0, -1, id, door, radio, String(lamp), NaN, Infinity, lamp + .1, {}]
  for (const bad of [
    ...invalid.map(objectId => ({ ...drag, objectId })),
    { ...drag, id:other }, { ...drag, roomId:id }, { ...drag, x:1_000_001 }, { ...drag, y:NaN },
  ]) assert.throws(() => sync('a', { map:map.data, cursor:{ ...cursor, drag:bad } }))
  assert.throws(() => sync('a', { map:map.data, cursor:{ ...cursor, ownerId:'b', drag } }))
  assert.deepEqual(sync('b'), { revision:0, cursor:null })
})

test('a removed or transferred object cancels the previous preview even if its source room remains', () => {
  const { live, act } = setup()
  const session = live()
  const map = createMap()
  const id = map.addRoom(0, 0), other = map.addRoom(300, 0)
  const objectId = map.addObject(id, 'lamp')
  const cursor = { ownerId:'a', x:300, y:0, drag:{ id, objectId, x:300, y:0 } }
  const write = fields => act('a', { type:'sync', session, seen:0, ...fields })
  const read = () => act('b', { type:'sync', session, seen:0 })
  write({ map:map.data, cursor })
  const before = map.data
  assert.ok(map.moveObject(objectId, other, 0, 0))
  assert.throws(() => write({ map:map.data, cursor }))
  assert.deepEqual(read(), { revision:1, map:before, cursor })
  write({ map:map.data })
  assert.deepEqual(read(), { revision:2, map:map.data, cursor:null })
  write({ cursor:{ ...cursor, drag:{ ...cursor.drag, id:other } } })
  map.remove(objectId)
  write({ map:map.data })
  assert.deepEqual(read(), { revision:3, map:map.data, cursor:null })
  act('b', { type:'close', session })
  assert.deepEqual(write({ cursor }), { ended:true })
  live()
  assert.throws(() => write({ cursor }))
})

test('shared maps preserve four floor plans, object positions and states independently of door conditions', () => {
  const { live, act } = setup()
  const session = live()
  const send = map => act('a', { type:'sync', session, seen:0, map })
  const read = () => act('b', { type:'sync', session, seen:0 })
  const map = createMap()
  const shapes = ['rect', 'cross', 'left', 'top']
  const states = ['on', 'off', 'open', 'closed']
  shapes.forEach((shape, i) => {
    const room = map.addRoom(i * 320, 25, shape)
    const item = map.addObject(room, i < 2 ? 'lamp' : 'cabinet')
    assert.ok(map.moveObject(item, room, 12, -25))
    assert.ok(map.setObjectState(item, states[i]))
  })
  const lamp = map.data.rooms[0].objects[0].id
  const door = map.addDoor(map.data.rooms[1].id, 'top')
  map.setCondition(map.connect(lamp, door), 'off')
  send(map.data)
  const copy = read().map
  assert.deepEqual(copy, map.data)
  assert.deepEqual(copy.rooms.map(r => r.shape ?? 'rect'), shapes)
  assert.deepEqual(copy.rooms.map(r => r.objects[0].state), states)
  assert.equal(copy.links[0].condition, 'off')
  for (const edit of [
    room => { room.shape = 'unknown' },
    room => { room.objects[0].state = 'closed' },
    room => { delete room.objects[0].x },
    room => { Object.assign(room.objects[0], { x:80, y:80 }) },
  ]) {
    const invalid = structuredClone(copy)
    edit(invalid.rooms[1])
    assert.throws(() => send(invalid))
  }
  assert.equal(read().revision, 1)
  assert.ok(map.setObjectState(lamp, ''))
  send(map.data)
  const updated = read()
  assert.equal(updated.revision, 2)
  assert.equal(updated.map.rooms[0].objects[0].state, undefined)
  assert.equal(updated.map.links[0].condition, 'off')
  assert.equal(copy.rooms[0].objects[0].state, 'on')
})

test('distance, walls, different rooms or eras, departure, offline state and match end revoke access', () => {
  const invalid = [
    ({ players }) => players[1].x = 1.66,
    ({ players }) => players[1].room = 1,
    ({ players }) => players[1].past = true,
    ({ players }) => players.splice(1, 1),
    ({ offline }) => offline.add('a'),
    ({ offline }) => offline.add('b'),
    ({ game }) => game.result = 'win',
    ({ game, players }) => {
      game.world.rooms[0].rects = [{ x: 0, z: 0, w: 6, d: 2 }, { x: 0, z: 0, w: 2, d: 6 }]
      Object.assign(players[0], { x: 1.8, z: .8 })
      Object.assign(players[1], { x: .8, z: 1.8 })
    },
  ]
  for (const invalidate of invalid) {
    for (const stage of ['invite', 'accept', 'sync']) {
      const ctx = setup()
      const session = stage === 'sync' ? ctx.live() : stage === 'accept' ? ctx.invite() : null
      invalidate(ctx)
      if (stage === 'invite') assert.throws(() => ctx.act('a', { type: stage, targetId: 'b' }))
      else if (stage === 'accept') assert.throws(() => ctx.act('b', { type: stage, session }))
      else assert.throws(() => ctx.act('b', { type: stage, session, seen: 0 }))
      assert.equal(ctx.sharing.view('a'), null)
      assert.equal(ctx.sharing.view('b'), null)
    }
  }
})

test('invites expire after twenty seconds and a live pair needs both heartbeats every fifteen seconds', () => {
  const { sharing, invite, act, advance } = setup()
  const stale = invite()
  advance(19_999)
  assert.equal(sharing.view('a').phase, 'sent')
  advance(1)
  assert.equal(sharing.view('a'), null)
  assert.throws(() => act('b', { type: 'accept', session: stale }))
  const session = invite()
  advance(19_000)
  act('b', { type: 'accept', session })
  const pulse = id => act(id, { type: 'sync', session, seen: 0 })
  advance(14_000)
  pulse('a')
  pulse('b')
  advance(14_000)
  pulse('a')
  assert.equal(sharing.view('a').phase, 'live')
  assert.throws(() => act('b', { type: 'sync', session, seen: 0, cursor: { ownerId: 'c', x: 0, y: 0 } }))
  advance(1_000)
  assert.equal(sharing.view('b'), null)
  assert.throws(() => pulse('b'))
})
