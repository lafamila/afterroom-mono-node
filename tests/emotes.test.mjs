import assert from 'node:assert/strict'
import test from 'node:test'
import { emoteDuration, emotes } from '../public/emotes.mjs'
import { Game } from '../server/game.mjs'
import { gameServer } from '../server/http.mjs'

const start = 1000
const members = [
  { id: 'a', name: '하늘', loadout: ['radio', 'mobile'] },
  { id: 'b', name: '바다' },
]
const session = (minutes = 0) => new Game({ seed: 'signals', count: 8, minutes }, members, start)
const point = { type: 'emote', kind: 'point' }

test('only the five shared gestures and finite optional angles are accepted', () => {
  const game = session()
  for (const kind of [undefined, null, 'wave', 'constructor', { kind: 'cheer' }, ['point']]) {
    assert.throws(() => game.act('a', { type: 'emote', kind, yaw: 1 }, start), { status: 400 })
  }
  for (const yaw of [null, '0', true, Infinity, NaN]) {
    assert.throws(() => game.act('a', { ...point, yaw }, start), { status: 400 })
  }
  assert.equal(game.view('a', start).me.yaw, 0)
  assert.deepEqual(emotes.map((e) => e.kind).sort(), ['cheer', 'confused', 'despair', 'follow', 'point'])
  for (const [i, { kind }] of emotes.entries()) {
    const now = start + i * emoteDuration
    game.act('a', { type: 'emote', kind }, now)
    assert.deepEqual(game.view('a', now).me.emote, { kind, startedAt: now, yaw: 0 })
  }
})

test('the original pointing direction lasts while the actor walks, turns, talks and carries a device', () => {
  const g = session()
  g.act('a', { type: 'deploy', slot: 0 }, start)
  const before = g.view('a', start).me
  g.act('a', { ...point, yaw: 2 * Math.PI + 0.5 }, start)
  const signal = { kind: 'point', startedAt: start, yaw: 0.5 }
  assert.equal(g.view('a', start).me.yaw, 0.5)
  g.act('a', { type: 'move', dx: 0, dz: -0.3, yaw: -1 }, start + 50)
  g.act('a', { type: 'chat', text: '여기' }, start + 100)
  const view = g.view('b', start + 100)
  const actor = view.players[0]
  assert.equal(actor.yaw, -1)
  assert.ok(actor.z < before.z)
  assert.deepEqual(actor.held, before.held)
  assert.deepEqual(actor.emote, signal)
  assert.deepEqual(
    view.chat.map((m) => m.text),
    ['여기'],
  )
  assert.deepEqual(view.events, [])
  assert.throws(() => g.act('a', { ...point, yaw: 2 }, start + emoteDuration - 1), { status: 429 })
  assert.equal(g.view('a', start + emoteDuration - 1).me.yaw, -1)
  assert.ok(!('emote' in g.view('a', start + emoteDuration).me))
  g.act('a', point, start + emoteDuration)
  assert.equal(g.view('b', start + emoteDuration).players[0].emote.yaw, -1)
})

test('radio chat cannot expose gestures to another era or room', () => {
  const g = session()
  const [, peer] = g.players
  peer.past = true
  g.act('a', { type: 'deploy', slot: 0 }, start)
  g.act('a', { type: 'toggle', id: g.players[0].held.id }, start)
  g.act('a', point, start)
  g.act('a', { type: 'chat', text: '신호' }, start)
  const remote = g.view('b', start)
  assert.equal(remote.chat.length, 1)
  assert.deepEqual(remote.players, [])
  assert.ok(!JSON.stringify(remote).includes('"emote"'))
  Object.assign(peer, { past: false, room: 1 })
  assert.deepEqual(g.view('b', start).players, [])
})

test('gestures do not reset a stationary door timer or leak through a crossing', () => {
  const g = session()
  const [actor] = g.players
  const [room, gates] = [...g.world.gates].find(([, rules]) => rules.some((r) => r.type === 'wait'))
  const gate = gates.find((r) => r.type === 'wait')
  const door = g.world.rooms[room].doors.find((d) => d.id === gate.door)
  const now = start + gate.delay
  Object.assign(actor, { room, x: door.x * 0.9, z: door.z * 0.9 })
  g.act('a', point, now - 1)
  assert.throws(() => g.act('a', { type: 'door', id: gate.door }, now - 1), { status: 400 })
  assert.ok(g.view('a', now - 1).me.emote)
  g.act('a', { type: 'door', id: gate.door }, now)
  assert.notEqual(actor.room, room)
  assert.ok(!('emote' in g.view('a', now).me))
  g.act('a', point, now + 1)
})

