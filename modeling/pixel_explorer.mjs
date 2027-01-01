// Run node modeling/pixel_explorer.mjs from the project root. Pass --proof DIR
// to also inspect the actual game poses in an existing directory.
import { readFileSync, writeFileSync } from 'node:fs'
import { crc32, deflateSync } from 'node:zlib'
import { markPlayer, pivots, zones } from '../public/graphics/player.mjs'
import { waist } from '../public/graphics/gestures.mjs'
import { drawExplorer, explorerAtlas, explorerMotion } from '../public/pixel/explorer.mjs'

const { width: w, height: h, columns, upper, poses } = explorerAtlas
const width = columns * w, height = Math.ceil((upper + poses * 16) / columns) * h
const atlas = new Uint32Array(width * height)
const proof = process.argv.indexOf('--proof')
const output = process.argv.indexOf('--output')
const quality = 3, rw = w * quality, rh = h * quality
const ink = 0x1b1826
const rubber = [0x171622, 0x292533, 0x403e49, 0x5d5f61, 0x8b9186]
const gold = [0x663324, 0x945026, 0xbb7326, 0xe39c2f, 0xf8c94c, 0xffe992]
const metal = [0x292532, 0x444341, 0x626967, 0x949d8d, 0xe1d9af]
const lens = [0x102632, 0x113e4a, 0x15626b, 0x219796, 0x5ed9c5, 0xc5fff1]
const band = [0x875137, 0xc49759, 0xf0dc99, 0xfff0bb]
const filterRim = [0x823a25, 0xae502a, 0xe17939, 0xffac6e]
const ramp = [rubber, gold, gold, gold, lens, rubber, rubber, rubber, metal, band, rubber, metal, filterRim]
const mix = (a, b, f) => a + (b - a) * f
const clamp = n => Math.max(0, Math.min(1, n))

function model(name) {
  const m = JSON.parse(readFileSync('public/models/' + name + '.json', 'utf8'))
  const flags = new Float32Array(m.positions.length * 4)
  markPlayer(flags, m)
  const vertices = []
  for (let i = 0; i < m.positions.length / 3; i++) {
    const p = m.positions.slice(i * 3, i * 3 + 3), n = m.normals.slice(i * 3, i * 3 + 3)
    let zone = flags[i * 12 + 9]
    const limb = flags[i * 12 + 10] - 1
    const tone = Math.max(...m.colors.slice(i * 3, i * 3 + 3))
    // Preserve the two copper-edged filter cartridges and the central valve
    // under reduction. Their original ring profiles are less than a pixel thick.
    if (limb === 4 && p[1] < 1.61 && p[2] > .14) {
      if (Math.abs(p[0]) > .062) {
        p[1] += (p[1] - 1.553) * .32 - .019
        p[2] += .013
        if (!zone) zone = 12
        else if (tone > .41) zone = zones.metal
      } else if (p[2] > .204 && tone > .33) zone = zones.metal
    }
    vertices.push({ p, n, zone, limb, tone })
  }
  return { ...m, vertices }
}
const suit = model('player'), grip = model('gripCan'), finger = model('pointHand')
const sockets = pivots(suit.sockets)
const joints = Array.from({ length: 8 }, (_, i) => Array.from(sockets.slice(i * 3, i * 3 + 3)))
const leftStart = suit.indices.findIndex(i => i >= suit.limbs.leftArm.at(-1)[0])
const neck = [0, 1.495, .022], core = [0, waist, 0]

function rotate(m, vector) {
  const [x, y, z] = vector
  return [m[0]*x + m[3]*y + m[6]*z, m[1]*x + m[4]*y + m[7]*z, m[2]*x + m[5]*y + m[8]*z]
}
function bend(angle) {
  const c = Math.cos(angle), s = Math.sin(angle)
  return [1, 0, 0, 0, c, s, 0, -s, c]
}
function around(m, v, pivot, weight = 1) {
  const r = rotate(m, [v[0] - pivot[0], v[1] - pivot[1], v[2] - pivot[2]])
  return [0, 1, 2].map(i => mix(v[i], pivot[i] + r[i], weight))
}

