import { createServer } from 'node:http'
import { randomBytes, randomInt } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { extname } from 'node:path'
import { createAuth } from './auth.mjs'
import { Game, requireRule } from './game.mjs'

const mime = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css',
  '.mjs': 'text/javascript',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
  '.json': 'application/json',
}
const token = () => randomBytes(24).toString('base64url')
const code = () => Array.from({ length: 6 }, () => 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[randomInt(32)]).join('')
const guest = () => ({ id: token(), name: '탐사원 ' + randomInt(100, 1000), role: 'guest' })

async function payload(req) {
  requireRule(req.headers['content-type']?.split(';')[0] === 'application/json', 'JSON 형식이 필요합니다.')
  let data = ''
  req.setEncoding('utf8')
  for await (const chunk of req) {
    data += chunk
    requireRule(data.length <= 4096, '요청이 너무 큽니다.', 413)
  }
  let body
  try {
    body = JSON.parse(data)
  } catch {}
  requireRule(typeof body?.type === 'string', '잘못된 요청입니다.')
  return body
}

export function gameServer(env = process.env) {
  const auth = createAuth(env)
  const sessions = new Map(),
    lobbies = new Map()
  const secure = env.PUBLIC_ORIGIN?.startsWith('https://')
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
  }

  function state(s) {
    const now = Date.now(),
      l = s.lobby
    const { id, name, role } = s.me
    const invites = []
    for (const room of lobbies.values()) {
      if (!room.game && room.invited.get(id) > now) invites.push({ code: room.code, name: room.host.me.name })
    }
    return {
      now,
      me: { id, name, role },
      auth: auth.enabled,
      invites,
      lobby: l
        ? {
            code: l.code,
            host: l.host.me.id,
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
    if (a.type === 'logout') {
      leave(s)
      const old = s.account
      s.account = null
      s.me = guest()
      delete s.oidcTransaction
      if (old) await auth.logout(old)
      return
    }
    if (a.type === 'name') {
      const name = typeof a.name === 'string' && a.name.trim()
      requireRule(!l && !s.account && name && name.length <= 16, '이름을 1~16자로 입력하세요.')
      s.me.name = name
      return
    }
    if (a.type === 'create') {
      requireRule(!l, '이미 대기실에 있습니다.')
      let key = code()
      while (lobbies.has(key)) key = code()
      s.lobby = {
        code: key,
        host: s,
        members: [s],
        invited: new Map(),
        settings: { seed: code(), count: 8, minutes: 10 },
      }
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
        l.game = null
        return
      }
      requireRule(!l.game, '이미 시작했습니다.')
      if (a.type === 'settings') {
        const { seed, count, minutes } = a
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
        l.settings = { seed: seed.trim(), count, minutes }
      } else {
        l.game = new Game(
          l.settings,
          l.members.map((m) => m.me),
          now,
        )
        l.invited.clear()
      }
      return
    }
    requireRule(l.game, '시작 전입니다.')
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
      if (!path.startsWith('/api/') && !path.startsWith('/auth/')) {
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
        res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-cache' })
        return res.end(data)
      }
      let key = req.headers.cookie?.match(/(?:^|; *)afterroom=([\w-]+)/)?.[1]
      const s = sessions.get(key) ?? { me: guest(), active: Date.now(), rate: 0, window: 0 }
      function rotate() {
        sessions.delete(key)
        key = token()
        sessions.set(key, s)
        res.setHeader(
          'Set-Cookie',
          'afterroom=' + key + '; Path=/; HttpOnly; SameSite=Lax' + (secure ? '; Secure' : ''),
        )
      }
      if (!sessions.has(key)) rotate()
      const current = () => sessions.get(key) === s
      const validate = () => requireRule(current(), '세션이 변경되었습니다.', 401)
      s.active = Date.now()
      if (s.active - s.window >= 1000) {
        s.rate = 0
        s.window = s.active
      }
      requireRule(++s.rate <= 55, '잠시 후 다시 시도하세요.', 429)
      if (path === '/auth/login' && req.method === 'GET') {
        requireRule(!s.lobby && !s.account, '먼저 대기실에서 나가거나 로그아웃하세요.')
        return redirect(auth.login(s))
      }
      if (path === '/auth/callback' && req.method === 'GET') {
        try {
          const account = await auth.callback(s, url)
          if (!current() || s.account || s.oidcTransaction) {
            await auth.logout(account)
            return redirect('/')
          }
          leave(s)
          s.me = s.account = account
          rotate()
          return redirect('/')
        } catch (error) {
          return redirect(
            '/?error=' + encodeURIComponent(error.status ? error.message : '로그인에 실패했습니다.'),
          )
        }
      }
      if (s.account) {
        try {
          await auth.refresh(s.account)
        } catch (error) {
          if (current() && [400, 401, 403].includes(error.status)) {
            leave(s)
            s.account = null
            s.me = guest()
            rotate()
          }
          throw error
        }
      }
      validate()
      if (path === '/api/state' && req.method === 'GET') return json(state(s))
      if (path === '/api/friends' && req.method === 'GET') {
        const friends = await auth.friends(s.account)
        validate()
        return json({ friends })
      }
      requireRule(path === '/api/action' && req.method === 'POST', '찾을 수 없습니다.', 404)
      const origin = env.PUBLIC_ORIGIN || 'http://' + req.headers.host
      requireRule(req.headers.origin === origin, '출처가 일치하지 않습니다.', 403)
      const a = await payload(req)
      validate()
      if (a.type === 'logout') rotate()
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
    for (const [key, s] of sessions)
      if (Date.now() - s.active > (s.lobby ? 180000 : 86400000)) {
        leave(s)
        sessions.delete(key)
        if (s.account) void auth.logout(s.account).catch(() => {})
      }
  }, 15000).unref()
  server.once('close', () => clearInterval(reaper))
  return server
}
