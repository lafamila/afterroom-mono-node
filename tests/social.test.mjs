import assert from 'node:assert/strict'
import { test } from 'node:test'
import { setImmediate as settle } from 'node:timers/promises'
import { createSocial } from '../server/social.mjs'

const owner = { id: 'one', name: '달콩', loginId: 'cloud' }
const peer = { id: 'two', name: '별이', loginId: null }
const third = { id: 'three', name: '별이', loginId: 'star' }
const createdAt = '2026-09-10T15:00:00.000Z'
const row = { id: 'req-1', requester: peer, recipient: owner, status: 'pending', createdAt }
const outgoing = { ...row, id: 'req-2', requester: owner, recipient: third }

function fixture(t) {
  const account = { ...owner, role: 'player' }
  const social = createSocial({ baseUrl: 'https://chat.test', serviceKey: 'afterroom', timeoutMs: 500 })
  const expiresAt = Date.now() + 120_000
  const state = {
    exchanges: 0, streams: 0, active: 0, revoked: [], calls: [],
    override: {}, answers: {}, closed: false,
  }
  const connect = (token = 'source-secret', subject = account) => social.connect(subject, token, expiresAt)
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    assert.equal(url.origin, 'https://chat.test')
    assert.equal(init.redirect, 'error')
    const path = url.pathname.slice(5)
    const auth = init.headers.Authorization
    state.calls.push({ path, query: url.searchParams, method: init.method ?? 'GET',
      body: init.body ? JSON.parse(init.body) : null })
    if (path === 'session/exchange') {
      const sequence = ++state.exchanges
      assert.match(auth, /^Bearer source-/)
      if (state.wait) await state.wait
      return Response.json({
        account: owner, serviceKey: 'afterroom', sessionId: 'session-' + sequence,
        token: 'chat-secret-' + sequence, expiresAt: new Date(Date.now() + 50_000).toISOString(),
        ...state.override,
      })
    }
    assert.match(auth, /^Bearer chat-secret-/)
    if (path === 'session/current') {
      assert.equal(init.method, 'DELETE')
      state.revoked.push(auth.slice(7))
      return new Response(null, { status: 204 })
    }
    if (path === 'events') {
      state.streams++
      if (state.closed) return new Response(null, { status: 503 })
      const stream = new ReadableStream({
        start(controller) {
          state.active++
          state.writeEvent = text => controller.enqueue(new TextEncoder().encode(text))
          controller.enqueue(new TextEncoder().encode('event: ready\ndata: {"private":"ignored"}\n\n'))
          init.signal.addEventListener('abort', () => { state.active--; controller.close() }, { once: true })
        },
      })
      return new Response(stream, { headers: { 'content-type': 'text/event-stream; charset=utf-8' } })
    }
    const reply = state.answers[path]
    if (typeof reply === 'function') return reply()
    if (typeof reply === 'number') return Response.json({ message: 'source-secret chat-secret' }, { status: reply })
    return Response.json(reply ?? {})
  })
  t.after(() => social.disconnect(account))
  return { social, state, account, connect, expiresAt }
}

test('one exchange and one live stream per login, with rotation and independent logout', async (t) => {
  const { social, state, account, connect } = fixture(t)
  const second = { ...account }
  await Promise.all([connect(), connect(), connect()])
  assert.equal(state.exchanges, 1)
  assert.equal(state.active, 1)
  await connect('source-other', second)
  assert.equal(state.active, 2)
  await connect('source-refreshed')
  assert.deepEqual(state.revoked, ['chat-secret-1'])
  assert.equal(state.active, 2)
  await social.disconnect(second)
  await social.disconnect(account)
  await social.disconnect(account)
  assert.equal(state.active, 0)
  assert.deepEqual(state.revoked, ['chat-secret-1', 'chat-secret-2', 'chat-secret-3'])
  assert.doesNotMatch(JSON.stringify(account), /source-|chat-|token/)
  await assert.rejects(social.list(account), { status: 401 })
})