// The shoulder, elbow, hip and knee order matches graphics/program.mjs.
// Enlarge the hood around its own neck before posing it for a readable face.
function deform(vertex, { angles, gesture: g }) {
  let { p, n, limb, zone, tone } = vertex
  if (limb === 4) {
    const enlarged = [p[0] * 2.04, neck[1] + (p[1] - neck[1]) * 1.97, neck[2] + (p[2] - neck[2]) * 1.56]
    p = around(g.head, enlarged, neck)
    n = rotate(g.head, n)
  } else if (limb >= 0) {
    const root = joints[limb * 2], hinge = joints[limb * 2 + 1]
    const t = clamp(.5 + (hinge[1] - p[1]) / .096)
    const weight = limb < 2 && zone === zones.straps && Math.abs(p[1] - hinge[1]) < .1 ? .5 : t * t * (3 - 2 * t)
    const elbow = bend(angles[limb * 2 + 1] * weight), hip = bend(angles[limb * 2])
    p = around(hip, around(elbow, p, hinge), root)
    n = rotate(hip, rotate(elbow, n))
    if (limb >= 2) {
      const arm = limb === 2 ? g.left : g.right
      p = around(arm, p, root)
      n = rotate(arm, n)
    }
  }
  if (limb < 0 || limb >= 2) {
    const weight = limb < 0 ? clamp((p[1] - .885) / .205) : 1
    p = around(g.torso, p, core, weight)
    n = rotate(g.torso, n)
  }
  return { p, n, zone, tone, limb }
}

function pose(frame, held, legs) {
  const state = explorerMotion(legs && frame > 16 ? 0 : frame, held)
  if (legs && frame > 16) {
    const knee = (frame - 16) / 4
    state.angles.splice(0, 4, -knee * .52, knee, -knee * .52, knee)
  }
  const positions = [], triangles = []
  function append(m, start = 0, end = m.indices.length) {
    const ids = new Map()
    for (let i = start; i < end; i++) {
      const index = m.indices[i], v = m.vertices[index]
      if ((v.limb === 0 || v.limb === 1) !== legs) continue
      if (!ids.has(index)) {
        ids.set(index, positions.length)
        positions.push(deform(v, state))
      }
      triangles.push(ids.get(index))
    }
  }
  if (state.gesture.kind === 'point') {
    append(suit, 0, leftStart)
    append(finger)
    if (!held) append(suit, suit.restArmFirst)
  } else append(suit, 0, held ? suit.restArmFirst : suit.indices.length)
  if (held) append(grip)
  const ground = legs ? positions.reduce((min, v) => Math.min(min, v.p[1]), Infinity) : 0
  // The original mask has two five-slot filter caps. The slots collapse at
  // game resolution, so retain the bezel and dark centre as one pixel cluster.
  const caps = legs ? [] : [-1, 1].map(side => deform({
    p: [.117 * side, 1.534, .214], n: [.55 * side, -.18, .815], limb: 4,
  }, state))
  return { positions, triangles, ground, legs, caps }
}

