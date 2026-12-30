// The Auth account object is the session key. Two logins with the same sub must
// not share tokens, stream lifetimes or logout state.
const errors = {
  400: '친구 요청 정보를 확인해 주세요.',
  401: '친구 세션이 만료되었습니다. 다시 시도해 주세요.',
  403: '친구 기능을 사용할 권한이 없습니다.',
  404: '대상 계정이나 대기 중인 요청을 찾을 수 없습니다.',
  409: '이미 친구이거나 대기 중인 요청이 있습니다.',
  429: '요청이 많습니다. 잠시 후 다시 시도해 주세요.',
  502: '친구 서비스 응답이 올바르지 않습니다.',
  503: '친구 서비스에 연결할 수 없습니다.',
}

function failure(status, message = errors[status]) {
  return Object.assign(new Error(message), { status })
}

const validId = (id) => typeof id === 'string' && /^[A-Za-z0-9_-]{1,100}$/.test(id)
const eligible = (account) => ['visitor', 'player', 'superadmin'].includes(account?.role)

function profile(value) {
  if (!validId(value?.id) || typeof value.name !== 'string' || !value.name.trim() ||
    (value.loginId != null && typeof value.loginId !== 'string')) throw failure(502)
  return { id: value.id, name: value.name, loginId: value.loginId ?? null }
}

function accounts(rows, self) {
  if (!Array.isArray(rows)) throw failure(502)
  return rows.map(profile).filter((row) => row.id !== self)
}

function presence(view, serviceKey) {
  if (!view || !Array.isArray(view.services)) return 'unknown'
  if (view.status === 'offline') return 'offline'
  if (view.status !== 'online' && view.status !== 'away') return 'unknown'
  return view.services.includes(serviceKey) ? view.status : 'offline'
}

