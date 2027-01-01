import { sprayCapacity, sprayReach } from '../rules.mjs'
import { createSprayPen } from '../spray.mjs'
import { FLOOR, paintHit, paintPoint, paintSize, walls } from '../walls.mjs'

// Check the rounded coordinates that the server receives, including the first
// surface along the ray. An inset room can hide another wall within reach.
export function paintTarget({ room, me, objects }, wall, u, v) {
  u = Math.round(u * 1e5) / 1e5
  v = Math.round(v * 1e5) / 1e5
  const point = paintPoint(room, wall, u, v)
  const eye = { x: me.x, y: 1.59, z: me.z }
  if (!point || !sprayReach(eye, point, objects)) return null
  const ray = { x: point.x - eye.x, y: point.y - eye.y, z: point.z - eye.z }
  return paintHit(room, eye, ray)?.wall === wall ? { ...point, wall, u, v } : null
}

// A coarse scan crops each panel to the part the player can actually mark.
// Every press and intermediate sample still uses the exact geometry above.
export function paintSurfaces(game, yaw) {
  const { room, me } = game
  const facingX = Math.sin(yaw),
    facingZ = -Math.cos(yaw)
  const sheets = []
  for (let wall = FLOOR; wall < walls(room).length; wall++) {
    const [w, h] = paintSize(room, wall)
    const cols = Math.ceil(w * 6),
      rows = Math.ceil(h * 6)
    let left = cols,
      right = 0,
      bottom = rows,
      top = 0,
      score = Infinity
    for (let i = 0; i < cols; i++) {
      for (let j = 0; j < rows; j++) {
        const p = paintTarget(game, wall, (i + 0.5) / cols, (j + 0.5) / rows)
        if (!p) continue
        left = Math.min(left, i)
        right = Math.max(right, i + 1)
        bottom = Math.min(bottom, j)
        top = Math.max(top, j + 1)
        if (wall === FLOOR) continue
        const dx = p.x - me.x,
          dz = p.z - me.z,
          distance = Math.hypot(dx, dz)
        score = Math.min(score, distance - (4 * (dx * facingX + dz * facingZ)) / distance)
      }
    }
    if (!right) continue
    const width = (w * (right - left)) / cols,
      height = (h * (top - bottom)) / rows
    sheets.push({
      wall,
      score,
      width,
      height,
      at: (x, y) => ({ u: (left + x * (right - left)) / cols, v: (top - y * (top - bottom)) / rows }),
      map: ([u, v]) => [(u * cols - left) / (right - left), (top - v * rows) / (top - bottom)],
    })
  }
  return sheets.sort((a, b) => a.score - b.score || a.wall - b.wall)
}

const panel = `
  <section id="pixel-paint">
    <div class="paint-controls">
      <button data-surface="wall">벽</button>
      <button data-surface="floor">바닥</button>
      <div id="pixel-paint-walls">
        <button data-step="-1" aria-label="이전 벽">◀</button>
        <span id="pixel-paint-index"></span>
        <button data-step="1" aria-label="다음 벽">▶</button>
      </div>
    </div>
    <canvas id="pixel-paint-canvas" aria-label="스프레이 그리기"></canvas>
    <div class="paint-supply">
      <span>잔량</span>
      <div class="paint-gauge"><div id="pixel-paint-fill"></div></div>
      <output id="pixel-paint-level"></output>
    </div>
  </section>`

// Cache horizontal spans for the visible patch. Only the paint changes as a
// pointer moves, so no raycasts over the whole canvas are needed while drawing.
function stencil(game, sheet, canvas) {
  canvas.width = Math.max(1, Math.round(sheet.width * 32))
  canvas.height = Math.max(1, Math.round(sheet.height * 32))
  const { width, height } = canvas
  canvas.style.setProperty('--paint-aspect', String(width / height))
  const spans = []
  for (let y = 0; y < height; y += 2) {
    let start = -1
    for (let x = 0; x < width; x += 2) {
      const { u, v } = sheet.at((x + 0.5) / width, (y + 0.5) / height)
      if (paintTarget(game, sheet.wall, u, v)) {
        if (start < 0) start = x
      } else if (start >= 0) {
        spans.push([start, y, x - start])
        start = -1
      }
    }
    if (start >= 0) spans.push([start, y, width - start])
  }
  return spans
}

