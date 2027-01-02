import { kinds } from './rules.mjs'
import { objectIcon } from './journal-art.mjs'
import { doorLimit, objectLimit, conditions, objectStates, routeEras } from './journal-map.mjs'
import { grid, half, ports, walls, trace } from './journal-layout.mjs'
import { insideRoom, outline, roomsOverlap } from './journal-floor.mjs'
import { roomShapes } from './room-shapes.mjs'

const symbols = {
  plus: 'M5 12h14M12 5v14', minus: 'M5 12h14',
  undo: 'M9 4 3 10l6 6M3 10h11q7 0 7 6v3',
  redo: 'm15 4 6 6-6 6m6-6H10q-7 0-7 6v3',
  fit: 'M8 4H4v4m12-4h4v4M4 16v4h4m12-4v4h-4M9 9h6v6H9z',
  door: 'M3 21h18M5 21V3h13v18M5 3l9 3v15M11 13h.2',
  object: 'M3 7l9-5 9 5v10l-9 5-9-5zM3 7l9 5 9-5M12 12v10M8 4.5l9 5',
  trash: 'M3 6h18m-13 0 1-3h6l1 3M6 6l1 15h10l1-15M10 10v7m4-7v7',
  cross: 'm6 6 12 12M6 18 18 6', check: 'm4 12 5 5L20 6',
}
const icon = name => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${symbols[name]}"/></svg>`
const tool = (action, name, glyph = action) =>
  `<button type="button" data-action="${action}" aria-label="${name}" title="${name}">${icon(glyph)}</button>`

const palette = Object.entries(kinds).map(([kind, spec]) =>
  `<button data-kind="${kind}">${objectIcon(kind)}${spec.name}</button>`).join('')

const shapeNames = {rect:'사각형',cross:'십자형',left:'왼쪽 돌출형',top:'위쪽 돌출형'}
const plans = Object.fromEntries(roomShapes.map(shape => {
  const { corners, left, right } = outline({shape})
  const points = corners.map(pair => pair.join(',')).join(' ')
  const clip = corners.map(([x,y]) => (x+half)+'px '+(y+half)+'px').join(',')
  const style = `--floor:polygon(${clip});--start:${half+left}px;--end:${half-right}px`
  const diagram = `<svg class="jn-plan" viewBox="-108 -108 216 216" aria-hidden="true">
    <polygon points="${points}"/><polygon points="${points}" transform="scale(.944)"/></svg>`
  return [shape, { style,diagram }]
}))

const shapeChoices = roomShapes.map(shape =>
  `<button data-shape="${shape}">${plans[shape].diagram}${shapeNames[shape]}</button>`).join('')

export function pickerHTML(mode) {
  const rooms = mode === 'room'
  const title = rooms ? '방 모양 선택' : '사물 추가'
  return `<div class="jn-palette${rooms ? ' jn-shapes' : ''}" role="group" aria-label="${title}">
    <div>${title}${rooms ? '' : '<small>지도에서 끌어 옮기세요</small>'}${tool('cancel', rooms ? '방 모양 닫기' : '사물 목록 닫기', 'cross')}</div>
    ${rooms ? shapeChoices : palette}
  </div>`
}

export const journalPage = `
  <div id="journal">
    <div id="jn-head">
      <div id="jn-title"><img src="/mark.svg" alt="" /></div>
      <div id="jn-stats"></div>
      <span id="jn-time"></span>
      <button id="jn-new" data-action="room">${icon('plus')}방 추가</button>
    </div>
    <div id="jn-board" class="jn-paper" aria-label="탐사일지 지도">
      <div id="jn-intro"><div class="jn-print" aria-hidden="true"><img src="/journal-paper.svg" alt="" draggable="false"/></div></div>
      <div id="jn-plane" class="jn-plane"></div>
      <div id="jn-context" role="group" hidden></div>
    </div>
    <div id="jn-foot">
      <div class="jn-tools">${tool('undo', '실행 취소')}${tool('redo', '다시 실행')}</div>
      <div id="jn-actions" aria-live="polite"></div>
      <div class="jn-tools" id="jn-zoom">
        ${tool('out', '축소', 'minus')}<span id="jn-scale"></span>${tool('in', '확대', 'plus')}${tool('fit', '전체 보기')}
      </div>
    </div>
    <div id="jn-picker" hidden></div>
  </div>`

