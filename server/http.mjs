import { createServer } from 'node:http'
import { createHash, randomBytes, randomInt } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { extname } from 'node:path'
import { Economy } from './economy.mjs'
import { createAuth } from './auth.mjs'
import { loginLifetime } from './login-store.mjs'
import { Game } from './game.mjs'
import { requireRule } from './validation.mjs'

const mime = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css',
  '.mjs': 'text/javascript',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
  '.json': 'application/json',
  '.txt': 'text/plain; charset=utf-8',
}
const token = () => randomBytes(24).toString('base64url')
const code = () => Array.from({ length: 6 }, () => 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[randomInt(32)]).join('')
const guest = (secret) => ({
  id: 'guest-' + createHash('sha256').update(secret).digest('base64url'),
  name: '탐사원 ' + randomInt(100, 1000),
  role: 'guest',
})

async function payload(req, limit = 4096) {
  requireRule(req.headers['content-type']?.split(';')[0] === 'application/json', 'JSON 형식이 필요합니다.')
  let data = ''
  req.setEncoding('utf8')
  for await (const chunk of req) {
    data += chunk
    requireRule(data.length <= limit, '요청이 너무 큽니다.', 413)
  }
  let body
  try {
    body = JSON.parse(data)
  } catch {}
  requireRule(typeof body?.type === 'string', '잘못된 요청입니다.')
  return body
}

export function pixelPolicy({ AFTERROOM_PIXEL_EVENT: mode = 'optional', AFTERROOM_PIXEL_ROOMS: rooms = '' }) {
  if (!['optional', 'on', 'off'].includes(mode))
    throw new Error('AFTERROOM_PIXEL_EVENT must be optional, on or off')
  if (typeof rooms !== 'string') throw new Error('AFTERROOM_PIXEL_ROOMS must be a string')
  const ids = rooms.trim() ? rooms.split(',').map(id => id.trim()) : []
  if (ids.some(id => !/^(?:[0-9]|[12][0-9])$/.test(id)))
    throw new Error('AFTERROOM_PIXEL_ROOMS must be a comma-separated list of room IDs from 0 to 29')
  const pixelRooms = new Set(ids.map(Number))
  function select(value = false) {
    requireRule(typeof value === 'boolean', '도트 모드 설정을 확인하세요.')
    return mode === 'optional' ? value : mode === 'on'
  }
  return { mode, pixelRooms, select }
}