test('late exchange cannot reconnect a signed-out account or replace its new session', async (t) => {
  const { social, account, connect, state } = fixture(t)
  const slow = Promise.withResolvers()
  state.wait = slow.promise
  const pending = assert.rejects(connect(), { status: 401 })
  await social.disconnect(account)
  state.wait = null
  await connect('source-next')
  slow.resolve()
  await pending
  assert.equal(state.active, 1)
  assert.deepEqual(state.revoked, ['chat-secret-1'])
  await connect('source-next')
  assert.equal(state.exchanges, 2)
})

test('validate exchange identity and upper time bound before starting presence', async (t) => {
  const { social, account, connect, state, expiresAt } = fixture(t)
  for (const override of [
    { account: peer }, { serviceKey: 'other' }, { expiresAt: 'never' }, { sessionId: '' },
    { expiresAt: new Date(0).toISOString() }, { expiresAt: new Date(expiresAt + 1).toISOString() },
  ]) {
    state.override = override
    await assert.rejects(connect(), { status: 502 })
  }
  assert.equal(state.streams, 0)
  assert.equal(state.revoked.length, 6)
  await assert.rejects(social.connect(account, 'source-expired', Date.now()), { status: 401 })
  state.override = {}
  await connect()
  account.role = 'guest'
  await assert.rejects(connect(), { status: 403 })
  await assert.rejects(social.inbox(account), { status: 403 })
  assert.equal(state.active, 0)
})

test('only friend event names invalidate the inbox, even across stream chunk boundaries', async (t) => {
  const { social, account, connect, state } = fixture(t)
  await connect()
  state.writeEvent('event: message.created\ndata: {"message":"event: friend-request.created"}\n\n')
  await settle()
  assert.equal(social.revision(account), 0)
  state.writeEvent('event: friend-requ')
  state.writeEvent('est.created\r\ndata: {"other":"ignored"}\r\n\r\n')
  await settle()
  assert.equal(social.revision(account), 1)
  state.writeEvent('event: friend.removed\n\n')
  await settle()
  assert.equal(social.revision(account), 2)
  await social.disconnect(account)
  assert.equal(social.revision(account), 0)
})

test('failed event streams do not re-open on every poll', async (t) => {
  const { connect, state } = fixture(t)
  state.closed = true
  await connect()
  await settle()
  for (let i = 0; i < 10; i++) await connect()
  assert.equal(state.streams, 1)
  assert.equal(state.exchanges, 1)
})

test('list projects friends only and hides other service activity and invisible users', async (t) => {
  const { social, account, connect, state } = fixture(t)
  await connect()
  state.answers.friends = { friends: [{ ...peer, email: 'secret' }, third] }
  state.answers.presence = { presence: [
    { accountId: peer.id, status: 'online', services: ['chat', 'afterroom'] },
    { accountId: third.id, status: 'away', services: ['todo'] },
    { accountId: 'stranger', status: 'online', services: ['afterroom'] },
  ] }
  assert.deepEqual(await social.list(account), [{ ...peer, status: 'online' }, { ...third, status: 'offline' }])
  state.answers.presence.presence[0].status = 'away'
  state.answers.presence.presence[1].status = 'offline'
  assert.deepEqual(await social.list(account), [{ ...peer, status: 'away' }, { ...third, status: 'offline' }])
  for (const unavailable of [403, 503, {}, () => { throw new Error('secret') }]) {
    state.answers.presence = unavailable
    assert.deepEqual(await social.list(account), [{ ...peer, status: 'unknown' }, { ...third, status: 'unknown' }])
  }
  state.answers.friends = 403
  await assert.rejects(social.list(account), (e) => e.status === 403 && !e.message.includes('secret'))
})

test('search accepts exactly one trimmed selector, handles namesakes and never exposes unrelated records', async (t) => {
  const { social, state, connect, account } = fixture(t)
  await connect()
  state.answers['accounts/lookup'] = { accounts: [owner, peer, { ...third, email: 'private' }] }
  assert.deepEqual(await social.search(account, 'name', ' 별이 '), [peer, third])
  assert.deepEqual([...state.calls.at(-1).query], [['name', '별이']])
  assert.deepEqual(await social.search(account, 'loginId', 'STAR'), [third])
  assert.deepEqual([...state.calls.at(-1).query], [['loginId', 'STAR']])
  for (const [by, query] of [['email', 'secret'], ['loginId', '  '], ['name', 'a'.repeat(101)]]) {
    await assert.rejects(social.search(account, by, query), { status: 400 })
  }
})

