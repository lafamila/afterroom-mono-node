import { randomInt } from 'node:crypto'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { catalog } from '../public/catalog.mjs'
import { smallItems } from '../public/rules.mjs'

const voteMs = 18_000
const drawMs = 3_000
// Previously purchased and salvaged equipment remains usable when it leaves the shop.
const emptyItems = Object.fromEntries(smallItems.map((kind) => [kind, 0]))

function check(ok, message, status = 400) {
  if (!ok) throw Object.assign(new Error(message), { status })
}

function requireItem(kind) {
  check(smallItems.includes(kind), '등록되지 않은 아이템입니다.')
}

function participant(match, id) {
  const index = match.members.findIndex((member) => member.id === id)
  check(index >= 0, '이번 탐사에 참가한 사람만 투표할 수 있습니다.', 403)
  return index
}

// Both players and candidates are indexed by the roster frozen at clearance.
// No votes means everyone is tied. Only the highest count can win.
function draw(match) {
  const counts = match.members.map(() => 0)
  for (const candidate of match.ballots) if (candidate !== null) counts[candidate]++
  const highest = Math.max(...counts)
  const tied = match.members.filter((_, i) => counts[i] === highest)
  const round = match.results.length
  return {
    round,
    prize: match.prizes[round],
    winnerId: tied[randomInt(tied.length)].id,
    tied: tied.length > 1,
  }
}

