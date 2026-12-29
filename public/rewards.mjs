import { catalog } from './catalog.mjs'
import { kinds, smallItems } from './rules.mjs'

const coin = '<span class="ar-coin" aria-hidden="true"></span>'
const amount = (n) => coin + '<b>' + n + '</b> 코인'
const itemName = (kind) => (kind === 'coin' ? '1 코인' : kinds[kind].name)
const art = (kind) =>
  kind === 'coin' ? coin : '<img alt="" draggable="false" src="/shop-art/' + kind + '.svg">'
const forSale = Object.keys(catalog)

function elapsed(game) {
  const seconds = Math.max(0, Math.floor((game.ended - game.started) / 1000))
  return [Math.floor(seconds / 60), seconds % 60].map((n) => String(n).padStart(2, '0')).join(':')
}

export function createRewards({ $, audio, send, open, close, toast, escape }) {
  let state,
    busy = false,
    resultKey,
    frame,
    serverOffset = 0
  const dialog = $('dialog')
  const reduced = matchMedia('(prefers-reduced-motion: reduce)')
  const shell = (mode, html) => '<div id="ar-panel" class="ar-rewards ar-' + mode + '">' + html + '</div>'
  const count = (kind) => state.loadout.filter((item) => item === kind).length

  function shop() {
    if (!state?.wallet || state.game) return
    const goods = forSale
      .map((kind) => {
        const { name, price } = catalog[kind]
        return `<div class="ar-product">
        <div class="ar-art">${art(kind)}</div>
        <strong>${name}</strong><small id="ar-owned-${kind}"></small>
        <button class="primary" data-buy="${kind}" aria-label="${name} ${price} 코인에 구매">구매 ${coin}${price}</button>
      </div>`
      })
      .join('')
    open(
      '상점',
      shell(
        'store',
        `
      <div class="ar-bar"><span id="ar-status" aria-live="polite">보유 코인</span><span id="ar-balance"></span></div>
      <div class="ar-products">${goods}</div>
      ${
        state.lobby
          ? '<button class="secondary ar-link" id="ar-back">가져갈 물건 선택</button>'
          : '<p>대기실에서 가져갈 물건을 고르세요.</p>'
      }
    `,
      ),
    )
    if ($('ar-back')) $('ar-back').onclick = loadout
    $('ar-panel').onclick = (e) => {
      const kind = e.target.closest('[data-buy]')?.dataset.buy
      if (kind) purchase(kind)
    }
    quantities()
  }

  function loadout() {
    if (!state?.lobby || state.game) return
    const rows = smallItems
      .map(
        (kind) => `
      <div class="ar-row" id="ar-row-${kind}">
        ${art(kind)}<div><strong>${kinds[kind].name}</strong><small id="ar-owned-${kind}"></small></div>
        <button data-unpack="${kind}" aria-label="${kinds[kind].name} 한 개 빼기">−</button>
        <b id="ar-qty-${kind}">0</b>
        <button data-pack="${kind}" aria-label="${kinds[kind].name} 한 개 추가">+</button>
      </div>`,
      )
      .join('')
    open(
      '가져갈 물건',
      shell(
        'gear',
        `
      <div class="ar-bar"><span>경기에서 꺼낼 때 소모됩니다.</span><b id="ar-limit" aria-live="polite"></b></div>
      <div id="ar-slots"></div>
      <div class="ar-rows">${rows}</div>
      <div class="ar-footer"><button id="ar-store" class="secondary">상점</button><button id="ar-ready" class="primary">선택 완료</button></div>
    `,
      ),
    )
    $('ar-store').onclick = shop
    $('ar-ready').onclick = close
    $('ar-panel').onclick = async (e) => {
      const btn = e.target.closest('[data-pack],[data-unpack]')
      if (!btn || busy) return
      const items = [...state.loadout]
      if (btn.dataset.pack) items.push(btn.dataset.pack)
      else items.splice(items.lastIndexOf(btn.dataset.unpack), 1)
      await checkout('loadout', { items })
    }
    quantities()
  }

  async function purchase(kind) {
    if (busy) return
    if (await checkout('buy', { kind })) {
      audio.play('purchase')
      if ($('ar-balance') && dialog.open) {
        $('ar-owned-' + kind).animate([{ color: '#ffce79', transform: 'translateY(-3px)' }, {}], {
          duration: reduced.matches ? 0 : 440,
        })
        $('ar-status').textContent = kinds[kind].name + ' 구매 완료'
      }
    }
  }

  async function checkout(type, data) {
    busy = true
    quantities()
    try {
      return await send(type, data)
    } finally {
      busy = false
      quantities()
    }
  }

  function quantities() {
    const panel = $('ar-panel')
    if (!dialog.open || !panel || state.game) return
    const { wallet, loadout: items } = state
    if ($('ar-balance')) {
      $('ar-balance').innerHTML = amount(wallet.coins)
      for (const button of panel.querySelectorAll('[data-buy]')) {
        const insufficient = wallet.coins < catalog[button.dataset.buy].price
        button.disabled = busy || insufficient
        button.title = insufficient ? '코인이 부족합니다.' : ''
      }
    } else if ($('ar-limit')) {
      $('ar-limit').textContent = items.length + ' / 5'
      $('ar-slots').innerHTML = Array.from(
        { length: 5 },
        (_, i) => '<span>' + (items[i] ? art(items[i]) : '') + '</span>',
      ).join('')
      for (const button of panel.querySelectorAll('[data-pack],[data-unpack]')) {
        const { pack, unpack } = button.dataset
        button.disabled =
          busy || (pack ? items.length >= 5 || count(pack) >= (wallet.items[pack] ?? 0) : !count(unpack))
      }
      $('ar-ready').disabled = busy
      for (const kind of smallItems) {
        $('ar-row-' + kind).hidden = !Object.hasOwn(catalog, kind) && !wallet.items[kind]
        $('ar-qty-' + kind).textContent = count(kind)
      }
    } else return
    for (const kind of smallItems) {
      const owned = $('ar-owned-' + kind)
      if (owned) owned.textContent = '보유 ' + (wallet.items[kind] ?? 0) + '개'
    }
  }

  function update(next) {
    const changed =
      state?.wallet?.coins !== next.wallet?.coins ||
      next.loadout?.join() !== state?.loadout?.join() ||
      smallItems.some((k) => next.wallet?.items[k] !== state?.wallet?.items[k])
    state = next
    serverOffset = state.now - Date.now()
    if (!next.game?.result) {
      cancelAnimationFrame(frame)
      resultKey = null
      if (changed) quantities()
    }
  }

  function winner(s, prize) {
    const person = s.members.find((m) => m.id === prize.winnerId)
    return `<div aria-live="polite" class="ar-award ${person.id === state.me.id ? 'ar-mine' : ''}">
      ${art(prize.prize)}<span>${itemName(prize.prize)}</span>
      <b>${escape(person.name)}${person.id === state.me.id ? ' (나)' : ''}</b>
      ${prize.tied ? '<small>동률 추첨</small>' : ''}
    </div>`
  }

  function summary(s) {
    return `<div class="ar-bar ar-stats"><span>탐사 시간 <b>${elapsed(state.game)}</b></span>
      <span>팀 획득 ${amount(s.coins)}</span></div>`
  }

  function final(s, host) {
    const bonus = s.results.filter((r) => r.prize === 'coin' && r.winnerId === state.me.id).length
    return `${summary(s)}
      <div class="ar-payout">
        <small>내 보상 · 탈출 기본 1 코인 포함</small><strong>${coin}+${s.share + bonus}</strong>
        <span>현재 보유 ${state.wallet.coins} 코인</span>
      </div>
      ${s.results.length ? '<div class="ar-receipt">' + s.results.map((r) => winner(s, r)).join('') + '</div>' : ''}
      <div class="ar-footer"><button class="secondary" id="quit">홈으로</button>
        ${host ? '<button class="primary" id="again">대기실로 돌아가기</button>' : ''}
      </div>`
  }

  function ballot(s) {
    const candidates = s.members
      .map(
        (m, i) => `<button class="ar-candidate" data-candidate="${i}">
        <span>${escape(m.name)}${state.me.id === m.id ? ' (나)' : ''}</span></button>`,
      )
      .join('')
    const previous = s.results.at(-1)
    return `${previous ? winner(s, previous) : summary(s)}
      <div class="ar-prize">${art(s.prize)}<div><small>보상 투표 ${s.round + 1} / ${s.total}</small>
      <strong>${itemName(s.prize)}</strong></div><b id="ar-clock"></b></div>
      <div class="ar-time"><i id="ar-fill"></i></div>
      <div class="ar-bar"><span>누구에게 줄까요?</span><span id="ar-voted"></span></div>
      <div class="ar-candidates">${candidates}</div>
      <p>최다 득표자가 받습니다. 동률이면 추첨합니다.</p>`
  }

  function reveal(s) {
    return `<div class="ar-roll">
      ${art(s.prize)}<strong>${itemName(s.prize)}</strong>
      <div class="ar-reel" aria-hidden="true"><b id="ar-spin"></b></div>
      <small>보상 배분 중 · ${s.round + 1} / ${s.total}</small>
    </div>`
  }

  function animate(s) {
    let last = -1
    function tick() {
      const left = Math.max(0, s.endsAt - Date.now() - serverOffset)
      if (s.phase === 'voting' && $('ar-clock')) {
        $('ar-clock').textContent = Math.ceil(left / 1000) + '초'
        $('ar-fill').style.transform = 'scaleX(' + Math.min(1, left / 18000) + ')'
      } else if (s.phase === 'drawing' && $('ar-spin')) {
        const t = Math.max(0, 1 - left / 3000)
        const i = left < 220 ? 24 : Math.floor(24 * (1 - (1 - t) ** 2))
        if (last !== i) {
          last = i
          $('ar-spin').textContent =
            reduced.matches || i === 24 ? '···' : s.members[(s.round + i) % s.members.length].name
          if (!reduced.matches)
            $('ar-spin').animate([{ transform: 'translateY(-12%)' }, {}], Math.min(100, 40 + t * 75))
          audio.play('drawTick')
        }
      } else return
      if (left > 0) frame = requestAnimationFrame(tick)
    }
    tick()
  }

  function result(next) {
    state = next
    const s = state.settlement
    if (!s) return
    const host = state.me.id === state.lobby.host
    const key = [state.game.started, s.round, s.phase, host].join('/')
    if (resultKey !== key || !dialog.open) {
      const first = resultKey == null
      resultKey = key
      cancelAnimationFrame(frame)
      const done = s.phase === 'done',
        drawing = s.phase === 'drawing'
      open(
        drawing ? '투표 종료' : '전원 탈출 성공',
        shell(s.phase, done ? final(s, host) : drawing ? reveal(s) : ballot(s)),
        true,
      )
      dialog.scrollTop = 0
      if (first) audio.play('win')
      if (!drawing && s.results.length) {
        if (first)
          setTimeout(() => {
            if (resultKey === key) audio.play('drawWin')
          }, 460)
        else audio.play('drawWin')
      }
      if (done) {
        $('quit').onclick = () => send('leave')
        if (host) $('again').onclick = () => send('reset')
      } else {
        animate(s)
        $('ar-panel').onclick = async (e) => {
          const target = e.target.closest('[data-candidate]')
          if (!target || state.settlement?.round !== s.round) return
          const candidateId = s.members[target.dataset.candidate].id
          if (candidateId === state.settlement.votedFor) return
          if (await send('vote', { round: s.round, candidateId })) audio.play('vote')
        }
      }
    }
    if (s.phase === 'voting') {
      $('ar-voted').textContent = '투표 ' + s.voted + ' / ' + s.members.length
      $('ar-panel')
        .querySelectorAll('[data-candidate]')
        .forEach((button, i) => {
          button.setAttribute('aria-pressed', String(s.members[i].id === s.votedFor))
        })
    }
  }
  return { shop, loadout, update, result }
}
