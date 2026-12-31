import { kinds } from './rules.mjs'
import { objectIcon } from './journal-art.mjs'
import { doorLimit, objectLimit, conditions } from './journal-map.mjs'
import { half, walls, trace } from './journal-layout.mjs'

const symbols = {
  book: 'M5 3h13a2 2 0 0 1 2 2v15H6a2 2 0 0 1-2-2V4a1 1 0 0 1 1-1Zm3 0v17M2 7h4m-4 5h4m-4 5h4m6-9h5m-5 4h3',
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

export const journalPage = `
  <div id="journal">
    <div id="jn-head">
      <div id="jn-title">${icon('book')}</div>
      <div id="jn-stats"></div>
      <span id="jn-time"></span>
      <button id="jn-new" data-action="room">${icon('plus')}방 기록하기</button>
    </div>
    <div id="jn-board" aria-label="수첩 지도">
      <div id="jn-intro"><img src="/journal-paper.svg" alt="" draggable="false"/></div>
      <div id="jn-plane"></div>
    </div>
    <div id="jn-foot">
      <div class="jn-tools">${tool('undo', '실행 취소')}${tool('redo', '다시 실행')}</div>
      <div id="jn-actions" aria-live="polite"></div>
      <div class="jn-tools" id="jn-zoom">
        ${tool('out', '축소', 'minus')}<span id="jn-scale"></span>${tool('in', '확대', 'plus')}${tool('fit', '전체 보기')}
      </div>
    </div>
    <div id="jn-picker" hidden>
      <div class="jn-palette" role="group" aria-label="사물 추가">
        <div>사물 추가${tool('cancel', '사물 목록 닫기', 'cross')}</div>
        ${palette}
      </div>
    </div>
  </div>`

const doorArt = `<svg viewBox="0 0 40 40" aria-hidden="true" stroke="#382e20" stroke-width="2">
  <path d="M6 35V5h27v30" fill="#f7ebcf"/>
  <path d="M10 35V9h19v26" fill="#39342c"/>
  <path d="M10 35V9l14 3v25Z" fill="#c9864f"/>
  <path d="M13 12l8 2v7l-8-1zm0 12 8 1v8l-8-1z" stroke="#88512d" stroke-width="1.2"/>
  <circle cx="21" cy="23" r="1.6" fill="#ffdfa4" stroke-width="1.2"/>
  <path d="M3 35h7m14 0h12"/></svg>`
const names = { '': '없음', on: 'ON', off: 'OFF', carry: '소지', use: '사용', open: '열림', closed: '닫힘' }
const number = room => String(room.number).padStart(2, '0')
const roomName = room => '방 ' + number(room)
const pinName = pin => pin.kind ? kinds[pin.kind].name : walls[pin.side].name + ' 문'
const selected = (id, chosen) => id === chosen ? ' is-selected' : ''
const place = (x, y) => 'left:' + x + 'px;top:' + y + 'px'

export function roomHTML(room, pins, chosen, addingDoor) {
  const source = pins.get(chosen)
  const eligible = source && (source.kind || source.room.id !== room.id)
  const label = roomName(room)
  const items = [...room.doors, ...room.objects].map(item => {
    const pin = pins.get(item.id)
    const type = pin.kind ? 'object' : 'door'
    const art = pin.kind ? objectIcon(pin.kind) : doorArt
    const target = !pin.kind && eligible ? ' is-target' : ''
    const caption = pin.kind && room.objects.length <= 4 ? '<span>' + pinName(pin) + '</span>' : ''
    return `<button class="jn-${type}${selected(pin.id, chosen)}${target}" data-pin="${pin.id}"
      aria-label="${label} ${pinName(pin)}" title="${pinName(pin)}"
      style="${place(pin.x - room.x + half, pin.y - room.y + half)};--size:${pin.size}px">${art}${caption}</button>`
  })
  if (addingDoor && chosen === room.id) {
    for (const [side, edge] of Object.entries(walls)) {
      if (room.doors.some(d => d.side === side)) continue
      items.push(`<button class="jn-side" data-side="${side}" aria-label="${edge.name}에 문 추가"
        style="${place(half + edge.x * half, half + edge.y * half)}">${icon('plus')}</button>`)
    }
  }
  return `<div class="jn-room${selected(room.id, chosen)}" data-room="${room.id}" style="${place(room.x - half, room.y - half)}">
    <button class="jn-box" aria-label="${label} 선택" title="${label}"><span>${number(room)}</span></button>
    ${items.join('')}</div>`
}

export function linesHTML(rooms, links, pins, chosen) {
  const pairs = new Set(links.map(l => l.from + ':' + l.to))
  const labels = []
  const lines = links.map(link => {
    const a = pins.get(link.from), b = pins.get(link.to)
    const { d, x, y } = trace(a, b, rooms, pairs.has(link.to + ':' + link.from), labels)
    if (link.condition) labels.push({ x, y })
    const label = roomName(a.room) + ' ' + pinName(a) + ' → ' + roomName(b.room) + ' ' + pinName(b)
    const note = link.condition && `<g class="jn-tag" transform="translate(${x} ${y})">
      <rect x="-18" y="-11" width="36" height="22" rx="4"/>
      <text text-anchor="middle" y="4">${names[link.condition]}</text></g>`
    return `<g class="jn-link ${a.kind ? 'jn-condition' : 'jn-route'}${selected(link.id, chosen)}"
      data-link="${link.id}" tabindex="0" role="button" aria-label="${label}${link.condition ? ' ' + names[link.condition] : ''}">
      <path class="jn-hit" d="${d}"/><path class="jn-under" d="${d}"/>
      <path class="jn-stroke" d="${d}" ${a.kind ? '' : 'marker-end="url(#jn-arrow)"'}/>${note}</g>`
  })
  return `<svg class="jn-lines" xmlns="http://www.w3.org/2000/svg" width="1" height="1">
    <defs><marker id="jn-arrow" markerUnits="userSpaceOnUse" markerWidth="14" markerHeight="14" refX="12" refY="7" orient="auto">
      <path d="M1 1 13 7 1 13 4 7Z" fill="var(--route)" stroke="none"/></marker></defs>
    ${lines.join('')}</svg>`
}

export function toolsHTML(data, pins, chosen, addingDoor) {
  if (addingDoor) return '<span>문을 그릴 벽을 선택하세요</span><button data-action="cancel">취소</button>'
  const room = data.rooms.find(r => r.id === chosen)
  const remove = name => tool('remove', name + ' 삭제', 'trash')
  if (room) return `<b>${roomName(room)}</b>
    <button data-action="door" ${room.doors.length >= doorLimit ? 'disabled' : ''}>${icon('door')}문 추가</button>
    <button data-action="object" ${room.objects.length >= objectLimit ? 'disabled' : ''}>${icon('object')}사물 추가</button>
    ${remove('방')}`
  const pin = pins.get(chosen)
  if (pin) return `<b>${pinName(pin)}</b><span>${pin.kind ? '연결할 문 선택' : '다른 방의 문 선택'}</span>
    ${remove(pin.kind ? '사물' : '문')}${tool('cancel', '선택 취소', 'cross')}`
  const link = data.links.find(l => l.id === chosen)
  if (link) {
    const a = pins.get(link.from), b = pins.get(link.to)
    const choices = conditions(a.kind).map(c =>
      `<button data-condition="${c}" aria-pressed="${c === link.condition}">${names[c]}</button>`).join('')
    const detail = a.kind ? `<b class="jn-kind">${pinName(a)}</b><div class="jn-options" aria-label="조건">${choices}</div>`
      : `<b>${roomName(a.room)} → ${roomName(b.room)}</b>`
    return `${detail}${remove('연결')}${tool('cancel', '완료', 'check')}`
  }
  if (!data.rooms.length) return ''
  return '<span class="jn-legend">이동 경로</span><span class="jn-legend jn-dashed">사물 조건</span>'
}