function drawSurface(canvas, sheet, spans, paint) {
  const ctx = canvas.getContext('2d')
  const { width, height } = canvas
  ctx.fillStyle = '#292a24'
  ctx.fillRect(0, 0, width, height)
  ctx.strokeStyle = '#414234'
  ctx.beginPath()
  for (let x = -height; x < width; x += 7) {
    ctx.moveTo(x, height)
    ctx.lineTo(x + height, 0)
  }
  ctx.stroke()
  ctx.save()
  ctx.beginPath()
  for (const [x, y, length] of spans) ctx.rect(x, y, length, 2)
  ctx.clip()
  const floor = sheet.wall === FLOOR
  ctx.fillStyle = floor ? '#bf9d6e' : '#dfcc8c'
  ctx.fillRect(0, 0, width, height)
  ctx.fillStyle = floor ? '#a98b62' : '#ccb878'
  for (let x = 0; x < width; x += 16) {
    ctx.fillRect(x, 0, 1, height)
    if (!floor) for (let y = 4; y < height; y += 10) ctx.fillRect(x + 8, y, 1, 2)
  }
  if (floor) for (let y = 0; y < height; y += 16) ctx.fillRect(0, y, width, 1)

  ctx.fillStyle = ctx.strokeStyle = '#d12720'
  ctx.lineCap = ctx.lineJoin = 'round'
  ctx.lineWidth = (0.082 * width) / sheet.width
  ctx.beginPath()
  for (const mark of paint) {
    if (mark.wall !== sheet.wall || !mark.points.length) continue
    const [x, y] = sheet.map(mark.points[0])
    // A tap has no line segment. Paint an explicit mark even on canvases
    // that discard zero-length paths.
    if (mark.points.length === 1) {
      const size = ctx.lineWidth
      ctx.fillRect(x * width - size / 2, y * height - size / 2, size, size)
      continue
    }
    ctx.moveTo(x * width, y * height)
    for (let i = 1; i < mark.points.length; i++) {
      const [u, v] = sheet.map(mark.points[i])
      ctx.lineTo(u * width, v * height)
    }
  }
  ctx.stroke()
  ctx.restore()
}

