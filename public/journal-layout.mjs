import { clamp } from './rules.mjs'
import { half, insideRoom, objectPoint } from './journal-floor.mjs'

// Coordinates belong to the paper only. Nothing here knows the game's room IDs.
export { half }
const fitPadding = half + 56
export const grid = 24
export const walls = {
  top: { x: 0, y: -1, name: '위' }, right: { x: 1, y: 0, name: '오른쪽' },
  bottom: { x: 0, y: 1, name: '아래' }, left: { x: -1, y: 0, name: '왼쪽' },
}

export function canPlace(rooms, p) {
  return rooms.every(r => r.id === p.id || Math.max(Math.abs(p.x - r.x), Math.abs(p.y - r.y)) >= half * 2 + 72)
}

export function freePlace(rooms, view, portrait) {
  const cx = Math.round(view.x / grid) * grid, cy = Math.round(view.y / grid) * grid
  if (canPlace(rooms, { x: cx, y: cy })) return { x: cx, y: cy }
  // Favor positions near the current view without stretching the whole map
  // into a single row/column when the camera follows the latest observation.
  const { left, right, top, bottom } = bounds(rooms)
  const step = half * 2 + 4 * grid
  let best, cost = Infinity
  for (const room of rooms) for (const direction of [walls.right, walls.bottom, walls.left, walls.top]) {
    const p = shift(room, direction, step)
    if (!canPlace(rooms, p)) continue
    const w = Math.max(right, p.x) - Math.min(left, p.x) + step
    const h = Math.max(bottom, p.y) - Math.min(top, p.y) + step
    const extent = portrait ? Math.max(1.8 * w, h) : Math.max(w, 1.8 * h)
    const score = extent + (w + h + length(view, p)) / 4
    if (score < cost) {
      best = p
      cost = score
    }
  }
  return best
}

function bounds(rooms) {
  const xs = rooms.map(r => r.x), ys = rooms.map(r => r.y)
  return { left: Math.min(...xs), right: Math.max(...xs), top: Math.min(...ys), bottom: Math.max(...ys) }
}

export function fitView(rooms, width, height) {
  if (!rooms.length) return { x: 0, y: 0, zoom: 1 }
  const { left, right, top, bottom } = bounds(rooms)
  const margin = 2 * fitPadding
  const zoom = Math.min(1.1, width / (right - left + margin), height / (bottom - top + margin))
  return { x: (right + left) / 2, y: (bottom + top) / 2, zoom }
}

export function zoomAt(view, zoom, anchor = { x: 0, y: 0 }, next = anchor) {
  return {
    x: view.x + anchor.x / view.zoom - next.x / zoom,
    y: view.y + anchor.y / view.zoom - next.y / zoom,
    zoom,
  }
}

function shift(p, normal, amount, sideways = 0) {
  return { x: p.x + normal.x * amount - normal.y * sideways, y: p.y + normal.y * amount + normal.x * sideways }
}

const separation = (a,b) => Math.max(Math.abs(a.x-b.x),Math.abs(a.y-b.y))

// Preserve the compact automatic arrangement of earlier notebooks. On shaped
// floors or around hand-placed icons, fill the nearest clear spaces instead.
function objectsOnPaper(room, doors) {
  const n = room.objects.length
  const cols = Math.ceil(Math.sqrt(n))
  const rows = n && Math.ceil(n/cols)
  const gap = [0,72,96,52,40][cols]
  const iconSize = cols === 2 ? 58 : gap-4
  const custom = room.shape || room.objects.some(o => o.x != null)
  const points = room.objects.map((item,i) => {
    if (item.x != null) return item
    const row = Math.floor(i/cols)
    const count = Math.min(cols,n-row*cols)
    return { ...item, x:(i%cols-(count-1)/2)*gap, y:6+(row-(rows-1)/2)*Math.min(gap,88) }
  })
  // Resolve the drawn positions without modifying the recorded ones. Moving
  // a door out of the way therefore reveals the original placement again.
  const occupied = [...doors]
  const result = []
  const order = points.map((_,i) => i)
  if (custom) order.sort((i,j) => +(room.objects[i].x == null) - +(room.objects[j].x == null))
  for (const i of order) {
    const p = points[i]
    // The chosen location has priority. Only automatic icons ask for extra space.
    const spacing = room.objects[i].x == null ? iconSize+2 : 16
    const at = custom ? objectPoint(room,p.x,p.y,occupied,null,spacing) : p
    const pin = { ...p, room, x:room.x+at.x, y:room.y+at.y }
    occupied.push(pin)
    result[i] = pin
  }
  return result.map(p => {
    let size = iconSize
    if (custom) {
      for (const q of occupied) if (p !== q)
        size = Math.min(size, q.kind ? separation(p,q)-2 : 2*(separation(p,q)-22))
      while (size > 30 && !insideRoom(room,p.x-room.x,p.y-room.y,size/2+4)) size -= 2
    }
    return { ...p, size:Math.max(16,size) }
  })
}

