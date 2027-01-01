import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { gameServer } from '../server/http.mjs'
import { catalog } from '../public/catalog.mjs'
import { distance, fits } from '../public/rules.mjs'

async function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), 'afterroom-rewards-'))
  let server, origin
  let now = Date.now()
  t.mock.method(Date, 'now', () => now)
  const advance = (ms) => {
    now += ms
  }

  async function stop() {
    if (server?.listening) await new Promise((resolve) => server.close(resolve))
  }
  t.after(async () => {
    await stop()
    rmSync(dir, { recursive: true, force: true })
  })
  async function restart() {
    await stop()
    server = gameServer({ DATA_DIR: dir })
    await new Promise((resolve, reject) => server.on('error', reject).listen(0, '127.0.0.1', resolve))
    origin = 'http://127.0.0.1:' + server.address().port
  }
  await restart()
  function client() {
    const jar = new Map()
    return async (type, fields = {}, status = 200) => {
      const response = await fetch(origin + (type ? '/api/action' : '/api/state'), {
        headers: {
          origin,
          'content-type': 'application/json',
          cookie: [...jar].map((pair) => pair.join('=')).join('; '),
        },
        method: type ? 'POST' : 'GET',
        body: type ? JSON.stringify({ type, ...fields }) : undefined,
      })
      for (const entry of response.headers.getSetCookie()) {
        const [name, value] = entry.split(';')[0].split('=')
        assert.match(entry, /HttpOnly/)
        if (name === 'afterroomGuest') assert.match(entry, /Max-Age=/)
        jar.set(name, value)
      }
      const body = await response.json()
      assert.equal(response.status, status, JSON.stringify({ type, fields, error: body.error }))
      return body
    }
  }

  // Advance only the server clock. Requests still go through real HTTP sessions,
  // server collision checks, the move budget and normal room transitions.
  async function walkTo(user, x, z) {
    let view = await user()
    for (let i = 0; i < 20; i++) {
      const me = view.game.me
      const dx = x - me.x,
        dz = z - me.z
      const distance = Math.hypot(dx, dz)
      if (distance < 0.01) return view.game
      const scale = Math.min(1, 1.95 / distance)
      advance(500)
      view = await user('move', { dx: dx * scale, dz: dz * scale, yaw: Math.atan2(dx, -dz), run: true })
    }
    assert.fail('Cannot reach (' + x + ',' + z + ') in room ' + view.game.room.id)
  }
  // In the rewards/239 fixture the north doors lead to the goal.
  async function reachPhone(player) {
    for (const id of [0, 3, 1]) {
      const game = await walkTo(player, 0, 0)
      assert.equal(game.room.id, id)
      await walkTo(player, 0, 1 - game.room.d / 2)
      if (id === 1) advance(11000)
      await player('door', { id: id + '-0' })
    }
    return walkTo(player, 0, 0)
  }
  return { client, restart, advance, walkTo, reachPhone }
}

test('guest cookie restores the correct balance and stock after restart, without restoring a match', async (t) => {
  const { client, restart } = await fixture(t)
  const user = client(),
    peer = client()
  const initial = await user()
  const other = await peer()
  assert.notEqual(initial.me.id, other.me.id)
  for (const kind of ['phone', 'lamp', 'fridge']) await user('buy', { kind, price: 0 }, 400)
  assert.deepEqual((await user()).wallet, initial.wallet)
  await user('loadout', { items: [] }, 400)
  const bought = await user('buy', { kind: 'spray', price: 0, count: 99, id: other.me.id })
  assert.equal(bought.wallet.coins, initial.wallet.coins - catalog.spray.price)
  assert.equal(bought.wallet.items.spray, 1)
  assert.deepEqual((await peer()).wallet, other.wallet)
  await user('buy', { kind: 'notebook' })
  await user('create')
  await user('loadout', { items: Array(6).fill('spray') }, 400)
  await user('loadout', { items: ['spray', 'spray'] }, 409)
  await user('loadout', { items: ['fridge'] }, 400)
  const packed = await user('loadout', { items: ['spray', 'notebook'] })
  const started = await user('start')
  assert.deepEqual(started.game.me.bag, packed.loadout)
  assert.deepEqual(started.wallet, packed.wallet)
  await user('buy', { kind: 'spray' }, 400)
  await user('loadout', { items: [] }, 400)
  await user('deploy', { slot: 5 }, 400)
  const used = await user('deploy', { slot: 0 })
  assert.equal(used.game.me.held.kind, 'spray')
  assert.equal(used.wallet.items.spray, 0)
  assert.equal(used.wallet.items.notebook, 1)
  await user('deploy', { slot: 1 }, 400)
  await user('drop')
  await user('deploy', { slot: 0 }, 400)
  await restart()
  const resumed = await user()
  assert.equal(resumed.me.id, initial.me.id)
  assert.deepEqual(resumed.wallet, used.wallet)
  assert.deepEqual(resumed.loadout, [])
  assert.equal(resumed.lobby, null)
  assert.equal(resumed.game, null)
  assert.equal((await peer()).me.id, other.me.id)
  assert.deepEqual((await peer()).wallet, other.wallet)
})