export function createPixelPaint({ $, open, close, audio, toast, send }) {
  let active

  function draw() {
    if (!active || $('pixel-paint') !== active.root || !$('dialog').open) return
    const { game, pen, sheet, spans, canvas } = active
    const { room, remaining } = pen.snapshot(game.room)
    drawSurface(canvas, sheet, spans, room.paint)
    const percent = (100 * remaining) / sprayCapacity
    $('pixel-paint-level').textContent = (remaining ? Math.max(1, Math.floor(percent)) : 0) + '%'
    $('pixel-paint-fill').style.width = percent + '%'
  }

  function lift() {
    if (!active) return
    const { pen, canvas, pointer } = active
    active.pointer = null
    pen.lift()
    if (pointer != null && canvas.hasPointerCapture(pointer)) canvas.releasePointerCapture(pointer)
  }

  function select(sheet) {
    lift()
    const { game, root, canvas, panels, ground } = active
    const floor = sheet.wall === FLOOR
    active.sheet = sheet
    active.spans = stencil(game, sheet, canvas)
    for (const button of root.querySelectorAll('[data-surface]')) {
      const isFloor = button.dataset.surface === 'floor'
      button.disabled = isFloor ? !ground : !panels.length
      button.setAttribute('aria-pressed', String(isFloor === floor))
    }
    $('pixel-paint-walls').hidden = floor || panels.length < 2
    if (!floor) $('pixel-paint-index').textContent = panels.indexOf(sheet) + 1 + '/' + panels.length
    canvas.dataset.wall = String(sheet.wall)
    draw()
  }

  function stop() {
    if (!active) return
    const { root, listeners } = active
    listeners.abort()
    lift()
    active = null
    if ($('pixel-paint') === root && $('dialog').open) close()
    root.remove()
  }

  function update(game, camera) {
    if (!active) return
    const { room, me } = game
    const before = active.game
    if (
      game.result ||
      before.started !== game.started ||
      before.room.id !== room.id ||
      before.room.propSet !== room.propSet ||
      me.held?.id !== before.me.held.id
    ) {
      active.pen.discard()
      return stop()
    }
    if (!$('dialog').open || $('pixel-paint') !== active.root) return stop()
    active.game = game
    const key = JSON.stringify([
      me.x,
      me.z,
      room.doors.map((d) => [d.x, d.z, d.yaw]),
      game.objects.map((o) => [o.kind, o.x, o.z]),
    ])
    if (key !== active.layout) {
      active.layout = key
      const sheets = paintSurfaces(game, camera.yaw)
      active.panels = sheets.filter((s) => s.wall !== FLOOR)
      active.ground = sheets.find((s) => s.wall === FLOOR)
      const sheet = sheets.find((s) => s.wall === active.sheet?.wall) ?? sheets[0]
      if (!sheet) {
        stop()
        toast('칠할 곳에 가까이 다가가세요.')
        return
      }
      select(sheet)
    } else if (
      before.room.paintVersion !== room.paintVersion ||
      before.me.held.remaining !== me.held.remaining
    ) {
      draw()
    }
  }

  function show(game, camera) {
    if (game.me.held?.kind !== 'spray' || game.result) return
    stop()
    open('스프레이', panel)
    const root = $('pixel-paint'),
      canvas = $('pixel-paint-canvas')
    const listeners = new AbortController(),
      options = { signal: listeners.signal }
    const session = {
      root,
      canvas,
      listeners,
      game,
      pointer: null,
      pen: null,
      get held() {
        return this.game.me.held
      },
    }
    active = session
    session.pen = createSprayPen(session, audio, send, () => {
      if (active === session) draw()
    })
    update(game, camera)
    if (!active) return

    root.addEventListener(
      'click',
      (e) => {
        const button = e.target.closest('button')
        if (!button || button.disabled) return
        const { sheet, panels, ground } = active
        if (button.dataset.step) {
          select(panels[(panels.indexOf(sheet) + Number(button.dataset.step) + panels.length) % panels.length])
        } else if (button.getAttribute('aria-pressed') !== 'true') {
          select(button.dataset.surface === 'floor' ? ground : panels[0])
        }
      },
      options,
    )

    function mark(e) {
      const area = canvas.getBoundingClientRect()
      const x = (e.clientX - area.left) / area.width,
        y = (e.clientY - area.top) / area.height
      const { sheet, game } = active
      const { u, v } = sheet.at(x, y)
      const hit = x >= 0 && y >= 0 && x <= 1 && y <= 1 ? paintTarget(game, sheet.wall, u, v) : null
      session.pen.sample(game, hit, paintTarget)
      draw()
    }
    canvas.addEventListener(
      'pointerdown',
      (e) => {
        if (active.pointer != null || e.button !== 0) return
        e.preventDefault()
        if (!session.pen.snapshot(active.game.room).remaining) return audio.play('empty', 'spray')
        active.pointer = e.pointerId
        canvas.setPointerCapture(e.pointerId)
        mark(e)
      },
      options,
    )
    canvas.addEventListener(
      'pointermove',
      (e) => {
        if (active.pointer === e.pointerId) mark(e)
      },
      options,
    )
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
      canvas.addEventListener(
        type,
        (e) => {
          if (active.pointer === e.pointerId) lift()
        },
        options,
      )
    }
    window.addEventListener('blur', lift, options)
    window.addEventListener('pagehide', lift, options)
    $('dialog').addEventListener(
      'close',
      () => {
        if (!$('dialog').open) stop()
      },
      options,
    )
  }

  function discard() {
    active?.pen.discard()
    stop()
  }
  return { show, update, stop, discard }
}
