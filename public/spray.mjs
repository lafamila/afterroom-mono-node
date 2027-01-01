import { aimAtSurface, paintPoint } from './walls.mjs'
import { meterPaint } from './paint-budget.mjs'
import { sprayCapacity, sprayReach } from './rules.mjs'

// Keep local strokes visible until the server returns the painted room.
// Each packet repeats the previous endpoint so slow connections don't leave gaps.
export function createSprayPen(camera, audio, send, settled = undefined) {
  const pending = new Set()
  let batch,
    previous,
    timer,
    nextHiss = 0,
    version = 0

  function flush() {
    if (!batch) return
    clearTimeout(timer)
    const stroke = batch
    batch = null
    send('spray', stroke).finally(() => {
      pending.delete(stroke)
      version--
      settled?.()
    })
  }

  function lift() {
    flush()
    previous = null
  }

  function discard() {
    clearTimeout(timer)
    pending.delete(batch)
    batch = previous = null
  }

  function append(room, hit) {
    const uv = [Number(hit.u.toFixed(5)), Number(hit.v.toFixed(5))]
    if (batch?.points.length === 32) flush()
    if (!batch) {
      batch = { id: camera.held.id, room, wall: hit.wall, points: previous ? [previous.uv] : [] }
      pending.add(batch)
      timer = setTimeout(flush, 100)
    }
    batch.points.push(uv)
    previous = { ...hit, uv }
    version--
    if (performance.now() >= nextHiss) {
      audio.play('spray', 'spray')
      nextHiss = performance.now() + 125
    }
  }

  function sample(game, hit, trace = undefined) {
    const { room, objects } = game
    if (!hit || (trace && !snapshot(room).remaining)) {
      lift()
      return false
    }
    if (previous && hit.wall !== previous.wall) lift()
    if (previous) {
      const distance = Math.hypot(hit.x - previous.x, hit.y - previous.y, hit.z - previous.z)
      if (distance < 0.018) return true
      // A flat canvas may jump across a whole wall in a single pointer event.
      if (distance > (trace ? 0.06 : 0.22)) {
        // Sample the surface so even a fast drag cannot cut across a door.
        const start = previous
        const steps = Math.ceil(distance / (trace ? 0.06 : 0.12))
        for (let i = 1; i < steps; i++) {
          const u = start.u + ((hit.u - start.u) * i) / steps
          const v = start.v + ((hit.v - start.v) * i) / steps
          const p = trace ? trace(game, hit.wall, u, v) : paintPoint(room, hit.wall, u, v)
          if (!p || (!trace && !sprayReach(camera, p, objects))) {
            lift()
            continue
          }
          append(room.id, trace ? p : { ...p, u, v, wall: hit.wall })
          if (trace && batch.points.length === 32 && !snapshot(room).remaining) return true
        }
      }
    }
    append(room.id, hit)
    return true
  }

  function snapshot(room) {
    let remaining = camera.held?.remaining ?? sprayCapacity
    if (!pending.size || camera.held?.kind !== 'spray') return { room, remaining }
    const local = []
    for (const stroke of pending) {
      if (!remaining) break
      if (stroke.id !== camera.held.id || stroke.room !== room.id) continue
      const mark = meterPaint(room, stroke.wall, stroke.points, remaining)
      remaining = mark.remaining
      local.push({ wall: stroke.wall, points: mark.points })
    }
    if (local.length) room = { ...room, paint: room.paint.concat(local), paintVersion: version }
    return { room, remaining }
  }
  return { sample, lift, discard, snapshot }
}

export function createSprayer(canvas, camera, audio, send) {
  const pen = createSprayPen(camera, audio, send)
  function target(game, x, y) {
    // A server started before per-can metering omits remaining. Only an
    // explicit zero means empty; the server still validates each stroke.
    if (camera.held?.kind !== 'spray' || camera.held.remaining === 0) return false
    const { room, objects } = game
    const width = canvas.clientWidth,
      height = canvas.clientHeight
    const hit = aimAtSurface(room, camera, width / height, (x * 2) / width - 1, 1 - (y * 2) / height)
    return hit && sprayReach(camera, hit, objects) ? hit : null
  }

  return {
    target,
    sample: (game, x, y) => pen.sample(game, target(game, x, y)),
    lift: pen.lift,
    discard: pen.discard,
    preview: room => pen.snapshot(room).room,
  }
}