const doorArt = `<svg viewBox="0 0 40 40" aria-hidden="true">
  <g stroke="currentColor" stroke-linejoin="miter">
    <path d="M7 34V5h26v29" stroke-width="2.4"/>
    <path d="M10 34V8h20v26Z" fill="currentColor"/>
    <path d="m11 8 12 4v24l-12-2Z" fill="var(--stock)"/>
    <path d="M26 10h2v22h-2" stroke="var(--stock)"/>
    <path d="M4 35h7m12 0h13M18 24h3"/>
    <path d="M16 2h8" stroke-width="2.5"/>
  </g></svg>`
const names = {
  '': '없음', on:'ON', off:'OFF', carry:'소지', use:'사용', open:'열림', closed:'닫힘',
  past:'과거', present:'현재', usable:'남음', empty:'소진', ringing:'울림', quiet:'무음',
}
const number = room => String(room.number).padStart(2, '0')
const roomName = room => '방 ' + number(room)
const pinName = pin => pin.kind ? kinds[pin.kind].name : walls[pin.side].name + ' 문'
const selected = (id, chosen) => id === chosen ? ' is-selected' : ''
const place = (x, y) => 'left:' + x + 'px;top:' + y + 'px'

function roomHTML(room, pins, chosen, addingDoor) {
  const source = pins.get(chosen)
  const eligible = source && (source.kind || source.room.id !== room.id)
  const label = roomName(room)
  const shape = room.shape ?? 'rect'
  const plan = plans[shape]
  const items = [...room.doors, ...room.objects].map(item => {
    const pin = pins.get(item.id)
    const type = pin.kind ? 'object' : 'door'
    const art = pin.kind ? objectIcon(pin.kind) : doorArt
    const target = !pin.kind && eligible ? ' is-target' : ''
    const caption = pin.kind && room.objects.length <= 4 && pin.size >= 43 ? '<span>' + pinName(pin) + '</span>' : ''
    const state = pin.state ? `<b class="jn-state" data-value="${pin.state}">${names[pin.state]}</b>` : ''
    const detail = pinName(pin) + (pin.state ? ' · 현재 상태 ' + names[pin.state] : '')
    return `<button class="jn-${type}${selected(pin.id, chosen)}${target}" data-pin="${pin.id}"
      aria-label="${label} ${detail}" title="${detail}"
      style="${place(pin.x - room.x + half, pin.y - room.y + half)};--size:${pin.size}px">${art}${caption}${state}</button>`
  })
  if (addingDoor && chosen === room.id) {
    for (const [side, edge] of Object.entries(walls)) {
      if (room.doors.some(d => d.side === side)) continue
      items.push(`<button class="jn-side" data-side="${side}" aria-label="${edge.name}에 문 추가"
        style="${place(half + edge.x * half, half + edge.y * half)}">${icon('plus')}</button>`)
    }
  }
  return `<div class="jn-room${selected(room.id, chosen)}" data-room="${room.id}" data-shape="${shape}" style="${place(room.x - half, room.y - half)};${plan.style}">
    <button class="jn-box" aria-label="${label} ${shapeNames[shape]} 선택" title="${label} · ${shapeNames[shape]}">${plan.diagram}<span>${number(room)}</span></button>
    ${items.join('')}</div>`
}