test('a self-loop or successful same-room teleport cancels only the moving player’s gesture', () => {
  const g = session()
  const [actor] = g.players
  const door = g.world.rooms[0].doors[0]
  g.world.links[0][0] = { to: 0, past: false }
  Object.assign(actor, { x: door.x, z: door.z + 0.8 })
  g.act('a', point, start)
  g.act('a', { type: 'door', id: door.id }, start + 1)
  assert.equal(actor.room, 0)
  assert.ok(!('emote' in g.view('a', start + 1).me))

  g.act('a', { type: 'deploy', slot: 1 }, start + 2)
  g.act('a', point, start + 3)
  g.act('b', { type: 'emote', kind: 'follow' }, start + 3)
  const phone = { type: 'teleport', id: actor.held.id }
  assert.throws(() => g.act('a', { ...phone, targetId: 'a' }, start + 4), { status: 400 })
  assert.ok(g.view('a', start + 4).me.emote)
  g.act('a', { ...phone, targetId: 'b' }, start + 5)
  const view = g.view('a', start + 5)
  assert.ok(!('emote' in view.me))
  assert.equal(view.players[0].emote.kind, 'follow')
})

test('a win or deadline ends every gesture immediately', () => {
  for (const result of ['win', 'timeout']) {
    const g = session(5)
    const goal = g.world.rooms.find((r) => r.goal)
    const now = g.deadline - 1
    for (const p of g.players) {
      Object.assign(p, { room: goal.id, past: g.world.goalPast, x: 0, z: 0 })
      g.act(p.id, point, now)
    }
    if (result === 'win') g.act('a', { type: 'answer', id: goal.id + '-phone' }, now)
    const view = g.view('a', now + 1)
    assert.equal(view.result, result)
    assert.ok(!('emote' in view.me))
    assert.ok(!('emote' in view.players[0]))
    assert.throws(() => g.act('b', point, now + 2), { status: 400 })
  }
})

test('HTTP snapshots use the session actor and server clock without forwarding arbitrary payloads', async (t) => {
  let now = Date.now()
  t.mock.method(Date, 'now', () => now)
  const server = gameServer({})
  await new Promise((resolve, reject) => server.on('error', reject).listen(0, '127.0.0.1', resolve))
  t.after(() => server.close())
  const origin = 'http://127.0.0.1:' + server.address().port
  async function client() {
    const initial = await fetch(origin + '/api/state')
    const cookie = initial.headers
      .getSetCookie()
      .map((v) => v.split(';')[0])
      .join('; ')
    return async (body, status = 200) => {
      const response = await fetch(origin + (body ? '/api/action' : '/api/state'), {
        method: body ? 'POST' : 'GET',
        headers: { origin, cookie, 'content-type': 'application/json' },
        body: JSON.stringify(body),
      })
      assert.equal(response.status, status)
      return response.json()
    }
  }
  const a = await client(),
    b = await client()
  const { lobby } = await a({ type: 'create' })
  await b({ type: 'join', code: lobby.code })
  await a(point, 400)
  await a({ type: 'start' })
  await a({ ...point, kind: 'unknown' }, 400)
  const sent = await a({
    ...point,
    id: (await b()).me.id,
    yaw: -0.5,
    startedAt: -1000,
    text: 'spoof',
    duration: 99999,
  })
  const expected = { kind: 'point', startedAt: now, yaw: -0.5 }
  assert.deepEqual(sent.game.me.emote, expected)
  const peer = await b()
  assert.deepEqual(peer.game.players[0].emote, expected)
  assert.ok(!('emote' in peer.game.me))
  assert.ok(!JSON.stringify(peer.lobby).includes('"emote"'))
  await a(point, 429)
  now += emoteDuration
  assert.ok(!('emote' in (await b()).game.players[0]))
  await a({ type: 'emote', kind: 'cheer' })
})
