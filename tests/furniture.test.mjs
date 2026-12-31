import assert from 'node:assert/strict'
import test from 'node:test'
import { Game } from '../server/game.mjs'
import { distance, fits } from '../public/rules.mjs'

const members = [
  { id: 'a', name: '유진' },
  { id: 'b', name: '우진' },
]
const setup = (seed = 'alpha') => new Game({ seed, count: 8, minutes: 0 }, members, 1000)
function find(game, player, kind) {
  return game.objects(player).find((o) => o.kind === kind)
}
function approach(p, item, range = 1.4) {
  p.x = item.x + Math.sin(item.yaw) * range
  p.z = item.z + Math.cos(item.yaw) * range
  p.yaw = item.yaw + Math.PI
}
const drawerView = (g, id) => g.view(id, 1100).objects.find((o) => o.kind === 'cabinet')

test('drawers conceal contents, allow one small object, and do not pay twice across eras', () => {
  const g = setup(),
    [a, b] = g.players
  a.past = true
  const drawer = find(g, a, 'cabinet')
  const act = (p, type) => g.act(p.id, { type, id: drawer.id }, 1100)
  assert.ok(!('content' in drawerView(g, 'a')))
  assert.ok(!JSON.stringify(g.view('a', 1000)).includes('-inside'))
  assert.throws(() => act(a, 'drawer'))
  for (const p of [a, b]) approach(p, drawer)
  assert.throws(() => act(a, 'write'))
  assert.throws(() => act(a, 'take'))
  act(a, 'drawer')
  assert.equal(g.coins, g.world.stock.get(drawer.id).coins)
  const original = drawerView(g, 'a').content
  assert.equal(original.kind, 'clock')
  assert.deepEqual(drawerView(g, 'b').content, original)
  act(b, 'drawer')
  assert.ok(drawerView(g, 'a').open)
  act(b, 'drawer')
  assert.equal(g.coins, 3)
  act(a, 'take')
  assert.equal(a.held.id, original.id)
  assert.equal(drawerView(g, 'b').content, null)
  assert.throws(() => act(b, 'take'))
  act(a, 'store')
  assert.equal(a.held, null)
  assert.deepEqual(drawerView(g, 'b').content, original)
  act(b, 'take')
  assert.equal(b.held.id, original.id)
  assert.throws(() => act(a, 'take'))
  act(b, 'store')
  const can = find(g, b, 'spray')
  approach(b, can)
  g.act(b.id, { type: 'pickup', id: can.id }, 1200)
  approach(b, drawer)
  assert.throws(() => act(b, 'store'))
  assert.equal(b.held.id, can.id)
})

test('a stored notebook preserves its message across closing, reopening and handoff', () => {
  const g = setup('paint1'),
    [a, b] = g.players
  const box = find(g, a, 'cabinet'),
    book = find(g, a, 'notebook')
  approach(a, book)
  g.act('a', { type: 'pickup', id: book.id }, 1000)
  g.act('a', { type: 'write', id: book.id, text: '오른쪽 벽' }, 1020)
  for (const p of [a, b]) approach(p, box)
  const act = (p, type) => g.act(p.id, { id: box.id, type }, 1050)
  act(a, 'drawer')
  assert.equal(drawerView(g, 'a').content, null)
  act(a, 'store')
  assert.equal(a.held, null)
  assert.equal(find(g, b, 'notebook'), undefined)
  act(a, 'drawer')
  assert.ok(!JSON.stringify(g.view('b', 1100)).includes('오른쪽 벽'))
  act(b, 'drawer')
  act(b, 'take')
  assert.equal(b.held.text, '오른쪽 벽')
  assert.equal(drawerView(g, 'a').content, null)
})

test('furniture pushing follows gaze, is rate limited, propagates forward and stops before a wall', () => {
  const g = setup(),
    [a, b] = g.players
  a.past = true
  const fridge = find(g, a, 'fridge')
  const current = find(g, b, 'fridge')
  for (const f of [fridge, current]) Object.assign(f, { x: 0, z: 0, yaw: 0 })
  const push = (p, time) => g.act(p.id, { type: 'push', id: fridge.id }, time)
  approach(a, fridge)
  a.yaw = Math.PI
  assert.throws(() => push(a, 1000))
  a.yaw = 0
  push(a, 1000)
  assert.ok(fridge.z < 0 && fridge.z > -0.1)
  assert.equal(current.z, fridge.z)
  const previous = fridge.z
  for (let i = 0; i < 10; i++) push(a, 1000)
  assert.equal(fridge.z, previous)
  push(a, 1250)
  assert.ok(Math.abs(fridge.z - previous) <= 0.10501)
  const pastZ = fridge.z
  approach(b, current)
  b.yaw = 0
  push(b, 1400)
  assert.equal(fridge.z, pastZ)
  for (let i = 1; i <= 100; i++) {
    approach(b, current)
    b.yaw = 0
    push(b, 1400 + i * 250)
  }
  const room = g.world.rooms[0]
  assert.ok(current.z < -1)
  assert.ok(
    fits(
      room,
      g.objects(b).filter((o) => o !== current),
      current,
      0.55,
    ),
  )
  assert.ok(distance(room.doors[0], current) > 2.4)
  assert.throws(() => g.act(b.id, { type: 'push', id: find(g, b, 'spray').id }, 50000))
})

