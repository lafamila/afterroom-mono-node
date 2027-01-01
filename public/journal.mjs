import { clamp } from './rules.mjs'
import { createMap, roomLimit } from './journal-map.mjs'
import { half, grid, ports, freePlace, fitView, zoomAt } from './journal-layout.mjs'
import { journalPage, roomHTML, linesHTML, toolsHTML, roomTools, routeTools } from './journal-view.mjs'

const storageKey = 'afterroom.journal.v1'
const origin = () => ({ x: 0, y: 0, zoom: 1 })

export function createJournal({ $, open, close, audio }) {
  let scope, map = createMap(), view = origin()
  let chosen, mode, board, plane, pins, cancelInput, anchor, resize

  // Only the match identity enters the notebook. No live room, seed or other
  // player's notes are available to the editor or included in an action.
  function start(player, lobby, started) {
    if (board) detach()
    scope = JSON.stringify([player, lobby, started])
    let saved
    try {
      const record = JSON.parse(sessionStorage.getItem(storageKey))
      if (record?.scope === scope) saved = record
    } catch {}
    map = createMap(saved?.data)
    const v = saved?.view
    view = v && [v.x, v.y, v.zoom].every(Number.isFinite) && v.zoom > 0 && v.zoom <= 2 ? v : origin()
    chosen = null
  }

  function save() {
    try { sessionStorage.setItem(storageKey, JSON.stringify({ scope, data: map.data, view })) }
    catch { /* The open game still keeps its map if browser storage is blocked. */ }
  }

  function detach() {
    cancelInput?.(false)
    cancelInput = null
    resize?.disconnect()
    resize = anchor = null
    $('journal')?.remove()
    board = plane = pins = null
  }

  window.addEventListener('blur', () => cancelInput?.())
  window.addEventListener('pagehide', () => cancelInput?.())
  $('dialog').addEventListener('close', () => {
    if (board && !$('dialog').open) detach()
  })

  function stop() {
    try { sessionStorage.removeItem(storageKey) } catch {}
    map = createMap()
    chosen = null
    detach()
  }

  function frame(rooms) {
    return fitView(rooms, board.clientWidth, board.clientHeight)
  }

  function paintView() {
    const { x, y, zoom } = view
    const cell = grid * zoom
    plane.style.transform = `scale(${zoom}) translate(${-x}px,${-y}px)`
    plane.classList.toggle('jn-overview', zoom < .62)
    board.style.setProperty('--step', cell * Math.ceil(8 / cell) + 'px')
    board.style.backgroundPosition = `calc(50% - ${x * zoom}px) calc(50% - ${y * zoom}px)`
    $('jn-scale').textContent = Math.round(zoom * 100) + '%'
    placeTools()
  }

  // Keep tap targets at screen size while their anchor moves with the paper.
  function placeTools() {
    if (!anchor || !board) return
    const bar = $('jn-context')
    const w = board.clientWidth, h = board.clientHeight, bw = bar.offsetWidth, bh = bar.offsetHeight
    const x = w / 2 + (anchor.x - view.x) * view.zoom
    const y = h / 2 + (anchor.y - view.y) * view.zoom
    const r = anchor.room ? half * view.zoom : 0
    const outside = x + r < 0 || x - r > w || y + r < 0 || y - r > h
    bar.style.visibility = outside ? 'hidden' : ''
    let left = x - bw / 2, top = y - bh - Math.max(29, 34 * view.zoom)
    if (anchor.room) {
      left = x - r
      top = y - r - bh - 7
      if (anchor.topDoor) {
        const clearance = (anchor.annotated ? 54 : 24) * view.zoom + 3
        left = Math.min(left, x - clearance - bw)
        if (x - 22 * view.zoom < bw + 5) top -= 22 * view.zoom
      }
      if (y - r < bh + 6) {
        // Keep the room number available as a drag handle at the top edge.
        const besideNumber = anchor.topDoor ? x + 25 * view.zoom : x - r + 43 * view.zoom
        if (x - r > bw + 12) left = x - r - bw - 7
        else if (besideNumber + bw <= w - 5) left = besideNumber
        else {
          left = x - r
          top = y - r + 32 * view.zoom + 5
        }
      }
    } else if (anchor.vertical) {
      const gap = Math.max(28, 51 * view.zoom)
      const fitsRight = x + gap + bw <= w - 5
      const fitsLeft = x - gap - bw >= 5
      left = fitsRight || (!fitsLeft && x < w / 2) ? x + gap : x - gap - bw
      top = y - bh / 2
      if (!fitsRight && !fitsLeft) top += (y < h / 2 ? 1 : -1) * (bh / 2 + 14 * view.zoom + 6)
    } else if (top < 5) {
      top = y + Math.max(29, 34 * view.zoom)
    }
    bar.style.left = Math.round(clamp(left, 5, w - bw - 5)) + 'px'
    bar.style.top = Math.round(clamp(top, 5, h - bh - 5)) + 'px'
  }

  function renderTools(links) {
    const bar = $('jn-context')
    const room = !mode && roomById(chosen)
    const route = plane.querySelector('.jn-route.is-selected')
    if (room) {
      const topDoor = room.doors.find(d => d.side === 'top')
      const annotated = topDoor && links.some(l => l.condition && (l.to === topDoor.id || l.from === topDoor.id))
      anchor = { x: room.x, y: room.y, room, topDoor, annotated }
      bar.className = 'jn-room-tools'
      bar.classList.toggle('jn-compact', !!topDoor)
      bar.setAttribute('aria-label', '방 편집')
      bar.innerHTML = roomTools(room)
    } else if (route) {
      const { x, y, axis } = route.dataset
      if (anchor?.link !== chosen) anchor = { link: chosen, x: +x, y: +y, vertical: axis === 'vertical' }
      bar.className = 'jn-route-tools'
      bar.setAttribute('aria-label', '경로 시간대')
      bar.innerHTML = routeTools(links.find(link => link.id === chosen))
    } else {
      anchor = null
      bar.className = ''
      bar.replaceChildren()
    }
    bar.hidden = !anchor
  }

  // Only the covered rooms need a stacking context. Keep the front room's
  // pins above the shared SVG, and the condition lines above its paper.
  function stackRooms(front) {
    const order = map.data.stack.map(roomById)
    const covered = new Set()
    for (const element of plane.querySelectorAll('.jn-room')) {
      const room = roomById(+element.dataset.room)
      const group = order.filter(r => Math.abs(r.x - room.x) < 2 * half && Math.abs(r.y - room.y) < 2 * half)
      if (group.length < 2) continue
      element.classList.add('jn-stacked')
      const top = group.find(r => r.id === front) ?? group.at(-1)
      const index = group.indexOf(room)
      if (room !== top) {
        element.style.zIndex = String(order.indexOf(room) - order.length)
        const above = group.filter((r, i) => r === top || i > index)
        for (const button of element.querySelectorAll('[data-pin]')) {
          const pin = pins.get(+button.dataset.pin)
          if (!above.some(r => Math.abs(pin.x - r.x) <= half && Math.abs(pin.y - r.y) <= half)) continue
          button.hidden = true
          covered.add(pin.id)
        }
      }
      const next = group.at(index - 1)
      const button = document.createElement('button')
      button.type = 'button'
      button.className = 'jn-stack'
      button.dataset.action = 'stack'
      button.dataset.next = next.id
      button.title = '겹친 방 바꾸기 · 방 ' + next.number
      button.setAttribute('aria-label', button.title)
      button.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 8l10-5 10 5-10 5zM2 12l10 5 10-5M2 16l10 5 10-5"/></svg>' + group.length
      element.append(button)
    }
    return covered
  }

  function render(front = undefined) {
    const { rooms, links } = map.data
    const empty = !rooms.length
    const root = $('journal')
    pins = ports(rooms)
    const add = $('jn-new')
    root.classList.toggle('jn-empty', empty)
    $('jn-intro').hidden = !empty
    const holder = $(empty ? 'jn-intro' : 'jn-head')
    if (add.parentElement !== holder) holder.append(add)
    add.disabled = rooms.length >= roomLimit
    $('jn-stats').textContent = '방 ' + rooms.length + '  ·  연결 ' + links.length
    root.querySelector('[data-action=undo]').disabled = !map.canUndo
    root.querySelector('[data-action=redo]').disabled = !map.canRedo
    $('jn-zoom').hidden = empty
    $('jn-picker').hidden = mode !== 'object'
    for (const el of [board, $('jn-head'), $('jn-foot')]) el.inert = mode === 'object'
    plane.innerHTML = rooms.map(r => roomHTML(r, pins, chosen, mode === 'door')).join('')
    const covered = stackRooms(front ?? pins.get(chosen)?.room.id ?? chosen)
    const visible = links.filter(l => !covered.has(l.from) && !covered.has(l.to))
    plane.insertAdjacentHTML('beforeend', linesHTML(rooms, visible, pins, chosen))
    $('jn-actions').innerHTML = toolsHTML(map.data, pins, chosen, mode === 'door')
    renderTools(visible)
    paintView()
  }

  function select(id, nextMode = '') {
    chosen = id
    mode = nextMode
    render()
  }

  function edited(id) {
    save()
    select(id)
    audio.play('write', 'notebook', 0, .28)
  }

  function addRoom() {
    const { rooms } = map.data
    const p = freePlace(rooms, view, board.clientHeight > board.clientWidth)
    const id = map.addRoom(p.x, p.y)
    if (!id) return
    // The first room brings the footer back into the available paper area.
    if (!rooms.length) $('journal').classList.remove('jn-empty')
    const all = frame(map.data.rooms)
    view = all.zoom >= .7 || rooms.length < 2 ? all : frame([p])
    edited(id)
  }

  const roomById = id => map.data.rooms.find(r => r.id === id)

  // The centre of a long route may be on another part of the sheet.
  function nearRoutePoint(x, y, limit) {
    if (!anchor?.link) return
    if ($('jn-context').style.visibility !== 'hidden' && Math.hypot(x - anchor.x, y - anchor.y) * view.zoom <= limit) return
    Object.assign(anchor, { x, y })
    placeTools()
  }

  function choosePin(id) {
    const a = pins.get(chosen), b = pins.get(id)
    if (a === b) return select(b.room.id)
    if (a && !(a.kind && b.kind)) {
      const from = b.kind ? b : a, to = b.kind ? a : b
      const link = map.connect(from.id, to.id)
      if (link) {
        edited(link)
        nearRoutePoint(b.x, b.y, 120)
        return
      }
    }
    select(id)
  }

  function remove() {
    const parent = pins.get(chosen)?.room.id
    if (map.remove(chosen)) edited(parent ?? null)
  }

  function cancel() {
    select(mode ? chosen : pins.get(chosen)?.room.id ?? null)
  }

  function scale(factor) {
    return clamp(view.zoom * factor, Math.min(.35, frame(map.data.rooms).zoom), 2)
  }

  function zoom(factor, anchor = undefined) {
    view = zoomAt(view, scale(factor), anchor)
    paintView()
    save()
  }

  function action(name) {
    if (name === 'room') return addRoom()
    if (name === 'undo' || name === 'redo') {
      if (map[name]()) edited(null)
    } else if (name === 'fit') {
      view = frame(map.data.rooms)
      paintView()
      save()
    } else if (name === 'in' || name === 'out') zoom(name === 'in' ? 1.2 : 1 / 1.2)
    else if (name === 'remove') remove()
    else if (name === 'cancel') cancel()
    else if (name === 'door' || name === 'object') {
      const room = roomById(chosen)
      if (name === 'door') {
        const limit = half + 30
        if ((Math.abs(room.x - view.x) + limit) * view.zoom > board.clientWidth / 2 ||
            (Math.abs(room.y - view.y) + limit) * view.zoom > board.clientHeight / 2 || view.zoom < .6)
          view = frame([room])
      }
      select(chosen, name)
      if (name === 'object') $('jn-picker').querySelector('[data-kind]').focus({ preventScroll: true })
    }
  }

  function click(target, at = null) {
    const control = target.closest('button, [data-link]')
    if (!control) {
      if (target === $('jn-picker')) return cancel()
      if (board.contains(target)) select(null)
      return
    }
    const d = control.dataset
    if (d.action === 'stack') {
      // Reveal a covered destination without losing a pending connection.
      if (pins.has(chosen)) return render(+d.next)
      return select(+d.next)
    }
    if (d.action) return action(d.action)
    const box = control.closest('.jn-room')
    if (box && view.zoom < .62 && !mode) {
      const room = roomById(+box.dataset.room)
      const detail = frame([room])
      if (detail.zoom > view.zoom) {
        view = detail
        save()
        return select(pins.has(chosen) ? chosen : room.id)
      }
    }
    if (d.kind || d.side) {
      const id = d.kind ? map.addObject(chosen, d.kind) : map.addDoor(chosen, d.side)
      if (id) edited(chosen)
    } else if ('condition' in d) {
      const clear = control.closest('.jn-route-tools') && control.getAttribute('aria-pressed') === 'true'
      if (map.setCondition(chosen, clear ? '' : d.condition)) edited(chosen)
    } else if (d.link) {
      select(+d.link)
      if (at) nearRoutePoint(view.x + at.x / view.zoom, view.y + at.y / view.zoom, 45)
    } else if (d.pin) choosePin(+d.pin)
    else if (control.matches('.jn-box')) select(+control.parentElement.dataset.room)
  }

  function keydown(e) {
    if (e.isComposing || e.altKey || e.repeat) return
    if (e.code === 'Escape' && cancelInput?.()) {
      e.preventDefault()
      return
    }
    if (e.ctrlKey || e.metaKey) {
      if (!['KeyZ', 'KeyY'].includes(e.code)) return
      e.preventDefault()
      cancelInput?.()
      action(e.code === 'KeyY' || e.shiftKey ? 'redo' : 'undo')
    } else if (e.code === 'KeyM' || e.code === 'Escape') {
      e.preventDefault()
      if (mode && e.code === 'Escape') cancel()
      else {
        cancelInput?.(false)
        close()
      }
    } else if ((e.code === 'Backspace' || e.code === 'Delete') && !mode) {
      e.preventDefault()
      if (cancelInput?.()) return
      remove()
    } else if (['Enter', 'Space'].includes(e.code) && e.target.matches('[data-link]')) {
      e.preventDefault()
      click(e.target)
    }
  }

  function bindInput() {
    const fingers = new Map()
    let drag, moved, pinch, frameId
    const span = () => {
      const [a, b] = fingers.values()
      return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, length: Math.hypot(a.x - b.x, a.y - b.y) || 1 }
    }
    const point = e => {
      const rect = board.getBoundingClientRect()
      return { x: e.clientX - rect.left - rect.width / 2, y: e.clientY - rect.top - rect.height / 2 }
    }

    // The grab point stays under the pointer as the paper scrolls beneath it.
    function position(p) {
      return {
        x: drag.room.x + (p.x - drag.start.x) / view.zoom + view.x - drag.view.x,
        y: drag.room.y + (p.y - drag.start.y) / view.zoom + view.y - drag.view.y,
      }
    }
    function edge(value, size) {
      return Math.sign(value) * clamp((Math.abs(value) - size / 2 + 32) / 32, 0, 1)
    }
    function preview(time) {
      frameId = null
      if (!drag?.room || !board.isConnected || !$('dialog').open) return
      const p = fingers.get(drag.id)
      const vx = edge(p.x, board.clientWidth), vy = edge(p.y, board.clientHeight)
      if (vx || vy) {
        const step = .45 * clamp(time - drag.time, 0, 50) / view.zoom
        view = { x: view.x + vx * step, y: view.y + vy * step, zoom: view.zoom }
        paintView()
        frameId = requestAnimationFrame(preview)
      }
      drag.time = time
      const { x, y } = position(p)
      drag.element.style.left = x - half + 'px'
      drag.element.style.top = y - half + 'px'
      const { rooms, links } = map.data
      if (!links.length) return
      const next = rooms.map(r => r === drag.room ? { ...r, x, y } : r)
      plane.querySelector('.jn-lines').outerHTML = linesHTML(next, links, ports(next), chosen)
    }

    function resetDrag(redraw) {
      cancelAnimationFrame(frameId)
      frameId = null
      if (moved && drag?.room) {
        view = drag.view
        if (redraw) render()
      }
      drag = null
    }
    cancelInput = (redraw = true) => {
      if (!fingers.size) return false
      for (const id of fingers.keys()) if (board.hasPointerCapture(id)) board.releasePointerCapture(id)
      fingers.clear()
      resetDrag(redraw)
      pinch = null
      moved = true
      return true
    }

    $('journal').onclick = e => {
      if (fingers.size || (moved && e.detail && board.contains(e.target))) return
      click(e.target, e.detail && e.target.closest('.jn-route') ? point(e) : null)
    }
    board.onwheel = e => {
      if (!map.data.rooms.length) return
      e.preventDefault()
      if (fingers.size) return
      zoom(Math.exp(-clamp(e.deltaY, -140, 140) * .002), point(e))
    }
    board.onpointerdown = e => {
      if (e.button) return
      if (!fingers.size) moved = false
      if (!map.data.rooms.length) return
      const p = point(e)
      fingers.set(e.pointerId, p)
      const target = e.target.closest('button, [data-link]') ?? board
      if (fingers.size > 1) {
        for (const id of fingers.keys()) board.setPointerCapture(id)
        resetDrag(true)
        moved = true
        pinch = span()
        return
      }
      target.setPointerCapture(e.pointerId)
      // A line over a room is still selectable with a tap, but a drag should
      // pick up the paper underneath it rather than pan the entire map.
      const element = target.closest('.jn-room') ?? (target.hasAttribute('data-link')
        ? document.elementsFromPoint(e.clientX, e.clientY).find(el => el.matches('.jn-room')) : null)
      const room = element && !mode && !target.matches('.jn-stack') ? roomById(+element.dataset.room) : null
      drag = { id: e.pointerId, start: p, room, element, view }
    }

    board.onpointermove = e => {
      if (!fingers.has(e.pointerId)) return
      const p = point(e)
      fingers.set(e.pointerId, p)
      if (pinch && fingers.size === 2) {
        const next = span()
        view = zoomAt(view, scale(next.length / pinch.length), pinch, next)
        pinch = next
        return paintView()
      }
      if (!drag) return
      const dx = p.x - drag.start.x, dy = p.y - drag.start.y
      if (!moved) {
        if (Math.hypot(dx, dy) < 5) return
        moved = true
        board.setPointerCapture(e.pointerId)
        if (drag.room) {
          drag.time = performance.now()
          drag.element.style.zIndex = ''
          drag.element.classList.add('jn-dragging')
        }
      }
      if (!drag.room) {
        view = { x: drag.view.x - dx / view.zoom, y: drag.view.y - dy / view.zoom, zoom: view.zoom }
        return paintView()
      }
      frameId ??= requestAnimationFrame(preview)
    }

    board.onpointerup = e => {
      if (!board?.isConnected || !$('dialog').open) return cancelInput?.(false)
      if (!fingers.delete(e.pointerId)) return
      cancelAnimationFrame(frameId)
      frameId = null
      if (moved && drag?.room) {
        const { id } = drag.room
        const p = position(point(e))
        // Snap only on release, within three screen pixels of another centre.
        const snap = map.data.rooms.find(r => r.id !== id && Math.hypot(p.x - r.x, p.y - r.y) * view.zoom <= 3)
        const { x, y } = snap ?? p
        if (map.move(id, Math.round(x), Math.round(y))) edited(id)
        else render()
      } else if (moved) save()
      drag = pinch = null
    }
    board.onpointercancel = e => {
      if (fingers.has(e.pointerId)) cancelInput()
    }
    board.onlostpointercapture = e => {
      // Capture also changes deliberately from an individual pin to the board.
      if (fingers.has(e.pointerId) && !board.hasPointerCapture(e.pointerId)) cancelInput()
    }
  }

  function show() {
    if (board) detach()
    open('탐사 수첩', journalPage)
    $('jn-title').append($('content').querySelector('h2'))
    board = $('jn-board')
    plane = $('jn-plane')
    resize = new ResizeObserver(placeTools)
    resize.observe(board)
    bindInput()
    select(chosen)
    audio.play('pickup', 'notebook', 0, .5)
  }
  return { start, show, stop, keydown }
}