function raster(mesh, direction) {
  const s = Math.sin(direction * Math.PI / 4), c = Math.cos(direction * Math.PI / 4)
  const depth = new Float32Array(rw * rh).fill(-100)
  const shade = new Float32Array(rw * rh), zonesAt = new Uint8Array(rw * rh)
  const screen = mesh.positions.map(({ p: [x, y, z], n: [nx, ny, nz], zone, tone }) => {
    y -= mesh.ground
    const forward = -x * s - z * c, right = -x * c + z * s
    const dx = -nx * c + nz * s, dz = -nx * s - nz * c
    let light = .39 + .32 * ny + .19 * dz - .245 * dx
    if (zone === zones.visor) {
      light = .48 + .8 * ny - .23 * dx + (Math.abs(x + y * .19 - .29) < .025 ? .25 : 0)
    } else if (ramp[zone] === gold) {
      light += (tone - .82) * 1.1
    } else if (ramp[zone] === rubber || ramp[zone] === metal) {
      light += (tone - .4) * 1.05
    }
    return {
      x: (w / 2 + 35 * right) * quality - .5,
      y: ((mesh.legs ? 28 : 48) + 11 * forward - 19 * y) * quality - .5,
      z: forward + .45 * y, light, zone,
    }
  })
  const tris = mesh.triangles
  for (let i = 0; i < tris.length; i += 3) {
    const a = screen[tris[i]], b = screen[tris[i+1]], d = screen[tris[i+2]]
    const bx = b.x - a.x, by = b.y - a.y, dx = d.x - a.x, dy = d.y - a.y
    const area = bx * dy - by * dx
    if (area >= -.0001) continue
    const x0 = Math.max(0, Math.ceil(Math.min(a.x,b.x,d.x))), x1 = Math.min(rw-1, Math.floor(Math.max(a.x,b.x,d.x)))
    const y0 = Math.max(0, Math.ceil(Math.min(a.y,b.y,d.y))), y1 = Math.min(rh-1, Math.floor(Math.max(a.y,b.y,d.y)))
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const u = ((x-a.x)*dy - (y-a.y)*dx) / area
      const v = (bx*(y-a.y) - by*(x-a.x)) / area
      if (u < 0 || v < 0 || u + v > 1) continue
      const z = a.z + (b.z-a.z)*u + (d.z-a.z)*v
      const k = y*rw + x
      if (z <= depth[k]) continue
      depth[k] = z
      shade[k] = a.light + (b.light-a.light)*u + (d.light-a.light)*v
      zonesAt[k] = a.zone
    }
  }

  // Resolve coverage before palette mapping. Outline only occupied clusters,
  // leaving the background fully transparent even after reduction.
  const out = new Uint32Array(w * h)
  const front = new Float32Array(w * h).fill(-100)
  const votes = new Uint8Array(ramp.length), light = new Float32Array(ramp.length)
  for (let i = 0; i < out.length; i++) {
    const offset = (i % w) * quality + Math.floor(i / w) * quality * rw
    votes.fill(0)
    light.fill(0)
    let best = 0, count = 0
    for (let y = 0; y < quality; y++) for (let x = 0; x < quality; x++) {
      const k = offset + y * rw + x, zone = zonesAt[k]
      if (depth[k] === -100) continue
      count++
      front[i] = Math.max(front[i], depth[k])
      light[zone] += shade[k]
      if (++votes[zone] > votes[best]) best = zone
    }
    if (count < 4) { front[i] = -100; continue }
    const palette = ramp[best]
    const level = Math.round(clamp(light[best]/votes[best]) * (palette.length - 1))
    out[i] = palette[level]
  }
  for (let i = 0; i < out.length; i++) {
    const closest = Math.max(front[i-1], front[i+1], front[i-w], front[i+w])
    if (!out[i] && closest !== -100 && Number.isFinite(closest)) out[i] = ink
    else if (closest > front[i] + .21) out[i] = ink
  }
  for (const { p: [x, y, z], n } of mesh.caps) {
    if (-n[0]*s - n[2]*c + .45*n[1] < .5) continue
    const cx = Math.floor(w / 2 + 35 * (-x*c + z*s))
    const cy = Math.floor(48 + 11 * (-x*s - z*c) - 19*y)
    const bezel = [0, rubber[0], metal[2], metal[3], filterRim[2]]
    const pattern = ['03320', '31112', '21111', '04110']
    for (const [j, row] of pattern.entries()) for (let k = 0; k < row.length; k++) {
      const i = (cy+j-2)*w + cx+k-2
      if (out[i] && bezel[row[k]] && front[i] < -x*s-z*c + .45*y + .08) out[i] = bezel[row[k]]
    }
  }
  return out
}

