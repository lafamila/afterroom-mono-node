import { randomUUID } from 'node:crypto'
import { reachable } from '../public/rules.mjs'
import { requireRule, journalSnapshot } from './validation.mjs'

const inviteMs = 20_000
const syncMs = 15_000
const fields = {
  invite: ['type', 'targetId'],
  accept: ['type', 'session'],
  close: ['type', 'session'],
  sync: ['type', 'session', 'seen', 'map', 'cursor'],
}

function only(value, keys) {
  return value && typeof value === 'object' && !Array.isArray(value) &&
    Object.keys(value).every(key => keys.includes(key))
}

function nearby(game, a, b, now) {
  return a && b && a !== b && a.room === b.room && a.past === b.past &&
    (!game.ops?.online || (game.ops.online(a.id, now) && game.ops.online(b.id, now))) &&
    reachable(game.world.rooms[a.room], a, b)
}

const coordinate = n => Number.isFinite(n) && Math.abs(n) <= 1_000_000
const validPoint = point => coordinate(point.x) && coordinate(point.y)

function hasDragTarget(map, drag) {
  const room = map?.rooms.find(room => room.id === drag.id)
  return !!room && (!Object.hasOwn(drag, 'objectId') || room.objects.some(item => item.id === drag.objectId))
}

function cursorSnapshot(cursor, self, peer, map) {
  if (cursor === null) return null
  requireRule(only(cursor, ['ownerId', 'x', 'y', 'drag']) && validPoint(cursor) &&
    (cursor.ownerId === self.id || cursor.ownerId === peer.id), '잘못된 커서입니다.')
  const { ownerId, x, y, drag } = cursor
  if (drag === undefined) return Object.freeze({ ownerId, x, y })
  requireRule(ownerId === self.id && only(drag, ['id', 'objectId', 'x', 'y']) &&
    validPoint(drag) && hasDragTarget(map, drag), '내 지도에 있는 방과 사물만 옮길 수 있습니다.')
  return Object.freeze({ ownerId, x, y, drag: Object.freeze({ ...drag }) })
}

function participant({ id, name }) {
  return { id, name, revision: 0, map: null, cursor: null, lastSync: 0 }
}

export class JournalSharing {
  #pairs = new Map()
  #ended = new Map()

  #close(pair) {
    this.#pairs.delete(pair.from.id)
    this.#pairs.delete(pair.to.id)
  }

  check(game, now) {
    if (!this.#pairs.size) return
    for (const pair of new Set(this.#pairs.values())) {
      const a = game.players.find(p => p.id === pair.from.id)
      const b = game.players.find(p => p.id === pair.to.id)
      const expired = pair.live
        ? now - Math.min(pair.from.lastSync, pair.to.lastSync) >= syncMs
        : now - pair.sentAt >= inviteMs
      if (game.result || expired || !nearby(game, a, b, now)) this.#close(pair)
    }
  }

  view(playerId) {
    const pair = this.#pairs.get(playerId)
    if (!pair) return null
    const sent = pair.from.id === playerId
    const { id, name } = sent ? pair.to : pair.from
    return { session: pair.session, phase: pair.live ? 'live' : sent ? 'sent' : 'received', peer: { id, name } }
  }

  act(game, playerId, action, now) {
    this.check(game, now)
    requireRule(!game.result, '이미 끝난 탐사입니다.')
    const type = action?.type
    requireRule(typeof type === 'string' && Object.hasOwn(fields, type) && only(action, fields[type]),
      '잘못된 일지 공유 요청입니다.')
    const pair = this.#pairs.get(playerId)
    if (type === 'invite') {
      const a = game.players.find(p => p.id === playerId)
      const b = game.players.find(p => p.id === action.targetId)
      requireRule(nearby(game, a, b, now), '공유할 동료에게 가까이 다가가세요.')
      requireRule(!pair && !this.#pairs.has(b.id), '이미 일지 공유가 진행 중입니다.', 409)
      const next = { session: randomUUID(), from: participant(a), to: participant(b), live: false, sentAt: now }
      this.#ended.delete(a.id)
      this.#ended.delete(b.id)
      this.#pairs.set(a.id, next)
      this.#pairs.set(b.id, next)
      return this.view(playerId)
    }
    // The peer may already have a poll in flight when the dialog closes.
    // Remember only the last closed ID, never its drawings or cursor.
    if (!pair && action.session && this.#ended.get(playerId) === action.session &&
        (type === 'sync' || type === 'close')) return { ended:true }
    requireRule(pair && action.session === pair.session, '종료된 공유입니다.', 409)
    if (type === 'close') {
      if (pair.live) {
        this.#ended.set(pair.from.id, pair.session)
        this.#ended.set(pair.to.id, pair.session)
      }
      this.#close(pair)
      return {}
    }
    if (type === 'accept') {
      requireRule(!pair.live && pair.to.id === playerId, '받은 초대만 수락할 수 있습니다.', 403)
      pair.live = true
      pair.from.lastSync = pair.to.lastSync = now
      return {}
    }
    requireRule(pair.live, '동료가 수락한 뒤 공유할 수 있습니다.', 403)
    requireRule(Number.isSafeInteger(action.seen) && action.seen >= 0, '잘못된 일지 버전입니다.')
    const [self, peer] = pair.from.id === playerId ? [pair.from, pair.to] : [pair.to, pair.from]
    // Validate both updates before changing the revision or renewing the session.
    const changed = action.map !== undefined
    const map = changed ? journalSnapshot(action.map) : self.map
    let cursor = self.cursor
    if (action.cursor !== undefined) cursor = cursorSnapshot(action.cursor, self, peer, map)
    else if (changed && cursor?.drag && !hasDragTarget(map, cursor.drag)) cursor = null
    if (changed) {
      self.map = map
      self.revision++
    }
    self.cursor = cursor
    self.lastSync = now
    return {
      revision: peer.revision,
      ...(peer.map && peer.revision !== action.seen ? { map: peer.map } : {}),
      cursor: peer.cursor,
    }
  }
}