export function ports(rooms) {
  const pins = new Map()
  for (const room of rooms) {
    const doors = room.doors.map(door => {
      const normal = walls[door.side]
      return { ...door, room, normal, ...shift(room, normal, half), size:44 }
    })
    for (const pin of [...doors, ...objectsOnPaper(room,doors)]) pins.set(pin.id,pin)
  }
  return pins
}

const length = (a, b) => Math.hypot(a.x - b.x, a.y - b.y)

// Choose the shortest clear elbow route. Include outside detours for doors on
// the far faces of two rooms, even when the facing doors would be much closer.
function route(a, b, rooms) {
  const left = Math.min(a.x, b.x), right = Math.max(a.x, b.x)
  const top = Math.min(a.y, b.y), bottom = Math.max(a.y, b.y)
  const nearby = rooms.filter(r =>
    r.x >= left - 160 && r.x <= right + 160 && r.y >= top - 160 && r.y <= bottom + 160)
  const xs = nearby.map(r => r.x), ys = nearby.map(r => r.y)
  const sides = [Math.min(...xs) - 144, Math.max(...xs) + 144]
  const ends = [Math.min(...ys) - 144, Math.max(...ys) + 144]
  const options = [[a, { x: a.x, y: b.y }, b], [a, { x: b.x, y: a.y }, b]]
  for (const x of [(left + right) / 2, ...sides]) options.push([a, { x, y: a.y }, { x, y: b.y }, b])
  for (const y of [(top + bottom) / 2, ...ends]) options.push([a, { x: a.x, y }, { x: b.x, y }, b])
  for (const x of sides) for (const y of ends) {
    options.push([a, { x, y: a.y }, { x, y }, { x: b.x, y }, b], [a, { x: a.x, y }, { x, y }, { x, y: b.y }, b])
  }

  let best, cost = Infinity
  for (const points of options) {
    let score = 0
    for (let i = 1; i < points.length && score < cost; i++) {
      const p = points[i - 1], q = points[i]
      if (p.x === q.x && p.y === q.y) continue
      score += length(p, q) + 8
      for (const r of nearby) {
        const dx = Math.abs(r.x - clamp(r.x, Math.min(p.x, q.x), Math.max(p.x, q.x)))
        const dy = Math.abs(r.y - clamp(r.y, Math.min(p.y, q.y), Math.max(p.y, q.y)))
        if (Math.max(dx, dy) < half + 23) score += 100000
      }
    }
    if (score < cost) {
      cost = score
      best = points
    }
  }
  return best
}

function between(a, b, t) {
  return { x: a.x * (1 - t) + b.x * t, y: a.y * (1 - t) + b.y * t }
}

function curve(points) {
  let d = 'M' + points[0].x + ' ' + points[0].y
  for (let i = 1; i < points.length; i++) {
    const p = points[i - 1], q = points[i], r = points[i + 1]
    const before = length(p, q), after = r && length(q, r)
    if (!before) continue
    if (!after) d += ' L' + q.x + ' ' + q.y
    else {
      const radius = Math.min(12, before / 2, after / 2)
      const u = between(q, p, radius / before), v = between(q, r, radius / after)
      d += ' L' + u.x + ' ' + u.y + ' Q' + q.x + ' ' + q.y + ' ' + v.x + ' ' + v.y
    }
  }
  return d
}

function occupied(p, labels) {
  return labels.some(q => Math.abs(p.x - q.x) < 40 && Math.abs(p.y - q.y) < 26)
}

