import { kinds, reachable } from '../rules.mjs'

// Portable switches expose power and pickup side by side.
export function itemShortcuts(item, actions) {
  const spec = kinds[item.kind]
  if (!spec) return []
  return actions.length === 1 || (spec.portable && spec.switchable) ? actions : []
}

function currentTarget(game, target, held) {
  const item = held ? game.me.held : [...game.objects, ...game.room.doors, ...game.players]
    .find(value => value.id === target.id)
  if (item?.id !== target.id || (!held && !reachable(game.room, game.me, item))) return null
  return item
}

const descriptions = {
  lamp: '갓 아래로 가느다란 스위치가 늘어져 있다.',
  fridge: '차가운 철판에 손자국이 남아 있다.',
  cabinet: '낡은 서랍장이다. 손잡이가 조금 뻑뻑하다.',
  board: '칠판에 분필 가루가 묻어 있다.',
  chalk: '손가락에 하얀 가루가 묻는다.',
  spray: '캔을 흔드니 안에서 작은 구슬이 구른다.',
  notebook: '누군가 두고 간 수첩이다.',
  clock: '작은 초침이 움직인다.',
  radio: '주파수 눈금이 닳아 있는 라디오다.',
  mobile: '손바닥에 들어오는 작은 휴대폰이다.',
  phone: '수화기 너머가 조용하다.',
  chair: '오래된 의자다. 다리에 긁힌 자국이 있다.',
}

function line(item) {
  if (item.name) return '가까이에서 동료와 마주쳤다.'
  if (!item.kind) return item.locked ? '문틈이 어둡다.' : '문틈 사이로 빛이 새어 나온다.'
  if (item.kind === 'phone' && item.ringing) return '따르르릉… 전화가 울린다!'
  if (item.kind === 'spray' && item.remaining === 0) return '딸깍. 빈 캔이다.'
  if (item.kind === 'cabinet' && item.open) {
    if (item.content) return '서랍 안에 ' + kinds[item.content.kind].name + ' 하나가 보인다.'
    return '서랍 안은 비어 있다.'
  }
  if (item.kind === 'board' && item.entries) return '누군가 탐사일지를 남겼다.'
  return descriptions[item.kind]
}

export function createTalk({ $, open, close, portrait, choices, select }) {
  const dialog = $('dialog')
  let focus, inHand, buttons, selected, fingerprint

  function highlight(index) {
    selected = (index + buttons.length) % buttons.length
    buttons[selected].focus({ preventScroll:true })
  }

  function refresh(game, initial = '') {
    if (!focus || !dialog.open || !$('pixel-talk')) return
    // Another explorer (including one in the past) may move this object.
    const item = currentTarget(game, focus, inHand)
    if (!item) {
      focus = null
      close()
      return
    }
    focus = item
    const actions = choices(item, inHand)
    const text = line(item)
    const key = [text, actions, item.on, item.entries, item.content?.on].join('/')
    if (key === fingerprint) return
    fingerprint = key
    portrait($('pixel-portrait'), item, !!game.room.propSet)
    $('pixel-speech').textContent = text
    const menu = $('pixel-replies')
    menu.replaceChildren()
    for (const [code, label] of [...actions, ['', actions.length ? '그만두기' : '확인']]) {
      const button = document.createElement('button')
      button.type = 'button'
      if (code) button.dataset.key = 'Key' + code
      button.textContent = label
      menu.append(button)
    }
    buttons = [...menu.children]
    buttons.forEach((button, i) => {
      button.onfocus = () => { selected = i }
      button.onclick = () => {
        const target = focus
        focus = null
        close()
        if (target && button.dataset.key) select(button.dataset.key, target)
      }
    })
    highlight(Math.max(0, buttons.findIndex(button => button.dataset.key === initial)))
  }

  function show(game, target, held, initial) {
    const item = currentTarget(game, target, held)
    if (!item) return
    const direct = itemShortcuts(item, choices(item, held))
    if (direct.length) {
      const action = initial === 'KeyE' && direct.length === 1
        ? direct[0] : direct.find(([key]) => 'Key'+key === initial)
      if (action) return select('Key'+action[0],item)
      return
    }
    focus = item
    inHand = held
    fingerprint = null
    open(item.name || kinds[item.kind]?.name || '문', `<div id="pixel-talk">
      <canvas id="pixel-portrait" width="54" height="52" aria-hidden="true"></canvas>
      <div class="pixel-words"><div id="pixel-speaker"></div><p id="pixel-speech"></p></div>
      <div id="pixel-replies"></div></div>`)
    $('pixel-speaker').append($('content').querySelector('h2'))
    refresh(game, initial)
  }

  function keydown(e) {
    if (!dialog.open || !$('pixel-talk') || !focus) return false
    if (e.code === 'Tab' || (e.target === $('close') && ['Enter', 'Space'].includes(e.code))) return false
    e.preventDefault()
    if (e.repeat) return true
    if (['ArrowUp','ArrowLeft','KeyA','KeyW'].includes(e.code)) highlight(selected - 1)
    else if (['ArrowDown','ArrowRight','KeyS','KeyD'].includes(e.code)) highlight(selected + 1)
    else if (['Enter','Space','KeyE','KeyZ'].includes(e.code)) buttons[selected].click()
    else if (['Escape','KeyX'].includes(e.code)) close()
    else buttons.find(button => button.dataset.key === e.code)?.click()
    return true
  }

  dialog.addEventListener('close', () => {
    if (dialog.open) return
    focus = buttons = null
    $('pixel-talk')?.remove()
  })
  return { show, refresh, keydown }
}
