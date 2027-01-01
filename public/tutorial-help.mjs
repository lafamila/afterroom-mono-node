import { kinds } from './rules.mjs'

const itemNotes = {
  chalk: '손에 들면 칠판에 내 탐사일지를 기록할 수 있습니다. 읽을 때는 필요 없습니다.',
  spray: '벽이나 바닥에 길을 표시하세요. 다 쓰면 딸깍 소리가 나고 더 그릴 수 없습니다.',
  lamp: '전원을 켜고 끄며 주변의 밝기와 문에 생기는 변화를 살펴보세요.',
  fridge: '전원을 바꾸거나 천천히 밀 수 있습니다. 켜진 방에서는 채팅이 멀리 닿지 않습니다.',
  radio: '켜 두면 같은 방에 있는 다른 시간대의 동료와도 채팅할 수 있습니다.',
  notebook: '들고 다니며 글을 남길 수 있습니다. 지도를 그리는 개인 탐사일지와는 별개입니다.',
  board: '이 칠판에 남긴 일지를 골라 내 지도와 비교하세요. 분필로 내 기록만 갱신할 수 있습니다.',
  clock: '켜 두면 이 방으로 통하는 문 근처에서도 소리가 희미하게 들립니다.',
  chair: '다른 방으로 옮길 수 있습니다. 다녀간 곳을 구별하는 표식으로 활용해 보세요.',
  cabinet: '열어서 작은 물건을 넣거나 꺼내세요. 일반 탐사에서는 코인도 찾을 수 있습니다.',
  mobile: '선택한 동료 곁으로 이동하면 사라집니다. 혼자 연습할 때는 호출할 동료가 없습니다.',
  phone: '모두 목표 방에 도착하면 울립니다. 한 사람이 받으면 탐사가 끝납니다.',
}

const basics = `
  <div class="help-intro">
    <div>
      <h3>목표 방에 모이세요</h3>
      <p>모두 도착하면 전화가 울립니다. 한 명이 받으면 탈출합니다.</p>
      <p>연습할 때는 혼자서도 탈출할 수 있습니다.</p>
    </div>
    <div class="jn-print" aria-hidden="true"><img src="/journal-paper.svg" alt="" draggable="false"></div>
  </div>
  <dl class="help-notes">
    <div><dt>문과 방</dt><dd>빛이 새는 문으로 이동하세요. 돌아오는 길은 다를 수 있습니다. 막히면 사물을 조작하거나 잠시 기다려 보세요.</dd></div>
    <div><dt>시간의 흔적</dt><dd>사물의 모습으로 시간대를 가늠하세요. 과거의 변화는 현재에 남지만 다른 시간대의 동료는 보이지 않습니다.</dd></div>
    <div><dt>탐사일지</dt><dd>수첩에 방과 사물을 그리고 문을 선으로 이으세요. 칠판에서 탐사원 서윤의 지도를 열어 비교해 보세요.</dd></div>
    <div><dt>협동 탐사</dt><dd>채팅은 10초 뒤 사라지고 거리나 잡음 때문에 끊길 수 있습니다. 동료를 만나면 일지를 공유해 보세요.</dd></div>
  </dl>`

const desktop = [
  ['W A S D', '이동 · 마우스로 둘러보기'],
  ['Shift', '이동하면서 달리기'],
  ['E', '문 열기 · 사물 사용 · 칠판 읽기'],
  ['F', '물건 들기 · 서랍에 넣거나 꺼내기 · 분필로 칠판에 기록'],
  ['Q', '물건 내려놓기'],
  ['R', '손에 든 물건 사용'],
  ['G', '길게 눌러 가구 밀기'],
  ['1 ~ 5', '가방에서 물건 꺼내기'],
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
  ['수첩', '개인 탐사일지를 엽니다. 두 손가락을 벌리거나 오므려 지도를 확대하거나 축소하세요.'],
  ['채팅과 표현', '동료에게 글이나 몸짓으로 신호를 보냅니다.'],
  ['두 손가락 탭', '게임 화면에서 메뉴를 열고 도움말을 다시 봅니다.'],
]

function controls(touch) {
  const rows = (touch ? mobile : desktop).map(([action, explanation]) => {
    const label = touch ? action : action.split(' ').map(key => key === '~' ? '–' : '<kbd>' + key + '</kbd>').join('')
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

function itemList() {
  const rows = Object.entries(kinds).map(([kind, item]) => `
    <li data-guide-item="${kind}">
      <div><b>${item.name}</b><p>${itemNotes[kind]}</p></div>
      <figure><img data-era="current" src="/guide-items/${kind}.png" alt="현재 ${item.name}" width="320" height="240">
        <figcaption>현재</figcaption></figure>
      <figure><img data-era="past" src="/guide-items/past/${kind}.png" alt="과거 ${item.name}" width="320" height="240">
        <figcaption>과거</figcaption></figure>
    </li>`)
  return '<ul class="help-items">' + rows.join('') + '</ul>'
}

export function showTutorialHelp({ $, open, close, player, touch, initial }) {
  const tabs = [['basics', '탐사 방법'], ['items', '아이템 <small>' + Object.keys(kinds).length + '종</small>'], ['controls', '조작법']]
  const pages = { basics, items:'', controls:controls(touch) }
  open('탐사 도움말', `<div id="tutorial-help">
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
    if (active.dataset.helpTab === 'items' && !$('help-items').childElementCount)
      $('help-items').innerHTML = itemList()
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