function linesHTML(rooms, links, pins, chosen, peer, labels = []) {
  const marker = peer ? 'jn-peer-arrow' : 'jn-arrow'
  const role = peer ? 'role="img"' : 'tabindex="0" role="button"'
  const pairs = new Set(links.map(l => l.from + ':' + l.to))
  const lines = links.map(link => {
    const a = pins.get(link.from), b = pins.get(link.to)
    const { d, x, y, anchor } = trace(a, b, rooms, pairs.has(link.to + ':' + link.from), labels, pins)
    if (link.condition) labels.push({ x, y })
    const label = roomName(a.room) + ' ' + pinName(a) + ' → ' + roomName(b.room) + ' ' + pinName(b)
    const stem = anchor ? `<path d="M${anchor.x - x} ${anchor.y - y} L0 0"/>` : ''
    const note = link.condition && `<g class="jn-tag" transform="translate(${x} ${y})">${stem}
      <rect x="-18" y="-11" width="36" height="22"/>
      <text text-anchor="middle" y="4">${names[link.condition]}</text></g>`
    const position = anchor ? `data-x="${anchor.x}" data-y="${anchor.y}" data-axis="${x === anchor.x ? 'horizontal' : 'vertical'}"` : ''
    return `<g class="jn-link ${a.kind ? 'jn-condition' : 'jn-route'}${selected(link.id, chosen)}"
      data-link="${link.id}" ${position} ${role} aria-label="${label}${link.condition ? ' ' + names[link.condition] : ''}">
      <path class="jn-hit" d="${d}"/><path class="jn-under" d="${d}"/>
      <path class="jn-stroke" d="${d}" ${a.kind ? '' : 'marker-end="url(#' + marker + ')"'}/>${note}</g>`
  })
  return `<svg class="jn-lines" xmlns="http://www.w3.org/2000/svg" width="1" height="1">
    <defs><marker id="${marker}" markerUnits="userSpaceOnUse" markerWidth="14" markerHeight="14" refX="12" refY="7" orient="auto">
      <path d="M1 1 13 7 1 13 4 7Z" fill="var(--route)" stroke="none"/></marker></defs>
    ${lines.join('')}</svg>`
}

const choices = (options, link) => options.map(c =>
  `<button data-condition="${c}" aria-pressed="${c === link.condition}">${names[c]}</button>`).join('')

export function roomTools(room) {
  return `<button data-action="object" ${room.objects.length >= objectLimit ? 'disabled' : ''}>${icon('object')}사물 추가</button>
    <button data-action="door" ${room.doors.length >= doorLimit ? 'disabled' : ''}>${icon('door')}문 추가</button>`
}

export const routeTools = link => choices(routeEras, link)

export function stateTools(pin) {
  return '<span>현재 상태</span>' + objectStates(pin.kind).map(state =>
    `<button data-state="${state}" aria-pressed="${state===pin.state}" title="${names[state]}${state===pin.state?' 기록 지우기':''}">${names[state]}</button>`
  ).join('')
}

export function toolsHTML(data, pins, chosen, addingDoor) {
  if (addingDoor) return '<span>문을 그릴 벽을 선택하세요</span><button data-action="cancel">취소</button>'
  const room = data.rooms.find(r => r.id === chosen)
  const remove = name => tool('remove', name + ' 삭제', 'trash')
  if (room) return `<b>${roomName(room)}</b>${remove('방')}`
  const pin = pins.get(chosen)
  if (pin) return `<b>${pinName(pin)}</b><span>${pin.kind ? '끌어 옮기기 · 문 연결' : '다른 방의 문 선택'}</span>
    ${remove(pin.kind ? '사물' : '문')}${tool('cancel', '선택 취소', 'cross')}`
  const link = data.links.find(l => l.id === chosen)
  if (link) {
    const a = pins.get(link.from), b = pins.get(link.to)
    const detail = a.kind ? `<b class="jn-kind">${pinName(a)}</b><div class="jn-options" aria-label="조건">${choices(conditions(a.kind), link)}</div>`
      : `<b>${roomName(a.room)} → ${roomName(b.room)}</b>`
    return `${detail}${remove('연결')}${tool('cancel', '완료', 'check')}`
  }
  if (!data.rooms.length) return ''
  return '<span class="jn-legend">이동 경로</span><span class="jn-legend jn-dashed">사물 조건</span>'
}

