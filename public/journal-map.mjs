import { kinds } from './rules.mjs'
import { roomShapes } from './room-shapes.mjs'
import { validObjectPoint } from './journal-floor.mjs'

const sides = ['top', 'right', 'bottom', 'left']
export const roomLimit = 60, doorLimit = 3, objectLimit = 16
export const routeEras = Object.freeze(['past', 'present'])
const serial = n => Number.isSafeInteger(n) && n > 0 && n < Number.MAX_SAFE_INTEGER
const position = (x, y) => Number.isSafeInteger(x) && Number.isSafeInteger(y)
const known = kind => typeof kind === 'string' && Object.hasOwn(kinds, kind)

export function objectStates(kind) {
  if (!known(kind)) return []
  if (kinds[kind].switchable) return ['on','off']
  if (kind === 'cabinet') return ['open','closed']
  if (kind === 'spray') return ['usable','empty']
  if (kind === 'phone') return ['ringing','quiet']
  return []
}

// Keep the original wire format for rectangular rooms and unplaced items.
const shapeOf = shape => shape !== 'rect' && roomShapes.includes(shape) ? { shape } : {}

export function conditions(kind) {
  const options = ['']
  if (!known(kind)) return options
  options.push('use')
  if (kinds[kind].switchable) options.push('on', 'off')
  if (kinds[kind].portable) options.push('carry')
  if (kind === 'cabinet') options.push('open', 'closed')
  return options
}

// The notebook contains only observations entered by the player. No world or
// hidden gate data is needed to check which arrows can be drawn.
function routes(rooms) {
  const doors = new Map(), objects = new Map()
  for (const room of rooms) {
    for (const door of room.doors) doors.set(door.id, room.id)
    for (const item of room.objects) objects.set(item.id, item.kind)
  }
  return (from, to) => {
    if (!doors.has(to)) return null
    if (objects.has(from)) return conditions(objects.get(from))
    return doors.has(from) && doors.get(from) !== doors.get(to) ? ['', ...routeEras] : null
  }
}

function restore(saved) {
  if (typeof saved === 'string') {
    try { saved = JSON.parse(saved) } catch { saved = null }
  }
  const rooms = [], links = []
  const ids = new Set(), numbers = new Set()
  const unused = id => serial(id) && !ids.has(id)
  const list = (value, limit) => Array.isArray(value) ? value.slice(0, limit) : []
  let nextId = serial(saved?.nextId) ? saved.nextId : 1
  let nextNumber = serial(saved?.nextNumber) ? saved.nextNumber : 1
  function register(id) {
    ids.add(id)
    nextId = Math.max(nextId, id + 1)
  }
  for (const room of list(saved?.rooms, roomLimit)) {
    if (!unused(room?.id) || !serial(room.number) || numbers.has(room.number) || !position(room.x, room.y)) continue
    const { id, number, x, y } = room
    const shape = shapeOf(room.shape)
    register(id)
    numbers.add(number)
    nextNumber = Math.max(nextNumber, number + 1)
    const doors = [], objects = []
    for (const door of list(room.doors, sides.length)) {
      if (!unused(door?.id) || !sides.includes(door.side) || doors.some(d => d.side === door.side)) continue
      register(door.id)
      doors.push({ id: door.id, side: door.side })
      if (doors.length === doorLimit) break
    }
    for (const item of list(room.objects, objectLimit)) {
      if (!unused(item?.id) || !known(item.kind)) continue
      register(item.id)
      const entry = { id:item.id, kind:item.kind }
      if (validObjectPoint(shape,item.x,item.y)) Object.assign(entry,{x:item.x,y:item.y})
      if (objectStates(item.kind).includes(item.state)) Object.assign(entry,{state:item.state})
      objects.push(entry)
    }
    rooms.push({ id, number, x, y, ...shape, doors, objects })
  }
  const allowed = routes(rooms)
  const pairs = new Set()
  const maxLinks = roomLimit ** 2 * doorLimit * (objectLimit + doorLimit)
  for (const link of list(saved?.links, maxLinks)) {
    if (!unused(link?.id)) continue
    const { id, from, to, condition } = link
    const options = allowed(from, to)
    if (!options || pairs.has(from + ':' + to)) continue
    register(id)
    pairs.add(from + ':' + to)
    links.push({ id, from, to, condition: options.includes(condition) ? condition : '' })
  }
  // Back to front. Saves from before free placement use the original room order.
  const roomIds = rooms.map(room => room.id)
  const order = list(saved?.stack, roomLimit).filter(id => roomIds.includes(id))
  const stack = [...new Set([...order, ...roomIds])]
  return { rooms, links, stack, nextId, nextNumber }
}

// Edits replace only changed branches. Unchanged rooms can be shared across
// snapshots without letting a consumer mutate history through the data getter.
function freeze(value) {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    for (const child of Object.values(value)) freeze(child)
    Object.freeze(value)
  }
  return value
}

