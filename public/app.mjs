import { createRewards } from './rewards.mjs'
import { Foley } from './audio.mjs'
import { createPlay } from './play.mjs'
import { createFriends } from './friends.mjs'

const $ = (id) => document.getElementById(id)
const input = (id) => /** @type {HTMLInputElement} */ ($(id))
const button = (id) => /** @type {HTMLButtonElement} */ ($(id))
const controls = { seed: input('seed'), count: input('count'), minutes: document.querySelector('select') }
const pixelSetting = input('pixel-setting')
const output = document.querySelector('output')
const paths = {
  sound: 'M11 4 5 9H2v6h3l6 5z M15 8q4 4 0 8 M18 5q7 7 0 14',
  mute: 'M11 4 5 9H2v6h3l6 5z M16 9l6 6m0-6-6 6',
  user: 'M16 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0M4 21a8 7 0 0 1 16 0',
  people: 'M14 8a4 4 0 1 1-8 0 4 4 0 0 1 8 0M2 20a7.5 6 0 0 1 15 0M17 4a4 4 0 0 1 0 8M19 15a5 6 0 0 1 3 5',
  search: 'M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0M15 15l6 6',
  plus: 'M12 4v16 M4 12h16',
  arrow: 'M4 12h16 M13 5l7 7-7 7',
  door: 'M3 21h18 M6 21V4l11-2v19 M17 6h3v15 M13 12v1',
  shop: 'M4 8h16l1 13H3z M8 10V6a4 4 0 0 1 8 0v4',
  pack: 'M4 10q0-5 8-5t8 5v10H4z M9 5V2h6v3 M7 18v-5h10v5 M9 10h6',
  book: 'M3 4q5-2 9 1 4-3 9-1v15q-5-2-9 1-4-3-9-1z M12 5v15',
  close: 'M5 5l14 14 M19 5 5 19',
  copy: 'M9 9h12v12H9z M15 5V3H3v12h2',
  shuffle: 'M3 6h3c5 0 7 12 12 12h3m-3-3 3 3-3 3 M3 18h3q2 0 4-3m4-6q2-3 4-3h3m-3-3 3 3-3 3',
  mail: 'M2 5h20v14H2z M2 5l10 8L22 5',
}
const icon = (name) => '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="' + paths[name] + '"/></svg>'
const escape = (value) => String(value).replace(/[&<>"']/g, (ch) => '&#' + ch.charCodeAt(0) + ';')
const audio = new Foley()
const dialog = document.querySelector('dialog')
let state,
  timer,
  muted = localStorage.getItem('mute') === 'true'
let inFlight = Promise.resolve()
const rewards = createRewards({ $, audio, send, open, close, toast, escape })
const contacts = createFriends({ $, request, send, open, toast, icon, escape })
const play = createPlay({ $, audio, send, request, open, close, toast, escape, sound })
function sound(toggle = false) {
  if (toggle) {
    muted = !muted
    localStorage.setItem('mute', String(muted))
  }
  const resumed = audio.setMuted(muted)
  if (toggle && !muted) void resumed?.then(ready => {
    if (ready) audio.play('toggleOn')
  })
  $('sound').innerHTML = icon(muted ? 'mute' : 'sound')
  $('sound').setAttribute('aria-label', muted ? '소리 켜기' : '소리 끄기')
  return muted ? '소리 켜기' : '소리 끄기'
}
sound()
// On touch screens activation starts on release. Retry on real input after
// a blocked first gesture, an OS interruption, or a return from another app.
for (const event of ['pointerdown', 'pointerup', 'touchend', 'click', 'keydown'])
  window.addEventListener(event, e => void audio.unlock(e), { capture: true, passive: true })
document.addEventListener('visibilitychange', () => audio.setHidden(document.hidden))
window.addEventListener('pagehide', () => audio.setHidden(true))
window.addEventListener('pageshow', () => audio.setHidden(document.hidden))
$('sound').onclick = () => sound(true)
$('create').innerHTML = icon('plus') + '대기실 만들기' + icon('arrow')
$('join').innerHTML = icon('door') + '코드로 참가' + icon('arrow')
$('profile').innerHTML = icon('user')
button('profile').disabled = true
$('tutorial').innerHTML = icon('book') + 'Tutorial'
$('shop').innerHTML = icon('shop') + '상점<span id="balance" class="money"></span>'
$('shop').onclick = rewards.shop
$('loadout').onclick = rewards.loadout
$('close').innerHTML = icon('close')
$('copy').innerHTML = icon('copy') + '코드 복사'
$('friends').innerHTML = icon('plus') + '친구 초대'
$('random').innerHTML = icon('shuffle')
$('close').onclick = close
dialog.oncancel = (e) => {
  e.preventDefault()
  close()
}
dialog.onclick = (e) => {
  if (e.target === dialog && e.target.getBoundingClientRect().top > e.clientY) close()
}

function toast(text) {
  clearTimeout(timer)
  const el = $('toast')
  ;(dialog.open ? dialog : document.body).append(el)
  el.textContent = text
  el.hidden = false
  timer = setTimeout(() => (el.hidden = true), 3200)
}

function open(title, body, locked = false) {
  $('toast').hidden = true
  $('close').hidden = locked
  $('content').innerHTML = '<h2>' + escape(title) + '</h2>' + body
  if (!dialog.open) dialog.showModal()
  document.exitPointerLock?.()
  const first = $('content').querySelector('input,textarea')
  if (first instanceof HTMLElement) first.focus()
}

function close() {
  if ($('close').hidden && dialog.open) return
  dialog.close()
  $('toast').hidden = true
}

async function request(path, body, keepalive = false) {
  const init = body
    ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }
    : {}
  const response = await fetch(path, { ...init, keepalive, signal: AbortSignal.timeout(15000) })
  const value = await response.json()
  if (!response.ok)
    throw Object.assign(new Error(value.error || '요청이 실패했습니다.'), { status: response.status })
  return value
}

// Serialize input with snapshots so late polling replies cannot undo a transition.
function send(type, fields = {}) {
  const work = inFlight.then(async () => {
    const next = await request(type ? '/api/action' : '/api/state', type ? { type, ...fields } : null)
    render(next)
    return next
  })
  inFlight = work.catch((error) => {
    if (type || error.status === 401 || error.status === 403) toast(error.message)
    else {
      $('connection').textContent = '연결 재시도 중'
      $('connection').classList.remove('online')
    }
  })
  return work.catch(() => null)
}

function render(next) {
  const prev = state
  state = next
  const { me, lobby: l, game: g, invites } = state
  const changed = l?.code !== prev?.lobby?.code || !!g !== !!prev?.game
  if (changed) dialog.close()
  $('shell').hidden = !!g
  $('play').hidden = !g
  contacts.update(next)
  rewards.update(next)
  $('balance').textContent = next.wallet.coins + ' 코인'
  if (g) {
    play.update(next)
    if (next.settlement) rewards.result(next)
    return
  }
  if (prev?.game) play.stop()
  $('home').hidden = !!l
  $('lobby').hidden = !l
  const pixelMenu = $('shell').dataset.pixelMenu === 'true' ? next.pixelEvent : 'off'
  $('pixel-tutorial').hidden = pixelMenu !== 'optional'
  $('pixel-choice').hidden = pixelMenu === 'off'
  if (prev?.pixelEvent !== next.pixelEvent)
    $('tutorial').innerHTML = icon('book') + (pixelMenu === 'on' ? '도트 튜토리얼' : 'Tutorial')
  $('profile').innerHTML = icon('user') + '<span>' + escape(me.role === 'guest' && !l ? '로그인' : me.name) + '</span>'
  button('profile').disabled = !!l
  $('connection').textContent = '서버 연결됨'
  $('connection').classList.add('online')
  $('invites').hidden = !invites.length || !!l
  $('invites').innerHTML = icon('mail') + invites.length
  $('invites').setAttribute('aria-label', '게임 초대 ' + invites.length + '개')
  if (invites.length > (prev?.invites.length || 0)) audio.play('invite')
  if (!l) return
  const host = me.id === l.host
  pixelSetting.disabled = !host || pixelMenu !== 'optional'
  if (!host || changed || prev?.lobby?.host !== l.host) pixelSetting.checked = !!l.settings.pixel
  $('code').textContent = l.code
  $('total').textContent = l.players.length + ' / 6'
  $('members').innerHTML = l.players
    .map(
      (p) =>
        '<div class="person">' +
        icon('user') +
        '<strong>' +
        escape(p.name) +
        (me.id === p.id ? ' (나)' : '') +
        '</strong><small>' +
        (!p.online ? '재연결 중' : p.id === l.host ? '방장' : '참가자') +
        '</small></div>',
    )
    .join('')
  $('friends').hidden = !host
  $('loadout').innerHTML = icon('pack') + '가져갈 물건 <b>' + next.loadout.length + ' / 5</b>'
  button('random').disabled = !host
  for (const [field, control] of Object.entries(controls)) {
    control.disabled = !host
    if (!host || changed || prev?.lobby?.host !== l.host) control.value = l.settings[field]
  }
  output.value = controls.count.value + '개'
  button('start').disabled = !host
  $('start').innerHTML = host ? '탐사 시작' + icon('arrow') : '방장이 시작할 때까지 대기 중'
}

$('tutorial').onclick = () => send('tutorial')
$('pixel-tutorial').onclick = () => send('tutorial', { pixel:true })
$('brand').onclick = () => (state?.lobby ? send('leave') : close())
$('create').onclick = () => send('create')
$('leave').onclick = () => send('leave')
$('join').onclick = () => {
  open(
    '코드로 참가',
    '<form id="entry"><label>대기실 코드<input id="joinCode" placeholder="ABC123" maxlength="6" minlength="6" required autocomplete="off"></label><button class="primary">참가하기</button></form>',
  )
  $('entry').onsubmit = (e) => {
    e.preventDefault()
    send('join', { code: input('joinCode').value })
  }
}
$('profile').onclick = () => {
  if (!state) return
  const { me, auth } = state
  if (me.role !== 'guest') {
    open(
      me.name,
      '<p>OhAuth 계정으로 연결되었습니다.</p><button id="logout" class="secondary">로그아웃</button>',
    )
    $('logout').onclick = async () => {
      if (await send('logout')) close()
    }
    return
  }
  open(
    '탐사원 프로필',
    (auth
      ? '<button class="primary" id="login">OhAuth 로그인</button>'
      : '<p>로컬 게스트 모드입니다. OhAuth를 연결하면 친구 목록에서 초대할 수 있습니다.</p>') +
      '<form id="rename"><label>게스트 이름<input id="name" maxlength="16" required value="' +
      escape(me.name) +
      '"></label><button class="secondary">이름 저장</button></form>',
  )
  if (auth) $('login').onclick = () => location.assign('/auth/login')
  $('rename').onsubmit = async (e) => {
    e.preventDefault()
    if (await send('name', { name: input('name').value })) close()
  }
}
$('copy').onclick = async () => {
  try {
    await navigator.clipboard.writeText(state.lobby.code)
    toast('코드를 복사했습니다.')
  } catch {
    open('대기실 코드', '<input readonly value="' + state.lobby.code + '">')
    $('content').querySelector('input').select()
  }
}
$('friends').onclick = () => {
  if (state.me.role === 'guest') {
    open(
      '친구 초대',
      '<p>친구에게 이 코드를 공유하세요. 홈에서 OhAuth로 로그인하면 친구 목록을 사용할 수 있습니다.</p><h2>' +
        state.lobby.code +
        '</h2><button id="share" class="primary">코드 복사</button>',
    )
    $('share').onclick = $('copy').onclick
    return
  }
  contacts.show()
}
$('invites').onclick = () => {
  open(
    '받은 게임 초대',
    state.invites
      .map(
        (v) =>
          '<div class="person"><strong>' +
          escape(v.name) +
          '</strong><button data-decline="' +
          v.code +
          '">거절</button><button class="line" data-accept="' +
          v.code +
          '">참가</button></div>',
      )
      .join(''),
  )
  for (const btn of $('content').querySelectorAll('button'))
    btn.onclick = async () => {
      if (
        await send(btn.dataset.accept ? 'accept' : 'decline', {
          code: btn.dataset.accept || btn.dataset.decline,
        })
      )
        close()
    }
}
let pendingSettings
function settings() {
  const { seed, count, minutes } = controls
  const draft = { seed:seed.value, count:+count.value, minutes:+minutes.value, pixel:pixelSetting.checked }
  // A quick on → off must compare against the write already in the queue.
  const last = pendingSettings?.code === state.lobby.code ? pendingSettings : null
  const saved = last?.draft ?? state.lobby.settings
  if (Object.keys(draft).every(field => draft[field] === saved[field])) return last?.work ?? state
  const work = send('settings', draft)
  pendingSettings = { code:state.lobby.code, draft, work }
  work.finally(() => { if (pendingSettings?.work === work) pendingSettings = null })
  return work
}
$('settings').onchange = settings
$('settings').onsubmit = (e) => {
  e.preventDefault()
  settings()
}
controls.count.oninput = () => (output.value = controls.count.value + '개')
$('random').onclick = () => {
  controls.seed.value = crypto.getRandomValues(new Uint32Array(1))[0].toString(36).toUpperCase()
  settings()
}
$('start').onclick = async () => {
  if (await settings()) send('start')
}
const error = new URLSearchParams(location.search).get('error')
if (error) {
  toast(error)
  history.replaceState(null, '', '/')
}
async function sync() {
  await send()
  setTimeout(
    sync,
    state?.game && (!state.game.result || (state.settlement && state.settlement.phase !== 'done'))
      ? 160
      : state?.lobby
        ? 1000
        : 2800,
  )
}
sync()