function png(file, pixels, w, h) {
  const data = Buffer.alloc((1 + w * 4) * h)
  let p = 0
  for (let y = 0; y < h; y++) {
    p++
    for (let x = 0; x < w; x++) {
      const color = pixels[y*w+x]
      data[p++] = color >> 16
      data[p++] = color >> 8
      data[p++] = color
      data[p++] = color ? 255 : 0
    }
  }
  function chunk(name, bytes) {
    const out = Buffer.alloc(12 + bytes.length)
    out.writeUInt32BE(bytes.length)
    out.write(name, 4)
    bytes.copy(out, 8)
    out.writeUInt32BE(crc32(out.subarray(4, -4)), out.length - 4)
    return out
  }
  const header = Buffer.alloc(13)
  header.writeUInt32BE(w)
  header.writeUInt32BE(h, 4)
  header[8] = 8
  header[9] = 6
  writeFileSync(file, Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'),
    chunk('IHDR', header), chunk('IDAT', deflateSync(data, { level: 9 })), chunk('IEND', Buffer.alloc(0))]))
}

function bake(frame, held, legs) {
  const mesh = pose(frame, held, legs)
  for (let d = 0; d < 8; d++) {
    const cell = (legs ? frame * 8 : upper + frame * 16 + (held ? 8 : 0)) + d
    const x = cell % columns * w, y = Math.floor(cell / columns) * h
    const pixels = raster(mesh, d)
    for (let j = 0; j < h; j++) atlas.set(pixels.subarray(j*w, j*w+w), (y+j)*width+x)
  }
}
for (let i = 0; i <= 20; i++) bake(i, false, true)
for (let i = 0; i < poses; i++) {
  bake(i, false, false)
  bake(i, true, false)
}
png(output < 0 ? 'public/pixel/explorer.png' : process.argv[output+1], atlas, width, height)

// Proofs use the production draw calls, including the returned hand contact.
function sheet(name, rows, cols, display, scale = 4) {
  const widthOut = cols * w * scale, heightOut = rows * 58 * scale
  const image = new Uint32Array(widthOut * heightOut).fill(0xba9c67)
  function put(x, y, color) {
    if (!color) return
    for (let j = 0; j < scale; j++) {
      const start = (y * scale + j) * widthOut + x * scale
      image.fill(color, start, start + scale)
    }
  }
  const ctx = {
    drawImage(image, sx, sy, w, h, x, y) {
      for (let j = 0; j < h; j++) for (let i = 0; i < w; i++)
        put(x+i, y+j, image[(sy+j)*width+sx+i])
    },
    fillRect(x, y, w, h) {
      for (let j = 0; j < h; j++) for (let i = 0; i < w; i++)
        put(x+i, y+j, parseInt(this.fillStyle.slice(1),16))
    },
  }
  for (let row = 0; row < rows; row++) for (let col = 0; col < cols; col++) {
    const pose = display(row, col), x = col*w + w/2, y = 48 + row*58
    const hand = drawExplorer(ctx, atlas, pose, x, y)
    if (pose.held) put(hand.handX, hand.handY, 0xff247d)
  }
  png(process.argv[proof+1] + '/' + name + '.png', image, widthOut, heightOut)
}

if (proof >= 0) {
  const directions = (row, i) => ({ yaw: i*Math.PI/4, held: row ? {kind:'radio'} : null, tint: i%6 })
  sheet('headings', 2, 8, directions, 3)
  sheet('native', 2, 8, directions, 1)
  const gestures = ['point','despair','cheer','confused','follow']
  sheet('gestures', 5, 8, (r,i) => ({ yaw: i*Math.PI/4, emote: gestures[r], progress: [.5,.65,.15,.34,.19][r] }), 3)
  sheet('motion', 6, 8, (r,i) => ({ yaw: [Math.PI, Math.PI/2,0][r%3], moving:true, running:r>=3, phase:i*Math.PI/4 }), 3)
  sheet('performance', 5, 12, (r,i) => ({ yaw:Math.PI*.75, emote:gestures[r], progress:(i+.5)/12 }), 2)
}