test('tutorial uses a private room, never consumes stock, and cannot mint rewards even after an answer', async (t) => {
  const { client, walkTo } = await fixture(t)
  const user = client(),
    other = client()
  const initial = await user('buy', { kind: 'spray' })
  const practice = await user('tutorial')
  assert.equal(practice.game.tutorial, true)
  assert.equal(practice.lobby.settings.count, 4)
  assert.match(practice.lobby.settings.seed, /^[A-Z2-9]{6}$/)
  assert.equal((await user()).lobby.settings.seed, practice.lobby.settings.seed)
  assert.deepEqual(practice.game.room.doors.map(d => [d.id, !!d.locked]), [['0-0', false], ['0-1', true]])
  assert.ok(!practice.game.objects.some((o) => o.kind === 'phone'))
  assert.ok(practice.game.objects.some((o) => o.kind === 'mobile'))
  assert.deepEqual(practice.game.me.bag, [])
  await other('join', { code: practice.lobby.code }, 400)
  await user('deploy', { slot: 0 }, 400)
  await user('buy', { kind: 'spray' }, 400)
  await walkTo(user, 0, 3.6)
  await walkTo(user, -0.5, 3.6)
  const open = await user('drawer', { id: '0-cabinet' })
  assert.equal(open.game.coins, 0)
  await user('take', { id: '0-cabinet' })
  await walkTo(user, 0, 0)
  await walkTo(user, 0, -8)
  const end = await user('door', { id: '0-0' })
  assert.equal(end.game.room.goal, true)
  assert.equal(end.game.result, null)
  assert.equal(end.game.objects.find((o) => o.kind === 'phone').ringing, true)
  await walkTo(user, 0, 0)
  const complete = await user('answer', { id: '1-phone' })
  assert.equal(complete.game.result, 'win')
  assert.equal(complete.settlement, null)
  assert.deepEqual(complete.wallet, initial.wallet)
  await user('reset', {}, 400)
  await user('vote', { round: 0, candidateId: initial.me.id }, 400)
  assert.deepEqual((await user('leave')).wallet, initial.wallet)
})

