import test from 'node:test'
import assert from 'node:assert/strict'
import { createMap } from '../public/journal-map.mjs'
import { gameServer } from '../server/http.mjs'

async function fixture(t) {
  const server = gameServer({})
  await new Promise((resolve, reject) => server.on('error', reject).listen(0, '127.0.0.1', resolve))
  t.after(() => server.close())
  const origin = 'http://127.0.0.1:' + server.address().port
  const get = (path) => fetch(origin + path)
  async function client() {
    const response = await get('/api/state')
    const cookie = response.headers.get('set-cookie').split(';')[0]
    const post = path => async (type, fields = {}, status = 200, source = origin) => {
      const res = await fetch(origin + path, {
        method: 'POST',
        headers: { cookie, origin: source, 'content-type': 'application/json' },
        body: JSON.stringify({ type, ...fields }),
      })
      const json = await res.json()
      assert.equal(res.status, status, path + ' ' + type + ' ' + (json.error || ''))
      return json
    }
    const action = post('/api/action')
    action.journal = post('/api/journal')
    action.state = async () => (await fetch(origin + '/api/state', { headers: { cookie } })).json()
    return action
  }
  return { origin, get, client }
}

test('private lobby, origin, host controls and server-enforced movement', async (t) => {
  const { origin, get, client } = await fixture(t)
  assert.equal((await get('/health')).status, 200)
  for (const path of ['/api/friends', '/api/friends/requests', '/api/friends/search?by=name&q=test']) {
    assert.equal((await get(path)).status, 401)
  }
  for (const [source, status] of [[origin, 401], ['https://other.invalid', 403]]) {
    const response = await fetch(origin + '/api/friends/requests', {
      method: 'POST', headers: { origin: source, 'content-type': 'application/json' },
      body: JSON.stringify({ type: 'request', id: 'stranger' }),
    })
    assert.equal(response.status, status)
  }
  for (const path of [
    '/server/auth.mjs',
    '/.env',
    '/%2e%2e/server/game.mjs',
    '//example.org/server/game.mjs',
  ]) {
    assert.equal((await get(path)).status, 404)
  }
  const host = await client(),
    guest = await client()
  await host('create', {}, 403, 'https://other.invalid')
  const {
    lobby: { code },
  } = await host('create')
  await guest('join', { code: code.toLowerCase() })
  await guest('start', {}, 403)
  await guest('invite', { friendId: 'a' }, 403)
  await host('settings', { count: 31, minutes: 0, seed: 'a' }, 400)
  await host('settings', { count: 5, minutes: 0, seed: 'a' })
  const { game } = await host('start')
  assert.equal(game.players.length, 1)
  assert.equal(game.deadline, null)
  await guest('door', { id: '0-0' }, 400)
  await guest('move', { dx: 5, dz: 0, yaw: 0 }, 400)
  const chat = await guest('chat', { text: 'HELLO' })
  assert.equal(chat.game.chat.length, 1)
  await host('leave')
  const after = await guest('move', { dx: 0, dz: 0, yaw: 0 })
  assert.equal(after.lobby.host, after.me.id)
  assert.equal(after.game.players.length, 0)
  assert.equal((await guest('leave')).lobby, null)
  await host('join', { code }, 400)
})

async function journalMatch(t) {
  const { client } = await fixture(t)
  let now = Date.now()
  t.mock.method(Date, 'now', () => now)
  const [host, peer, other] = await Promise.all([client(), client(), client()])
  const { lobby, me } = await host('create')
  const { me: recipient } = await peer('join', { code: lobby.code })
  await other('join', { code: lobby.code })
  await host('settings', { count: 5, minutes: 5, seed: 'rewards/239' })
  const { game } = await host('start')
  return { host, peer, other, me, recipient, started: game.started, advance: ms => { now += ms } }
}

function largeMap() {
  const journal = createMap()
  for (let i = 0; i < 48; i++) journal.addDoor(journal.addRoom(i * 100, 0), 'left')
  assert.ok(JSON.stringify(journal.data).length > 4096)
  return journal.data
}

test('only the consenting HTTP sessions can exchange a large journal for this match', async t => {
  const { host, peer, other, me, recipient, started, advance } = await journalMatch(t)
  const invite = { started, targetId: recipient.id }
  await host.journal('invite', invite, 403, 'https://other.invalid')
  await host.journal('invite', { ...invite, started: started - 1 }, 409)
  assert.equal((await peer.state()).game.sharing, null)
  await host.journal('invite', invite)
  const { session, phase } = (await peer.state()).game.sharing
  assert.equal(phase, 'received')
  assert.ok(session)
  assert.equal((await host.state()).game.sharing.session, session)
  await other.journal('accept', { started, session }, 409)
  await peer.journal('accept', { started, session })
  assert.equal((await host.state()).game.sharing.phase, 'live')

  const map = largeMap()
  const cursor = { ownerId: me.id, x: 6, y: -3 }
  const sync = { started, session, seen: 0 }
  await host('sync', { ...sync, map }, 413)
  await host.journal('sync', { ...sync, map, cursor })
  await other.journal('sync', sync, 409)
  assert.deepEqual(await peer.journal('sync', sync), { revision: 1, map, cursor })
  for (const actor of [host, peer, other]) {
    const state = await actor.state()
    assert.doesNotMatch(JSON.stringify(state), /"(map|cursor|nextNumber)":/)
    if (actor === other) assert.equal(state.game.sharing, null)
  }
  await peer.journal('close', { started, session })
  assert.deepEqual(await host.journal('sync', sync), { ended:true })
  await other.journal('sync', sync, 409)
  assert.equal((await host.state()).game.sharing, null)
  advance(300_000)
  await host.journal('invite', invite, 409)
  assert.equal((await peer.state()).game.result, 'timeout')
})

test('board copies require the journal route, proximity and the reader’s own record', async t => {
  const { host, peer, other, me, started, advance } = await journalMatch(t)
  const board = { started, id: '0-board' }
  const save = { ...board, map: createMap().data }
  const read = { ...board, authorId: me.id }
  await host.journal('saveBoard', save, 400)
  for (const actor of [host, peer]) {
    const { game: { me: position } } = await actor.state()
    advance(500)
    await actor('move', { dx: -position.x, dz: -position.z, yaw: 0, run: true })
    advance(500)
    await actor('move', { dx: 2, dz: 0, yaw: Math.PI / 2, run: true })
  }
  await host('saveBoard', save, 400)
  await host.journal('saveBoard', { ...save, started: started - 1 }, 409)
  const map = largeMap()
  await host.journal('saveBoard', { ...board, map })
  await peer.journal('readBoard', read, 400)
  const saved = await peer.journal('saveBoard', save)
  assert.deepEqual(saved.authors, [{ id: me.id, name: me.name }])
  await peer('readBoard', read, 400)
  assert.deepEqual((await peer.journal('readBoard', read)).map, map)
  await host.journal('saveBoard', save)
  assert.deepEqual((await peer.journal('readBoard', read)).map, save.map)
  const state = await other.state()
  assert.equal(state.game.objects.find(o => o.id === board.id).entries, 2)
  assert.doesNotMatch(JSON.stringify(state), /"nextNumber":/)
  advance(500)
  await peer('move', { dx: -2, dz: 0, yaw: 0, run: true })
  await peer.journal('readBoard', read, 400)
  advance(500)
  await peer('move', { dx: 2, dz: 0, yaw: Math.PI / 2, run: true })
  assert.deepEqual((await peer.journal('readBoard', read)).map, save.map)
  advance(300_000)
  await peer.journal('readBoard', read, 400)
})
