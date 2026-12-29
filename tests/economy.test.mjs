import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { DatabaseSync } from 'node:sqlite'
import { join } from 'node:path'
import test from 'node:test'
import { catalog } from '../public/catalog.mjs'
import { Economy } from '../server/economy.mjs'

const roster = [
  { id: 'a', name: '하늘' },
  { id: 'b', name: '바다' },
  { id: 'c', name: '숲' },
]
const start = 100_000
function memory(t) {
  const e = new Economy()
  t.after(() => e.close())
  return e
}

function disk(t) {
  const dir = mkdtempSync(join(tmpdir(), 'afterroom-wallet-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  return dir
}

test('shop charges catalog prices, isolates balances and consumes exactly one owned item', (t) => {
  const e = memory(t)
  const initial = e.wallet('a')
  assert.deepEqual(initial, {
    coins: 15,
    items: { spray: 0, notebook: 0, clock: 0, radio: 0, chalk: 0, mobile: 0 },
  })
  assert.deepEqual(Object.fromEntries(Object.entries(catalog).map(([kind, { price }]) => [kind, price])), {
    spray: 5,
    notebook: 4,
    chalk: 3,
    clock: 7,
    radio: 9,
    mobile: 15,
  })
  for (const bad of [undefined, null, [], {}, 'lamp', '__proto__', 'constructor', 'coins', '']) {
    assert.throws(() => e.buy('a', bad), { status: 400 })
    assert.throws(() => e.consume('a', bad), { status: 400 })
  }
  assert.deepEqual(e.wallet('a'), initial)
  assert.equal(e.buy('a', 'spray').coins, 15 - catalog.spray.price)
  assert.equal(e.buy('a', 'spray').items.spray, 2)
  assert.equal(e.buy('a', 'chalk').items.chalk, 1)
  const bought = e.wallet('a')
  assert.throws(() => e.buy('a', 'chalk'), { status: 409 })
  assert.throws(() => e.consume('a', 'notebook'), { status: 409 })
  assert.deepEqual(e.wallet('a'), bought)
  assert.equal(e.consume('a', 'spray').items.spray, 1)
  assert.equal(e.consume('a', 'spray').items.spray, 0)
  assert.throws(() => e.consume('a', 'spray'), { status: 409 })
  assert.equal(e.wallet('a').coins, bought.coins)
  assert.deepEqual(e.wallet('b'), initial)
})

test('loadouts count duplicate slots, reject excess and never spend inventory by selecting', (t) => {
  const e = memory(t)
  e.finish('supply', roster.slice(0, 1), 20, Array(6).fill('notebook'), start)
  const before = e.wallet('a')
  const pack = Array(5).fill('notebook')
  const validated = e.validate('a', pack)
  assert.deepEqual(validated, pack)
  assert.notEqual(validated, pack)
  assert.deepEqual(e.validate('a', []), [])
  for (const invalid of [{}, 'radio', [1], ['unknown'], ['constructor'], [...pack, 'notebook']]) {
    assert.throws(() => e.validate('a', invalid), { status: 400 })
  }
  assert.throws(() => e.validate('b', pack), { status: 409 })
  assert.deepEqual(e.wallet('a'), before)
  e.consume('a', 'notebook')
  e.consume('a', 'notebook')
  assert.throws(() => e.validate('a', pack), { status: 409 })
})

test('solo awards and equal-only multiplayer payouts finish immediately, and replays never pay again', (t) => {
  const e = memory(t)
  assert.equal(e.settlement('absent', 'a', start), null)
  const loot = ['spray', 'spray', 'radio']
  for (let i = 0; i < 3; i++) e.finish('alone', roster.slice(0, 1), 10, loot, start)
  const solo = e.settlement('alone', 'a', start)
  assert.equal(solo.phase, 'done')
  assert.equal(solo.endsAt, null)
  assert.deepEqual(
    solo.results.map((r) => r.prize),
    loot,
  )
  assert.ok(solo.results.every((r) => r.winnerId === 'a' && !r.tied))
  assert.deepEqual(e.wallet('a'), {
    coins: 25,
    items: { spray: 2, notebook: 0, clock: 0, radio: 1, chalk: 0, mobile: 0 },
  })
  e.finish('even', roster, 9, [], start)
  assert.equal(e.settlement('even', 'b', start).phase, 'done')
  assert.equal(e.settlement('even', 'a', start).share, 3)
  assert.deepEqual(
    roster.map((p) => e.wallet(p.id).coins),
    [28, 18, 18],
  )
  e.finish('empty', roster, 0, [], start)
  assert.equal(e.settlement('empty', 'c', start).total, 0)
  assert.throws(() => e.vote('even', 'a', 0, 'a', start), { status: 409 })
})

test('invalid match inputs and failed writes roll back the entire payout', (t) => {
  const e = memory(t)
  const before = e.wallet('a')
  for (const [members, coins, loot] of [
    [[], 10, []],
    [[roster[0], roster[0]], 10, []],
    [roster, -4, []],
    [roster, 2.5, []],
    [roster, 8, ['constructor']],
    [roster, 8, [null]],
    [[null], 8, []],
    [[roster[0], { id: '', name: 'invalid' }], 10, []],
  ]) {
    assert.throws(() => e.finish('invalid', members, coins, loot, start))
    assert.equal(e.settlement('invalid', 'a', start), null)
    assert.deepEqual(e.wallet('a'), before)
  }
  e.finish('high', [roster[1]], Number.MAX_SAFE_INTEGER - 15, [], start)
  // The first participant would already have been credited without transaction rollback.
  assert.throws(() => e.finish('partial', roster, 3, [], start), { status: 409 })
  assert.deepEqual(e.wallet('a'), before)
  assert.equal(e.settlement('partial', 'a', start), null)
  const pair = [roster[0], roster[2]]
  e.finish('invalid', pair, 4, [], start)
  assert.equal(e.wallet('a').coins, before.coins + 2)
})

test('one private changeable ballot per player, three-second reveal and round-bound authorization', (t) => {
  const e = memory(t)
  e.finish('escape', [...roster.map((m) => ({ ...m, secret: 'not-for-clients' }))], 7, ['clock'], start)
  const view = (at, id = 'a') => e.settlement('escape', id, at)
  assert.deepEqual(view(start), {
    members: roster,
    coins: 7,
    share: 2,
    phase: 'voting',
    round: 0,
    total: 2,
    prize: 'coin',
    endsAt: start + 18000,
    votedFor: null,
    voted: 0,
    results: [],
  })
  assert.throws(() => view(start, 'other'), { status: 403 })
  assert.throws(() => e.vote('missing', 'a', 0, 'a', start), { status: 404 })
  assert.throws(() => e.vote('escape', 'other', 0, 'a', start), { status: 403 })
  assert.throws(() => e.vote('escape', 'a', 0, 'other', start), { status: 403 })
  assert.throws(() => e.vote('escape', 'a', 1, 'b', start), { status: 409 })
  assert.throws(() => e.vote('escape', 'a', '0', 'b', start), { status: 409 })
  e.vote('escape', 'a', 0, 'a', start + 100)
  e.vote('escape', 'a', 0, 'b', start + 200)
  assert.equal(view(start + 200).votedFor, 'b')
  assert.equal(view(start + 200).voted, 1)
  assert.equal(view(start + 200, 'b').votedFor, null)
  e.vote('escape', 'b', 0, 'b', start + 300)
  e.vote('escape', 'c', 0, 'c', start + 400)
  const drawing = view(start + 3399)
  assert.equal(drawing.phase, 'drawing')
  assert.equal(drawing.endsAt, start + 3400)
  assert.deepEqual(drawing.results, [])
  assert.equal(e.wallet('b').coins, 17)
  assert.throws(() => e.vote('escape', 'c', 0, 'b', start + 500), { status: 409 })
  const next = view(start + 3400)
  assert.equal(next.phase, 'voting')
  assert.equal(next.round, 1)
  assert.equal(next.prize, 'clock')
  assert.equal(next.endsAt, start + 21400)
  assert.equal(next.votedFor, null)
  assert.equal(next.voted, 0)
  assert.deepEqual(next.results, [{ round: 0, prize: 'coin', winnerId: 'b', tied: false }])
  assert.equal(e.wallet('b').coins, 18)
  assert.throws(() => e.vote('escape', 'c', 0, 'b', start + 3500), { status: 409 })
  for (const p of roster) e.vote('escape', p.id, 1, 'a', start + 4000)
  assert.equal(view(start + 6999).phase, 'drawing')
  assert.equal(e.wallet('a').items.clock, 0)
  assert.equal(view(start + 7000).phase, 'done')
  assert.equal(e.wallet('a').items.clock, 1)
  for (const p of roster) assert.deepEqual(view(start + 7100, p.id).results, view(start + 7000).results)
  assert.throws(() => e.vote('escape', 'b', 1, 'c', start + 8000), { status: 409 })
})

test('timeout honors only the tied leaders, and abandoned votes still distribute every item', (t) => {
  const e = memory(t)
  e.finish('tied', roster, 5, ['radio', 'spray'], start)
  e.vote('tied', 'b', 0, 'a', start + 1)
  e.vote('tied', 'a', 0, 'b', start + 2)
  assert.throws(() => e.vote('tied', 'c', 0, 'c', start + 18000), { status: 409 })
  e.tick(start + 18000)
  assert.equal(e.settlement('tied', 'a', start + 18000).phase, 'drawing')
  e.tick(start + 21000)
  const first = e.settlement('tied', 'c', start + 21000)
  assert.equal(first.results[0].tied, true)
  assert.ok(['a', 'b'].includes(first.results[0].winnerId))
  assert.equal(first.prize, 'coin')
  e.tick(start + 84000)
  e.tick(start + 90000)
  const result = e.settlement('tied', 'a', start + 90000)
  assert.equal(result.phase, 'done')
  assert.deepEqual(
    result.results.map((r) => r.prize),
    ['coin', 'coin', 'radio', 'spray'],
  )
  assert.ok(result.results.every((r) => r.tied))
  const wallets = roster.map((p) => e.wallet(p.id))
  assert.equal(
    wallets.reduce((n, w) => n + w.coins, 0),
    50,
  )
  assert.equal(
    wallets.reduce((n, w) => n + w.items.radio, 0),
    1,
  )
  assert.equal(
    wallets.reduce((n, w) => n + w.items.spray, 0),
    1,
  )
})

test('two connections can resume an interrupted draw without duplicating credits', (t) => {
  const dir = disk(t)
  const first = new Economy(dir)
  first.buy('b', 'chalk')
  first.consume('b', 'chalk')
  first.finish('durable', roster, 4, ['notebook'], start)
  for (const p of roster) first.vote('durable', p.id, 0, 'b', start + 1000)
  first.close()
  const reopened = new Economy(dir),
    second = new Economy(dir)
  try {
    assert.equal(reopened.settlement('durable', 'a', start + 2500).phase, 'drawing')
    reopened.tick(start + 4000)
    second.tick(start + 4000)
    second.finish('durable', roster, 400, ['radio'], start + 4000)
    assert.equal(second.wallet('b').coins, 15 - catalog.chalk.price + 2)
    assert.equal(second.wallet('a').coins, 16)
    reopened.buy('a', 'spray')
    second.consume('a', 'spray')
    assert.throws(() => reopened.consume('a', 'spray'), { status: 409 })
    assert.equal(second.wallet('a').items.spray, 0)
    second.tick(start + 25000)
    reopened.tick(start + 25001)
    const done = reopened.settlement('durable', 'a', start + 25001)
    assert.deepEqual(done, second.settlement('durable', 'a', start + 25001))
    assert.equal(done.phase, 'done')
    assert.equal(done.results[0].winnerId, 'b')
    assert.equal(done.results[1].prize, 'notebook')
    assert.equal(
      roster.reduce((n, p) => n + reopened.wallet(p.id).items.notebook, 0),
      1,
    )
  } finally {
    reopened.close()
    second.close()
  }
})

test('a new Node process can resume ballots and inventory after the first process stops', (t) => {
  const dir = disk(t)
  const moduleURL = new URL('../server/economy.mjs', import.meta.url).href
  const run = (commands) =>
    execFileSync(
      process.execPath,
      [
        '--input-type=module',
        '-e',
        `
      import { Economy } from ${JSON.stringify(moduleURL)}
      const e=new Economy(process.argv[1])
      ${commands}
    `,
        dir,
      ],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] },
    )
  run(`
    e.buy('b','spray')
    e.finish('match', [{id:'a',name:'첫째'},{id:'b',name:'둘째'}], 2, ['notebook'], 100)
    e.vote('match','b',0,'a',100)
    process.exit(0)
  `)
  const after = JSON.parse(
    run(`
    e.tick(22000)
    console.log(JSON.stringify({a:e.wallet('a'),b:e.wallet('b'),view:e.settlement('match','a',22000)}))
    e.close()
  `),
  )
  assert.equal(after.a.coins, 16)
  assert.equal(after.b.coins, 16 - catalog.spray.price)
  assert.equal(after.a.items.notebook, 1)
  assert.equal(after.b.items.spray, 1)
  assert.equal(after.view.phase, 'done')
  assert.equal(after.view.results[0].winnerId, 'a')
})

