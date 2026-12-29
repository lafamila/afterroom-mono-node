import { clamp, distance, kinds, number, reachable, speed, walk } from './rules.mjs'
import { createScene } from './scene.mjs'

function clock(ms) {
  const t = Math.floor(Math.max(ms, 0) / 1000)
  return String(Math.floor(t / 60)).padStart(2, '0') + ':' + String(t % 60).padStart(2, '0')
}

export function createPlay({ $, audio, send, open, close, toast, escape, sound, help }) {
  const canvas = $('view'),
    dialog = $('dialog'),
    chat = $('chat')
  const touch = matchMedia('(pointer:coarse),(max-width:760px)')
  const keys = new Set()
  const camera = { x: 0, z: 0, y: 1.59, yaw: 0, pitch: 0, held: null }
  let game,
    lobby,
    scene,
    loading,
    frame,
    last = 0,
    foot = 0,
    nextMove = 0,
    offset = 0
  let dx = 0,
    dz = 0,
    ran = false,
    turn = false,
    pending = null,
    transit = false,
    host = false
  let target,
    drag,
    stick,
    stickX = 0,
    stickY = 0,
    eventId = 0
  const active = () => game && !game.result && !dialog.open && chat.hidden && !transit
  function clear() {
    keys.clear()
    stickX = stickY = 0
    stick = drag = null
    $('stick').firstElementChild.style.transform = ''
  }
  window.addEventListener('blur', clear)
  function stop() {
    cancelAnimationFrame(frame)
    document.exitPointerLock?.()
    audio.ambience(null)
    chat.hidden = true
    game = null
    clear()
  }

  function update(state) {
    const g = state.game
    host = state.me.id === state.lobby.host
    lobby = state.lobby
    offset = state.now - Date.now()
    const fresh = game?.started !== g.started
    if (fresh || game.room.id !== g.room.id || game.room.past !== g.room.past) {
      Object.assign(camera, g.me, { pitch: 0 })
      dx = dz = 0
      target = null
      $('hint').textContent = ''
      clear()
      if (fresh) {
        cancelAnimationFrame(frame)
        dialog.close()
        chat.hidden = true
        eventId = 0
        if (!scene && !loading) {
          loading = createScene(canvas)
            .then((result) => (scene = result))
            .catch((error) => {
              open(
                '그래픽 초기화 실패',
                '<p>' + escape(error.message) + '</p><button id="quit" class="secondary">나가기</button>',
                true,
              )
              $('quit').onclick = () => send('leave')
            })
            .finally(() => (loading = null))
        }
        last = performance.now()
        frame = requestAnimationFrame(draw)
        toast(
          touch.matches
            ? '단서 버튼으로 내 경로를 확인하세요.'
            : 'Tab으로 내 단서를 확인하세요. 화면을 누르면 시점이 고정됩니다.',
        )
      }
    }
    const finish = g.result && (fresh || !game?.result || (host && !$('again')))
    const memo = $('memo')
    if (memo && dialog.open) {
      const original = [...g.objects, g.me.held].find((o) => o?.id === memo.dataset.id)
      if (!original) {
        close()
        toast('물건의 위치가 바뀌었습니다.')
      } else if (original.text !== memo.dataset.text) {
        const field = memo.querySelector('textarea')
        if (field.value === memo.dataset.text) field.value = original.text
        else toast('새 메시지가 도착했습니다. 저장하면 덮어씁니다.')
        memo.dataset.text = original.text
      }
    }
    camera.held = g.me.held
    game = g
    $('room').textContent = g.room.goal ? 'EXIT' : 'ROOM ' + number(g.room.id)
    $('era').textContent = g.room.past ? '과거' : '현재'
    $('held').textContent = camera.held
      ? touch.matches
        ? describe(camera.held)
        : '[R] ' + describe(camera.held) + '  ·  [Q] 놓기'
      : ''
    $('chats').innerHTML = g.chat
      .map(
        (m) => '<div data-until="' + m.until + '"><b>' + escape(m.name) + '</b>' + escape(m.text) + '</div>',
      )
      .join('')
    for (const e of g.events)
      if (e.id > eventId) {
        eventId = e.id
        const pan = ((e.x - camera.x) * Math.cos(camera.yaw) + (e.z - camera.z) * Math.sin(camera.yaw)) / 5
        audio.play(e.event, e.kind, clamp(pan, -1, 1), Math.min(1, 2 / (1 + distance(e, camera))))
      }
    if (finish) {
      clear()
      chat.hidden = true
      audio.ambience(null)
      audio.play(g.result)
      open(
        g.result === 'win' ? '전원 탈출 성공' : '제한 시간 종료',
        '<p>탐사 시간 ' +
          clock(g.ended - g.started) +
          ' · 도착 ' +
          g.reached +
          ' / ' +
          lobby.players.length +
          '명</p>' +
          '<p>시드 ' +
          escape(lobby.settings.seed) +
          '</p>' +
          (host
            ? '<button class="primary" id="again">대기실로 돌아가기</button>'
            : '<p>방장의 재시작을 기다리고 있습니다.</p>') +
          '<button class="secondary" id="quit">홈으로</button>',
        true,
      )
      if (host) $('again').onclick = () => send('reset')
      $('quit').onclick = () => send('leave')
    }
  }

  function describe(o) {
    return kinds[o.kind].name + (kinds[o.kind].switchable ? (o.on ? ' · 켜짐' : ' · 꺼짐') : '')
  }

  function focus() {
    let best = Infinity,
      found
    for (const item of [...game.objects, ...game.room.doors]) {
      if (!reachable(game.room, camera, item)) continue
      const dist = distance(item, camera)
      const angle = Math.atan2(item.x - camera.x, camera.z - item.z) - camera.yaw
      const width = item.kind ? kinds[item.kind].radius : 0.7
      if (Math.cos(angle) < 0.28 || Math.abs(Math.sin(angle) * dist) > width + 0.36) continue
      const score = Math.abs(Math.sin(angle)) * 3 + dist
      if (score < best) {
        best = score
        found = item
      }
    }
    target = found
    let label = ''
    if (found) {
      const kind = kinds[found.kind]
      if (!kind) label = '[E] ' + found.label + ' · ' + (game.room.goal ? '시작 방으로 돌아가기' : '문 열기')
      else
        label =
          (kind.height < 0.6 && camera.pitch > -0.4 ? '↓ 바닥 · ' : '') +
          describe(found) +
          (kind.writable ? '　[E] 읽기' : kind.switchable ? '　[E] 전원' : '') +
          (kind.portable && !camera.held ? '　[F] 들기' : '')
    } else if (game.room.goal) label = '동료를 기다리세요 · ' + game.reached + '/' + lobby.players.length
    if (touch.matches) label = label.replaceAll('[E] ', '사용 · ').replaceAll('[F] ', '')
    if ($('hint').textContent !== label) $('hint').textContent = label
  }

  async function flush() {
    if (pending || (!dx && !dz && !turn)) return
    pending = send('move', { dx, dz, yaw: camera.yaw, run: ran })
    dx = dz = 0
    turn = ran = false
    const next = await pending
    pending = null
    if (next?.game && game === next.game) {
      camera.x = game.me.x + dx
      camera.z = game.me.z + dz
    }
  }

  function draw(time) {
    if (!game || game.result) return
    frame = requestAnimationFrame(draw)
    const dt = Math.min(0.08, (time - last) / 1000)
    last = time
    if (active() && scene) {
      const horizontal = +keys.has('ArrowRight') - +keys.has('ArrowLeft')
      const vertical = +keys.has('ArrowUp') - +keys.has('ArrowDown')
      if (horizontal || vertical) look(horizontal * dt * 2.25, vertical * dt * 1.6)
      const forward = +keys.has('KeyW') - +keys.has('KeyS') - stickY
      const side = +keys.has('KeyD') - +keys.has('KeyA') + stickX
      const run = keys.has('ShiftLeft') || keys.has('ShiftRight') || Math.hypot(stickX, stickY) > 0.88
      const step = (dt * speed(run)) / Math.max(1, Math.hypot(forward, side))
      const c = Math.cos(camera.yaw),
        s = Math.sin(camera.yaw)
      const x = camera.x,
        z = camera.z
      if (Math.hypot(dx, dz) < 1.4)
        walk(
          game.room,
          game.objects,
          camera,
          (forward * s + side * c) * step,
          (side * s - forward * c) * step,
        )
      const length = Math.hypot(camera.x - x, camera.z - z)
      if (length && run) ran = true
      dx += camera.x - x
      dz += camera.z - z
      const before = foot
      foot += length
      if (Math.floor(foot / 0.87) !== Math.floor(before / 0.87)) audio.step(run)
      camera.y = 1.59 + Math.sin(foot * 7.2) * 0.025
      if (time >= nextMove) {
        flush()
        nextMove = time + 65
      }
      focus()
    }
    const now = Date.now() + offset
    const progress =
      clock(game.deadline ? game.deadline - now : now - game.started) +
      '　탈출 ' +
      game.reached +
      '/' +
      lobby.players.length
    if ($('progress').textContent !== progress) $('progress').textContent = progress
    for (const el of $('chats').children) if (+el.dataset.until <= now) el.hidden = true
    if (scene) {
      scene.draw(game.room, camera, game.objects, game.players, time / 1000)
      audio.ambience(game.room, game.objects, camera)
    }
  }

  function clues() {
    clear()
    open(
      '내 경로 단서',
      '<p>동료와 단서를 맞춰 보세요. 전원이 켜진 라디오는 문의 연결을 바꿉니다.</p>' +
        game.clues
          .map(
            (c) =>
              '<div class="person"><b>ROOM ' +
              number(c.room) +
              '</b><small>' +
              c.label +
              '번 문</small></div>',
          )
          .join('') +
        '<p><strong>최근 이동</strong><br>' +
        (game.trail
          .slice(-8)
          .map((t) => number(t.from) + ' · ' + t.label + ' → ' + number(t.to) + (t.past ? ' 과거' : ' 현재'))
          .join('<br>') || '아직 이동한 기록이 없습니다.') +
        '</p>',
    )
  }
  function pause() {
    if (!game || game.result) return
    clear()
    open(
      '탐사 메뉴',
      '<p>탐사는 계속 진행됩니다.</p><button class="primary" id="resume">계속하기</button><button class="secondary" id="instructions">플레이 방법</button><button class="secondary" id="mute">' +
        sound() +
        '</button><button class="secondary" id="quit">탐사 나가기</button>',
    )
    $('resume').onclick = close
    $('instructions').onclick = help
    $('mute').onclick = () => ($('mute').textContent = sound(true))
    $('quit').onclick = () => send('leave')
  }
  $('pause').onclick = pause
  function beginChat() {
    clear()
    document.exitPointerLock?.()
    chat.hidden = false
    $('message').focus()
  }
  chat.onsubmit = async (e) => {
    e.preventDefault()
    const text = $('message').value.trim()
    $('message').value = ''
    chat.hidden = true
    if (text && (await send('chat', { text }))) audio.play('chat')
  }

  async function interact(code) {
    if (!active()) return
    if (code === 'Enter') return beginChat()
    if (code === 'Tab') return clues()
    if (code === 'Escape') return pause()
    const item = code === 'KeyR' || code === 'KeyQ' ? camera.held : target
    if (!item) return toast('대상에 가까이 다가가세요.')
    const kind = kinds[item.kind]
    if (code === 'KeyR' && item.kind === 'chair') return toast('Q 또는 놓기 버튼으로 의자를 내려놓으세요.')
    if (kind?.writable && code !== 'KeyF' && code !== 'KeyQ') {
      clear()
      open(
        kind.name,
        '<form id="memo"><label>남겨진 메시지<textarea maxlength="240" placeholder="다른 탐사원에게 메시지를 남기세요.">' +
          escape(item.text) +
          '</textarea></label><button class="primary">저장하기</button></form>',
      )
      $('memo').dataset.id = item.id
      $('memo').dataset.text = item.text
      $('memo').onsubmit = async (e) => {
        e.preventDefault()
        if (await send('write', { id: item.id, text: $('memo').querySelector('textarea').value })) {
          audio.play('write', item.kind)
          close()
        }
      }
      return
    }
    const type =
      code === 'KeyQ'
        ? 'drop'
        : code === 'KeyF'
          ? 'pickup'
          : !kind
            ? 'door'
            : kind.switchable
              ? 'toggle'
              : 'pickup'
    transit = true
    if (pending) await pending
    await flush()
    const next = await send(type, { id: item.id })
    transit = false
    if (next) {
      audio.play(type === 'toggle' ? (item.on ? 'toggleOff' : 'toggleOn') : type, item.kind)
      if (type === 'toggle' && item.kind === 'radio' && !item.on)
        toast('들고 문을 열면 다음 문으로 연결됩니다.')
      if (type === 'toggle' && item.kind === 'clock' && !item.on) toast('들고 문을 열면 시간대가 반전됩니다.')
    }
  }
  document.addEventListener('keydown', (e) => {
    if (!game || e.isComposing) return
    if (dialog.open) {
      if (e.code === 'Tab' && !e.repeat && !dialog.querySelector('input,textarea')) {
        e.preventDefault()
        close()
      }
      return
    }
    if (!chat.hidden) {
      if (e.code === 'Escape') {
        chat.hidden = true
        $('message').blur()
      }
      return
    }
    if (['Enter', 'Escape', 'Tab', 'KeyE', 'KeyF', 'KeyR', 'KeyQ'].includes(e.code)) {
      e.preventDefault()
      if (!e.repeat) interact(e.code)
    } else keys.add(e.code)
  })
  document.addEventListener('keyup', (e) => keys.delete(e.code))
  function look(yaw, pitch) {
    camera.yaw += yaw
    camera.pitch = clamp(camera.pitch + pitch, -1.4, 1.4)
    turn = true
  }
  canvas.onpointerdown = (e) => {
    if (!active()) return
    if (e.pointerType === 'mouse' && canvas.requestPointerLock) canvas.requestPointerLock()?.catch(() => {})
    drag = e.pointerId
    canvas.setPointerCapture(e.pointerId)
  }
  canvas.onpointerup = canvas.onpointercancel = () => (drag = null)
  document.addEventListener('mousemove', (e) => {
    if (active() && document.pointerLockElement === canvas) look(e.movementX * 0.0025, -e.movementY * 0.0025)
  })
  canvas.onpointermove = (e) => {
    if (active() && e.pointerId === drag && !document.pointerLockElement)
      look(e.movementX * 0.006, -e.movementY * 0.006)
  }
  const pad = $('stick')
  pad.onpointerdown = (e) => {
    stick = e.pointerId
    pad.setPointerCapture(stick)
    pad.onpointermove(e)
  }
  pad.onpointermove = (e) => {
    if (stick !== e.pointerId) return
    const rect = pad.getBoundingClientRect()
    const x = e.clientX - rect.left - rect.width / 2,
      y = e.clientY - rect.top - rect.height / 2
    const r = Math.max(40, Math.hypot(x, y))
    stickX = x / r
    stickY = y / r
    pad.firstElementChild.style.transform = 'translate(' + stickX * 36 + 'px,' + stickY * 36 + 'px)'
  }
  pad.onpointerup = pad.onpointercancel = clear
  for (const [key, name] of Object.entries({
    Tab: '단서',
    Enter: '채팅',
    KeyF: '들기',
    KeyQ: '놓기',
    KeyE: '사용',
    KeyR: '소지품',
  })) {
    const btn = document.createElement('button')
    btn.textContent = name
    btn.onclick = () => interact(key)
    $('touchActions').append(btn)
  }
  return { update, stop }
}