export class Economy {
  constructor(dataDir) {
    if (dataDir) mkdirSync(dataDir, { recursive: true, mode: 0o700 })
    this.db = new DatabaseSync(dataDir ? join(dataDir, 'afterroom.sqlite') : ':memory:', { timeout: 3000 })
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA synchronous = FULL;
      CREATE TABLE IF NOT EXISTS wallets (
        player TEXT PRIMARY KEY, coins INTEGER NOT NULL CHECK(coins >= 0), items TEXT NOT NULL
      ) STRICT;
      CREATE TABLE IF NOT EXISTS settlements (
        match TEXT PRIMARY KEY, due INTEGER, state TEXT NOT NULL
      ) STRICT;
      CREATE INDEX IF NOT EXISTS due_settlements ON settlements(due) WHERE due IS NOT NULL;
    `)
    this.readWallet = this.db.prepare('SELECT coins, items FROM wallets WHERE player=?')
    this.saveWallet = this.db.prepare(`
      INSERT INTO wallets (player, coins, items) VALUES (?, ?, ?)
      ON CONFLICT(player) DO UPDATE SET coins=excluded.coins, items=excluded.items
    `)
    this.readMatch = this.db.prepare('SELECT state FROM settlements WHERE match=?')
    this.saveMatch = this.db.prepare(`
      INSERT INTO settlements (match, due, state) VALUES (?, ?, ?)
      ON CONFLICT(match) DO UPDATE SET due=excluded.due, state=excluded.state
    `)
    this.dueMatches = this.db.prepare('SELECT match FROM settlements WHERE due<=?')
  }

  close() {
    this.db.close()
  }

  #transaction(work) {
    this.db.exec('BEGIN IMMEDIATE')
    try {
      const result = work()
      this.db.exec('COMMIT')
      return result
    } catch (error) {
      this.db.exec('ROLLBACK')
      throw error
    }
  }

  wallet(id) {
    check(typeof id === 'string' && id, '탐사원 정보가 없습니다.', 401)
    const row = this.readWallet.get(id)
    if (!row) return { coins: 15, items: { ...emptyItems } }
    return { coins: Number(row.coins), items: { ...emptyItems, ...JSON.parse(String(row.items)) } }
  }

  #change(id, coins, kind = null, quantity = 0) {
    const wallet = this.wallet(id)
    wallet.coins += coins
    check(Number.isSafeInteger(wallet.coins) && wallet.coins >= 0, '보유 코인이 부족합니다.', 409)
    if (kind !== null) {
      wallet.items[kind] += quantity
      check(wallet.items[kind] >= 0, '보유 아이템이 부족합니다.', 409)
    }
    this.saveWallet.run(id, wallet.coins, JSON.stringify(wallet.items))
    return wallet
  }

  buy(id, kind) {
    requireItem(kind)
    check(Object.hasOwn(catalog, kind), '상점에서 판매하지 않는 아이템입니다.')
    const { price } = catalog[kind]
    return this.#transaction(() => this.#change(id, -price, kind, 1))
  }

  validate(id, loadout) {
    check(Array.isArray(loadout) && loadout.length <= 5, '아이템은 5개까지 가져갈 수 있습니다.')
    const { items } = this.wallet(id)
    for (const kind of loadout) {
      requireItem(kind)
      check(--items[kind] >= 0, '보유 수량보다 많이 선택했습니다.', 409)
    }
    return [...loadout]
  }

  consume(id, kind) {
    requireItem(kind)
    return this.#transaction(() => this.#change(id, 0, kind, -1))
  }

  #load(matchId) {
    const row = this.readMatch.get(matchId)
    return row ? JSON.parse(String(row.state)) : null
  }

  finish(matchId, members, coins, loot, now = Date.now()) {
    check(typeof matchId === 'string' && matchId, '탐사 식별자가 없습니다.')
    this.#transaction(() => {
      if (this.#load(matchId)) return
      check(Array.isArray(members) && members.length >= 1 && members.length <= 6, '참가 인원을 확인하세요.')
      const roster = members.map((m) => {
        check(typeof m?.id === 'string' && m.id && typeof m.name === 'string', '참가자 정보를 확인하세요.')
        return { id: m.id, name: m.name }
      })
      check(new Set(roster.map((m) => m.id)).size === roster.length, '중복 참가자입니다.')
      check(Number.isSafeInteger(coins) && coins >= 0 && Array.isArray(loot), '보상 정보를 확인하세요.')
      for (const kind of loot) requireItem(kind)
      const share = Math.floor(coins / roster.length)
      const prizes = [...Array(coins % roster.length).fill('coin'), ...loot]
      const match = {
        members: roster,
        coins,
        share,
        prizes,
        results: [],
        ballots: roster.map(() => null),
        phase: prizes.length ? 'voting' : 'done',
        endsAt: prizes.length ? now + voteMs : null,
      }
      for (const { id } of roster) this.#change(id, share)
      if (roster.length === 1) {
        while (match.results.length < prizes.length) this.#award(match)
        match.phase = 'done'
        match.endsAt = null
      }
      this.saveMatch.run(matchId, match.endsAt, JSON.stringify(match))
    })
  }

  #award(match) {
    const result = draw(match)
    if (result.prize === 'coin') this.#change(result.winnerId, 1)
    else this.#change(result.winnerId, 0, result.prize, 1)
    match.results.push(result)
  }

  // Advance using absolute deadlines so disconnection or restart cannot
  // prolong a draw. Credit and advance together, in the same transaction.
  #advance(matchId, now) {
    return this.#transaction(() => {
      const match = this.#load(matchId)
      while (match.endsAt !== null && now >= match.endsAt) {
        if (match.phase === 'voting') {
          match.phase = 'drawing'
          match.endsAt += drawMs
        } else {
          this.#award(match)
          match.ballots.fill(null)
          const more = match.results.length < match.prizes.length
          match.phase = more ? 'voting' : 'done'
          match.endsAt = more ? match.endsAt + voteMs : null
        }
      }
      this.saveMatch.run(matchId, match.endsAt, JSON.stringify(match))
      return match
    })
  }

  tick(now = Date.now()) {
    for (const row of this.dueMatches.all(now)) this.#advance(row.match, now)
  }

  vote(matchId, voterId, round, candidateId, now = Date.now()) {
    this.#transaction(() => {
      const match = this.#load(matchId)
      check(match, '정산 정보를 찾을 수 없습니다.', 404)
      const index = participant(match, voterId)
      check(
        match.phase === 'voting' && round === match.results.length && now < match.endsAt,
        '이미 마감된 투표입니다.',
        409,
      )
      match.ballots[index] = participant(match, candidateId)
      if (match.ballots.every((vote) => vote !== null)) {
        match.phase = 'drawing'
        match.endsAt = now + drawMs
      }
      this.saveMatch.run(matchId, match.endsAt, JSON.stringify(match))
    })
  }

  settlement(matchId, viewerId, now = Date.now()) {
    let match = this.#load(matchId)
    if (!match) return null
    const viewer = participant(match, viewerId)
    if (match.endsAt !== null && now >= match.endsAt) match = this.#advance(matchId, now)
    const { members, coins, share, phase, endsAt, results, ballots, prizes } = match
    return {
      members,
      coins,
      share,
      phase,
      endsAt,
      results,
      round: results.length,
      total: prizes.length,
      prize: prizes[results.length] ?? null,
      votedFor: members[ballots[viewer]]?.id ?? null,
      voted: ballots.filter((id) => id !== null).length,
    }
  }
}
