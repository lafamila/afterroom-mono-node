import { clamp } from './rules.mjs'
import { fitView, half, zoomAt } from './journal-layout.mjs'
import { comparisonPage, drawPaper, paintPaper, previewDrag } from './journal-view.mjs'

// The second page is a projection. Its viewport belongs to this reader, and
// none of its elements are ever passed to the local editor's click handler.
export function comparePages($, options, ownView, centerOwn, toast) {
  const { me, peer, authors, onClose } = options
  const own = $('jn-board')
  const root = $('journal')
  root.classList.add('jn-comparing')
  own.insertAdjacentHTML('beforebegin', comparisonPage)
  $('jn-mine').append(own, $('jn-zoom'))
  const board = $('jn-peer-board'), plane = $('jn-peer-plane')
  const empty = $('jn-peer-empty'), writers = $('jn-authors')
  const marker = document.createElement('div')
  marker.className = 'jn-cursor'
  marker.hidden = true
  marker.innerHTML = '<svg viewBox="0 0 22 26" aria-hidden="true"><path d="M1 1L20 15L11 16L6 24Z"/></svg><span></span>'
  marker.querySelector('span').textContent = peer.name
  const locate = document.createElement('button')
  locate.className = 'jn-locate'
  locate.setAttribute('aria-label', peer.name + ' 커서로 이동')
  locate.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12h15m-6-6 6 6-6 6"/></svg>'
  locate.onpointerdown = e => e.stopPropagation()
  locate.onclick = e => {
    e.stopPropagation()
    if (!remote) return
    if (remote.ownerId === me) centerOwn(remote.x, remote.y)
    else paint({ ...view, x:remote.x, y:remote.y })
  }
  marker.append(locate)
  let data, view, front, remote, point, dragging, movedAt = 0
  $('jn-peer-name').textContent = peer.name
  $('jn-source').textContent = authors ? '칠판 기록' : '실시간'
  $('jn-source').classList.toggle('jn-live', !authors)
  empty.textContent = '일지를 펼치는 중…'
  $('jn-peer-zoom').hidden = true

  function positionCursor() {
    if (!remote) {
      marker.hidden = true
      return
    }
    const here = remote.ownerId === me
    const paper = here ? own : board
    const camera = here ? ownView() : view
    if (!camera) return
    if (marker.parentElement !== paper) paper.append(marker)
    const w = paper.clientWidth, h = paper.clientHeight
    const dx = (remote.x - camera.x) * camera.zoom, dy = (remote.y - camera.y) * camera.zoom
    const outside = Math.abs(dx) > w / 2 || Math.abs(dy) > h / 2
    const fraction = outside ? Math.max(1, Math.abs(dx) / (w / 2 - 20), Math.abs(dy) / (h / 2 - 20)) : 1
    const x = w / 2 + dx / fraction, y = h / 2 + dy / fraction
    marker.hidden = false
    locate.hidden = !outside
    marker.classList.toggle('jn-outside', outside)
    if (outside) locate.style.setProperty('--bearing', Math.atan2(dy, dx) + 'rad')
    marker.style.transform = 'translate(' + x + 'px,' + y + 'px)'
    marker.classList.toggle('jn-flip-x', w - x < 105)
    marker.classList.toggle('jn-flip-y', h - y < 43)
  }

  const fit = rooms => fitView(rooms, board.clientWidth, board.clientHeight)
  function paint(next) {
    view = next
    paintPaper(board, plane, view, $('jn-peer-scale'))
    positionCursor()
  }

  function draw(drag, redraw = false) {
    // Restore the previous preview before moving another object in the same room.
    const changed = dragging?.id !== drag?.id || dragging?.objectId !== drag?.objectId
    if (redraw || changed) drawPaper(plane, data, null, false, drag?.id ?? front)
    else if (dragging?.x === drag?.x && dragging?.y === drag?.y) return
    dragging = drag
    if (!drag) return
    const room = plane.querySelector('[data-room="' + drag.id + '"]')
    const element = drag.objectId ? room?.querySelector('.jn-object[data-pin="' + drag.objectId + '"]') : room
    if (!element) return
    element.classList.add('jn-dragging')
    previewDrag(plane, element, data, drag, null)
  }

  function receive({ map, cursor = null }) {
    if (cursor && (cursor.ownerId !== remote?.ownerId || cursor.x !== remote.x || cursor.y !== remote.y))
      movedAt = performance.now()
    marker.classList.toggle('jn-idle', !!cursor && performance.now() - movedAt > 1500)
    remote = cursor
    if (map) {
      const first = !data?.rooms.length
      data = map
      empty.hidden = !!data.rooms.length
      empty.textContent = '아직 기록이 없습니다.'
      $('jn-peer-zoom').hidden = !data.rooms.length
      if (first || !data.rooms.length) paint(fit(data.rooms))
    }
    if (data) draw(cursor?.drag, !!map)
    positionCursor()
  }

  if (authors?.length > 1) {
    $('jn-peer-name').hidden = true
    writers.hidden = false
    for (const author of authors) writers.add(new Option(author.name, author.id))
    writers.value = peer.id
    let selected = peer
    writers.onchange = async () => {
      const next = authors.find(a => a.id === writers.value)
      writers.disabled = true
      try {
        const map = await options.read(next)
        if (!map || !board.isConnected) return
        selected = next
        data = front = null
        receive({ map })
      } catch (error) {
        writers.value = selected.id
        toast(error.message)
      } finally {
        writers.disabled = false
      }
    }
  }
  if (options.map) receive(options)

  function zoom(factor, anchor = undefined, next = anchor) {
    if (!data?.rooms.length) return
    const level = clamp(view.zoom * factor, Math.min(.35, fit(data.rooms).zoom), 2)
    paint(zoomAt(view, level, anchor, next))
  }

  function click(target) {
    const control = target.closest('button')
    if (!control) {
      const box = target.closest('.jn-room')
      if (!box || !data) return
      const room = data.rooms.find(r => r.id === +box.dataset.room)
      const detail = Math.min(1.1, Math.min(board.clientWidth, board.clientHeight) / (2 * half + 34))
      if (room && view.zoom < detail) paint({ x:room.x, y:room.y, zoom:detail })
      return
    }
    const { action, next } = control.dataset
    if (action === 'fit') paint(fit(data.rooms))
    if (action === 'in' || action === 'out') zoom(action === 'in' ? 1.2 : 1 / 1.2)
    if (action === 'stack') {
      front = +next
      draw(dragging, true)
    }
  }

  return {
    board, paint, zoom, receive, click, onClose, positionCursor,
    get view() { return view },
    get cursor() {
      if (!point || point.until < performance.now()) return null
      const camera = point.mine ? ownView() : view
      if (!camera) return null
      const { x, y, drag } = point
      return { ownerId:point.mine ? me : peer.id, x:camera.x + x / camera.zoom,
        y:camera.y + y / camera.zoom, ...(point.mine && drag ? { drag } : {}) }
    },
    point(mine, at = null, drag = null, linger = false) {
      if (authors) return
      if (at) point = { ...at, mine, drag, until:linger ? performance.now() + 1200 : Infinity }
      else if (point?.mine === mine) point = null
    },
  }
}