export function gameServer(env = process.env) {
  const policy = pixelPolicy(env)
  const economy = new Economy(env.DATA_DIR)
  const auth = createAuth(env, economy.db)
  economy.tick()
  const payouts = setInterval(() => {
    try {
      economy.tick()
    } catch (error) {
      console.error('Afterroom payout retry', error.code)
    }
  }, 1000).unref()
  const sessions = new Map(),
    retired = new Map(),
    lobbies = new Map()
  const secure = env.PUBLIC_ORIGIN?.startsWith('https://')
  const cookieOptions = '; Path=/; HttpOnly; SameSite=Lax' + (secure ? '; Secure' : '')
  function leave(s) {
    const lobby = s.lobby
    if (!lobby) return
    lobby.game?.remove(s.me.id, Date.now())
    lobby.members = lobby.members.filter((m) => m !== s)
    if (!lobby.members.length) lobbies.delete(lobby.code)
    if (lobby.host === s) {
      lobby.host = lobby.members[0]
      lobby.invited.clear()
    }
    s.lobby = null
    s.loadout = []
  }

  function state(s) {
    const now = Date.now(),
      l = s.lobby
    const { id, name, role } = s.me
    const invites = []
    for (const room of lobbies.values()) {
      if (!room.game && room.invited.get(id) > now) invites.push({ code: room.code, name: room.host.me.name })
    }
    const settlement = l?.matchId && l.game?.result === 'win' ? economy.settlement(l.matchId, id, now) : null
    return {
      now,
      settlement,
      wallet: economy.wallet(id),
      loadout: s.loadout,
      me: { id, name, role },
      auth: auth.enabled,
      pixelEvent: policy.mode,
      friendRevision: auth.friendRevision(s.account),
      invites,
      lobby: l
        ? {
            code: l.code,
            host: l.host.me.id,
            pendingInvites: l.host === s && !l.game
              ? [...l.invited].filter(([, expires]) => expires > now).map(([friendId]) => friendId)
              : [],
            settings: l.settings,
            players: l.members.map((m) => ({ id: m.me.id, name: m.me.name, online: now - m.active < 15000 })),
          }
        : null,
      game: l?.game?.view(id, now) ?? null,
    }
  }

  async function action(s, a) {
    const l = s.lobby,
      now = Date.now()
    if (a.type === 'leave') return leave(s)
    if (a.type === 'name') {
      const name = typeof a.name === 'string' && a.name.trim()
      requireRule(!l && !s.account && name && name.length <= 16, '이름을 1~16자로 입력하세요.')
      s.me.name = name
      return
    }
    if (a.type === 'buy') {
      requireRule(!l?.game, '경기 중에는 구매할 수 없습니다.')
      economy.buy(s.me.id, a.kind)
      return
    }
    if (a.type === 'loadout') {
      requireRule(l && !l.game, '대기실에서만 짐을 꾸릴 수 있습니다.')
      s.loadout = economy.validate(s.me.id, a.items)
      return
    }
    if (a.type === 'vote') {
      requireRule(l?.matchId && l.game?.result === 'win', '투표 중인 탐사가 없습니다.')
      economy.vote(l.matchId, s.me.id, a.round, a.candidateId, now)
      return
    }
    if (a.type === 'create' || a.type === 'tutorial') {
      requireRule(!l, '이미 대기실에 있습니다.')
      const tutorial = a.type === 'tutorial'
      const pixel = policy.select(tutorial ? a.pixel : false)
      let key = code()
      while (lobbies.has(key)) key = code()
      s.lobby = {
        code: key,
        host: s,
        members: [s],
        invited: new Map(),
        settings: tutorial ? { seed: code(), count: 4, minutes: 0, tutorial, pixel }
          : { seed: code(), count: 8, minutes: 10, pixel },
      }
      if (tutorial) s.lobby.game = new Game(s.lobby.settings, [s.me], now, { pixelRooms: policy.pixelRooms })
      lobbies.set(key, s.lobby)
      return
    }
    if (['join', 'accept', 'decline'].includes(a.type)) {
      const dest = lobbies.get(String(a.code).trim().toUpperCase())
      requireRule(dest && !dest.game, '대기실을 찾을 수 없거나 이미 시작했습니다.')
      if (a.type === 'decline') {
        dest.invited.delete(s.me.id)
        return
      }
      if (a.type === 'accept') {
        requireRule(s.account && dest.invited.get(s.me.id) > now, '만료된 초대입니다.')
        const host = dest.host,
          account = s.account
        await auth.invite(account, host.me.id)
        requireRule(
          s.account === account && dest.host === host && dest.invited.get(s.me.id) > Date.now(),
          '만료된 초대입니다.',
        )
      }
      requireRule(
        !s.lobby && !dest.game && lobbies.get(dest.code) === dest && dest.members.length < 6,
        '참가할 수 없는 대기실입니다.',
      )
      requireRule(!dest.members.some((m) => m.me.id === s.me.id), '이미 참가한 계정입니다.')
      dest.members.push(s)
      dest.invited.delete(s.me.id)
      s.lobby = dest
      return
    }
    requireRule(l, '대기실에 참가하세요.')
    if (a.type === 'invite') {
      requireRule(l.host === s && !l.game && s.account, '로그인한 방장만 초대할 수 있습니다.', 403)
      const account = s.account
      const friend = await auth.invite(account, a.friendId)
      requireRule(
        s.account === account && l.host === s && !l.game && !l.members.some((m) => m.me.id === friend.id),
        '이미 참가했거나 시작한 방입니다.',
      )
      l.invited.set(friend.id, now + 300000)
      return
    }
    if (['settings', 'start', 'reset'].includes(a.type)) {
      requireRule(l.host === s, '방장만 변경할 수 있습니다.', 403)
      if (a.type === 'reset') {
        requireRule(l.game?.result, '진행 중인 게임입니다.')
        requireRule(!l.game.tutorial, '튜토리얼은 홈에서 시작하세요.')
        if (l.game.result === 'win')
          requireRule(
            economy.settlement(l.matchId, s.me.id, now)?.phase === 'done',
            '보상 분배가 진행 중입니다.',
          )
        l.game = null
        l.matchId = null
        return
      }
      requireRule(!l.game, '이미 시작했습니다.')
      if (a.type === 'settings') {
        const { seed, count, minutes, pixel = l.settings.pixel } = a
        requireRule(
          typeof seed === 'string' &&
            seed.trim() &&
            seed.length <= 32 &&
            Number.isInteger(count) &&
            count >= 5 &&
            count <= 30 &&
            [0, 5, 10, 15, 20, 30, 60].includes(minutes),
          '시드와 방 수(5~30), 시간을 확인하세요.',
        )
        l.settings = { seed: seed.trim(), count, minutes, pixel: policy.select(pixel) }
      } else {
        const roster = l.members.map((m) => ({
          id: m.me.id,
          name: m.me.name,
          loadout: economy.validate(m.me.id, m.loadout),
        }))
        const matchId = token()
        l.game = new Game(l.settings, roster, now, {
          pixelRooms: policy.pixelRooms,
          online: (id, at) => l.members.some(m=>m.me.id===id && at-m.active<15000),
          consume: (id, kind) => economy.consume(id, kind),
          // Each survivor gets a base coin even if no drawers were searched.
          finish: (members, coins, loot, time) =>
            economy.finish(matchId, members, coins + members.length, loot, time),
        })
        l.matchId = matchId
        for (const member of l.members) member.loadout = []
        l.invited.clear()
      }
      return
    }
    requireRule(l.game, '시작 전입니다.')
    requireRule(a.type !== 'saveBoard' && a.type !== 'readBoard', '일지 요청 경로를 확인하세요.')
    l.game.act(s.me.id, a, now)
  }

  const server = createServer(async (req, res) => {
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Referrer-Policy', 'no-referrer')
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; frame-ancestors 'none'; base-uri 'none'; object-src 'none'; style-src 'self' 'unsafe-inline'",
    )
    res.setHeader('Cache-Control', 'no-store')
    const json = (data, status = 200) => {
      res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' })
      res.end(JSON.stringify(data))
    }
    const redirect = (url) => {
      res.writeHead(303, { Location: url })
      res.end()
    }
    try {
      const url = new URL(req.url, 'http://localhost')
      const path = url.pathname
      if (path === '/health') return json({ ok: true })
      async function serveFile() {
        const file = path === '/' ? '/index.html' : path
        const type = mime[extname(file)]
        requireRule(
          req.method === 'GET' &&
            type &&
            /^\/[\w./-]+$/.test(file) &&
            !file.includes('..') &&
            !file.startsWith('//'),
          '찾을 수 없습니다.',
          404,
        )
        const data = await readFile(new URL('../public' + file, import.meta.url))
        res.writeHead(200, { 'Content-Type': type, 'Cache-Control': file === '/index.html' ? 'no-store' : 'no-cache' })
        return res.end(data)
      }
      const signedOut = /(?:^|; *)afterroomSignedOut=1(?:;|$)/.test(req.headers.cookie ?? '')
      const home = (path === '/' || path === '/index.html') && req.method === 'GET' &&
        auth.enabled && req.headers.accept?.includes('text/html') &&
        (!req.headers['sec-fetch-dest'] || req.headers['sec-fetch-dest'] === 'document') &&
        !url.searchParams.has('error') && url.searchParams.get('guest') !== '1' && !signedOut
      if (!home && !path.startsWith('/api/') && !path.startsWith('/auth/')) return await serveFile()
      let key = req.headers.cookie?.match(/(?:^|; *)afterroom=([\w-]{32})(?:;|$)/)?.[1]
      // A late poll from another tab must not replace the freshly rotated login cookie.
      if (retired.has(key)) {
        if (home) return await serveFile()
        return json({ error: '세션이 변경되었습니다.' }, 401)
      }
      let s = sessions.get(key)
      let guestCookie
      let secret = req.headers.cookie?.match(/(?:^|; *)afterroomGuest=([\w-]{32})(?:;|$)/)?.[1]
      function currentGuest() {
        if (!secret) {
          secret = token()
          guestCookie = 'afterroomGuest=' + secret + cookieOptions + '; Max-Age=31536000'
        }
        const profile = guest(secret)
        return s?.guest.id === profile.id ? s.guest : profile
      }
      if (!s) {
        const profile = currentGuest()
        const account = auth.resume(key)
        s = { me: account ?? profile, account, guest: profile, loadout: [], active: Date.now(), rate: 0, window: 0 }
        if (account) sessions.set(key, s)
      }
      function rotate(signedIn = false) {
        if (sessions.delete(key)) retired.set(key, Date.now() + 30000)
        key = token()
        sessions.set(key, s)
        res.setHeader(
          'Set-Cookie',
          'afterroom=' + key + cookieOptions + (signedIn ? '; Max-Age=' + loginLifetime : ''),
        )
      }
      function asGuest() {
        leave(s)
        s.chatAt = 0
        s.account = null
        s.me = s.guest = currentGuest()
        delete s.oidcTransaction
        rotate()
        if (guestCookie) res.appendHeader('Set-Cookie', guestCookie)
      }
      if (!sessions.has(key)) rotate()
      if (guestCookie) res.appendHeader('Set-Cookie', guestCookie)
      const current = () => sessions.get(key) === s
      const validate = () => requireRule(current(), '세션이 변경되었습니다.', 401)
      s.active = Date.now()
      if (s.active - s.window >= 1000) {
        s.rate = 0
        s.window = s.active
      }
      requireRule(++s.rate <= 55, '잠시 후 다시 시도하세요.', 429)
      if (home) {
        if (s.oidcTransaction?.expiresAt <= s.active) delete s.oidcTransaction
        const available = () => current() && !s.account && !s.lobby && !s.oidcTransaction
        if (available() && !(s.autoAfter > Date.now())) {
          s.autoAfter = Date.now() + 60000
          if (await auth.supportsSilentLogin() && available()) return redirect(auth.login(s, true))
        }
        return await serveFile()
      }
      if (path === '/auth/login' && req.method === 'GET') {
        requireRule(!s.lobby && !s.account, '먼저 대기실에서 나가거나 로그아웃하세요.')
        return redirect(auth.login(s))
      }
      if (path === '/auth/callback' && req.method === 'GET') {
        try {
          const silent = s.oidcTransaction?.silent
          if (silent && signedOut) {
            delete s.oidcTransaction
            return redirect('/')
          }
          const account = await auth.callback(s, url)
          if (!account) {
            s.autoAfter = Date.now() + 60000
            return redirect('/')
          }
          if (!current() || s.account || s.oidcTransaction || (silent && s.lobby)) {
            await auth.logout(account)
            return redirect('/')
          }
          leave(s)
          s.me = s.account = account
          rotate(true)
          try {
            auth.remember(account, key)
            res.appendHeader('Set-Cookie', 'afterroomSignedOut=' + cookieOptions + '; Max-Age=0')
          } catch (error) {
            await auth.logout(account)
            asGuest()
            throw error
          }
          return redirect('/')
        } catch (error) {
          return redirect(
            '/?error=' + encodeURIComponent(error.status ? error.message : '로그인에 실패했습니다.'),
          )
        }
      }
      let a
      if (req.method === 'POST' && ['/api/action', '/api/journal', '/api/friends/requests'].includes(path)) {
        const origin = env.PUBLIC_ORIGIN || 'http://' + req.headers.host
        requireRule(req.headers.origin === origin, '출처가 일치하지 않습니다.', 403)
        a = await payload(req, path === '/api/journal' ? 256 * 1024 : 4096)
        validate()
      }
      // Always allow local logout even if the issuer is temporarily unreachable.
      if (path === '/api/action' && a?.type === 'logout') {
        const old = s.account
        asGuest()
        res.appendHeader('Set-Cookie', 'afterroomSignedOut=1' + cookieOptions + '; Max-Age=' + loginLifetime)
        if (old) await auth.logout(old)
        validate()
        return json(state(s))
      }
      if (s.account) {
        try {
          await auth.refresh(s.account)
        } catch (error) {
          if (current() && [400, 401, 403].includes(error.status)) {
            asGuest()
            if (path === '/api/state' && req.method === 'GET') return json(state(s))
          }
          throw error
        }
      }
      validate()
      if (path === '/api/state' && req.method === 'GET') {
        if (s.account && (!s.chatAt || Date.now() - s.chatAt >= 10000)) {
          s.chatAt = Date.now()
          void auth.connect(s.account).catch(() => {}) // Chat outages must not interrupt an active game.
        }
        return json(state(s))
      }
      if (path === '/api/journal' && req.method === 'POST') {
        const game = s.lobby?.game
        const now = Date.now()
        const { started, ...entry } = a
        requireRule(game && game.started === started, '다른 탐사에서 보낸 요청입니다.', 409)
        if (a.type === 'saveBoard' || a.type === 'readBoard') return json(game.act(s.me.id, entry, now))
        game.check(now)
        requireRule(!game.result, '이미 끝난 탐사입니다.', 409)
        return json(game.sharing.act(game, s.me.id, entry, now))
      }
      if (path === '/api/friends' || path.startsWith('/api/friends/')) {
        const account = s.account
        requireRule(account, 'OhAuth 로그인이 필요합니다.', 401)
        const social = await auth.connect(account)
        validate()
        if (path === '/api/friends' && req.method === 'GET')
          return json({ friends: await social.list(account) })
        if (path === '/api/friends/requests' && req.method === 'GET')
          return json(await social.inbox(account))
        if (path === '/api/friends/requests' && req.method === 'POST')
          return json(await social.respond(account, a.type, a.id))
        if (path === '/api/friends/search' && req.method === 'GET')
          return json({ accounts: await social.search(account, url.searchParams.get('by'), url.searchParams.get('q')) })
        return json({ error: '찾을 수 없습니다.' }, 404)
      }
      requireRule(path === '/api/action' && req.method === 'POST', '찾을 수 없습니다.', 404)
      await action(s, a)
      validate()
      json(state(s))
    } catch (e) {
      const status = e.status || (e.code === 'ENOENT' ? 404 : 500)
      if (status === 500) console.error('Afterroom request failed', e.name, e.code)
      json(
        { error: e.status ? e.message : status === 404 ? '찾을 수 없습니다.' : '서버 오류입니다.' },
        status,
      )
    }
  })
  const reaper = setInterval(() => {
    try {
      auth.purge()
    } catch (error) {
      console.error('Afterroom expired login cleanup', error.code)
    }
    for (const [key, expires] of retired) if (expires <= Date.now()) retired.delete(key)
    for (const [key, s] of sessions) {
      const idle = Date.now() - s.active
      if (s.account && idle > 15000) {
        s.chatAt = 0
        void auth.disconnect(s.account)
      }
      if (idle > (s.lobby ? 180000 : 86400000)) {
        leave(s)
        sessions.delete(key)
      }
    }
  }, 15000).unref()
  server.once('close', () => {
    clearInterval(reaper)
    for (const s of sessions.values()) if (s.account) void auth.disconnect(s.account)
    clearInterval(payouts)
    economy.close()
  })
  return server
}