// Only the covered rooms need a stacking context. Keep the front room's
// pins above the shared SVG, and the condition lines above its paper.
function stackRooms(plane, data, pins, front) {
  const byId = new Map(data.rooms.map(room => [room.id, room]))
  const order = data.stack.map(id => byId.get(id))
  const covered = new Set()
  for (const element of plane.querySelectorAll('.jn-room')) {
    const room = byId.get(+element.dataset.room)
    const group = order.filter(r => roomsOverlap(r, room))
    if (group.length < 2) continue
    element.classList.add('jn-stacked')
    const top = group.find(r => r.id === front) ?? group.at(-1)
    const index = group.indexOf(room)
    if (room !== top) {
      element.style.zIndex = String(order.indexOf(room) - order.length)
      const above = group.filter((r, i) => r === top || i > index)
      for (const button of element.querySelectorAll('[data-pin]')) {
        const pin = pins.get(+button.dataset.pin)
        if (!above.some(r => insideRoom(r,pin.x-r.x,pin.y-r.y))) continue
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

export function drawPaper(plane, data, chosen, addingDoor = false, front = undefined) {
  const { rooms, links } = data
  const pins = ports(rooms)
  const peer = plane.id === 'jn-peer-plane'
  plane.innerHTML = rooms.map(r => roomHTML(r, pins, chosen, addingDoor)).join('')
  const foremost = front ?? pins.get(chosen)?.room.id ?? chosen
  const covered = stackRooms(plane, data, pins, foremost)
  const visible = links.filter(l => !covered.has(l.from) && !covered.has(l.to))
  const labels = []
  plane.insertAdjacentHTML('beforeend', linesHTML(rooms, visible, pins, chosen, peer, labels))
  if (peer) {
    for (const el of plane.querySelectorAll('button:not(.jn-stack)')) el.inert = true
  }
  return { pins, visible, labels, foremost }
}

export function previewDrag(plane, element, data, position, chosen) {
  const { id, objectId, x, y } = position
  const room = objectId && data.rooms.find(r => r.id === id)
  element.style.left = (room ? x-room.x+half : x-half) + 'px'
  element.style.top = (room ? y-room.y+half : y-half) + 'px'
  // Re-routing a dense graph on every pointer frame blocks touch input.
  // The final drawing always recalculates every path on drop.
  if (!data.links.length || data.links.length > 48) return
  const rooms = room ? data.rooms : data.rooms.map(r => r.id === id ? { ...r,x,y } : r)
  const pins = ports(rooms)
  if (objectId) pins.set(objectId,{ ...pins.get(objectId), x,y })
  plane.querySelector('.jn-lines').outerHTML = linesHTML(rooms, data.links, pins, chosen, plane.id === 'jn-peer-plane')
}

export function paintPaper(board, plane, { x, y, zoom }, scale) {
  const cell = grid * zoom
  plane.style.transform = `scale(${zoom}) translate(${-x}px,${-y}px)`
  plane.classList.toggle('jn-overview', zoom < .62)
  board.style.setProperty('--step', cell * Math.ceil(8 / cell) + 'px')
  board.style.backgroundPosition = `calc(50% - ${x * zoom}px) calc(50% - ${y * zoom}px)`
  scale.textContent = Math.round(zoom * 100) + '%'
}

export const comparisonPage = `
  <div id="jn-mine" class="jn-leaf">
    <div class="jn-owner"><strong>내 일지</strong></div>
  </div>
  <div id="jn-peer" class="jn-leaf">
    <div class="jn-owner">
      <strong id="jn-peer-name"></strong>
      <select id="jn-authors" aria-label="칠판 기록 선택" hidden></select>
      <span id="jn-source"></span>
    </div>
    <div id="jn-peer-board" class="jn-paper" aria-label="동료의 탐사일지">
      <div id="jn-peer-plane" class="jn-plane"></div>
      <span id="jn-peer-empty"></span>
    </div>
    <div id="jn-peer-zoom" class="jn-tools" role="group" aria-label="동료 지도 보기">
      ${tool('out', '동료 지도 축소', 'minus')}<span id="jn-peer-scale"></span>${tool('in', '동료 지도 확대', 'plus')}${tool('fit', '동료 지도 전체 보기', 'fit')}
    </div>
  </div>`