// Hang the optional note off a straight stretch, leaving the arrow visible.
// Reversing the direction also reverses the preferred side of the line.
function routeLabel(points, rooms, labels, from, to) {
  const box = bounds(rooms)
  let anchor, best, cost = Infinity
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1], b = points[i]
    const size = length(a, b)
    if (!size) continue
    const mid = between(a, b, .5)
    const direction = { x: Math.sign(b.x - a.x), y: Math.sign(b.y - a.y) }
    for (const gap of [direction.x ? 19 : 27, direction.x ? -19 : -27, 38, -38]) {
      const p = shift(mid, direction, 0, gap)
      let score = Math.abs(gap) - Math.min(size, 240) + (gap < 0 ? 3 : 0)
      if (rooms.some(r => Math.abs(p.x - r.x) < half + 20 && Math.abs(p.y - r.y) < half + 13)) score += 500
      if ([from, to].some(q => Math.abs(p.x - q.x) < 42 && Math.abs(p.y - q.y) < 35)) score += 500
      if (occupied(p, labels)) score += 1000
      // Include the 36×22 stamp and a small border in the fitted sheet.
      if (p.x - 20 < box.left - fitPadding || p.x + 20 > box.right + fitPadding ||
          p.y - 13 < box.top - fitPadding || p.y + 13 > box.bottom + fitPadding) score += 2000
      if (score < cost) {
        best = p
        anchor = mid
        cost = score
      }
    }
  }
  return { ...best, anchor }
}

function crosses(a, b, item) {
  const dx = b.x - a.x, dy = b.y - a.y
  const t = clamp(((item.x - a.x) * dx + (item.y - a.y) * dy) / (dx * dx + dy * dy), 0, 1)
  return length(between(a, b, t), item) < item.size / 2 + 3
}

// Keep the condition readable and tappable, even with a full row of icons.
function localLabel(from, to, labels, pins) {
  const room = from.room
  const mid = between(from, to, .54)
  const options = [mid]
  for (const x of [0, -56, 56]) {
    for (const y of [6, -48, 60, -86, 86]) options.push({ x: room.x + x, y: room.y + y })
  }
  for (const gap of [0, 22]) for (const offset of [-54, 54]) options.push(shift(to, to.normal, gap, offset))
  let best, cost = Infinity
  for (const p of options) {
    if (pins.some(q => Math.abs(p.x - q.x) < q.size / 2 + 18 && Math.abs(p.y - q.y) < q.size / 2 + 11)) continue
    let score = length(p, mid) + length(from, p) + length(p, to)
    if (pins.some(q => q.id !== from.id && q.id !== to.id && (crosses(from, p, q) || crosses(p, to, q)))) score += 90
    if (occupied(p, labels)) score += 500
    if (score < cost) {
      best = p
      cost = score
    }
  }
  return best
}

export function trace(from, to, rooms, reciprocal = false, labels = [], allPins = null) {
  const roomPins = from.kind && (allPins
    ? [...from.room.doors,...from.room.objects].map(item => allPins.get(item.id))
    : [...ports([from.room]).values()])
  if (from.room === to.room) {
    const label = localLabel(from, to, labels, roomPins)
    return { d: curve([from, label, to]), ...label, anchor: null }
  }
  const lane = reciprocal ? 7 : 0
  let start, exit, approach = -lane
  if (from.kind) {
    // Put the label next to its source, before separate clues merge at a door.
    start = from
    const slots = Object.values(walls).flatMap(n => [-54, 54, -96, 96].map(k => shift(from.room, n, half + 36, k)))
    const others = roomPins.filter(q => q.id !== from.id)
    let cost = Infinity
    for (const p of slots) {
      let score = length(from, p) + length(p, to)
      if (occupied(p, labels)) score += 10000
      if (labels.some(q => length(p, q) < 76)) score += 50
      if (others.some(q => crosses(from, p, q))) score += 150
      if (score < cost) {
        cost = score
        exit = p
      }
    }
    approach = (exit.y - to.y) * to.normal.x > (exit.x - to.x) * to.normal.y ? 20 : -20
  } else {
    start = shift(from, from.normal, 21, lane)
    exit = shift(from, from.normal, 36, lane)
  }
  const end = shift(to, to.normal, from.kind ? 13 : 28, approach)
  const entry = shift(to, to.normal, 36, approach)
  const points = route(exit, entry, rooms)
  const line = [start, ...points, end]
  const d = curve(line)
  return from.kind ? { d, ...exit, anchor: null } : { d, ...routeLabel(line, rooms, labels, from, to) }
}
