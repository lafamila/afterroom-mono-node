import { kinds } from './rules.mjs'
import { drawProp, propBounds } from './pixel/props.mjs'

const itemNotes = {
  chalk: '분필을 손에 들면 칠판에 내 탐사일지의 현재 상태를 기록할 수 있습니다. 동료들을 위해 탐사일지를 공유하세요.',
  spray: '벽이나 바닥에 뿌려 흔적을 표시하세요. 다 떨어지면 더이상 사용할 수 없습니다.',
  lamp: '전원을 켜고 끌 수 있습니다.',
  fridge: '전원을 켜고 끄거나, 천천히 밀어 움직일 수 있습니다. 냉장고가 켜진 방에서는 소음때문에 채팅이 멀리 닿지 않습니다.',
  radio: '라디오가 켜진 방에서는 다른 시간대의 동료와도 채팅할 수 있습니다.',
  notebook: '정보를 남겨둘 수 있습니다.',
  board: '탐사일지를 공유하거나, 공유된 탐사일지를 보고 참고할 수 있습니다.',
  clock: '자명종 소리는 가까운 방 너머에서도 들립니다.',
  chair: '인테리어 소품입니다.',
  cabinet: '안에 다른 물건이나 코인이 담겨있을 수 있습니다.',
  mobile: '동료 중 한명의 곁으로 이동할 수 있습니다.',
  phone: '마지막 방에 있는 전화기입니다. 모두 마지막 방에 도착했을때만 울립니다.',
}

const basics = `
  <div class="help-intro">
    <h3>방들을 탐사해서 탈출 가능한 마지막 방을 찾으세요</h3>
    <p>마지막 방에 모든 인원이 도착하면 탈출할 수 있도록 전화가 울립니다. 전화를 받으면 탈출합니다.</p>
    <div class="jn-print" aria-hidden="true"><img src="/journal-paper.svg" alt="" draggable="false"></div>
  </div>
  <dl class="help-notes">
    <div><dt>문과 방</dt><dd>열린 문으로 이동하세요. 닫힌 문은 다른 물건들을 조작하거나 기다리면 열릴지도 모릅니다. 다만 문이 들어갈때와 나올때 같은 방으로 연결해주는건 아닙니다.</dd></div>
    <div><dt>시간의 흔적</dt><dd>문을 통과하면 시간대가 달라질 수 있습니다. 사물이 더 오래되어 보인다면 지금 과거 시간대로 들어와버렸을지도 모릅니다. 같은 방에 있어도 서로 다른 시간대에 있는 동료는 볼 수 없습니다.</dd></div>
    <div><dt>탐사일지</dt><dd>탐사일지에 내가 탐사한 방과 사물, 문이 어디로 이어지는지 기록하세요. 서로의 탐사일지를 공유해 마지막 방을 찾을 수 있습니다.</dd></div>
    <div><dt>협동 탐사</dt><dd>채팅으로 정보를 교환할 수 있습니다. 다만 멀리있는 동료는 듣지 못할지도 모릅니다.</dd></div>
  </dl>`

const desktop = [
  ['W A S D', '이동 · 마우스로 둘러보기'],
  ['Shift', '이동하면서 달리기'],
  ['E', '문 열기 · 사물 사용 · 칠판 읽기'],
  ['F', '물건 들기 · 서랍에 넣거나 꺼내기 · 분필로 칠판에 기록'],
  ['Q', '물건 내려놓기'],
  ['R', '손에 든 물건 사용'],
  ['G', '길게 눌러 가구 밀기'],
  ['좌클릭', '스프레이로 그리기'],
  ['M', '탐사일지 열기 · 닫기'],
  ['Enter', '채팅 열기 · 전송'],
  ['V', '감정표현 선택'],
  ['Y N', '일지 공유 수락 · 거절'],
  ['Esc', '메뉴 열기 · 창 닫기'],
]
const mobile = [
  ['왼쪽 스틱', '밀어서 이동하고 끝까지 밀어 달립니다.'],
  ['화면 드래그', '주변을 둘러봅니다.'],
  ['가까이 가기', '문이나 사물을 바라보고 나타나는 버튼을 누릅니다. 가구는 밀기를 길게 누르세요.'],
  ['손에 든 물건', '물건을 탭해 사용하거나 오른쪽 아래에서 내려놓습니다.'],
  ['스프레이', '벽이나 바닥을 손가락으로 그립니다. 캔을 탭하면 다시 둘러볼 수 있습니다.'],
  ['탐사일지', '개인 탐사일지를 엽니다. 두 손가락을 벌리거나 오므려 지도를 확대하거나 축소하세요.'],
  ['채팅과 표현', '동료에게 글이나 몸짓으로 신호를 보냅니다.'],
  ['두 손가락 탭', '게임 화면에서 메뉴를 열고 도움말을 다시 봅니다.'],
]

const pixelKeys = [
  ['W A S D', '방향키로도 이동 · 바라보기'],
  ['Shift', '이동하면서 달리기'],
  ['E', '눈앞의 대상 조사 · 선택'],
  ['Space', '조사 · 선택 · 밀기 중지'],
  ['↑ ↓', '대화 중 행동 선택'],
  ['R', '손에 든 물건 사용 · 스프레이 그리기'],
  ['Q', '손에 든 물건 내려놓기'],
  ['M', '탐사일지 열기 · 닫기'],
  ['V', '감정표현 선택'],
  ['Enter', '채팅 열기 · 전송'],
  ['Y N', '일지 공유 수락 · 거절'],
  ['Esc', '메뉴 열기 · 대화 종료'],
]
const pixelTouch = [
  ['왼쪽 스틱', '이동 방향을 바라봅니다. 끝까지 밀면 달립니다.'],
  ['조사', '대상 앞에서 조사를 누르거나 가까운 물건을 직접 탭하세요.'],
  ['행동 선택', '아래 대화창에서 동작을 고릅니다. 가구를 밀다가 멈추려면 밀기 중지를 누르세요.'],
  ['소지품', '왼쪽 위에 표시된 물건을 탭해 사용하세요.'],
  ['스프레이', '그리기를 선택하고 벽이나 바닥에 손가락으로 그리세요.'],
  ...mobile.slice(-3),
]