test('two real players search a drawer, answer together and vote separately for the last coin and recovered can', async (t) => {
  const { client, walkTo, advance, restart, reachPhone } = await fixture(t)
  const host = client(),
    peer = client(),
    outsider = client()
  const a = await host('create')
  const b = await peer('join', { code: a.lobby.code })
  await peer('buy', { kind: 'notebook' })
  await peer('loadout', { items: ['notebook'] })
  await host('settings', { seed: 'rewards/239', minutes: 0, count: 5 })
  await host('start')
  await host('pickup', { id: '0-spray' })
  const supply = await peer('deploy', { slot: 0 })
  assert.equal(supply.wallet.items.notebook, 0)
  await walkTo(host, 0, 3)
  const first = await host('drawer', { id: '0-cabinet' })
  assert.equal(first.game.coins, 7)
  assert.equal(first.wallet.coins, a.wallet.coins)
  await host('drawer', { id: '0-cabinet' })
  assert.equal((await host('drawer', { id: '0-cabinet' })).game.coins, 7)
  for (const player of [host, peer]) {
    const goal = await reachPhone(player)
    assert.equal(goal.room.goal, true)
    assert.equal(goal.result, null)
    assert.equal(goal.objects.find((o) => o.kind === 'phone').ringing, player === peer)
    if (player === host) await host('answer', { id: '4-phone' }, 400)
  }
  const win = await host('answer', { id: '4-phone' })
  assert.equal(win.game.result, 'win')
  assert.equal(win.settlement.coins, 9)
  assert.equal(win.settlement.share, 4)
  assert.equal(win.settlement.total, 2)
  assert.equal(win.settlement.prize, 'coin')
  assert.equal(win.wallet.coins, a.wallet.coins + 4)
  assert.equal((await peer()).wallet.coins, supply.wallet.coins + 4)
  await host('answer', { id: '4-phone' }, 400)
  await host('reset', {}, 400)
  await outsider('vote', { round: 0, candidateId: b.me.id }, 400)
  await peer('vote', { round: 0, candidateId: 'not-in-match' }, 403)
  await host('vote', { round: 0, candidateId: b.me.id })
  assert.equal((await peer()).settlement.votedFor, null)
  const reveal = await peer('vote', { round: 0, candidateId: b.me.id })
  assert.equal(reveal.settlement.phase, 'drawing')
  assert.deepEqual(reveal.settlement.results, [])
  advance(3000)
  const next = await peer()
  assert.equal(next.wallet.coins, supply.wallet.coins + 5)
  assert.equal(next.settlement.prize, 'spray')
  await peer('vote', { round: 0, candidateId: a.me.id }, 409)
  await host('vote', { round: 1, candidateId: a.me.id })
  await peer('vote', { round: 1, candidateId: a.me.id })
  advance(3000)
  const done = await host()
  assert.equal(done.settlement.phase, 'done')
  assert.deepEqual(
    done.settlement.results.map((r) => r.winnerId),
    [b.me.id, a.me.id],
  )
  assert.equal(done.wallet.items.spray, 1)
  assert.equal((await peer()).wallet.items.notebook, 0)
  await host('reset')
  await host('loadout', { items: ['spray'] })
  const again = await host('start')
  assert.deepEqual(again.game.me.bag, ['spray'])
  assert.equal(again.settlement, null)
  await restart()
  assert.deepEqual((await host()).wallet, done.wallet)
  assert.equal((await peer()).wallet.coins, supply.wallet.coins + 5)
})

test('timeout keeps the used item spent but never banks drawer money or awards a carried item', async (t) => {
  const { client, advance, walkTo, restart } = await fixture(t)
  const user = client()
  const purchase = await user('buy', { kind: 'chalk' })
  assert.equal(purchase.wallet.coins, 12)
  assert.equal(purchase.wallet.items.chalk, 1)
  await user('create')
  await user('settings', { seed: 'rewards/239', minutes: 5, count: 5 })
  await user('loadout', { items: ['chalk'] })
  await user('start')
  await user('deploy', { slot: 0 })
  await user('drop')
  await user('pickup', { id: '0-spray' })
  await walkTo(user, 0, 3)
  const searched = await user('drawer', { id: '0-cabinet' })
  assert.ok(searched.game.coins > 0)
  advance(300000)
  const timeout = await user()
  assert.equal(timeout.game.result, 'timeout')
  assert.equal(timeout.settlement, null)
  assert.equal(timeout.wallet.coins, purchase.wallet.coins)
  assert.equal(timeout.wallet.items.spray, 0)
  assert.equal(timeout.wallet.items.chalk, 0)
  await user('vote', { candidateId: timeout.me.id, round: 0 }, 400)
  await restart()
  assert.deepEqual((await user()).wallet, timeout.wallet)
})

