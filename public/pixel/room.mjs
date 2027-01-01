import { doorShape, walls, FLOOR } from '../walls.mjs'
import { randomFrom } from '../graphics/surfaces.mjs'
import { px, py, tileX, tileZ, wallDepth, markPosition } from './field.mjs'

// Local wall coordinates run left-to-right. Positive local Y points into the
// room, exactly as it does for the wall UVs used by the shared spray system.
function along(ctx, edge, fn) {
  ctx.save()
  ctx.transform(edge.c, edge.s, -edge.s, edge.c, px(edge.x), py(edge.z))
  fn()
  ctx.restore()
}

function surface(room) {
  const canvas = document.createElement('canvas')
  canvas.width = px(room.w) + 64
  canvas.height = py(room.d) + 128
  const ctx = canvas.getContext('2d')
  ctx.imageSmoothingEnabled = false
  ctx.translate(canvas.width / 2, canvas.height / 2)
  return { canvas, ctx }
}

function floorPath(ctx, room) {
  ctx.beginPath()
  for (const rect of room.rects)
    ctx.rect(px(rect.x - rect.w / 2), py(rect.z - rect.d / 2), px(rect.w), py(rect.d))
}

const palette = [
  [1.07, 1.02, .92], [.89, 1.04, 1.02], [1.05, .99, .99],
  [.89, .96, 1.08], [1.01, .95, .93], [.8, 1.05, 1.1],
]

function printRoom(ctx, room, random) {
  const { width, height } = ctx.canvas
  const sheet = ctx.getImageData(0, 0, width, height)
  const data = sheet.data
  const tone = palette[room.goal ? 5 : room.theme % 5]
  // Limit the colour ramp after shading to keep the wallpaper, lights and
  // carpet in one palette. The room art is stamped once, never per frame.
  for (let i = 0; i < data.length; i += 4) {
    if (!data[i + 3]) continue
    const x = (i / 4 % width) / width - .5
    const y = i / data.length - .5
    const light = 1.09 - .85 * x * x - .49 * y * y + (random() - .5) * .044
    for (let c = 0; c < 3; c++) {
      const n = data[i + c]
      data[i + c] = Math.round((n > 223 ? n : n * tone[c] * light) / 7) * 7
    }
  }
  ctx.putImageData(sheet, 0, 0)
}

export function floorArt(room, atlas) {
  const { canvas, ctx } = surface(room)
  const random = randomFrom(room.seed)
  const left = -px(room.w / 2), top = -py(room.d / 2)
  const finish = room.goal ? 4 : room.theme % 5
  const wallY = finish ? 194 + (finish - 1) * 136 : 0
  const floorY = finish ? wallY + 64 : 122
  // Overlap the caps at convex corners, then print the long north walls.
  for (const edge of [...walls(room)].sort((a, b) => a.c - b.c)) along(ctx, edge, () => {
    const w = Math.round(edge.length * (edge.s ? tileZ : tileX))
    const d = wallDepth(edge), pad = edge.s ? 0 : 24, start = -w / 2 - pad
    ctx.save()
    ctx.beginPath()
    ctx.rect(start, -d, w + pad * 2, d)
    ctx.clip()
    for (let x = start; x < -start; x += 288) {
      ctx.drawImage(atlas, 0, wallY, 288, 64, x, -d, 288, d)
    }
    // Worn brass strip along the outside of the cutaway wall.
    ctx.fillStyle = '#84633c'
    ctx.fillRect(start, -d + 3, w + pad*2, 1)
    for (let pos = start + 6; pos < -start; pos += 24) {
      ctx.fillStyle = '#c19c60'
      ctx.fillRect(pos, -d + 3, 1, 1)
    }
    if (edge.c !== 1) {
      ctx.fillStyle = edge.s ? '#21180d75' : '#241b0caf'
      ctx.fillRect(start, -d, w + pad * 2, d)
      ctx.fillStyle = '#e9b76499'
      ctx.fillRect(start, -4, w + pad * 2, 1)
    }
    ctx.fillStyle = '#1e1712'
    ctx.fillRect(start, -d, w + pad * 2, 3)
    ctx.fillRect(start, -1, w + pad * 2, 1)
    ctx.restore()
  })

  ctx.save()
  floorPath(ctx, room)
  ctx.clip()
  for (let x = left; x < -left; x += 288)
    for (let y = top; y < -top; y += 72) ctx.drawImage(atlas, 0, floorY, 288, 72, x, y, 288, 72)

  // Old seams, specks and pressure marks vary with the seed.
  for (let i = 0; i < room.w * room.d / 5; i++) {
    const x = Math.round(left * (1 - random() * 2)), y = Math.round(top * (1 - random() * 2))
    ctx.fillStyle = random() < .78 ? '#45210d15' : '#fbe1a510'
    for (let j = 0; j < 18; j++) {
      const r = Math.round(random() * 10)
      ctx.fillRect(x + Math.floor(random() * 13) - r, y + Math.floor(random() * 8), r, 1)
    }
  }
  for (const edge of walls(room)) along(ctx, edge, () => {
    const w = edge.length * (edge.s ? tileZ : tileX)
    const shade = ctx.createLinearGradient(0, 0, 0, edge.c === 1 ? 27 : 20)
    shade.addColorStop(0, '#271504a8')
    shade.addColorStop(.15, '#3d210874')
    shade.addColorStop(1, '#37271300')
    ctx.fillStyle = shade
    ctx.fillRect(-w / 2, 0, w, 28)
    if (edge.c === 1) {
      ctx.save()
      ctx.globalCompositeOperation = 'screen'
      ctx.scale(1, 1.75)
      for (let x = -w / 2 + 49; x < w / 2 - 12; x += 144) {
        halo(ctx, x, 6, 64, '#ffe3887d')
        halo(ctx, x, 14, 26, '#ffde582c')
      }
      ctx.restore()
    }
  })
  ctx.restore()

  printRoom(ctx, room, random)
  return canvas
}

