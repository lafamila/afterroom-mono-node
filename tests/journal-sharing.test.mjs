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
