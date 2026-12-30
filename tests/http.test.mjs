import test from 'node:test'
import assert from 'node:assert/strict'
import { gameServer } from '../server/http.mjs'

test('private lobby, origin, host controls and server-enforced movement', async (t) => {
  const server = gameServer({})
  await new Promise((resolve, reject) => server.on('error', reject).listen(0, '127.0.0.1', resolve))
  t.after(() => server.close())
  const origin = 'http://127.0.0.1:' + server.address().port
  const get = (path) => fetch(origin + path)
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
  async function client() {
    const response = await get('/api/state')
    const cookie = response.headers.get('set-cookie').split(';')[0]
    return async (type, fields = {}, status = 200, source = origin) => {
      const res = await fetch(origin + '/api/action', {
        method: 'POST',
        headers: { cookie, origin: source, 'content-type': 'application/json' },
        body: JSON.stringify({ type, ...fields }),
      })
      const json = await res.json()
      assert.equal(res.status, status, type + ' ' + (json.error || ''))
      return json
    }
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