function controls(touch, pixel) {
  const bindings = pixel ? (touch ? pixelTouch : pixelKeys) : (touch ? mobile : desktop)
  const rows = bindings.map(([action, explanation]) => {
    const label = touch ? action : action.split(' ').map(key => '<kbd>' + key + '</kbd>').join('')
    return `<div><dt>${label}</dt><dd>${explanation}</dd></div>`
  })
  return `<dl class="help-controls ${touch ? 'help-touch' : ''}">${rows.join('')}</dl>`
}

const hiddenKey = player => 'afterroom.tutorial-help.hidden.' + player

function skipped(player) {
  try { return localStorage.getItem(hiddenKey(player)) === '1' } catch { return false }
}

// Reloading the current exercise is different from starting another one.
export function firstVisit(player, lobby, started) {
  const visit = JSON.stringify([player, lobby, started])
  const key = 'afterroom.tutorial-help.visit'
  try {
    if (sessionStorage.getItem(key) === visit) return false
    sessionStorage.setItem(key, visit)
  } catch {}
  return !skipped(player)
}

function itemList(pixel) {
  function photo(kind, name, past) {
    const era = past ? 'past' : 'current'
    const label = past ? '과거' : '현재'
    const art = pixel
      ? `<canvas data-era="${era}" width="80" height="64" role="img" aria-label="${label} ${name}"></canvas>`
      : `<img data-era="${era}" src="/guide-items/${past ? 'past/' : ''}${kind}.png" alt="${label} ${name}" width="320" height="240">`
    return `<figure>${art}<figcaption>${label}</figcaption></figure>`
  }
  const rows = Object.entries(kinds).map(([kind, item]) => `
    <li data-guide-item="${kind}">
      <div><b>${item.name}</b><p>${itemNotes[kind]}</p></div>
      ${photo(kind,item.name,false)}${photo(kind,item.name,true)}
    </li>`)
  return '<ul class="help-items">' + rows.join('') + '</ul>'
}

function drawPixelItems(list) {
  const atlas = new Image()
  atlas.onload = () => {
    for (const canvas of list.querySelectorAll('canvas')) {
      const item = { kind: canvas.closest('li').dataset.guideItem }
      const dim = propBounds(item)
      const scale = Math.min(3, Math.floor(58 / dim.height))
      drawProp(canvas.getContext('2d'), atlas, item, canvas.dataset.era === 'past', 40,
        32 + (dim.height / 2 - dim.below) * scale, scale)
    }
  }
  atlas.src = '/pixel/props.png'
}

export function showTutorialHelp({ $, open, close, player, touch, initial, pixel = false }) {
  const tabs = [['basics', '탐사 방법'], ['items', '아이템 <small>' + Object.keys(kinds).length + '종</small>'], ['controls', '조작법']]
  const pages = { basics, items:'', controls:controls(touch, pixel) }
  open(pixel ? '도트 탐사 도움말' : '탐사 도움말', `<div id="tutorial-help">
    <div class="help-cover"><img src="/mark.svg" alt=""><div id="help-title"></div></div>
    <div class="help-tabs" role="tablist" aria-label="도움말">
      ${tabs.map(([id, label]) => `<button id="help-tab-${id}" role="tab" data-help-tab="${id}" aria-controls="help-${id}">${label}</button>`).join('')}
    </div>
    ${tabs.map(([id]) => `<div id="help-${id}" class="help-page" data-help-page="${id}" role="tabpanel"
      aria-labelledby="help-tab-${id}" tabindex="0" hidden>${pages[id]}</div>`).join('')}
    <div class="help-footer">
      <label><input type="checkbox" id="help-skip">다시 보지 않기</label>
      <button id="help-start">${initial ? '탐사 시작' : '계속하기'}</button>
    </div>
  </div>`)
  $('help-title').append($('content').querySelector('h2'))
  const skip = $('help-skip')
  skip.checked = skipped(player)
  skip.onchange = () => {
    try {
      if (skip.checked) localStorage.setItem(hiddenKey(player), '1')
      else localStorage.removeItem(hiddenKey(player))
    } catch {
      skip.checked = !skip.checked
      $('help-skip').parentElement.lastChild.textContent = '설정을 저장할 수 없습니다'
    }
  }
  $('help-start').onclick = close
  const buttons = [...$('tutorial-help').querySelectorAll('[role=tab]')]
  function select(active) {
    if (active.dataset.helpTab === 'items' && !$('help-items').childElementCount) {
      $('help-items').innerHTML = itemList(pixel)
      if (pixel) drawPixelItems($('help-items'))
    }
    for (const button of buttons) {
      const selected = button === active
      button.setAttribute('aria-selected', String(selected))
      button.tabIndex = selected ? 0 : -1
      $('help-' + button.dataset.helpTab).hidden = !selected
    }
  }
  buttons.forEach((button, index) => {
    button.onclick = () => select(button)
    button.onkeydown = event => {
      const offset = { ArrowLeft:-1, ArrowRight:1, Home:-index, End:buttons.length - index - 1 }[event.key]
      if (offset === undefined) return
      event.preventDefault()
      const next = buttons[(index + offset + buttons.length) % buttons.length]
      select(next)
      next.focus()
    }
  })
  select(buttons[0])
  $('help-start').focus({ preventScroll:true })
}