// Rebuild only the paint layer when a remote stroke arrives.
export function paintArt(room) {
  const { ctx, canvas } = surface(room)
  for (const { wall, points } of room.paint ?? []) {
    const positions = points.map(([u, v]) => markPosition(room, wall, u, v))
    const r = wall === FLOOR ? 2 : 1
    ctx.fillStyle = '#ad231b'
    let previous
    for (const point of positions) {
      if (point) {
        const from = previous ?? point
        const dx = point.x - from.x, dy = point.y - from.y
        const n = Math.max(1, Math.abs(dx), Math.abs(dy))
        for (let i = 1; i <= n; i++)
          ctx.fillRect(from.x + Math.round(dx * i / n) - 1, from.y + Math.round(dy * i / n) - 1, r + 1, r + 1)
      }
      previous = point
    }
  }
  return canvas
}

function halo(ctx, x, y, radius, color) {
  const light = ctx.createRadialGradient(x, y, 0, x, y, radius)
  light.addColorStop(0, color)
  light.addColorStop(1, '#f8c56600')
  ctx.fillStyle = light
  ctx.fillRect(x - radius, y - radius, radius * 2, radius * 2)
}

export function lightFloor(ctx, room, x, y, radius, color) {
  ctx.save()
  floorPath(ctx, room)
  ctx.clip()
  halo(ctx, x, y, radius, color)
  ctx.restore()
}

export function doorFrame(room, door, cutaway) {
  const style = Math.min(3, doorShape(room,door).style)
  return cutaway
    ? { style, sx:144+36*style, width:36, height:28 }
    : { style, sx:31*style, width:31, height:58 }
}

export function doorArt(ctx, atlas, room, door, movement, t) {
  const c = Math.round(Math.cos(door.yaw)), s = Math.round(Math.sin(door.yaw))
  const frame = doorFrame(room,door,!!s)
  const { style, sx, width, height:h } = frame
  along(ctx, { ...door, c, s }, () => {
    const left = -Math.round(width / 2)
    ctx.fillStyle = '#17120f'
    ctx.fillRect(left - 2, -h - 1, width + 4, h + 3)
    if (s) {
      ctx.fillStyle = '#725535'
      ctx.fillRect(left - 2, -h - 1, width + 4, 2)
      ctx.fillRect(left - 2, -h, 2, h + 3)
      ctx.fillRect(left + width, -h, 2, h + 3)
      ctx.fillStyle = '#ce9c5d'
      ctx.fillRect(left, 1, width, 1)
    }
    ctx.drawImage(atlas, sx, 64, width, h, left, -h, width, h)
    if (door.locked) {
      if (!movement) return
      const x = left + width - 6, y = (s ? 19 : 32) - h
      if (style === 3) {
        const at = y + Math.round(3*movement)
        ctx.fillStyle = '#602119'
        ctx.fillRect(left+5,y-2,width-10,6)
        ctx.fillStyle = '#c8843d'
        ctx.fillRect(left+5,at-1,width-10,3)
        ctx.fillStyle = '#fff2ac'
        ctx.fillRect(left+5,at-1,width-10,1)
      } else {
        ctx.fillStyle = '#44241c'
        ctx.fillRect(x-6,y-1,8,4)
        ctx.fillStyle = '#ffce73'
        for (let i=0; i<7; i++) ctx.fillRect(x-i,y+Math.round(movement*i/2),2,2)
      }
      return
    }
    const glow = .84 + .06 * Math.sin(t * 3 + door.x)
    // Slide the leaf under the jamb at its native scale. No view into the next room.
    const gap = 5
    ctx.drawImage(atlas, sx+3+gap, 68, width-6-gap, h-6, left+3, -h+4, width-6-gap, h-6)
    ctx.fillStyle = '#fee897'
    ctx.fillRect(left + 2, -2, width - 4, 3)
    ctx.fillStyle = '#fffde0'
    ctx.fillRect(left+width-3-gap, -h+4, gap, h-4)
    ctx.save()
    ctx.beginPath()
    ctx.rect(-72, -h, 144, h + 66)
    ctx.clip()
    ctx.globalCompositeOperation = 'screen'
    ctx.globalAlpha = glow
    halo(ctx, left + width - 7, -h / 2, h * .6, '#ffb84a7d')
    halo(ctx, 0, 0, 49, '#ffcc69ba')
    // Pixel rows fan out over the carpet.
    for (let row = 0; row < 33; row++) {
      ctx.fillStyle = 'rgba(255,221,133,' + (.36 * (1 - row / 33)) + ')'
      ctx.fillRect(left + 3 - Math.floor(row / 3), row, width - 6 + Math.floor(row * .78), 1)
    }
    ctx.restore()
  })
  return frame
}