export function createMap(saved = null) {
  let data = freeze(restore(saved))
  const past = [], future = []
  function edit(change) {
    past.push(data)
    if (past.length > 40) past.shift()
    future.length = 0
    data = freeze({ ...data, ...change })
    return true
  }
  const roomById = id => data.rooms.find(room => room.id === id)
  const owner = id => data.rooms.find(room => room.objects.some(o => o.id === id))
  const replace = (room, change) => data.rooms.map(r => r === room ? { ...r, ...change } : r)
  function append(room, key, fields) {
    const id = data.nextId
    if (!serial(id)) return null
    const rooms = replace(room, { [key]: [...room[key], { id, ...fields }] })
    edit({ rooms, nextId: id + 1 })
    return id
  }
  function rewind(source, target) {
    if (!source.length) return false
    target.push(data)
    data = source.pop()
    return true
  }

  return {
    get data() { return data },
    get canUndo() { return past.length > 0 },
    get canRedo() { return future.length > 0 },
    undo: () => rewind(past, future),
    redo: () => rewind(future, past),

    addRoom(x, y, shape = 'rect') {
      const { nextId: id, nextNumber: number } = data
      if (!position(x, y) || data.rooms.length >= roomLimit || !serial(id) || !serial(number)) return null
      if (!roomShapes.includes(shape)) return null
      const room = { id, number, x, y, ...shapeOf(shape), doors: [], objects: [] }
      edit({ rooms: [...data.rooms, room], stack: [...data.stack, id], nextId: id + 1, nextNumber: number + 1 })
      return id
    },
    move(roomId, x, y) {
      const room = roomById(roomId)
      if (!room || !position(x, y) || (x === room.x && y === room.y)) return false
      const stack = data.stack.filter(id => id !== roomId)
      stack.push(roomId)
      return edit({ rooms: replace(room, { x, y }), stack })
    },
    addDoor(roomId, side) {
      const room = roomById(roomId)
      if (!room || !sides.includes(side) || room.doors.length >= doorLimit || room.doors.some(d => d.side === side)) return null
      return append(room, 'doors', { side })
    },
    addObject(roomId, kind) {
      const room = roomById(roomId)
      if (!room || !known(kind) || room.objects.length >= objectLimit) return null
      return append(room, 'objects', { kind })
    },
    moveObject(id, targetId, x, y) {
      const source = owner(id), target = roomById(targetId)
      if (!source || !target || !validObjectPoint(target,x,y)) return false
      const item = source.objects.find(o => o.id === id)
      const moved = { ...item, x, y }
      if (source === target) {
        if (item.x === x && item.y === y) return false
        return edit({ rooms:replace(source,{objects:source.objects.map(o => o === item ? moved : o)}) })
      }
      if (target.objects.length >= objectLimit) return false
      return edit({ rooms:data.rooms.map(room => {
        if (room === source) return { ...room, objects:room.objects.filter(o => o !== item) }
        if (room === target) return { ...room, objects:[...room.objects,moved] }
        return room
      }) })
    },
    setObjectState(id, state) {
      const room = owner(id)
      if (!room) return false
      const item = room.objects.find(o => o.id === id)
      if ((item.state ?? '') === state || (state !== '' && !objectStates(item.kind).includes(state))) return false
      const next = { ...item, state }
      if (!state) delete next.state
      return edit({rooms:replace(room,{objects:room.objects.map(o => o === item ? next : o)})})
    },
    connect(from, to) {
      const existing = data.links.find(link => link.from === from && link.to === to)
      if (existing) return existing.id
      const id = data.nextId
      if (!serial(id) || !routes(data.rooms)(from, to)) return null
      edit({ links: [...data.links, { id, from, to, condition: '' }], nextId: id + 1 })
      return id
    },
    setCondition(id, condition) {
      const link = data.links.find(l => l.id === id)
      if (!link || link.condition === condition || !routes(data.rooms)(link.from, link.to).includes(condition)) return false
      return edit({ links: data.links.map(l => l === link ? { ...l, condition } : l) })
    },
    remove(id) {
      const room = roomById(id)
      const removed = new Set([id])
      let rooms = data.rooms
      if (room) {
        for (const child of [...room.doors, ...room.objects]) removed.add(child.id)
        rooms = rooms.filter(r => r !== room)
      } else {
        const parent = rooms.find(r => r.doors.some(d => d.id === id) || r.objects.some(o => o.id === id))
        if (parent) rooms = replace(parent, {
          doors: parent.doors.filter(d => d.id !== id), objects: parent.objects.filter(o => o.id !== id),
        })
      }
      const links = data.links.filter(l => l.id !== id && !removed.has(l.from) && !removed.has(l.to))
      if (rooms === data.rooms && links.length === data.links.length) return false
      return edit({ rooms, links, stack: room ? data.stack.filter(value => value !== id) : data.stack })
    },
  }
}