test('deploying chalk spends one item without enabling board text and a recovered clock carries over', async (t) => {
  const { client, walkTo, reachPhone } = await fixture(t)
  const user = client()
  const purchase = await user('buy', { kind: 'chalk' })
  assert.equal(purchase.wallet.items.chalk, 1)
  await user('create')
  await user('settings', { seed: 'rewards/239', minutes: 0, count: 5 })
  await user('loadout', { items: ['chalk'] })
  await user('start')
  await walkTo(user, 0, 0)
  await walkTo(user, 2, 0)
  const id = '0-board'
  await user('read', { id }, 400)
  await user('write', { id, text: '여기서 기다려' }, 400)
  const deployed = await user('deploy', { slot: 0 })
  assert.equal(deployed.game.me.held.kind, 'chalk')
  assert.equal(deployed.wallet.items.chalk, 0)
  await user('write', { id, text: '분필을 든 상태' }, 400)
  assert.equal((await user()).game.me.held.id, deployed.game.me.held.id)
  await user('move', { dx: 0, dz: 0, yaw: 0 })
  await user('drop')
  await walkTo(user, 0, 0)
  await walkTo(user, 0, 3)
  await user('drawer', { id: '0-cabinet' })
  const recovered = await user('take', { id: '0-cabinet' })
  assert.equal(recovered.game.me.held.kind, 'clock')
  await reachPhone(user)
  const win = await user('answer', { id: '4-phone' })
  assert.equal(win.settlement.phase, 'done')
  assert.equal(win.wallet.items.chalk, 0)
  assert.equal(win.wallet.items.clock, 1)
  await user('reset')
  await user('loadout', { items: ['clock'] })
  await user('start')
  const used = await user('deploy', { slot: 0 })
  assert.equal(used.game.me.held.kind, 'clock')
  assert.equal(used.wallet.items.clock, 0)
})

test('clock and radio purchases survive restart and deploy as working equipment in a shared match', async (t) => {
  const { client, restart } = await fixture(t)
  const host = client(),
    peer = client()
  const purchases = [
    [host, 'clock', 7],
    [peer, 'radio', 9],
  ]
  for (const [player, kind, price] of purchases) {
    const initial = await player()
    const { wallet } = await player('buy', { kind, price: 0, count: 99 })
    assert.equal(wallet.coins, initial.wallet.coins - price)
    assert.equal(wallet.items[kind], 1)
    await player('buy', { kind: kind === 'clock' ? 'radio' : 'clock' }, 409)
    assert.deepEqual((await player()).wallet, wallet)
  }
  await restart()
  const { lobby } = await host('create')
  await peer('join', { code: lobby.code })
  for (const [player, kind] of purchases) {
    const packed = await player('loadout', { items: [kind] })
    assert.equal(packed.wallet.items[kind], 1)
  }
  await host('start')
  for (const [player, kind, price] of purchases) {
    const used = await player('deploy', { slot: 0 })
    const held = used.game.me.held
    assert.equal(held.kind, kind)
    assert.equal(held.on, false)
    assert.equal(used.wallet.items[kind], 0)
    assert.equal(used.wallet.coins, 15 - price)
    assert.deepEqual(used.game.me.bag, [null])
    const powered = await player('toggle', { id: held.id })
    assert.equal(powered.game.me.held.on, true)
    const other = await (player === host ? peer : host)()
    assert.deepEqual(other.game.players[0].held, powered.game.me.held)
  }
})

test('purchased devices follow actual door routing and bridge chat without revealing the other explorer', async (t) => {
  const { client, walkTo, advance } = await fixture(t)
  const host = client(),
    guest = client()
  await host('buy', { kind: 'clock' })
  await guest('buy', { kind: 'radio' })
  const created = await host('create')
  await guest('join', { code: created.lobby.code })
  await host('settings', { seed: 'devices/3', count: 5, minutes: 0 })
  await host('loadout', { items: ['clock'] })
  await guest('loadout', { items: ['radio'] })
  await host('start')
  await walkTo(host, 0, -3.5)
  await host('door', { id: '0-0' })
  const clock = (await host('deploy', { slot: 0 })).game.me.held
  const hear = await host('toggle', { id: clock.id })
  assert.equal(hear.game.room.alarms[0].throughDoor, false)
  assert.deepEqual((await guest()).game.room.alarms, [])
  const near = await walkTo(guest, 0, -3.5)
  assert.deepEqual(near.room.alarms, [{ x: 0, z: -4.5, throughDoor: true }])
  const radio = (await guest('deploy', { slot: 0 })).game.me.held
  // In this seed, the powered radio also changes the arrival era.
  const shifted = await guest('toggle', { id: radio.id })
  assert.deepEqual(shifted.game.room.alarms, [])
  const arrival = await guest('door', { id: '0-0' })
  assert.equal(arrival.game.room.id, hear.game.room.id)
  assert.deepEqual(arrival.game.players, [])
  assert.deepEqual(arrival.game.room.alarms, [])
  await guest('chat', { text: '들리나요?' })
  assert.equal((await host()).game.chat.at(-1).text, '들리나요?')
  await host('chat', { text: '네' })
  assert.equal((await guest()).game.chat.at(-1).text, '네')
  await guest('toggle', { id: radio.id })
  advance(500)
  await host('chat', { text: '이제 안 들려요' })
  assert.equal((await guest()).game.chat.length, 2)
  advance(10000)
  assert.deepEqual((await guest()).game.chat, [])
})

