import assert from 'node:assert/strict'
import test from 'node:test'
import { Game } from '../server/game.mjs'
import { gameServer } from '../server/http.mjs'

const members = [{ id: 'a', name: '소라' }, { id: 'b', name: '윤' }]
const settings = { seed: 'pixel-test', minutes: 5, count: 8 }

async function fixture(t, env = {}) {
  const server = gameServer(env)
  await new Promise((resolve, reject) => server.on('error', reject).listen(0, '127.0.0.1', resolve))
  t.after(() => new Promise(resolve => server.close(resolve)))
  const origin = 'http://127.0.0.1:' + server.address().port
  return function client() {
    let cookie = ''
    return async function call(type = '', fields = {}, expected = 200, source = origin) {
      const response = await fetch(origin + (type ? '/api/action' : '/api/state'), {
        method: type ? 'POST' : 'GET',
        headers: { cookie, origin: source, 'content-type': 'application/json' },
        body: type ? JSON.stringify({ type, ...fields }) : undefined,
      })
      if (!cookie) cookie = response.headers.get('set-cookie').split(';')[0]
      const data = await response.json()
      assert.equal(response.status, expected, type + ' ' + (data.error ?? ''))
      return data
    }
  }
}

test('pixel selection changes no seeded content, routes, time layers, goals or other snapshots', () => {
  const eras = new Set()
  for (let count = 5; count <= 30; count++) {
    const options = { ...settings, count, seed: 'pixel/' + count }
    const original = new Game(options, members, 1000)
    const enabled = new Game({ ...options, pixel: true }, members, 1000)
    assert.deepEqual(enabled.world, original.world)
    eras.add(original.world.goalPast)
    for (const room of original.world.rooms) {
      for (const past of [false, true]) {
        for (const game of [original, enabled]) Object.assign(game.players[0], { room: room.id, past })
        const a = original.view('a', 1100), b = enabled.view('a', 1100)
        assert.equal(a.room.pixel, false)
        assert.equal(b.room.pixel, true)
        assert.deepEqual(b, { ...a, room: { ...a.room, pixel: true } })
        for (let i = 0; i < room.doors.length; i++) {
          assert.deepEqual(enabled.destination(enabled.players[0], i), original.destination(original.players[0], i))
        }
      }
    }
  }
  assert.equal(eras.size, 2)
})

test('room overrides are private, apply in both eras and end when an explorer leaves the room', () => {
  const game = new Game({ ...settings, tutorial: true }, members, 1000, { pixelRooms: new Set([2]) })
  const [a, b] = game.players
  const enter = (p, id) => {
    const door = game.world.rooms[p.room].doors.find(d => d.id === id)
    Object.assign(p, { x: door.x * .9, z: door.z * .9 })
    game.act(p.id, { type: 'door', id }, 1200)
  }
  for (const kind of ['lamp', 'fridge']) {
    const item = game.objects(a).find(o => o.kind === kind)
    Object.assign(a, { x: item.x, z: item.z + 1 })
    game.act(a.id, { type: 'toggle', id: item.id }, 1100)
  }
  enter(a, '0-1')
  assert.equal(a.room, 2)
  assert.equal(a.past, true)
  assert.equal(game.view(a.id, 1250).room.pixel, true)
  assert.equal(game.view(b.id, 1250).room.pixel, false)
  enter(b, '0-2')
  assert.equal(game.view(b.id, 1250).room.pixel, false)
  enter(b, '3-0')
  assert.equal(b.room, a.room)
  assert.equal(b.past, false)
  assert.equal(game.view(b.id, 1250).room.pixel, true)
  assert.deepEqual(game.view(a.id, 1250).players, [])
  enter(a, '2-0')
  assert.equal(a.room, 3)
  assert.equal(game.view(a.id, 1250).room.pixel, false)
  assert.equal(game.view(b.id, 1250).room.pixel, true)
})

test('default lobby is 3D, only the host may change mode and reset retains it', async t => {
  let now = Date.now()
  t.mock.method(Date, 'now', () => now)
  const client = await fixture(t)
  const host = client(), peer = client()
  assert.equal((await host()).pixelEvent, 'optional')
  const { lobby } = await host('create', { pixel: true })
  assert.equal(lobby.settings.pixel, false)
  await peer('join', { code: lobby.code })
  const pixel = { ...settings, pixel: true }
  await peer('settings', pixel, 403)
  await host('settings', pixel, 403, 'https://other.invalid')
  assert.equal((await peer()).lobby.settings.pixel, false)
  assert.deepEqual((await host('settings', pixel)).lobby.settings, pixel)
  assert.deepEqual((await host('settings', settings)).lobby.settings, pixel)
  assert.equal((await peer()).lobby.settings.pixel, true)
  assert.equal((await host('start', { pixel: false })).game.room.pixel, true)
  assert.equal((await peer()).game.room.pixel, true)
  await host('settings', { ...settings, pixel: false }, 400)
  now += 300_000
  assert.equal((await peer()).game.result, 'timeout')
  await peer('reset', {}, 403)
  assert.equal((await host('reset')).lobby.settings.pixel, true)
  await host('leave')
  assert.equal((await peer()).lobby.settings.pixel, true)
  await peer('settings', { ...settings, pixel: false })
  assert.equal((await peer('start')).game.room.pixel, false)
})

