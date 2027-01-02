import { clamp } from './rules.mjs'
import { comparePages } from './journal-comparison.mjs'
import { createMap, roomLimit, objectLimit, objectStates } from './journal-map.mjs'
import { half, freePlace, fitView, zoomAt } from './journal-layout.mjs'
import { insideRoom, numberTab, objectPoint } from './journal-floor.mjs'
import { journalPage, drawPaper, paintPaper, previewDrag, toolsHTML,
  roomTools, routeTools, stateTools, pickerHTML } from './journal-view.mjs'

const storageKey = 'afterroom.journal.v1'
const origin = () => ({ x: 0, y: 0, zoom: 1 })

export function createJournal({ $, open, close, audio, toast }) {
  let scope, map = createMap(), view = origin()
  let chosen, mode, board, plane, pins, foremost, cancelInput, anchor, resize, comparison, personalView

  // Peer pages and cursors stay out of the editor's history and local save.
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
    try { sessionStorage.setItem(storageKey, JSON.stringify({ scope, data: map.data, view: personalView ?? view })) }
    catch { /* The open game still keeps its map if browser storage is blocked. */ }
  }

  function detach() {
    cancelInput?.(false)
    cancelInput = null
    if (comparison) {
      view = personalView
      comparison.onClose()
      comparison = personalView = null
    }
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
    paintPaper(board, plane, view, $('jn-scale'))
    comparison?.positionCursor()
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
        else if (x + r + bw + 12 <= w) left = x + r + 7
        else if (comparison && view.zoom < .55) top = y + r + 7
        else if (besideNumber + bw <= w - 5) left = besideNumber
        else {
          left = x - r
          top = y - r + 32 * view.zoom + 5
        }
      }
    } else if (anchor.item) {
      // Keep the next tap free to connect a door, even near a wall.
      const gap = anchor.item.size * view.zoom / 2 + 9
      const positions = [[left,y-gap-bh],[left,y+gap],[x+gap,y-bh/2],[x-gap-bw,y-bh/2]]
      let best = Infinity
      for (const [a,b] of positions) {
        const l = clamp(a,5,w-bw-5), t = clamp(b,5,h-bh-5)
        let cost = Math.abs(l-a)+Math.abs(t-b)
        for (const p of anchor.marks) {
          const u = x+(p.x-anchor.x)*view.zoom, v = y+(p.y-anchor.y)*view.zoom
          const margin = (p.size ?? 38)*view.zoom/2
          if (u+margin>l && u-margin<l+bw && v+margin>t && v-margin<t+bh)
            cost += p.id === chosen ? 10000 : p.kind ? 20 : 1000
        }
        if (cost < best) { best = cost; left = l; top = t }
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

  function renderTools({visible:links, labels}) {
    const bar = $('jn-context')
    const room = !mode && roomById(chosen)
    const item = !mode && pins.get(chosen)
    const route = plane.querySelector('.jn-route.is-selected')
    if (room) {
      const topDoor = room.doors.find(d => d.side === 'top')
      const annotated = topDoor && links.some(l => l.condition && (l.to === topDoor.id || l.from === topDoor.id))
      anchor = { x: room.x, y: room.y, room, topDoor, annotated }
      bar.className = 'jn-room-tools'
      bar.classList.toggle('jn-compact', !!topDoor)
      bar.setAttribute('aria-label', '방 편집')
      bar.innerHTML = roomTools(room)
    } else if (item?.kind && objectStates(item.kind).length) {
      const tabs = map.data.rooms.map(r => {
        const tab = numberTab(r)
        return { x:r.x+tab.x, y:r.y+tab.y, size:32 }
      })
      anchor = { x:item.x, y:item.y, item, marks:[...pins.values(), ...labels, ...tabs] }
      bar.className = 'jn-state-tools'
      bar.setAttribute('aria-label', '사물 현재 상태')
      bar.innerHTML = stateTools(item)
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

  function render(front = undefined) {
    const { rooms, links } = map.data
    const empty = !rooms.length
    const root = $('journal')
    const add = $('jn-new')
    root.classList.toggle('jn-empty', empty && !comparison)
    $('jn-intro').hidden = !empty
    const holder = $(empty ? 'jn-intro' : 'jn-head')
    if (add.parentElement !== holder) holder.append(add)
    add.disabled = rooms.length >= roomLimit
    $('jn-stats').textContent = '방 ' + rooms.length + '  ·  연결 ' + links.length
    root.querySelector('[data-action=undo]').disabled = !map.canUndo
    root.querySelector('[data-action=redo]').disabled = !map.canRedo
    $('jn-zoom').hidden = empty
    const choosing = mode === 'object' || mode === 'room'
    const picker = $('jn-picker')
    picker.hidden = !choosing
    if (choosing) picker.innerHTML = pickerHTML(mode)
    else picker.replaceChildren()
    for (const el of [board, $('jn-head'), $('jn-foot'), $('jn-peer'), $('jn-zoom')]) {
      if (el) el.inert = choosing
    }
    const paper = drawPaper(plane, map.data, chosen, mode === 'door', front)
    pins = paper.pins
    foremost = paper.foremost
    $('jn-actions').innerHTML = toolsHTML(map.data, pins, chosen, mode === 'door')
    renderTools(paper)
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

  function addRoom(shape) {
    const { rooms } = map.data
    const p = freePlace(rooms, view, board.clientHeight > board.clientWidth)
    const id = map.addRoom(p.x, p.y, shape)
    if (!id) return
    // The first room brings the footer back into the available paper area.
    if (!rooms.length) $('journal').classList.remove('jn-empty')
    const all = frame(map.data.rooms)
    view = all.zoom >= .7 || rooms.length < 2 ? all : frame([p])
    edited(id)
  }

  const roomById = id => map.data.rooms.find(r => r.id === id)

  function roomAt(p) {
    const contains = room => room && insideRoom(room,p.x-room.x,p.y-room.y)
    const active = roomById(foremost)
    if (contains(active)) return active
    return [...map.data.stack].reverse().map(roomById).find(contains)
  }

  function moveItem(item, room, x, y) {
    const drop = objectPoint(room,x,y,pins,item.id)
    if (!drop || !map.moveObject(item.id,room.id,drop.x,drop.y)) return false
    edited(item.id)
    return true
  }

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
    if (name === 'room' || name === 'object') {
      select(chosen, name)
      $('jn-picker').querySelector('[data-kind],[data-shape]').focus({preventScroll:true})
      return
    }
    if (name === 'undo' || name === 'redo') {
      if (map[name]()) edited(null)
    } else if (name === 'fit') {
      view = frame(map.data.rooms)
      paintView()
      save()
    } else if (name === 'in' || name === 'out') zoom(name === 'in' ? 1.2 : 1 / 1.2)
    else if (name === 'remove') remove()
    else if (name === 'cancel') cancel()
    else if (name === 'door') {
      const room = roomById(chosen)
      const limit = half + 30
      if ((Math.abs(room.x - view.x) + limit) * view.zoom > board.clientWidth / 2 ||
          (Math.abs(room.y - view.y) + limit) * view.zoom > board.clientHeight / 2 || view.zoom < .6)
        view = frame([room])
      select(chosen, name)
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
    if (d.shape) return addRoom(d.shape)
    if (d.state) {
      const value = pins.get(chosen)?.state === d.state ? '' : d.state
      if (map.setObjectState(chosen, value)) edited(chosen)
      return
    }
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
    if (e.target.closest?.('#jn-peer') && e.code !== 'Escape' && e.code !== 'KeyM') return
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
    } else if (!mode && e.code.startsWith('Arrow') && pins.get(chosen)?.kind) {
      e.preventDefault()
      if (cancelInput?.()) return
      const item = pins.get(chosen)
      const step = e.shiftKey ? 10 : 1
      const dx = (e.code === 'ArrowRight' ? 1 : e.code === 'ArrowLeft' ? -1 : 0) * step
      const dy = (e.code === 'ArrowDown' ? 1 : e.code === 'ArrowUp' ? -1 : 0) * step
      if (moveItem(item,item.room,item.x-item.room.x+dx,item.y-item.room.y+dy))
        plane.querySelector('.jn-object.is-selected')?.focus({preventScroll:true})
    } else if ((e.code === 'Backspace' || e.code === 'Delete') && !mode) {
      e.preventDefault()
      if (cancelInput?.()) return
      remove()
    } else if (['Enter', 'Space'].includes(e.code) && e.target.matches('[data-link]')) {
      e.preventDefault()
      click(e.target)
    }
  }

  function bindInput(other = null) {
    const surface = other?.board ?? board
    const sheet = other ? $('jn-peer') : $('journal')
    const camera = () => other?.view ?? view
    const track = (at = null, drag = null, linger = false) => comparison?.point(!other, at, drag, linger)
    const fingers = new Map()
    let drag, moved, pinch, frameId
    const span = () => {
      const [a, b] = fingers.values()
      return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, length: Math.hypot(a.x - b.x, a.y - b.y) || 1 }
    }
    const point = e => {
      const rect = surface.getBoundingClientRect()
      return { x: e.clientX - rect.left - rect.width / 2, y: e.clientY - rect.top - rect.height / 2 }
    }

    // The grab point stays under the pointer as the paper scrolls beneath it.
    function position(p) {
      const origin = drag.item ?? drag.room
      return {
        x: origin.x + (p.x - drag.start.x) / view.zoom + view.x - drag.view.x,
        y: origin.y + (p.y - drag.start.y) / view.zoom + view.y - drag.view.y,
      }
    }
    function edge(value, size) {
      return Math.sign(value) * clamp((Math.abs(value) - size / 2 + 32) / 32, 0, 1)
    }
    function preview(time) {
      frameId = null
      if (!drag?.room || !surface.isConnected || !$('dialog').open) return
      const p = fingers.get(drag.id)
      const vx = edge(p.x, surface.clientWidth), vy = edge(p.y, surface.clientHeight)
      if (vx || vy) {
        const step = .45 * clamp(time - drag.time, 0, 50) / view.zoom
        view = { x: view.x + vx * step, y: view.y + vy * step, zoom: view.zoom }
        paintView()
        frameId = requestAnimationFrame(preview)
      }
      drag.time = time
      const moving = { id:drag.room.id, ...position(p), ...(drag.item ? {objectId:drag.item.id} : {}) }
      track(p, moving)
      previewDrag(plane, drag.element, map.data, moving, chosen)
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
    function cancelGestures(redraw = true) {
      track()
      if (!fingers.size) return false
      for (const id of fingers.keys()) if (surface.hasPointerCapture(id)) surface.releasePointerCapture(id)
      fingers.clear()
      resetDrag(redraw)
      pinch = null
      moved = true
      return true
    }

    sheet.onclick = e => {
      if (other) e.stopPropagation()
      if (fingers.size || (moved && e.detail && surface.contains(e.target))) return
      if (other) return other.click(e.target)
      click(e.target, e.detail && e.target.closest('.jn-route') ? point(e) : null)
    }
    surface.onwheel = e => {
      if (other ? !other.view : !map.data.rooms.length) return
      e.preventDefault()
      if (fingers.size) return
      const factor = Math.exp(-clamp(e.deltaY, -140, 140) * .002)
      if (other) other.zoom(factor, point(e))
      else zoom(factor, point(e))
      track(point(e))
    }
    surface.onpointerdown = e => {
      if (e.button) return
      if (!fingers.size) moved = false
      const p = point(e)
      track(p)
      if (other ? !other.view : !map.data.rooms.length) return
      fingers.set(e.pointerId, p)
      const target = e.target.closest(other ? 'button, .jn-room' : 'button, [data-link]') ?? surface
      if (fingers.size > 1) {
        for (const id of fingers.keys()) surface.setPointerCapture(id)
        resetDrag(true)
        moved = true
        pinch = span()
        return
      }
      target.setPointerCapture(e.pointerId)
      // A line over a room is still selectable with a tap, but a drag should
      // pick up the paper underneath it rather than pan the entire map.
      const element = target.closest('.jn-room') ?? (target.hasAttribute('data-link')
        ? document.elementsFromPoint(e.clientX, e.clientY).find(el => el.matches('.jn-box'))?.closest('.jn-room') : null)
      const room = !other && element && !mode && !target.matches('.jn-stack') ? roomById(+element.dataset.room) : null
      const item = room && target.matches('.jn-object') ? pins.get(+target.dataset.pin) : null
      drag = { id:e.pointerId, start:p, room, item, element:item ? target : element, view:camera() }
    }

    surface.onpointermove = e => {
      const p = point(e)
      if (!fingers.has(e.pointerId)) return track(p)
      if (!drag?.room || !moved) track(p)
      fingers.set(e.pointerId, p)
      if (pinch && fingers.size === 2) {
        const next = span()
        const factor = next.length / pinch.length
        if (other) other.zoom(factor, pinch, next)
        else {
          view = zoomAt(view, scale(factor), pinch, next)
          paintView()
        }
        pinch = next
        return track(next)
      }
      if (!drag) return
      const dx = p.x - drag.start.x, dy = p.y - drag.start.y
      if (!moved) {
        if (Math.hypot(dx, dy) < 5) return
        moved = true
        surface.setPointerCapture(e.pointerId)
        if (drag.room) {
          drag.time = performance.now()
          drag.element.style.zIndex = ''
          drag.element.classList.add('jn-dragging')
        }
      }
      if (!drag.room) {
        const { x, y, zoom } = drag.view
        const next = { x:x - dx / zoom, y:y - dy / zoom, zoom }
        if (other) return other.paint(next)
        view = next
        return paintView()
      }
      frameId ??= requestAnimationFrame(preview)
    }

    surface.onpointerup = e => {
      if (!surface.isConnected || !$('dialog').open) return cancelGestures(false)
      track(point(e), null, e.pointerType !== 'mouse')
      if (!fingers.delete(e.pointerId)) return
      cancelAnimationFrame(frameId)
      frameId = null
      if (moved && drag?.item) {
        const p = position(point(e))
        const destination = roomAt(p)
        if (destination && (destination === drag.room || destination.objects.length < objectLimit)) {
          if (!moveItem(drag.item,destination,p.x-destination.x,p.y-destination.y)) render()
        } else {
          view = drag.view
          render()
          if (destination) toast('이 방에는 사물을 더 놓을 수 없습니다.')
        }
      } else if (moved && drag?.room) {
        const { id } = drag.room
        const p = position(point(e))
        // Snap only on release, within three screen pixels of another centre.
        const snap = map.data.rooms.find(r => r.id !== id && Math.hypot(p.x - r.x, p.y - r.y) * view.zoom <= 3)
        const { x, y } = snap ?? p
        if (map.move(id, Math.round(x), Math.round(y))) edited(id)
        else render()
      } else if (moved && !other) save()
      drag = pinch = null
    }
    surface.onpointerleave = e => {
      if (e.pointerType === 'mouse' && !fingers.size) track()
    }
    surface.onpointercancel = e => {
      if (fingers.has(e.pointerId)) cancelGestures()
    }
    surface.onlostpointercapture = e => {
      // Capture also changes deliberately from an individual pin to the surface.
      if (fingers.has(e.pointerId) && !surface.hasPointerCapture(e.pointerId)) cancelGestures()
    }
    return cancelGestures
  }

  function show(options = undefined) {
    if (board) detach()
    open(options ? '탐사일지 비교' : '탐사일지', journalPage)
    $('jn-title').append($('content').querySelector('h2'))
    board = $('jn-board')
    plane = $('jn-plane')
    if (options) {
      personalView = view
      comparison = comparePages($, options, () => view, (x, y) => {
        view = { ...view, x, y }
        paintView()
      }, toast)
      view = frame(map.data.rooms)
    }
    resize = new ResizeObserver(() => {
      placeTools()
      comparison?.positionCursor()
    })
    resize.observe(board)
    const cancelOwn = bindInput()
    const cancelOther = comparison && bindInput(comparison)
    cancelInput = redraw => {
      const other = cancelOther?.(redraw)
      return cancelOwn(redraw) || other
    }
    select(chosen)
    audio.play('pickup', 'notebook', 0, .5)
    return comparison
  }
  return { start, show, stop, keydown, get data() { return map.data } }
}