test('a purchased mobile reaches a teammate in another room once and is then gone', async (t) => {
  const { client, walkTo, advance, restart } = await fixture(t)
  const host = client(),
    peer = client(),
    outsider = client()
  const purchase = await host('buy', { kind: 'mobile', price: 1, count: 3 })
  assert.equal(purchase.wallet.items.mobile, 1)
  assert.equal(purchase.wallet.coins, 0)
  await host('buy', { kind: 'mobile' }, 409)
  await restart()

  const { lobby } = await host('create')
  const joined = await peer('join', { code: lobby.code })
  const outside = await outsider()
  await host('settings', { seed: 'rewards/239', minutes: 0, count: 5 })
  await host('loadout', { items: ['mobile'] })
  const start = await host('start')
  assert.equal(start.wallet.items.mobile, 1)
  assert.deepEqual(start.game.me.bag, ['mobile'])
  await walkTo(peer, 0, 1 - start.game.room.d / 2)
  const target = await peer('door', { id: '0-0' })
  assert.notEqual(target.game.room.id, start.game.room.id)
  const targetId = joined.me.id
  await host('teleport', { id: '0-mobile', targetId }, 400)
  const used = await host('deploy', { slot: 0 })
  const held = used.game.me.held
  assert.equal(held.kind, 'mobile')
  assert.equal(used.wallet.items.mobile, 0)
  assert.deepEqual(used.game.me.bag, [null])

  await peer('teleport', { id: held.id, targetId: start.me.id }, 400)
  await host('teleport', { id: 'wrong', targetId }, 400)
  await host('teleport', { id: held.id, targetId: start.me.id }, 400)
  await host('teleport', { id: held.id, targetId: outside.me.id }, 400)
  const request = { id: held.id, targetId }
  advance(15_001)
  await host('teleport', request, 400)
  const unchanged = await host()
  assert.equal(unchanged.lobby.players.find((p) => p.id === targetId).online, false)
  assert.equal(unchanged.game.room.id, start.game.room.id)
  assert.equal(unchanged.game.me.held.id, held.id)

  await peer()
  const arrival = await host('teleport', request)
  assert.equal(arrival.game.room.id, target.game.room.id)
  assert.equal(arrival.game.me.held, null)
  assert.equal(arrival.game.players[0].id, targetId)
  assert.ok(fits(arrival.game.room, arrival.game.objects, arrival.game.me))
  assert.ok(distance(arrival.game.me, target.game.me) > 0.5)
  assert.ok(!arrival.game.objects.some((o) => o.id === held.id))
  assert.equal((await peer()).game.players[0].id, start.me.id)
  await host('teleport', request, 400)
  await host('deploy', { slot: 0 }, 400)
  await restart()
  assert.equal((await host()).wallet.items.mobile, 0)
})

test('joining a waiting teammate by mobile starts the goal ring without automatically claiming a win', async (t) => {
  const { client, reachPhone } = await fixture(t)
  const host = client(),
    peer = client()
  await host('buy', { kind: 'mobile' })
  const { lobby } = await host('create')
  const joined = await peer('join', { code: lobby.code })
  await host('settings', { seed: 'rewards/239', count: 5, minutes: 0 })
  await host('loadout', { items: ['mobile'] })
  await host('start')
  const goal = await reachPhone(peer)
  const phone = goal.objects.find((o) => o.kind === 'phone')
  assert.equal(phone.ringing, false)
  const { game } = await host('deploy', { slot: 0 })
  const arrival = await host('teleport', { id: game.me.held.id, targetId: joined.me.id })
  assert.equal(arrival.game.room.goal, true)
  assert.equal(arrival.game.me.held, null)
  assert.equal(arrival.game.result, null)
  assert.equal(arrival.game.objects.find((o) => o.id === phone.id).ringing, true)
  const clear = await peer('answer', { id: phone.id })
  assert.equal(clear.game.result, 'win')
  assert.equal(clear.settlement.phase, 'done')
  assert.deepEqual(clear.settlement.results, [])
  assert.equal((await host()).wallet.items.mobile, 0)
})
