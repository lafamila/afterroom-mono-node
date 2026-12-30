const statusText = { online: '접속 중', away: '자리 비움', offline: '오프라인', unknown: '상태 미확인' }
const priority = { online: 0, away: 1, offline: 2, unknown: 3 }
const decisions = { request: '친구 요청을 보냈습니다.', accept: '친구가 되었습니다.', reject: '요청을 거절했습니다.', cancel: '요청을 취소했습니다.' }

export function createFriends({ $, request, send, open, toast, icon, escape }) {
  let state, cache, tab, pending, results, searchId = 0, painted
  const visible = () => $('dialog').open && $('social')
  const canInvite = () => state.lobby?.host === state.me.id && !state.game
  const contacts = $('friend-menu')
  contacts.innerHTML = icon('people') + '<span>친구</span><b id="friend-badge" hidden></b>'
  contacts.onclick = show

  function badge() {
    const count = cache?.inbox?.incoming.length ?? 0
    $('friend-badge').hidden = !count
    $('friend-badge').textContent = count > 99 ? '99+' : String(count)
    contacts.setAttribute('aria-label', count ? '친구 · 받은 요청 ' + count + '개' : '친구')
  }

  // An old response must never populate a new account or undo a decision.
  async function load(full) {
    const model = cache
    const revision = ++model.revision
    model.last = Date.now()
    model.loading = true
    model.friendRevision = state.friendRevision
    try {
      const [inbox, list] = await Promise.all([
        request('/api/friends/requests'),
        full ? request('/api/friends') : null,
      ])
      if (cache !== model || model.revision !== revision) return
      model.inbox = inbox
      if (list) {
        model.list = list.friends.sort((a, b) => priority[a.status] - priority[b.status] || a.name.localeCompare(b.name, 'ko'))
      }
      model.error = ''
      badge()
    } catch (error) {
      if (cache !== model || model.revision !== revision) return
      if (full) model.error = error.status ? error.message : '친구 서비스에 연결할 수 없습니다.'
    } finally {
      if (model.revision === revision) model.loading = false
    }
    if (full && visible()) paint()
  }

  function update(next) {
    if (next.me.id !== state?.me.id || next.me.role !== state?.me.role) {
      if (visible()) $('dialog').close()
      cache = { revision: 0, last: 0 }
      pending = null
      results = null
      badge()
    }
    state = next
    contacts.hidden = !next.auth || !!next.game || (next.me.role === 'guest' && !!next.lobby)
    if (next.me.role === 'guest' || next.game || pending || document.hidden) return
    const full = !!visible()
    if (!cache.loading && (cache.friendRevision !== next.friendRevision ||
        Date.now() - cache.last >= (full ? 6000 : 30000))) void load(full)
    if (full && next.lobby) paint()
  }

  function show() {
    if (state.me.role === 'guest') {
      open('친구', '<p>OhAuth에 로그인해 친구를 찾고 요청을 확인하세요.</p><button class="primary" id="friend-login">OhAuth 로그인</button>')
      $('friend-login').onclick = () => location.assign('/auth/login')
      return
    }
    open(canInvite() ? '친구 초대' : '친구', `
      <div id="social">
        <div class="friend-tabs" role="group" aria-label="친구 메뉴">
          <button data-tab="list">목록<span id="friend-count"></span></button>
          <button data-tab="search">친구 추가</button>
          <button data-tab="requests">요청<span id="request-count"></span></button>
        </div>
        <form id="friend-form" hidden>
          <select id="friend-by" aria-label="검색 기준">
            <option value="loginId">아이디</option><option value="name">이름</option>
          </select>
          <input id="friend-query" aria-label="친구 검색어" placeholder="아이디 전체 입력" maxlength="100" required autocomplete="off" autocapitalize="none" spellcheck="false">
          <button class="primary" aria-label="검색">${icon('search')}</button>
        </form>
        <div id="friend-body" aria-live="polite"></div>
      </div>`)
    painted = null
    $('social').onclick = click
    $('friend-form').onsubmit = search
    $('friend-query').oninput = resetSearch
    $('friend-by').onchange = () => {
      $('friend-query').placeholder = $('friend-by').value === 'name' ? '이름 전체 입력' : '아이디 전체 입력'
      resetSearch()
      $('friend-query').focus()
    }
    resetSearch()
    select('list')
    void load(true)
  }

  function resetSearch() {
    searchId++
    results = null
    if (visible() && tab === 'search') paint()
  }

  function select(next) {
    tab = next
    for (const item of $('social').querySelectorAll('[data-tab]'))
      item.setAttribute('aria-pressed', String(item.dataset.tab === tab))
    $('friend-form').hidden = tab !== 'search'
    paint()
    if (tab === 'search') $('friend-query').focus()
  }

  function action(type, id, label, primary = false) {
    return `<button class="${primary ? 'primary' : 'line'}" data-social="${type}" data-id="${escape(id)}"${pending ? ' disabled' : ''}>${label}</button>`
  }

  function person(user, buttons = '') {
    const status = user.status ? `<small data-status="${user.status}">${statusText[user.status]}</small>` : ''
    return `<div class="friend-row">
      <span class="friend-avatar" aria-hidden="true">${escape(Array.from(user.name)[0])}</span>
      <div class="friend-who"><strong title="${escape(user.name)}">${escape(user.name)}</strong>
        ${user.loginId ? '<small>@' + escape(user.loginId) + '</small>' : ''}</div>
      ${status}${buttons}
    </div>`
  }

  function friend(user) {
    let button = ''
    if (canInvite()) {
      if (state.lobby.players.some(p => p.id === user.id)) button = '<span>참가 중</span>'
      else if (state.lobby.pendingInvites?.includes(user.id)) button = '<span>초대함</span>'
      else button = action('invite', user.id, '초대', true)
    }
    return person(user, button)
  }

  function match(user) {
    if (cache.list.some(item => item.id === user.id)) return person(user, '<span>이미 친구</span>')
    if (cache.inbox.outgoing.some(row => row.account.id === user.id)) return person(user, '<span>요청 보냄</span>')
    if (cache.inbox.incoming.some(row => row.account.id === user.id))
      return person(user, action('received', '', '받은 요청 보기'))
    return person(user, action('request', user.id, '친구 요청', true))
  }

  function requestRows() {
    const { incoming, outgoing } = cache.inbox
    if (!incoming.length && !outgoing.length) return empty('mail', '대기 중인 친구 요청이 없습니다.')
    const received = incoming.map(({ id, account }) => person(account,
      action('reject', id, '거절') + action('accept', id, '수락', true))).join('')
    const sent = outgoing.map(({ id, account }) => person(account, action('cancel', id, '요청 취소'))).join('')
    return (received ? '<h3>받은 요청</h3>' + received : '') + (sent ? '<h3>보낸 요청</h3>' + sent : '')
  }

  function empty(symbol, text, button = '') {
    return `<div class="friend-empty">${icon(symbol)}<p>${escape(text)}</p>${button}</div>`
  }

  function paint() {
    const count = cache.inbox?.incoming.length ?? 0
    $('friend-count').textContent = cache.list ? String(cache.list.length) : ''
    $('request-count').textContent = count ? String(count) : ''
    let html
    if (cache.error) html = empty('people', cache.error, action('retry', '', '다시 시도'))
    else if (!cache.list) html = empty('people', '친구 목록을 불러오는 중…')
    else if (tab === 'list') html = cache.list.map(friend).join('') ||
      empty('people', '아직 추가한 친구가 없습니다.', action('find', '', '친구 찾기'))
    else if (tab === 'requests') html = requestRows()
    else if (!results) html = empty('search', '아이디나 이름을 정확히 입력하세요.')
    else if (results.message) html = empty('search', results.message)
    else html = results.accounts.map(match).join('') || empty('search', '일치하는 사용자가 없습니다.')
    // Leave the input, scroll position and keyboard focus undisturbed on unchanged polls.
    if (painted !== html) {
      $('friend-body').innerHTML = html
      painted = html
    }
  }

  async function search(event) {
    event.preventDefault()
    const q = $('friend-query').value.trim()
    if (!q) return
    const id = ++searchId
    const params = new URLSearchParams({ by: $('friend-by').value, q })
    results = { message: '검색 중…' }
    paint()
    try {
      const response = await request('/api/friends/search?' + params)
      if (id === searchId) results = response
    } catch (error) {
      if (id === searchId) results = { message: error.status ? error.message : '검색하지 못했습니다.' }
    }
    if (id === searchId && visible()) paint()
  }

  async function click(event) {
    const control = event.target.closest('button')
    if (!control || pending) return
    const { tab, social, id } = control.dataset
    if (tab) return select(tab)
    if (social === 'find') return select('search')
    if (social === 'received') return select('requests')
    if (social === 'retry') return load(true)
    if (!social) return
    const model = cache
    pending = model
    model.revision++
    model.loading = false
    paint()
    try {
      if (social === 'invite') {
        await send('invite', { friendId: id })
      } else {
        await request('/api/friends/requests', { type: social, id })
        if (cache === model && visible()) toast(decisions[social])
      }
    } catch (error) {
      if (cache === model && visible()) toast(error.status ? error.message : '요청을 처리할 수 없습니다.')
    } finally {
      if (cache === model) {
        if (social !== 'invite') await load(true)
        if (pending === model) pending = null
        if (visible()) paint()
      }
    }
  }
  return { show, update }
}