test('optional tutorial selection is per match and does not become a lobby preference', async t => {
  const client = await fixture(t, { AFTERROOM_PIXEL_EVENT: 'optional', AFTERROOM_PIXEL_ROOMS: '' })
  const user = client()
  for (const options of [{ pixel: true }, { pixel: false }, {}]) {
    const { game, lobby } = await user('tutorial', options)
    assert.equal(lobby.settings.pixel, !!options.pixel)
    assert.equal(game.room.pixel, !!options.pixel)
    assert.equal(game.tutorial, true)
    await user('leave')
  }
  assert.equal((await user('create')).lobby.settings.pixel, false)
})

for (const mode of ['on', 'off']) {
  test('server policy ' + mode + ' overrides the lobby host and tutorial selection', async t => {
    const client = await fixture(t, { AFTERROOM_PIXEL_EVENT: mode })
    const user = client()
    const expected = mode === 'on'
    assert.equal((await user()).pixelEvent, mode)
    assert.equal((await user('create')).lobby.settings.pixel, expected)
    const updated = await user('settings', { ...settings, pixel: !expected })
    assert.equal(updated.lobby.settings.pixel, expected)
    assert.equal((await user('start')).game.room.pixel, expected)
    await user('leave')
    const tutorial = await user('tutorial', { pixel: !expected })
    assert.equal(tutorial.lobby.settings.pixel, expected)
    assert.equal(tutorial.game.room.pixel, expected)
  })
}

test('room-only event overrides off for current rooms while hiding the configured list', async t => {
  const client = await fixture(t, { AFTERROOM_PIXEL_EVENT: 'off', AFTERROOM_PIXEL_ROOMS: '0, 8,29' })
  const user = client()
  for (const mode of ['tutorial', 'create']) {
    let state = await user(mode, { pixel: false, pixelRooms: [] })
    if (!state.game) state = await user('start')
    assert.equal(state.pixelEvent, 'off')
    assert.equal(state.lobby.settings.pixel, false)
    assert.equal(state.game.room.pixel, true)
    assert.doesNotMatch(JSON.stringify(state), /pixelRooms|PIXEL_ROOMS|goalPast|"links"|"route"/)
    await user('leave')
  }
})

test('the HTTP snapshot switches mode on arrival at the goal and back at the entrance', async t => {
  let now = Date.now()
  t.mock.method(Date, 'now', () => now)
  const client = await fixture(t, { AFTERROOM_PIXEL_ROOMS: '1' })
  const user = client()
  const start = await user('tutorial')
  assert.equal(start.game.room.pixel, false)
  for (let i = 0; i < 7; i++) {
    now += 500
    await user('move', { dx: 0, dz: -1.95, yaw: 0, run: true })
  }
  const goal = await user('door', { id: '0-0', pixel: false })
  assert.equal(goal.game.room.pixel, true)
  assert.equal(goal.game.room.goal, true)
  assert.ok(goal.game.objects.some(o => o.kind === 'phone' && o.ringing))
  const returned = await user('door', { id: '1-0', pixel: true })
  assert.equal(returned.game.room.id, 0)
  assert.equal(returned.game.room.pixel, false)
  assert.deepEqual(returned.wallet, start.wallet)
})

test('invalid configuration fails before starting the server; malformed options never change lobby state', async t => {
  for (const mode of ['', 'enabled', 'true', 'ON', null]) {
    assert.throws(() => gameServer({ AFTERROOM_PIXEL_EVENT: mode }), /AFTERROOM_PIXEL_EVENT/)
  }
  for (const rooms of ['-1', '30', '1.5', '2e1', 'x', '1,,2', '0,', ',1', null]) {
    assert.throws(() => gameServer({ AFTERROOM_PIXEL_ROOMS: rooms }), /AFTERROOM_PIXEL_ROOMS/)
  }
  const client = await fixture(t)
  const user = client()
  for (const pixel of [0, 1, null, 'false', [], {}]) {
    await user('tutorial', { pixel }, 400)
    assert.equal((await user()).lobby, null)
  }
  const original = (await user('create')).lobby.settings
  await user('settings', { ...settings, pixel: 'true' }, 400)
  assert.deepEqual((await user()).lobby.settings, original)
})
