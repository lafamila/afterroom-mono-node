import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { kinds } from '../public/rules.mjs'

const models = [...Object.keys(kinds), 'cabinetOpen', 'sprayEmpty']

test('every item has distinct transparent current and past images for the tutorial', async () => {
  for (const kind of Object.keys(kinds)) {
    const images = await Promise.all(['', 'past/'].map(async era => {
      const png = await readFile(new URL('../public/guide-items/' + era + kind + '.png', import.meta.url))
      assert.equal(png.toString('ascii', 1, 4), 'PNG', kind)
      assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20), png[25]], [320, 240, 6], kind)
      return png
    }))
    assert.ok(!images[0].equals(images[1]), kind + ' must show the two different eras')
  }
})

async function mesh(name, period = 'past/') {
  return JSON.parse(await readFile(new URL('../public/models/' + period + name + '.json', import.meta.url)))
}

function extent(data, axis) {
  const coordinates = data.positions.filter((_, i) => i % 3 === axis)
  return [Math.min(...coordinates), Math.max(...coordinates)]
}

for (const name of models) {
  test('past ' + name + ' is a distinct mesh within its original interaction bounds', async () => {
    const [old, current] = await Promise.all([mesh(name), mesh(name, '')])
    const { positions: p, normals: n, indices, colors } = old
    assert.equal(p.length % 3, 0)
    assert.equal(n.length, p.length)
    assert.equal(colors.length, p.length)
    assert.ok(p.every(Number.isFinite))
    assert.ok(colors.every((c) => c >= 0 && c <= 1))
    assert.ok(indices.length > 0 && indices.length % 3 === 0)
    assert.ok(indices.every((i) => Number.isInteger(i) && i >= 0 && i < p.length / 3 && i <= 65535))
    assert.ok(
      p.length !== current.positions.length || p.some((v, i) => v !== current.positions[i]),
      'the old shape must be distinct, not just a replacement palette',
    )
    assert.ok(
      colors.some((v, i) => v !== current.colors[i]),
      'expected a distinct period palette',
    )
    assert.equal(extent(old, 1)[0], 0)
    for (const axis of [0, 1, 2]) {
      const bounds = extent(current, axis)
      for (const [side, value] of extent(old, axis).entries())
        assert.ok(Math.abs(value - bounds[side]) < 0.022, name + ' axis ' + axis + ' at ' + value)
    }
    for (let i = 0; i < n.length; i += 3)
      assert.ok(Math.abs(Math.hypot(n[i], n[i + 1], n[i + 2]) - 1) < 0.001)
    for (let i = 0; i < indices.length; i += 3) {
      const [a, b, c] = indices.slice(i, i + 3).map((v) => v * 3)
      const x = p[b] - p[a],
        y = p[b + 1] - p[a + 1],
        z = p[b + 2] - p[a + 2]
      const u = p[c] - p[a],
        v = p[c + 1] - p[a + 1],
        w = p[c + 2] - p[a + 2]
      const dot =
        (y * w - z * v) * (n[a] + n[b] + n[c]) +
        (z * u - x * w) * (n[a + 1] + n[b + 1] + n[c + 1]) +
        (x * v - y * u) * (n[a + 2] + n[b + 2] + n[c + 2])
      assert.ok(dot > 0, 'invalid triangle ' + i / 3)
    }
  })
}

// Orthographic ray from the front, or from above for the open drawer.
function surface({ positions: p, indices }, x, y, top = false) {
  let depth = -Infinity
  const j = top ? 2 : 1,
    k = top ? 1 : 2
  for (let i = 0; i < indices.length; i += 3) {
    const a = indices[i] * 3,
      b = indices[i + 1] * 3,
      c = indices[i + 2] * 3
    const ax = p[a] - p[c],
      ay = p[a + j] - p[c + j],
      bx = p[b] - p[c],
      by = p[b + j] - p[c + j]
    const det = ax * by - ay * bx
    if (Math.abs(det) < 1e-10) continue
    const u = ((x - p[c]) * by - (y - p[c + j]) * bx) / det
    const v = (ax * (y - p[c + j]) - ay * (x - p[c])) / det
    if (u >= 0 && v >= 0 && u + v <= 1)
      depth = Math.max(depth, u * p[a + k] + v * p[b + k] + (1 - u - v) * p[c + k])
  }
  return depth
}

test('writing, indicator lights, handheld LCD and drawer contents stay visible', async () => {
  const board = await mesh('board')
  for (const x of [-0.79, 0, 0.79])
    for (const y of [0.825, 1.3, 1.775]) assert.ok(Math.abs(surface(board, x, y) - 0.038) < 0.001)
  for (const [name, x, y, z, width, height] of [
    ['radio', 0.11, 0.217, 0.118, 0.227, 0.046],
    ['fridge', 0.222, 1.69, 0.392, 0.046, 0.017],
    ['clock', 0, 0.235, 0.084, 0.05, 0.015],
    ['phone', 0, 0.822, 0.288, 0.029, 0.029],
  ]) {
    const model = await mesh(name)
    for (const dx of [-0.4, 0, 0.4])
      for (const dy of [-0.4, 0, 0.4]) {
        const depth = surface(model, x + dx * width, y + dy * height)
        assert.ok(depth < z && depth > z - 0.026, name + ' indicator obstructed or detached: ' + depth)
      }
  }
  const drawer = await mesh('cabinetOpen')
  for (const x of [-0.34, 0, 0.34])
    for (const z of [0.27, 0.475, 0.68]) assert.ok(Math.abs(surface(drawer, x, z, true) - 1.077) < 0.0001)
  const mobile = await mesh('mobile')
  assert.ok(
    mobile.colors.some(
      (r, i, c) =>
        i % 3 === 0 &&
        r === 0.369 &&
        c[i + 1] === 0.984 &&
        c[i + 2] === 0.843 &&
        mobile.normals[i + 2] > 0.99,
    ),
  )
})

test('receiver moves separately; crumpled can remains recognizable; triangle count fits the original budget', async () => {
  const { positions, indices, handsetFirst } = await mesh('phone')
  assert.ok(handsetFirst > 0 && handsetFirst < positions.length / 3)
  for (let i = 0; i < indices.length; i += 3) {
    const moving = indices[i] >= handsetFirst
    assert.equal(indices[i + 1] >= handsetFirst, moving)
    assert.equal(indices[i + 2] >= handsetFirst, moving)
  }
  const empty = await mesh('sprayEmpty')
  const waist = empty.positions.filter((_, i, p) => i % 3 === 0 && p[i + 1] > 0.12 && p[i + 1] < 0.152)
  assert.ok(waist.length && Math.max(...waist) - Math.min(...waist) < 0.11)
  const total = async (period) =>
    (await Promise.all(models.map((name) => mesh(name, period)))).reduce(
      (sum, m) => sum + m.indices.length,
      0,
    )
  assert.ok((await total('past/')) <= (await total('')))
})