export function createSocial({ baseUrl, serviceKey, timeoutMs = 5000 }) {
  const sessions = new WeakMap()

  async function request(path, token, method = 'GET', body = undefined) {
    const response = await fetch(new URL('/api/' + path, baseUrl), {
      method, redirect: 'error', signal: AbortSignal.timeout(timeoutMs),
      headers: { Authorization: 'Bearer ' + token, ...(body && { 'Content-Type': 'application/json' }) },
      body: JSON.stringify(body),
    }).catch(() => { throw failure(503) })
    if (!response.ok || method === 'DELETE') {
      await response.body?.cancel().catch(() => {})
      if (!response.ok) throw failure(errors[response.status] ? response.status : 503)
      return
    }
    return response.json().catch(() => { throw failure(502) })
  }

  // Chat connects presence when it opens the event stream and sends its own
  // heartbeat. Never relay stream contents or buffer an unbounded event log.
  async function stream(session) {
    const controller = new AbortController()
    session.stream = controller
    let timer = setTimeout(() => controller.abort(), timeoutMs)
    try {
      const response = await fetch(new URL('/api/events', baseUrl), {
        headers: { Authorization: 'Bearer ' + session.token, Accept: 'text/event-stream' },
        redirect: 'error', signal: controller.signal,
      })
      clearTimeout(timer)
      if (!response.ok || !response.headers.get('content-type')?.startsWith('text/event-stream')) {
        await response.body?.cancel()
        return
      }
      // Chat normally sends a heartbeat every 25s. A stalled proxy may leave
      // a connection half-open even after the upstream session disappeared.
      timer = setTimeout(() => controller.abort(), 90_000).unref()
      const reader = response.body.getReader()
      const decoder = new TextDecoder()
      let partial = ''
      while (true) {
        const { done, value } = await reader.read()
        if (done) break
        timer.refresh()
        // Only invalidate the inbox. Never forward a private message or trust
        // an event payload as proof of a friendship.
        const lines = partial + decoder.decode(value, { stream: true })
        if (/^event: *(?:friend-request\.\w+|friend\.removed|relationship\.blocked)\r?\n/m.test(lines))
          session.revision++
        const tail = lines.slice(lines.lastIndexOf('\n') + 1)
        partial = tail.length < 80 ? tail : '-'
      }
    } catch {
      // Presence is optional. Only a later live connect can retry a failed stream.
    } finally {
      clearTimeout(timer)
      session.stream = null
      session.retryAt = Date.now() + 10_000
    }
  }

  async function disconnect(account) {
    const session = sessions.get(account)
    if (!session) return
    sessions.delete(account)
    clearTimeout(session.timer)
    session.stream?.abort()
    const token = session.token
    session.token = null
    if (token) await request('session/current', token, 'DELETE').catch(() => {})
  }

  function check(account, session) {
    if (!eligible(account)) throw failure(403)
    if (!session || sessions.get(account) !== session || account.id !== session.id ||
      !session.token || session.expiresAt <= Date.now()) throw failure(401)
  }

  async function exchange(account, session) {
    const value = await request('session/exchange', session.source, 'POST')
    const token = value?.token
    const expiresAt = typeof value?.expiresAt === 'string' ? Date.parse(value.expiresAt) : NaN
    if (typeof token !== 'string' || !token || /\s/.test(token)) throw failure(502, '친구 세션 응답이 올바르지 않습니다.')
    try {
      if (sessions.get(account) !== session || account.id !== session.id) throw failure(401)
      if (!eligible(account)) throw failure(403)
      if (value.account?.id !== session.id || value.serviceKey !== serviceKey || !validId(value.sessionId) ||
        !Number.isFinite(expiresAt) || expiresAt <= Date.now() || expiresAt > session.expiresAt) {
        throw failure(502, '친구 세션 응답이 올바르지 않습니다.')
      }
      session.token = token
      session.expiresAt = expiresAt
      session.timer = setTimeout(() => {
        if (sessions.get(account) === session) void disconnect(account)
      }, expiresAt - Date.now()).unref()
    } catch (error) {
      // A logout or refresh may have completed while Chat was issuing the token.
      await request('session/current', token, 'DELETE').catch(() => {})
      throw error
    }
  }

  async function connect(account, accessToken, expiresAtMs) {
    if (!baseUrl) throw failure(503)
    if (!eligible(account) || !validId(account.id) || typeof accessToken !== 'string' || !accessToken ||
      !Number.isFinite(expiresAtMs) || expiresAtMs <= Date.now()) {
      await disconnect(account)
      throw failure(eligible(account) ? 401 : 403)
    }
    let session = sessions.get(account)
    if (session && (session.id !== account.id || session.source !== accessToken ||
      session.expiresAt <= Date.now() || session.expiresAt > expiresAtMs)) {
      void disconnect(account)
      session = null
    }
    if (!session) {
      session = { id: account.id, source: accessToken, expiresAt: expiresAtMs, retryAt: 0, revision: 0 }
      sessions.set(account, session)
      session.ready = exchange(account, session).catch((error) => {
        if (sessions.get(account) === session) sessions.delete(account)
        throw error
      })
    }
    await session.ready
    check(account, session)
    if (!session.stream && Date.now() >= session.retryAt) void stream(session)
  }

  async function call(account, path, body = undefined) {
    const session = sessions.get(account)
    check(account, session)
    try {
      const result = await request(path, session.token, body ? 'POST' : 'GET', body)
      check(account, session)
      return result
    } catch (error) {
      if (error.status === 401 && sessions.get(account) === session) void disconnect(account)
      throw error
    }
  }

  async function list(account) {
    const session = sessions.get(account)
    const [friends, views] = await Promise.all([
      call(account, 'friends'),
      call(account, 'presence').catch(() => null),
    ])
    check(account, session)
    const byId = new Map()
    if (Array.isArray(views?.presence)) {
      for (const view of views.presence) if (view) byId.set(view.accountId, presence(view, serviceKey))
    }
    return accounts(friends?.friends, account.id).map((friend) => ({
      ...friend, status: byId.get(friend.id) ?? 'unknown',
    }))
  }

  async function search(account, by, query) {
    const text = typeof query === 'string' && query.trim()
    if (!['loginId', 'name'].includes(by) || !text || text.length > 100) {
      throw failure(400, '정확한 이름이나 아이디를 1~100자로 입력하세요.')
    }
    const params = new URLSearchParams({ [by]: text })
    const result = await call(account, 'accounts/lookup?' + params)
    return accounts(result?.accounts, account.id).filter((person) => person[by]?.toLowerCase() === text.toLowerCase())
  }

  async function inbox(account) {
    const result = await call(account, 'friend-requests')
    function entries(rows, self, other) {
      if (!Array.isArray(rows)) throw failure(502)
      return rows.filter((row) => row?.status === 'pending' && row[self]?.id === account.id &&
        row[other]?.id !== account.id).map((row) => {
        if (!validId(row.id) || typeof row.createdAt !== 'string' || !Number.isFinite(Date.parse(row.createdAt))) throw failure(502)
        return { id: row.id, account: profile(row[other]), createdAt: row.createdAt }
      })
    }
    return {
      incoming: entries(result?.incoming, 'recipient', 'requester'),
      outgoing: entries(result?.outgoing, 'requester', 'recipient'),
    }
  }

  async function respond(account, action, id) {
    const states = { request: 'pending', accept: 'accepted', reject: 'rejected', cancel: 'cancelled' }
    if (typeof action !== 'string' || !Object.hasOwn(states, action) || !validId(id) ||
      (action === 'request' && id === account?.id)) throw failure(400)
    const create = action === 'request'
    const row = create ? await call(account, 'friend-requests', { accountId: id })
      : await call(account, 'friend-requests/' + id + '/' + action, {})
    const outgoing = create || action === 'cancel'
    const self = outgoing ? row?.requester : row?.recipient
    const other = outgoing ? row?.recipient : row?.requester
    if (!validId(row?.id) || row.status !== states[action] || self?.id !== account.id ||
      !validId(other?.id) || other.id === account.id || (create ? other.id : row.id) !== id) throw failure(502)
    return { id: row.id, status: row.status }
  }

  return { connect, disconnect, list, search, respond, inbox, revision: account => sessions.get(account)?.revision ?? 0 }
}
