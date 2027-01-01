import { canRecordBoard, clamp, distance, kinds, reachable, smallItems, travelDistance, walk } from './rules.mjs'
import { createSprayer } from './spray.mjs'
import { createRenderer } from './graphics/renderer.mjs'
import { createJournal } from './journal.mjs'
import { createSharing } from './journal-sharing.mjs'
import { firstVisit, showTutorialHelp } from './tutorial-help.mjs'
import { emoteDuration, emotes } from './emotes.mjs'
import { deadlineEffects } from './graphics/deadline.mjs'
import { faceTarget, pixelMotion } from './pixel/field.mjs'
import { createPixelScene } from './pixel/scene.mjs'
import { createPixelPaint } from './pixel/paint.mjs'
import { createTalk, itemShortcuts } from './pixel/talk.mjs'

const isExplorer = item => !item.kind && 'name' in item

function clock(ms) {
  const t = Math.floor(Math.max(ms, 0) / 1000)
  return String(Math.floor(t / 60)).padStart(2, '0') + ':' + String(t % 60).padStart(2, '0')
}

export function createPlay({ $, audio, send, request, open, close, toast, escape, sound }) {
  let canvas = $('view')
  const dialog = $('dialog'), chat = $('chat'), graphics = $('graphics-status')
  const journal = createJournal({ $, open, close, audio, toast })
  const touch = matchMedia('(pointer:coarse),(max-width:760px)')
  const reduced = matchMedia('(prefers-reduced-motion: reduce)')
  const keys = new Set()
  const camera = { x: 0, z: 0, y: 1.59, yaw: 0, pitch: 0, held: null, warning: 0, roll: 0, emote: null, preview: null }
  const overhead = $('pixel-view')
  const pixelScene = createPixelScene(overhead, pixelFailure)
  const paint = createPixelPaint({ $, open, close, audio, toast, send })
  const talk = createTalk({
    $, close, portrait:pixelScene.portrait, choices, select:interact,
    open(title, body) {
      clear()
      open(title, body)
    },
  })
  let pixel = false, pushId, handIcon
  let spray = createSprayer(canvas, camera, audio, send)
  let aiming = false
  /** @type {'mouse'|'key'|'touch'|null} */
  let drawing = null
  function endStroke() {
    drawing = null
    spray.lift()
  }
  function setAim(enabled) {
    endStroke()
    aiming = enabled
    canvas.classList.toggle('painting', enabled)
  }
  let game,
    myId,
    lobby,
    frame,
    last = 0,
    lastScene = 0,
    foot = 0,
    nextMove = 0,
    offset = 0
  let dx = 0,
    dz = 0,
    runMs = 0,
    pendingRunMs = 0,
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
  let pushing = false,
    pushDue = 0,
    pushBusy = false
  const active = () => game && !game.result && graphics.hidden && !dialog.open && chat.hidden && !transit
  const sharing = createSharing({ $, audio, request, journal, active, showOverlay, open, close, toast })
  const renderer = createRenderer(canvas, {
    replace(next) {
      canvas = next
      spray = createSprayer(canvas, camera, audio, send)
      bindCanvas()
    },
    status(phase) {
      const blocked = phase === 'recovering' || phase === 'failed'
      graphics.hidden = !blocked || !!game?.result
      if (!blocked) return
      if (dialog.open && ($('emote-picker') || $('journal') || $('tutorial-help'))) close()
      if (!chat.hidden) {
        chat.hidden = true
        $('message').blur()
      }
      clear()
      audio.ambience(null)
      document.exitPointerLock?.()
      $('graphics-message').textContent = phase === 'failed'
        ? '게임 화면을 다시 열지 못했습니다.' : '게임 화면을 복구하고 있습니다.'
      $('graphics-retry').hidden = phase !== 'failed'
    },
  })
  function pixelFailure(error) {
    console.warn('Afterroom pixel scene:', error.message)
    pixelScene.stop()
    clear()
    if (dialog.open) close()
    graphics.hidden = false
    $('graphics-message').textContent = '도트 화면을 불러오지 못했습니다.'
    $('graphics-retry').hidden = false
  }
  $('graphics-retry').onclick = () => {
    if (!pixel) return renderer.restart()
    graphics.hidden = true
    pixelScene.start()
  }
  $('graphics-leave').onclick = () => send('leave')
  function clear() {
    endStroke()
    pushing = false
    pushId = null
    keys.clear()
    stickX = stickY = 0
    stick = drag = null
    $('stick').firstElementChild.style.transform = ''
  }
  window.addEventListener('blur', clear)
  function switchView(next) {
    pixel = next
    document.body.classList.toggle('pixel-mode', pixel)
    $('pixel-keys').hidden = !pixel
    $('pixel-hand').hidden = true
    handIcon = null
    canvas.hidden = pixel
    if (pixel) {
      resumeLook = false
      document.exitPointerLock?.()
      renderer.stop(true)
      pixelScene.start()
    } else {
      pixelScene.stop(true)
      paint.discard()
      renderer.start()
    }
  }

  function stop() {
    cancelAnimationFrame(frame)
    pixelScene.stop()
    paint.discard()
    spray.discard()
    document.body.classList.remove('pixel-mode')
    $('pixel-keys').hidden = $('pixel-hand').hidden = true
    pixel = canvas.hidden = false
    sharing.stop()
    journal.stop()
    renderer.stop()
    setAim(false)
    resumeLook = false
    document.exitPointerLock?.()
    audio.ambience(null)
    chat.hidden = true
    game = null
    clear()
  }

  function update(state) {
    const g = state.game
    myId = state.me.id
    host = myId === state.lobby.host
    lobby = state.lobby
    offset = state.now - Date.now()
    const fresh = game?.started !== g.started
    const switching = fresh || !!g.room.pixel !== pixel
    const jumped = !fresh && game.me.jumps !== g.me.jumps
    if (switching || jumped || game.room.id !== g.room.id || game.room.propSet !== g.room.propSet) {
      // A second tab may have already moved us. Don't flush into a new room or era.
      spray.discard()
      Object.assign(camera, g.me, { pitch: 0 })
      dx = dz = 0
      turn = false
      runMs = pendingRunMs = 0
      target = null
      promptActions('hint', [])
      clear()
      if (dialog.open && ($('pixel-talk') || $('pixel-paint'))) close()
      if (switching) switchView(!!g.room.pixel)
      if (fresh) {
        cancelAnimationFrame(frame)
        sharing.stop()
        dialog.close()
        journal.start(myId, lobby.code, g.started)
        chat.hidden = true
        eventId = 0
        last = performance.now()
        frame = requestAnimationFrame(draw)
      }
    }
    const finish = g.result && (fresh || !game?.result || (g.result === 'timeout' && host && !$('again')))
    if (!fresh && g.coins > game.coins) {
      audio.play('coins')
      toast('팀 코인 +' + (g.coins - game.coins))
    }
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
    if (switching || game.me.held?.id !== g.me.held?.id) setAim(!pixel && g.me.held?.kind === 'spray')
    if (drawing && g.me.held?.remaining === 0) endStroke()
    camera.held = g.me.held
    const emote = g.me.emote
    if (camera.emote?.startedAt !== emote?.startedAt || switching) {
      camera.emote = emote
      const choice = emotes.find(e => e.kind === emote?.kind)
      $('my-emote').hidden = pixel || !choice
      if (choice) {
        $('emote-label').innerHTML = glyph(choice) + choice.label
        $('my-emote').style.setProperty('--signal', choice.color)
      }
      camera.preview = !pixel && choice ? $('emote-preview') : null
      $('touchEmote').disabled = !!choice
      if (dialog.open && $('emote-picker')) setEmoteAvailability()
    }
    game = g
    if (pixel) {
      paint.update(g, camera)
      if (!g.result) talk.refresh(g)
      $('pixel-hand').hidden = !camera.held
    }
    if (!g.result) sharing.update(g, myId)
    if (fresh && g.tutorial && !g.result && firstVisit(myId, lobby.code, g.started)) {
      resumeLook = !pixel && !touch.matches
      help(true)
    } else if (switching && !pixel && !touch.matches && navigator.userActivation?.isActive && document.hasFocus()) lockMouse()
    if (jumped) {
      if ($('contacts') && dialog.open) close()
      audio.play('invite')
      if (!reduced.matches) {
        canvas.animate([{ filter: 'blur(7px) brightness(1.7)' }, { filter: 'none' }], 360)
      }
    }
    if (dialog.open && $('contacts') && !g.result) refreshContacts()
    $('room').hidden = !g.room.goal
    $('practice').hidden = !g.tutorial || g.room.goal
    $('practice').textContent = pixel ? '연습실' : touch.matches
      ? 'Tutorial · 물건을 탭해 보세요. 두 손가락으로 메뉴 열기'
      : 'Tutorial · 물건을 살펴보고 문을 지나세요.'
    $('pool').hidden = !g.coins
    $('pool').textContent = '팀 ' + g.coins + ' 코인'
    const bag = g.me.bag
    const signature = [bag.join(','), !!camera.held, pixel, g.room.propSet].join('/')
    if ($('bag').dataset.slots !== signature) {
      $('bag').dataset.slots = signature
      delete $('bag').dataset.drawn
      $('bag').innerHTML = bag
        .map((kind, i) =>
          kind
            ? '<button ' +
              (camera.held ? 'disabled ' : '') +
              'data-slot="' +
              i +
              '" aria-label="' +
              kinds[kind].name +
              ' 꺼내기"><b>' +
              (i + 1) +
              '</b>' + (pixel ? '<canvas width="34" height="34"></canvas>' :
                '<img alt="" src="/shop-art/' + kind + '.svg">') + '</button>'
            : '',
        )
        .join('')
    }
    $('drop').hidden = !camera.held
    const heldActions = []
    if (camera.held && !touch.matches && !pixel) {
      const label = useLabel(camera.held)
      if (label) heldActions.push([camera.held.kind === 'spray' ? '좌클릭 / R' : 'R', label])
      heldActions.push(['Q', '내려놓기'])
    }
    promptActions('held', heldActions)
    $('chats').innerHTML = g.chat
      .map(
        (m) => '<div data-until="' + m.until + '"><b>' + escape(m.name) + '</b>' + escape(m.text) + '</div>',
      )
      .join('')
    for (const e of g.events)
      if (e.id > eventId) {
        eventId = e.id
        if (e.event === 'locked' && !(pixel ? pixelScene : renderer.scene)?.tryLockedDoor(g.room, e.doorId)) continue
        const yaw = pixel ? 0 : camera.yaw
        const pan = ((e.x - camera.x) * Math.cos(yaw) + (e.z - camera.z) * Math.sin(yaw)) / 5
        audio.play(e.event, e.kind, clamp(pan, -1, 1), Math.min(1, 2 / (1 + distance(e, camera))))
      }
    if (finish) {
      sharing.stop()
      journal.stop()
      graphics.hidden = true
      clear()
      chat.hidden = true
      renderFrame(performance.now())
      audio.ambience(null)
      if (g.result === 'win') {
        audio.play('answer')
        if (!g.tutorial) return
        open(
          'Tutorial 완료',
          '<p>탐사를 마쳤습니다.</p><button class="primary" id="quit">홈으로</button>',
          true,
        )
        $('quit').onclick = () => send('leave')
        return
      }
      audio.play('timeout')
      open(
        '제한 시간 종료',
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

  function useLabel(item) {
    if (isExplorer(item)) return game.sharing ? '' : '탐사일지 공유'
    if (!item.kind) return '문 열기'
    if (item.kind === 'mobile') return !camera.held || camera.held.id === item.id ? '사용하기' : ''
    if (item.kind === 'phone') return item.ringing ? '전화 받기' : ''
    if (item.kind === 'cabinet') return item.open ? '닫기' : '열기'
    if (item.kind === 'spray' && camera.held?.id === item.id) return pixel ? '그리기' : '분사'
    const kind = kinds[item.kind]
    if (item.kind === 'board') return '칠판 읽기'
    if (kind.writable) return '읽기'
    if (kind.switchable) return '전원'
    return ''
  }

  // Only fixed input bindings and action labels are rendered here.
  function promptActions(id, actions) {
    const el = $(id)
    const signature = (touch.matches ? 'touch' : 'keys') + (pixel ? 'dot' : '') + actions.join()
    if (el.dataset.prompt === signature) return
    el.dataset.prompt = signature
    el.innerHTML = actions
      .map(([key, label]) =>
        touch.matches || pixel
          ? '<button data-key="Key' + key + '">' + label + '</button>'
          : '<span><kbd>' + key + '</kbd>' + label + '</span>',
      )
      .join('')
  }
  $('bag').onclick = (e) => {
    const btn = e.target.closest('[data-slot]')
    if (btn) deploy(Number(btn.dataset.slot))
  }
  async function deploy(slot) {
    if (!active() || camera.held || !game.me.bag[slot]) return
    transit = true
    const next = await send('deploy', { slot })
    transit = false
    if (next) audio.play('pickup', next.game?.me.held?.kind)
  }

  $('hint').onpointerdown = (e) => {
    const button = e.target.closest('[data-key="KeyG"]')
    if (!button || !active()) return
    button.setPointerCapture(e.pointerId)
    pushing = true
  }
  $('hint').onpointerup =
    $('hint').onpointercancel =
    $('hint').onlostpointercapture =
      () => {
        pushing = false
      }
  $('hint').onclick = (e) => {
    const key = e.target.closest('button')?.dataset.key
    if (key && key !== 'KeyG') interact(key)
  }

  function focus() {
    if (pixel) {
      target = faceTarget(game, camera)
      if (pushId && (target?.id !== pushId || distance(camera,target) > kinds[target.kind].radius + 1)) pushId = null
      if (!target) return promptActions('hint', [])
      if (pushId) return promptActions('hint', [['E','밀기 중지']])
      const direct = itemShortcuts(target, choices(target,false))
      const label = isExplorer(target) ? '말 걸기' : direct[0]?.[1] ?? '조사'
      promptActions('hint', direct.length > 1 ? direct : [['E',label]])
      return
    }
    let best = Infinity,
      found
    for (const item of [...game.objects, ...game.room.doors, ...game.players]) {
      if (!reachable(game.room, camera, item)) continue
      const dist = distance(item, camera)
      const angle = Math.atan2(item.x - camera.x, camera.z - item.z) - camera.yaw
      if (isExplorer(item)) {
        // Players can stand on the same spot. A teammate inside our own
        // collision radius has no useful bearing and must not hide a doorway.
        if (dist < .25 || Math.cos(angle) < .9) continue
      } else {
        const width = item.kind ? kinds[item.kind].radius : 0.7
        if (Math.cos(angle) < .28 || Math.abs(Math.sin(angle) * dist) > width + .36) continue
      }
      const score = Math.abs(Math.sin(angle)) * 3 + dist
      if (score < best) {
        best = score
        found = item
      }
    }
    target = found
    promptActions('hint', choices(found, false))
  }

  function choices(found, inHand) {
    const actions = []
    if (found) {
      const use = useLabel(found)
      if (use) actions.push([inHand ? 'R' : 'E', use])
      // Q and the touch drop button are always separate from using an item.
      if (inHand) return actions
      const spec = kinds[found.kind]
      if (found.kind === 'board' && canRecordBoard(camera.held)) actions.push(['F', '탐사일지 기록'])
      if (spec?.portable && !camera.held) actions.push(['F', '들기'])
      if (found.kind === 'cabinet' && found.open) {
        if (found.content && !camera.held) actions.push(['F', '꺼내기'])
        if (!found.content && smallItems.includes(camera.held?.kind)) actions.push(['F', '넣기'])
      }
      if (spec?.pushable && distance(camera, found) <= spec.radius + 1) actions.push(['G', '밀기'])
    }
    return actions
  }

  async function flush(includeTurn = true) {
    if (pending || (!dx && !dz && !(turn && includeTurn))) return
    pendingRunMs = runMs
    pending = send('move', { dx, dz, yaw: camera.yaw, run: runMs > 0 })
    dx = dz = runMs = 0
    turn = false
    const next = await pending
    pending = null
    pendingRunMs = 0
    if (next?.game && game === next.game) {
      camera.x = game.me.x + dx
      camera.z = game.me.z + dz
    }
  }

  // Keep at most one push outstanding. A queued sequence should never continue
  // moving furniture after the player lets go or turns away.
  async function push(item) {
    pushBusy = true
    try {
      if (pending) await pending
      await flush()
      if (!active() || target?.id !== item.id || !(pushing || pushId || keys.has('KeyG'))) return
      const dir = (item.x - camera.x) * Math.sin(camera.yaw) - (item.z - camera.z) * Math.cos(camera.yaw)
      if (dir > 0.65 * distance(camera, item)) await send('push', { id: item.id })
    } finally {
      pushBusy = false
    }
  }

  function draw(time) {
    if (!game || game.result) return
    frame = requestAnimationFrame(draw)
    const dt = Math.min(0.08, (time - last) / 1000)
    last = time
    if (active() && (pixel ? pixelScene.ready : renderer.scene)) {
      const horizontal = +keys.has('ArrowRight') - +keys.has('ArrowLeft')
      const vertical = +keys.has('ArrowUp') - +keys.has('ArrowDown')
      if (!pixel && (horizontal || vertical)) look(horizontal * dt * 2.25, vertical * dt * 1.6)
      const forward = +keys.has('KeyW') - +keys.has('KeyS') - stickY
      const side = +keys.has('KeyD') - +keys.has('KeyA') + stickX
      const now = Date.now() + offset
      const sprint = game.me.sprint
      const run = !(sprint?.windedUntil > now) &&
        (keys.has('ShiftLeft') || keys.has('ShiftRight') || Math.hypot(stickX, stickY) > 0.88)
      const c = Math.cos(camera.yaw),
        s = Math.sin(camera.yaw)
      const motion = pixel ? pixelMotion(keys, stickX, stickY) :
        { x:forward * s + side * c, z:side * s - forward * c, yaw:null }
      if (motion.yaw !== null && motion.yaw !== camera.yaw) {
        camera.yaw = motion.yaw
        turn = true
      }
      const distanceLimit = travelDistance(dt*1000, run, sprint, now, runMs+pendingRunMs)
      const step = distanceLimit / Math.max(1, Math.hypot(motion.x, motion.z))
      const x = camera.x,
        z = camera.z
      if (Math.hypot(dx, dz) < 1.4)
        walk(
          game.room,
          game.objects,
          camera,
          motion.x * step,
          motion.z * step,
        )
      const length = Math.hypot(camera.x - x, camera.z - z)
      if (length && run) runMs += dt*1000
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
      if (
        !pushBusy &&
        (pushing || pushId || keys.has('KeyG')) &&
        target &&
        kinds[target.kind]?.pushable &&
        time >= pushDue &&
        distance(camera, target) <= kinds[target.kind].radius + 1
      ) {
        pushDue = time + 145
        push(target)
      }
    }
    renderFrame(time)
  }

  function renderFrame(time) {
    const now = game.ended ?? Date.now() + offset
    audio.setBreath(game.result || !graphics.hidden ? 0 : Math.max(0,(game.me.sprint?.windedUntil ?? 0) - now))
    const warning = deadlineEffects(game, now, reduced.matches)
    camera.warning = warning.intensity
    camera.roll = warning.roll
    $('progress').classList.toggle('critical', warning.critical)
    const displayTime = clock(game.deadline ? Math.ceil((game.deadline - now) / 1000) * 1000 : now - game.started)
    const progress = game.tutorial ? '' : displayTime + '　탈출 ' + game.reached + '/' + lobby.players.length
    if ($('progress').textContent !== progress) $('progress').textContent = progress
    for (const el of $('chats').children) if (+el.dataset.until <= now) el.hidden = true
    if (pixel ? pixelScene.ready : renderer.scene) {
      if (aiming && active()) {
        const inRange = spray.target(game, canvas.clientWidth / 2, canvas.clientHeight / 2)
        canvas.classList.toggle('in-range', !!inRange)
        if (drawing === 'key' || drawing === 'mouse') sampleCenter()
      }
      if (camera.preview) {
        const life = 1 - (now - camera.emote.startedAt) / emoteDuration
        $('emote-label').style.setProperty('--life', String(clamp(life, 0, 1)))
        $('my-emote').hidden = life <= 0
      }
      // Limit work behind the paper. Keep the live timer and room sounds running.
      if (!game.result) audio.ambience(game.room, game.objects, pixel ? { ...camera, yaw:0 } : camera)
      if (dialog.open && ($('journal') || $('tutorial-help')) && !game.result) {
        if (game.deadline && $('jn-time') && $('jn-time').textContent !== displayTime) $('jn-time').textContent = displayTime
        if (time - lastScene < 500) return
      }
      lastScene = time
      if (pixel) {
        try {
          if (camera.held) drawHandIcon(camera.held)
          if (!$('bag').dataset.drawn) {
            for (const slot of $('bag').querySelectorAll('button')) {
              const kind = game.me.bag[slot.dataset.slot]
              pixelScene.portrait(slot.querySelector('canvas'), { kind }, !!game.room.propSet)
            }
            $('bag').dataset.drawn = 'true'
          }
          pixelScene.draw(game,camera,lobby.players,myId,active() ? target : null,time,now,touch.matches,reduced.matches)
        } catch (error) { pixelFailure(error) }
        return
      }
      try {
        renderer.scene.draw(spray.preview(game.room), camera, game.objects, game.players, time / 1000, now)
      } catch (error) {
        renderer.failed(error)
        return
      }
    }
  }

  function help(initial = false) {
    showTutorialHelp({ $, open, close, player:myId, touch:touch.matches, initial, pixel })
  }

  function pause() {
    if (!game || game.result) return
    clear()
    open(
      '탐사 메뉴',
      '<p>탐사는 계속 진행됩니다.</p><button class="primary" id="resume">계속하기</button>' +
        (game.tutorial ? '<button class="secondary" id="tutorial-help-open">도움말</button>' : '') +
        '<button class="secondary" id="mute">' + sound() +
        '</button><button class="secondary" id="quit">탐사 나가기</button>',
    )
    $('resume').onclick = close
    if (game.tutorial) $('tutorial-help-open').onclick = () => help()
    $('mute').onclick = () => ($('mute').textContent = sound(true))
    $('quit').onclick = () => send('leave')
  }
  // Keep the mouse locked between clicks. Touch and pen use absolute canvas coordinates.
  let captured = false,
    resumeLook = false,
    overlayUnlock = false
  function lockMouse() {
    if (pixel || !active() || document.pointerLockElement === canvas) return
    // An embedded browser may refuse pointer lock. Ordinary mouse motion
    // on the game canvas is available even without the lock.
    try {
      canvas.requestPointerLock?.()?.catch(() => {})
    } catch {}
  }
  dialog.addEventListener('close', () => {
    if (!dialog.open) $('tutorial-help')?.remove()
    if (resumeLook && active()) lockMouse()
  })
  document.addEventListener('pointerlockchange', () => {
    const wasCaptured = captured
    captured = document.pointerLockElement === canvas
    if (pixel) {
      if (captured) document.exitPointerLock?.()
    } else if (captured) {
      resumeLook = true
    } else if (wasCaptured && active()) {
      // A second key may close the overlay before the browser finishes unlocking.
      if (overlayUnlock) lockMouse()
      else pause()
    }
    overlayUnlock = false
  })
  function glyph(choice) {
    return `<svg aria-hidden="true" viewBox="0 0 32 32"><path d="${choice.path}"/></svg>`
  }

  function setEmoteAvailability() {
    for (const button of $('emote-picker').querySelectorAll('button')) button.disabled = !!camera.emote
  }

  function showOverlay(show) {
    if (!active()) return
    clear()
    overlayUnlock = captured || document.pointerLockElement === canvas
    show()
  }

  function showEmotes() {
    // Even during cooldown, reserve the number keys for the picker, never the bag.
    const options = emotes.map((choice, i) =>
      `<button data-emote="${choice.kind}" style="--signal:${choice.color};--angle:${i * 72}deg" aria-label="${choice.label}">
         <span>${glyph(choice)}${choice.label}<kbd>${i + 1}</kbd></span>
       </button>`).join('')
    open('감정표현', '<div id="emote-picker" role="group" aria-label="감정표현">' + options + '</div>')
    setEmoteAvailability()
    $('emote-picker').onclick = (event) => {
      const button = event.target.closest('button[data-emote]')
      if (button) express(button.dataset.emote)
    }
  }

  function express(kind) {
    if (!dialog.open || !$('emote-picker') || !game || game.result || game.me.emote) return
    close()
    flush()
    send('emote', { kind, yaw: camera.yaw })
  }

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
    if (resumeLook) lockMouse()
    if (text && (await send('chat', { text }))) audio.play('chat')
  }

  function refreshContacts() {
    const list = $('contacts')
    if (game.me.held?.id !== list.dataset.phone) return close()
    const others = lobby.players.filter((p) => p.id !== myId)
    const buttons = others
      .map(
        (p) =>
          '<button data-peer="' +
          escape(p.id) +
          '" ' +
          (p.online ? '' : 'disabled') +
          '><span>' +
          escape(p.name) +
          '</span><small>' +
          (p.online ? '이동 →' : '재연결 중') +
          '</small></button>',
      )
      .join('')
    const html = buttons || '<p>함께 탐사 중인 동료가 없습니다.</p>'
    if (list.dataset.roster !== html) {
      list.dataset.roster = html
      list.innerHTML = html
    }
  }

  async function useMobile(item) {
    clear()
    transit = true
    if (pending) await pending
    await flush()
    if (!camera.held) await send('pickup', { id: item.id })
    transit = false
    if (!active() || camera.held?.id !== item.id) return
    open(
      '휴대폰',
      '<div class="dial-head"><img src="/shop-art/mobile.svg" alt="">' +
        '<div><strong>동료에게 이동</strong><p>이동하면 휴대폰이 소모됩니다.</p></div></div>' +
        '<div id="contacts"></div><button class="secondary" id="hangup">취소</button>',
    )
    const list = $('contacts')
    list.dataset.phone = item.id
    refreshContacts()
    $('hangup').onclick = close
    list.onclick = async (e) => {
      const button = e.target.closest('button[data-peer]')
      if (!button || button.disabled || transit) return
      transit = true
      audio.play('toggleOn', 'mobile')
      await send('teleport', { id: item.id, targetId: button.dataset.peer })
      transit = false
      if (!touch.matches) lockMouse()
    }
  }

  function drawHandIcon(item) {
    const key = [item.id, item.on, item.remaining === 0, game.room.propSet].join(':')
    if (handIcon === key) return
    handIcon = key
    const el = $('pixel-hand')
    el.setAttribute('aria-label', kinds[item.kind].name + ' 사용')
    el.querySelector('span').textContent = kinds[item.kind].name
    pixelScene.portrait(el.querySelector('canvas'), item, !!game.room.propSet)
  }

  async function inspect(code, explicit = null) {
    if (!active() || !pixelScene.ready) return
    if (pushId) {
      pushId = null
      return
    }
    const held = code === 'KeyR'
    const item = explicit ?? (held ? camera.held : faceTarget(game, camera))
    if (!item) return toast(held ? '손에 든 물건이 없다.' : '눈앞에 잡히는 것이 없다.')
    if (!held) {
      const yaw = Math.atan2(item.x - camera.x, camera.z - item.z)
      if (Math.abs(yaw-camera.yaw) > 1e-6) {
        camera.yaw = yaw
        turn = true
      }
      target = item
    }
    transit = true
    try {
      if (pending) await pending
      // The next movement tick can send a facing-only change. Interactions
      // check reach immediately and pushing or dropping still flush the yaw.
      await flush(false)
    } finally {
      transit = false
    }
    if (pixel && active()) return talk.show(game, item, held, code)
  }

  async function interact(code, selected = null) {
    if (!active()) return
    if (code === 'Enter') return beginChat()
    if (code === 'Escape') return pause()
    if (pixel && !selected && code !== 'KeyQ') return inspect(code)
    const item = selected ?? (code === 'KeyR' || code === 'KeyQ' ? camera.held : target)
    if (!item) return toast('대상에 가까이 다가가세요.')
    const kind = kinds[item.kind]
    endStroke()
    if (pixel && code === 'KeyG') {
      pushId = item.id
      target = item
      pushDue = performance.now() + 145
      return push(item)
    }
    if (code === 'KeyR' && item.kind === 'spray') {
      if (pixel) {
        if (item.remaining === 0) {
          audio.play('empty', 'spray')
          return toast('딸깍. 스프레이가 비었다.')
        }
        return showOverlay(() => paint.show(game, camera))
      }
      beginSpray('key')
      return
    }
    if (code === 'KeyF') {
      if (item.kind === 'board') {
        if (!canRecordBoard(camera.held)) return
      } else if (item.kind === 'cabinet') {
        if (!item.open || !!item.content === !!camera.held) return
      } else if (!kind?.portable || camera.held) return
    }
    if ((code === 'KeyE' || code === 'KeyR') && !useLabel(item)) return
    if (item.kind === 'board' || isExplorer(item)) {
      clear()
      transit = true
      try {
        if (pending) await pending
        await flush()
        if (game && !game.result) await sharing.interact(item, game.room.propSet, code === 'KeyF')
      } finally {
        transit = false
      }
      return
    }
    if (item.locked) {
      if (!(pixel ? pixelScene : renderer.scene)?.tryLockedDoor(game.room, item.id)) return
      audio.play('locked')
      if (pixel) toast('철컥. 문이 열리지 않는다.')
      if (game.players.length) {
        if (pending) await pending
        await flush()
        if (active()) await send('rattle', { id: item.id })
      }
      return
    }
    if (item.kind === 'mobile' && (code === 'KeyR' || code === 'KeyE')) return useMobile(item)
    if (kind?.writable && code !== 'KeyF' && code !== 'KeyQ') {
      clear()
      transit = true
      if (pending) await pending
      await flush()
      const next = await send('read', { id: item.id })
      transit = false
      if (!next?.game || game.result) return
      const note = [...game.objects, game.me.held].find((o) => o?.id === item.id)
      if (!note) return
      open(
        kind.name,
        '<form id="memo"><label>남겨진 메시지<textarea maxlength="240" placeholder="다른 탐사원에게 메시지를 남기세요.">' +
          escape(note.text) +
          '</textarea></label><button class="primary">저장하기</button></form>',
      )
      $('memo').dataset.id = note.id
      $('memo').dataset.text = note.text
      $('memo').onsubmit = async (e) => {
        e.preventDefault()
        if (await send('write', { id: item.id, text: $('memo').querySelector('textarea').value })) {
          audio.play('write', item.kind)
          close()
        }
      }
      return
    }
    let type
    if (code === 'KeyQ') type = 'drop'
    else if (item.kind === 'cabinet') type = code === 'KeyE' ? 'drawer' : item.content ? 'take' : 'store'
    else if (code === 'KeyF') type = 'pickup'
    else if (!kind) type = 'door'
    else if (item.kind === 'phone') type = 'answer'
    else type = 'toggle'
    transit = true
    if (pending) await pending
    await flush(!pixel || type === 'drop')
    const returnToFirstPerson = pixel && type === 'door'
    const next = await send(type, { id: item.id })
    transit = false
    if (returnToFirstPerson && !pixel && !touch.matches) lockMouse()
    if (!next || next.game?.result) return
    const event = {
      toggle: item.on ? 'toggleOff' : 'toggleOn',
      drawer: item.open ? 'drawerClose' : 'drawerOpen',
      take: 'pickup',
      store: 'drop',
    }
    audio.play(event[type] ?? type, item.kind)
    if (pixel && !game.result && actionFeedback[type]) toast(actionFeedback[type])
  }
  const actionFeedback = {
    pickup:'손에 들었다.', drop:'바닥에 내려놓았다.', take:'서랍에서 꺼냈다.',
    store:'서랍 안에 넣었다.', toggle:'스위치를 눌렀다.',
  }
  document.addEventListener('keydown', (e) => {
    if (!game || !graphics.hidden || e.isComposing) return
    if (dialog.open && $('journal')) {
      if (!sharing.keydown(e)) journal.keydown(e)
      return
    }
    if (e.ctrlKey || e.metaKey || e.altKey) return
    if (dialog.open) {
      if (pixel && talk.keydown(e)) return
      if ($('emote-picker') && !e.repeat) {
        if (/^(Digit|Numpad)[1-5]$/.test(e.code)) {
          e.preventDefault()
          express(emotes[Number(e.code.at(-1)) - 1].kind)
        } else if (e.code === 'KeyV' || e.code === 'Escape') {
          e.preventDefault()
          close()
        }
      }
      return
    }
    if (!chat.hidden) {
      if (e.code === 'Escape') {
        chat.hidden = true
        $('message').blur()
        if (resumeLook) lockMouse()
      }
      return
    }
    if (sharing.keydown(e)) return
    if (pixel && ['Space', 'KeyZ', 'KeyG'].includes(e.code)) {
      e.preventDefault()
      if (!e.repeat) interact(e.code === 'KeyG' ? 'KeyG' : 'KeyE')
      return
    }
    if (e.code === 'KeyV' || e.code === 'KeyM') {
      e.preventDefault()
      if (!e.repeat) showOverlay(e.code === 'KeyM' ? journal.show : showEmotes)
      return
    }
    if (/^Digit[1-5]$/.test(e.code) && !e.repeat) return deploy(Number(e.code.at(-1)) - 1)
    if (['Enter', 'Escape', 'KeyE', 'KeyF', 'KeyR', 'KeyQ'].includes(e.code)) {
      e.preventDefault()
      if (!e.repeat) interact(e.code)
    } else keys.add(e.code)
  })
  document.addEventListener('keyup', (e) => {
    keys.delete(e.code)
    if (e.code === 'KeyR' && drawing === 'key') endStroke()
  })
  function look(yaw, pitch) {
    camera.yaw += yaw
    camera.pitch = clamp(camera.pitch + pitch, -1.4, 1.4)
    turn = true
  }
  let tap, lastX, lastY
  const onHeld = (e) =>
    camera.held &&
    Math.abs(e.clientX / canvas.clientWidth - 0.75) < 0.15 &&
    e.clientY > canvas.clientHeight * 0.68
  const sampleCenter = () => spray.sample(game, canvas.clientWidth / 2, canvas.clientHeight / 2)
  function beginSpray(source) {
    if (camera.held?.remaining === 0) return audio.play('empty', 'spray')
    if (!aiming) setAim(true)
    flush()
    drawing = source
    if (!sampleCenter()) toast('가까운 벽이나 바닥을 조준하세요.')
  }
  const fromTouch = (event) => event.sourceCapabilities?.firesTouchEvents
  document.addEventListener('mouseup', (e) => {
    if (e.button === 0 && drawing === 'mouse') endStroke()
  })
  document.addEventListener('mousemove', (e) => {
    if (pixel || !active() || fromTouch(e) || (!captured && e.target !== canvas)) return
    look(e.movementX * 0.0025, -e.movementY * 0.0025)
    if (drawing === 'mouse' || drawing === 'key') sampleCenter()
  })
  function bindCanvas() {
    canvas.oncontextmenu = (e) => e.preventDefault()
    canvas.onmousedown = (e) => {
      if (!active() || e.button !== 0 || fromTouch(e)) return
      if (!captured) lockMouse()
      if (camera.held?.kind === 'spray') beginSpray('mouse')
    }
    canvas.onpointerdown = (e) => {
      if (!active() || e.pointerType === 'mouse') return
      e.preventDefault()
      if (e.pointerType === 'touch' && drag != null) {
        tap = null
        pause()
        return
      }
      lastX = e.clientX
      lastY = e.clientY
      if (touch.matches) tap = { x: lastX, y: lastY }
      drag = e.pointerId
      canvas.setPointerCapture(e.pointerId)
      if (aiming && e.button === 0 && !(touch.matches && onHeld(e))) {
        if (camera.held?.remaining === 0) return audio.play('empty', 'spray')
        flush()
        drawing = spray.sample(game, lastX, lastY) ? 'touch' : null
      }
    }
    canvas.onpointercancel = () => {
      drag = tap = null
      endStroke()
    }
    canvas.onpointerup = (e) => {
      if (e.pointerId !== drag) return
      drag = null
      if (drawing) endStroke()
      else if (tap && Math.hypot(e.clientX - tap.x, e.clientY - tap.y) < 12) {
        if (onHeld(e)) {
          if (camera.held.kind === 'spray') {
            setAim(!aiming)
            toast(aiming ? '그리기' : '둘러보기')
          } else interact('KeyR')
        } else if (aiming && camera.held?.remaining !== 0) toast('가까운 벽이나 바닥을 터치하세요.')
      }
      tap = null
    }
    canvas.onpointermove = (e) => {
      if (!active() || e.pointerType === 'mouse' || e.pointerId !== drag || document.pointerLockElement) return
      if (drawing) spray.sample(game, e.clientX, e.clientY)
      else look((e.clientX - lastX) * 0.006, (lastY - e.clientY) * 0.006)
      lastX = e.clientX
      lastY = e.clientY
    }
  }
  bindCanvas()
  $('pixel-hand').onclick = () => interact('KeyR')
  overhead.onpointerdown = e => {
    if (!pixel || !active() || e.button) return
    if (drag != null && e.pointerType === 'touch') return pause()
    drag = e.pointerId
    overhead.setPointerCapture(drag)
    tap = {x:e.clientX, y:e.clientY}
  }
  overhead.onpointerup = e => {
    if (!active() || drag !== e.pointerId) return
    drag = null
    if (!tap || Math.hypot(tap.x - e.clientX,tap.y - e.clientY) > 12) return
    const item = pixelScene.pick(e.clientX,e.clientY)
    if (!item) return
    if (!reachable(game.room,camera,item)) return toast('조금 더 가까이 다가가자.')
    inspect('KeyE', item)
  }
  overhead.onpointercancel = () => { drag = tap = null }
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
  $('touchEmote').onclick = () => showOverlay(showEmotes)
  $('touchJournal').onclick = () => showOverlay(journal.show)
  $('touchChat').onclick = () => interact('Enter')
  $('drop').onclick = () => interact('KeyQ')
  return { update, stop }
}