test('legacy SQLite wallets gain missing chalk and mobile slots while preserving earlier inventory', (t) => {
  const dir = disk(t)
  const legacy = new DatabaseSync(join(dir, 'afterroom.sqlite'))
  try {
    legacy.exec(
      'CREATE TABLE wallets (player TEXT PRIMARY KEY, coins INTEGER NOT NULL CHECK(coins >= 0), items TEXT NOT NULL) STRICT',
    )
    legacy
      .prepare('INSERT INTO wallets VALUES (?,?,?)')
      .run('a', 23, JSON.stringify({ spray: 2, notebook: 1, clock: 1, radio: 1 }))
    legacy
      .prepare('INSERT INTO wallets VALUES (?,?,?)')
      .run('b', 15, JSON.stringify({ spray: 1, notebook: 1, clock: 1, radio: 1, chalk: 1 }))
  } finally {
    legacy.close()
  }

  const e = new Economy(dir)
  try {
    const existing = { coins: 23, items: { spray: 2, notebook: 1, clock: 1, radio: 1, chalk: 0, mobile: 0 } }
    assert.deepEqual(e.wallet('a'), existing)
    assert.deepEqual(e.wallet('b'), {
      coins: 15,
      items: { spray: 1, notebook: 1, clock: 1, radio: 1, chalk: 1, mobile: 0 },
    })
    const full = e.buy('b', 'mobile')
    assert.equal(full.coins, 0)
    assert.equal(full.items.mobile, 1)
    assert.throws(() => e.validate('b', ['spray', 'notebook', 'chalk', 'clock', 'radio', 'mobile']), {
      status: 400,
    })
    const five = ['spray', 'notebook', 'chalk', 'radio', 'mobile']
    assert.deepEqual(e.validate('b', five), five)
    assert.deepEqual(e.wallet('b'), full)
    assert.equal(e.buy('a', 'clock').items.clock, 2)
    assert.equal(e.buy('a', 'radio').items.radio, 2)
    e.buy('a', 'chalk')
    const pack = ['clock', 'radio', 'chalk', 'spray', 'notebook']
    assert.deepEqual(e.validate('a', pack), pack)
    for (const kind of pack) e.consume('a', kind)
    assert.deepEqual(e.wallet('a'), {
      coins: 4,
      items: { spray: 1, notebook: 0, clock: 1, radio: 1, chalk: 0, mobile: 0 },
    })
    e.finish('salvage', [roster[0]], 0, ['radio', 'clock', 'chalk'], start)
  } finally {
    e.close()
  }
  const restored = new Economy(dir)
  try {
    assert.deepEqual(restored.wallet('a'), {
      coins: 4,
      items: { spray: 1, notebook: 0, clock: 2, radio: 2, chalk: 1, mobile: 0 },
    })
    assert.deepEqual(restored.validate('a', ['clock', 'radio']), ['clock', 'radio'])
    assert.deepEqual(restored.wallet('b'), {
      coins: 0,
      items: { spray: 1, notebook: 1, clock: 1, radio: 1, chalk: 1, mobile: 1 },
    })
  } finally {
    restored.close()
  }
})