test('inbox excludes mismatched subjects, wrong directions and resolved requests', async (t) => {
  const { social, state, connect, account } = fixture(t)
  await connect()
  state.answers['friend-requests'] = {
    incoming: [row, outgoing, { ...row, recipient: third }, { ...row, status: 'rejected' }],
    outgoing: [row, outgoing, { ...outgoing, requester: peer }],
  }
  assert.deepEqual(await social.inbox(account), {
    incoming: [{ id: row.id, account: peer, createdAt }],
    outgoing: [{ id: outgoing.id, account: third, createdAt }],
  })
})

test('actions use request ids for decisions, account ids for creation, and verify both ends', async (t) => {
  const { social, state, connect, account } = fixture(t)
  await connect()
  for (const [action, status, request] of [
    ['request', 'pending', outgoing], ['cancel', 'cancelled', outgoing],
    ['accept', 'accepted', row], ['reject', 'rejected', row],
  ]) {
    const create = action === 'request'
    const path = create ? 'friend-requests' : 'friend-requests/' + request.id + '/' + action
    state.answers[path] = { id: request.id, status, requester: { id: request.requester.id }, recipient: { id: request.recipient.id } }
    assert.deepEqual(await social.respond(account, action, create ? third.id : request.id), { id: request.id, status })
    assert.equal(state.calls.at(-1).method, 'POST')
    assert.equal(state.calls.at(-1).path, path)
    assert.deepEqual(state.calls.at(-1).body, create ? { accountId: third.id } : {})
  }
  state.answers['friend-requests'] = row
  await assert.rejects(social.respond(account, 'request', third.id), { status: 502 })
  state.answers['friend-requests'] = 409
  await assert.rejects(social.respond(account, 'request', third.id), { status: 409 })
  for (const [action, id] of [['request', account.id], ['accept', '../bad'], ['toString', 'id']]) {
    await assert.rejects(social.respond(account, action, id), { status: 400 })
  }
})

test('a response racing logout cannot reveal a former account’s friends', async (t) => {
  const { social, state, connect, account } = fixture(t)
  await connect()
  const slow = Promise.withResolvers()
  state.answers.friends = { friends: [peer] }
  state.answers.presence = () => slow.promise
  const list = social.list(account)
  await settle()
  await social.disconnect(account)
  slow.resolve(Response.json({ presence: [] }))
  await assert.rejects(list, { status: 401 })
})

test('expired or revoked Chat tokens are replaced without replaying a mutation', async (t) => {
  const { social, account, connect, state } = fixture(t)
  const now = Date.now()
  await connect()
  t.mock.method(Date, 'now', () => now + 60_000)
  await connect()
  assert.equal(state.exchanges, 2)
  assert.equal(state.active, 1)
  state.answers['friend-requests'] = 401
  await assert.rejects(social.respond(account, 'request', peer.id), { status: 401 })
  assert.equal(state.calls.filter((c) => c.path === 'friend-requests').length, 1)
  assert.equal(state.active, 0)
  await connect()
  assert.equal(state.exchanges, 3)
  assert.equal(state.active, 1)
})

test('no service configuration and disabled policies return safe, explicit errors', async (t) => {
  const { social, account, connect, state, expiresAt } = fixture(t)
  const missing = createSocial({ baseUrl: null, serviceKey: 'afterroom' })
  await assert.rejects(missing.connect(account, 'source-secret', expiresAt), { status: 503 })
  assert.equal(state.calls.length, 0)
  await connect()
  for (const path of ['accounts/lookup', 'friend-requests']) state.answers[path] = 403
  await assert.rejects(social.search(account, 'name', '별이'), { status: 403 })
  await assert.rejects(social.inbox(account), { status: 403 })
  await assert.rejects(social.respond(account, 'request', peer.id), { status: 403 })
  state.answers['friend-requests'] = 429
  await assert.rejects(social.inbox(account), (e) => e.status === 429 && !/secret/.test(e.message))
})
