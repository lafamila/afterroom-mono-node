import { distance, fits, kinds, reachable, smallItems, sprayCapacity } from '../public/rules.mjs'
import { passage } from './world.mjs'

// A directed edge need not have a reciprocal edge. Use the matching return
// doorway when possible, otherwise use a stable visible threshold.
export function arrivalPose(world, from, exit, room, objects, nearby, past) {
  const exits = world.links[room.id]
  const back = room.doors.find(d => passage(world, exits[Number(d.id.split('-')[1])], past).room === from)
  const door = back ?? room.doors[exit % room.doors.length]
  const s = Math.sin(door.yaw),
    c = Math.cos(door.yaw)
  const yaw = door.yaw + Math.PI
  let fallback
  for (const depth of [0.85, 1.4, 0.32])
    for (const offset of [0, -0.57, 0.57, -1.12, 1.12]) {
      if (Math.hypot(offset, depth) > 1.6) continue
      const pos = { x: door.x - depth * s + offset * c, z: door.z + depth * c + offset * s, yaw }
      if (!fits(room, objects, pos)) continue
      fallback ??= pos
      if (nearby.every((p) => distance(p, pos) > 0.51)) return pos
    }
  if (!fallback) throw new Error('Door clearance invariant failed')
  return fallback
}

// Search outward from the recipient, staying on their side of walls and clear of teammates.
export function rendezvousPose(room, objects, players, target) {
  for (const radius of [0.95, 0.68, 1.35, 1.6]) {
    for (let i = 0; i < 16; i++) {
      const angle = target.yaw + (i * Math.PI) / 8
      const point = { x: target.x + radius * Math.sin(angle), z: target.z - radius * Math.cos(angle) }
      if (!fits(room, objects, point) || !reachable(room, target, point)) continue
      if (players.some((other) => distance(other, point) < 0.55)) continue
      return { ...point, yaw: angle + Math.PI }
    }
  }
  return null
}

export function initialItems(world) {
  const items = [...world.origins]
  for (const [id, stock] of world.stock) {
    if (!stock.kind) continue
    const drawer = world.origins.find((o) => o.id === id)
    items.push({
      id: id + '-inside',
      kind: stock.kind,
      ...(stock.kind === 'spray' ? { remaining: sprayCapacity } : {}),
      container: id,
      room: drawer.room,
      x: drawer.x,
      z: drawer.z,
      yaw: drawer.yaw,
      owner: null,
      on: false,
      text: '',
    })
  }
  return items
}

export function drawerContent(layer, drawer) {
  return layer.find((o) => o.container === drawer.id && !o.owner)
}

export function displayObject(item, layer, ringing) {
  if (item.kind === 'phone') return { ...item, ringing }
  if (item.kind !== 'cabinet' || !item.open) return item
  const o = drawerContent(layer, item)
  return { ...item, content: o ? { id: o.id, kind: o.kind, on: o.on, remaining: o.remaining } : null }
}

export function canPlace(world, room, objects, item, point, occupants = []) {
  const radius = kinds[item.kind].radius
  return (
    fits(
      room,
      objects.filter((o) => o.id !== item.id),
      point,
      radius + 0.08,
    ) &&
    room.doors.every((d) => distance(d, point) > 1.85 + radius) &&
    occupants.every((p) => distance(p, point) > 0.25 + radius) &&
    world.origins.every(
      (o) =>
        o.room !== room.id ||
        o.id === item.id ||
        !kinds[o.kind].portable ||
        distance(o, point) > radius + kinds[o.kind].radius + 0.08,
    )
  )
}

export function recoveredItems(players) {
  return players.flatMap(({ held }) =>
    held && !held.deployed && held.remaining !== 0 && smallItems.includes(held.kind) ? [held.kind] : [],
  )
}