test('moving a floor item in the past clears its future drawer assignment, even across a door', () => {
  for (const travel of [false, true]) {
    const g = new Game({ seed: '1', count: 5 }, members, 1000)
    const [past, future] = g.players
    past.past = true
    const radio = find(g, future, 'radio'),
      box = find(g, future, 'cabinet')
    approach(future, radio)
    g.act('b', { type: 'pickup', id: radio.id }, 1100)
    approach(future, box)
    g.act('b', { type: 'drawer', id: box.id }, 1200)
    g.act('b', { type: 'store', id: box.id }, 1300)
    assert.equal(drawerView(g, 'b').content.id, radio.id)
    approach(past, find(g, past, 'radio'))
    g.act('a', { type: 'pickup', id: radio.id }, 1400)
    if (travel) {
      const door = g.world.rooms[0].doors[0]
      Object.assign(past, { x: 0, z: door.z + 1 })
      g.act('a', { type: 'door', id: door.id }, 1500)
      assert.equal(past.past, false)
    }
    Object.assign(past, { x: 0, z: 1.22, yaw: 0 })
    g.act('a', { type: 'drop' }, 1600)
    assert.equal(drawerView(g, 'b').content, null)
    const item = g.objects({ past: false, room: past.room }).find((o) => o.id === radio.id)
    assert.equal(item?.z, 0)
  }
})

test('packed supplies are paid at deployment and cannot be recovered as field items', () => {
  const consumed = []
  const results = []
  const game = new Game(
    { seed: 'tools', count: 5, minutes: 0 },
    [{ id: 'a', name: '가', loadout: ['radio', 'notebook'] }],
    1000,
    {
      consume: (id, kind) => consumed.push({ id, kind }),
      finish: (_members, _coins, loot) => results.push(loot),
    },
  )
  const [a] = game.players
  assert.deepEqual(consumed, [])
  game.act('a', { type: 'deploy', slot: 0 }, 1100)
  assert.deepEqual(consumed, [{ id: 'a', kind: 'radio' }])
  assert.equal(game.effect(a), null)
  game.act('a', { type: 'toggle', id: a.held.id }, 1200)
  assert.ok(['shift', 'redirect', 'relay'].includes(game.effect(a)))
  assert.throws(() => game.act('a', { type: 'deploy', slot: 1 }, 1300))
  Object.assign(a, { room: 4, past: game.world.goalPast, x: 0, z: 0 })
  game.act('a', { type: 'answer', id: '4-phone' }, 1500)
  assert.deepEqual(results, [[]])
  assert.equal(consumed.length, 1)
  assert.equal(a.bag[1], 'notebook')
})

test('failed wallet operation leaves the bag and game recoverable', () => {
  const fail = () => {
    throw new Error('retry')
  }
  const g = new Game({ seed: 'retry', count: 5, minutes: 0 }, [{ ...members[0], loadout: ['spray'] }], 1000, {
    consume: fail,
    finish: fail,
  })
  const [a] = g.players
  assert.throws(() => g.act('a', { type: 'deploy', slot: 0 }, 1100), /retry/)
  assert.equal(a.held, null)
  assert.deepEqual(a.bag, ['spray'])
  Object.assign(a, { room: 4, past: g.world.goalPast, x: 0, z: 0 })
  assert.throws(() => g.act('a', { type: 'answer', id: '4-phone' }, 1300), /retry/)
  assert.equal(g.result, null)
  assert.ok(g.ringing())
})

test('a restored past drawer item can appear again without replacing the current occupant', () => {
  const g = new Game({ seed: '5', count: 5 }, [...members, { id: 'c', name: '동료' }], 1000)
  const [a, b, c] = g.players
  a.past = c.past = true
  const drawer = find(g, b, 'cabinet')
  function use(p, type) {
    approach(p, drawer)
    g.act(p.id, { type, id: drawer.id }, 1100)
  }
  function drop(p) {
    Object.assign(p, { x: 0, z: 1.22, yaw: 0 })
    g.act(p.id, { type: 'drop' }, 1100)
  }
  use(b, 'drawer')
  use(b, 'take')
  const stock = b.held.id
  drop(b)
  const radio = find(g, b, 'radio')
  approach(b, radio)
  g.act('b', { type: 'pickup', id: radio.id }, 1100)
  use(b, 'store')
  use(a, 'drawer')
  use(a, 'take')
  g.remove(a.id, 1150)
  use(c, 'take')
  drop(c)
  assert.equal(drawerView(g, 'b').content.id, radio.id)
  assert.ok(g.objects(b).some((o) => o.id === stock))
})
