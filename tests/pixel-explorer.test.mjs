import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { inflateSync } from 'node:zlib'
import { drawExplorer, explorerAtlas } from '../public/pixel/explorer.mjs'
import { emotes } from '../public/emotes.mjs'

// The offline baker writes one RGBA image with unfiltered scanlines.
const png = readFileSync(new URL('../public/pixel/explorer.png', import.meta.url))
const width = png.readUInt32BE(16), height = png.readUInt32BE(20)
const parts = []
for (let n = 8; n < png.length; n += png.readUInt32BE(n) + 12)
  if (png.toString('ascii', n + 4, n + 8) === 'IDAT') parts.push(png.subarray(n + 8, n + 8 + png.readUInt32BE(n)))
const pixels = inflateSync(Buffer.concat(parts))
const south = Math.PI
const held = { kind: 'radio' }

function render(options = {}) {
  const draws = [], accents = []
  const ctx = {
    imageSmoothingEnabled: true, fillStyle: '#000',
    drawImage(image, sx, sy, w, h, x, y, dw, dh) {
      assert.equal(image, png)
      assert.equal(this.imageSmoothingEnabled, false)
      assert.ok(sx >= 0 && sy >= 0 && sx + w <= width && sy + h <= height)
      assert.ok(Number.isInteger(x) && Number.isInteger(y) && dw === w && dh === h)
      draws.push({ sx, sy, w, h, x, y })
    },
    fillRect(...args) { accents.push([this.fillStyle, ...args]) },
  }
  const pose = { yaw: south, phase: 0, moving: false, running: false, tint: 0, held: null, emote: null, progress: 0, ...options }
  const hand = drawExplorer(ctx, png, pose, .1, -.2)
  assert.deepEqual(drawExplorer(null, png, pose, .1, -.2), hand)
  assert.equal(ctx.imageSmoothingEnabled, true)
  assert.equal(ctx.fillStyle, '#000')
  return { hand, draws, accents }
}

test('pixel art has hard transparency, a single foot anchor and no clipped cells', () => {
  assert.equal(png[24], 8)
  assert.equal(png[25], 6)
  assert.ok(width <= 2048 && height <= 2048)
  const { draws } = render()
  const { w, h } = draws[0]
  assert.equal(width % w, 0)
  assert.equal(height % h, 0)
  const stride = width * 4 + 1
  for (let y = 0; y < height; y++) {
    assert.equal(pixels[y * stride], 0)
    for (let x = 0; x < width; x++) {
      const a = pixels[y * stride + x * 4 + 4]
      if (!a) continue
      assert.equal(a, 255)
      assert.ok(x % w > 0 && x % w < w - 1 && y % h > 0 && y % h < h - 1, 'clipped at ' + x + ',' + y)
    }
  }
})

test('eight views use the same floor point and hold items in the projected right hand', () => {
  const seen = new Set()
  for (let i = 0; i < 8; i++) {
    const yaw = i * Math.PI / 4
    const frame = render({ yaw, held })
    seen.add(JSON.stringify(frame.draws))
    assert.deepEqual(frame, render({ yaw: yaw - Math.PI * 2, held }))
    assert.ok(Math.abs(frame.hand.handX) < 24 && frame.hand.handY < -9 && frame.hand.handY > -32)
    assert.equal(frame.hand.behind, i === 0 || i === 6 || i === 7)
  }
  assert.equal(seen.size, 8)
  assert.ok(render({ yaw: south, held }).hand.handX < 0)
  assert.ok(render({ yaw: 0, held }).hand.handX > 0)
  assert.notDeepEqual(render({ held }).draws, render().draws)
  assert.equal(new Set(Array.from({ length: 6 }, (_, tint) => JSON.stringify(render({ tint }).accents))).size, 6)
})

test('each stride wraps, alternates feet and keeps moving underneath every hand signal', () => {
  for (const running of [true, false]) {
    const walk = { moving: true, running, held }
    const cycle = Array.from({ length: 8 }, (_, i) => render({ ...walk, phase: i * Math.PI / 4 }))
    assert.equal(new Set(cycle.map(f => JSON.stringify(f.draws[0]))).size, 8)
    assert.deepEqual(render({ ...walk, phase: 2 * Math.PI }), cycle[0])
    for (const { kind: emote } of emotes) {
      const a = render({ ...walk, emote, progress: .5 })
      const b = render({ ...walk, emote, progress: .5, phase: Math.PI })
      assert.deepEqual(a.draws[0], cycle[0].draws[0])
      assert.deepEqual(b.draws[0], cycle[4].draws[0])
      assert.notDeepEqual(a.draws[1], cycle[0].draws[1])
      assert.deepEqual(render({ ...walk, emote, progress: 1 }), cycle[0])
    }
  }
  assert.notDeepEqual(render({ moving: true }).draws, render({ moving: true, running: true }).draws)
})

test('every carried pose has a solid grip and the team mark clears the visor in every frame', () => {
  const seen = new Set()
  const options = [{}, ...Array.from({ length: 16 }, (_, i) =>
    ({ moving: true, running: i >= 8, phase: i * Math.PI / 4 }))]
  for (const { kind } of emotes) {
    for (let i = 0; i < 32; i++) options.push({ emote: kind, progress: (i + .5) / 32 })
  }
  for (const pose of options) for (const item of [null, held]) for (let d = 0; d < 8; d++) {
    const { hand, draws, accents } = render({ ...pose, held: item, yaw: d * Math.PI / 4 })
    const { sx, sy, x, y } = draws[1]
    const key = sy * width + sx
    if (seen.has(key)) continue
    seen.add(key)
    const offset = (u, v) => (sy + v - y) * (width * 4 + 1) + 4 * (sx + u - x) + 1
    if (item) assert.equal(pixels[offset(hand.handX, hand.handY) + 3], 255)
    const [, left, top, w, h] = accents[0]
    for (let u = left; u < left + w; u++) for (let v = top; v < top + h; v++) {
      const i = offset(u, v)
      assert.equal(pixels[i + 3], 255)
      assert.ok(pixels[i] >= pixels[i + 1], 'the patch overlaps the blue-green lens')
    }
  }
  assert.equal(seen.size, explorerAtlas.poses * 2 * 8)
})
