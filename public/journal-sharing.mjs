import { reachable } from './rules.mjs'

const requestEnded = '공유 요청이 종료되었습니다.'

export function createSharing({ $, audio, request, journal, active, showOverlay, open, close, toast }) {
  const banner = $('journal-request')
  const dialog = $('dialog')
  let started, myId, pending, agreed, live, board, busy = false, intent = 0
  const post = fields => request('/api/journal', { started, ...fields }, fields.type === 'close')
  const reading = () => dialog.open && $('journal') && !$('journal').classList.contains('jn-comparing')

  // Only a tab that invited or accepted may publish its private notebook.
  // A later /api/state from another tab must never opt that tab in.
  function end(notify = false) {
    const session = live?.session
    clearTimeout(live?.timer)
    live = agreed = null
    if (!session) return
    if (notify) {
      void post({ type:'close', session }).catch(() => {})
    } else {
      close()
      toast('탐사일지 공유가 끝났습니다.')
    }
  }

  function stop() {
    intent++
    clearTimeout(live?.timer)
    started = live = pending = agreed = board = null
    busy = false
    banner.hidden = true
  }

  async function sync(pair) {
    const { session, sheet, seen, sent } = pair
    const map = journal.data
    const time = performance.now()
    let delay = 95
    try {
      // Map edits produce a new immutable value. Pan, zoom and pointer motion
      // do not. One outstanding request keeps drag updates in order.
      const update = await post({ type:'sync', session, seen, cursor:sheet.cursor,
        ...(map === sent ? {} : { map }) })
      if (live !== pair) return
      if (update.ended) return end()
      pair.sent = map
      pair.seen = update.revision
      sheet.receive(update)
    } catch (error) {
      if (live !== pair) return
      if (error.status === 409) return end()
      if (error.status >= 400 && error.status < 500 && error.status !== 429) {
        close()
        end(true)
        toast(error.message)
        return
      }
      delay = 1000
    }
    if (live === pair)
      pair.timer = setTimeout(() => sync(pair), Math.max(12, delay - (performance.now() - time)))
  }

  function update(game, me) {
    started = game.started
    myId = me
    const next = game.sharing
    if (board) {
      const item = game.objects.find(o => o.id === board.id)
      if (!item || game.room.propSet !== board.layer || !reachable(game.room, game.me, item)) {
        board = null
        if ($('board-records') || $('jn-authors')) close()
      }
    }
    if (live && next?.session !== live.session) end()
    if (pending?.session !== next?.session || pending?.phase !== next?.phase) {
      if (pending && !next && pending.session === agreed) {
        if (pending.phase === 'sent') toast(requestEnded)
        agreed = null
      }
      pending = next
      banner.hidden = !next || next.phase === 'live'
      if (!banner.hidden) {
        if ($('toast').textContent === requestEnded) $('toast').hidden = true
        const incoming = next.phase === 'received'
        $('request-name').textContent = next.peer.name
        $('request-status').textContent = incoming ? '탐사일지 공유 요청' : '공유 수락 대기 중'
        $('request-accept').hidden = !incoming
        $('request-close').querySelector('span').textContent = incoming ? '거절' : '취소'
        if (incoming) audio.play('invite')
      }
    }
    // A modal makes its siblings inert. Keep the invitation operable while
    // reading a personal journal, without interrupting chat or other dialogs.
    if (!banner.hidden) {
      const holder = reading() ? dialog : $('play')
      if (banner.parentElement !== holder) holder.append(banner)
    }
    if (next?.phase === 'live' && next.session === agreed && !live) {
      const compare = () => {
        const sheet = journal.show({ peer:next.peer, me, onClose:() => end(true) })
        live = { session:agreed, sheet, seen:0 }
        void sync(live)
      }
      if (reading()) compare()
      else if (active()) showOverlay(compare)
    }
  }

  async function respond(accept) {
    if (busy || banner.hidden || (!active() && !reading()) || (accept && pending.phase !== 'received')) return
    const { session } = pending
    const attempt = ++intent
    if (!accept) agreed = null
    busy = true
    try {
      await post({ type:accept ? 'accept' : 'close', session })
      if (attempt === intent && pending?.session === session) {
        agreed = accept ? session : null
        banner.hidden = true
      }
    } catch (error) {
      if (attempt === intent) toast(error.message)
    } finally {
      if (attempt === intent) busy = false
    }
  }
  $('request-accept').onclick = () => respond(true)
  $('request-close').onclick = () => respond(false)
  function keydown(e) {
    if (banner.hidden || e.ctrlKey || e.metaKey || e.altKey || !['KeyY', 'KeyN'].includes(e.code)) return false
    e.preventDefault()
    if (!e.repeat) void respond(e.code === 'KeyY')
    return true
  }

  function chooseAuthor(authors, source) {
    open('칠판', '<div id="board-records"><h3>남겨진 탐사일지</h3><div></div></div>')
    const list = $('board-records').querySelector('div')
    async function read(peer) {
      const { map } = await post({ type:'readBoard', id:source.id, authorId:peer.id })
      if (board === source && $('dialog').open) return map
    }
    for (const peer of authors) {
      const button = document.createElement('button')
      button.className = 'secondary'
      button.textContent = peer.name
      button.onclick = async () => {
        if (busy) return
        busy = true
        try {
          const map = await read(peer)
          if (map && list.isConnected) journal.show({ peer, map, authors, read, onClose:() => { board = null } })
        } catch (error) {
          toast(error.message)
        } finally {
          busy = false
        }
      }
      list.append(button)
    }
  }

  async function interact(item, layer, record = false) {
    const match = started
    try {
      if (item.kind === 'board') {
        if (record) {
          await post({ type:'saveBoard', id:item.id, map:journal.data })
          if (started !== match) return
          audio.play('write', 'board')
          return toast('기록되었습니다.')
        }
        const { authors } = await post({ type:'readBoard', id:item.id })
        if (started !== match) return
        if (!authors.length) return toast('아직 기록이 없습니다.')
        const mine = authors.find(author => author.id === myId)
        if (mine) mine.name = '내 기록'
        board = { id:item.id, layer }
        chooseAuthor(authors, board)
      } else {
        const attempt = ++intent
        const reply = await post({ type:'invite', targetId:item.id })
        if (attempt === intent) agreed = reply.session
      }
    } catch (error) {
      if (started === match) toast(error.message)
    }
  }

  dialog.addEventListener('close', () => {
    if (!dialog.open) {
      board = null
      if (banner.parentElement === dialog) $('play').append(banner)
    }
  })
  window.addEventListener('pagehide', () => {
    if (live || board) close()
    if (agreed) void post({ type:'close', session:agreed }).catch(() => {})
    stop()
  })
  return { interact, update, keydown, stop }
}
