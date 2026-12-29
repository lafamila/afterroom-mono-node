import { aimAtWall, wallPoint } from './walls.mjs'
import { sprayReach } from './rules.mjs'

// Keep local strokes visible until the server returns the painted room.
// Each packet repeats the previous endpoint so slow connections don't leave gaps.
export function createSprayer(canvas, camera, audio, send) {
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
    })
  }

  function lift() {
    flush()
    previous = null
  }

  function append(room, hit) {
    const uv = [Number(hit.u.toFixed(5)), Number(hit.v.toFixed(5))]
    if (batch?.points.length === 32) flush()
    if (!batch) {
      batch = { room, wall: hit.wall, points: previous ? [previous.uv] : [] }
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

  function sample(game, x, y) {
    const { room, objects } = game
    const width = canvas.clientWidth,
      height = canvas.clientHeight
    const hit = aimAtWall(room, camera, width / height, (x * 2) / width - 1, 1 - (y * 2) / height)
    if (!hit || !sprayReach(camera, hit, objects)) {
      lift()
      return false
    }
    if (previous && hit.wall !== previous.wall) lift()
    if (previous) {
      const distance = Math.hypot(hit.x - previous.x, hit.y - previous.y, hit.z - previous.z)
      if (distance < 0.018) return true
      if (distance > 0.22) {
        // Sample the wall so even a fast drag cannot cut across a door.
        const start = previous
        const steps = Math.ceil(distance / 0.12)
        for (let i = 1; i < steps; i++) {
          const u = start.u + ((hit.u - start.u) * i) / steps
          const v = start.v + ((hit.v - start.v) * i) / steps
          const p = wallPoint(room, hit.wall, u, v)
          if (!p || !sprayReach(camera, p, objects)) {
            lift()
            continue
          }
          append(room.id, { ...p, u, v, wall: hit.wall })
        }
      }
    }
    append(room.id, hit)
    return true
  }

  function preview(room) {
    if (!pending.size) return room
    const local = [...pending].filter((stroke) => stroke.room === room.id)
    return { ...room, paint: room.paint.concat(local), paintVersion: version }
  }
  return { sample, lift, preview }
}
