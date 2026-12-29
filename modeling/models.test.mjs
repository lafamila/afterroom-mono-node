import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {test} from 'node:test'
import {kinds} from '../public/rules.mjs'

for (const [name, spec] of Object.entries({...kinds, player: {height: 1.81}})) {
  test(`Blender mesh ${name} is ready for WebGL`, async () => {
    const source = new URL(`../public/models/${name}.json`, import.meta.url)
    const {positions: p, colors: c, indices, normals: n} = JSON.parse(await readFile(source, 'utf8'))
    assert.equal(p.length % 3, 0)
    assert.equal(p.length, n.length)
    assert.equal(p.length, c.length)
    assert.ok(p.every(Number.isFinite))
    assert.ok(c.every(channel => channel >= 0 && channel <= 1))
    assert.ok(indices.length > 0 && indices.length % 3 === 0)
    assert.ok(indices.every(i => Number.isInteger(i) && i >= 0 && i < p.length / 3 && i <= 65535))
    let min = Infinity, max = -Infinity
    for (let i = 0; i < p.length; i += 3) {
      min = Math.min(min, p[i + 1])
      max = Math.max(max, p[i + 1])
      const length = Math.hypot(n[i], n[i + 1], n[i + 2])
      assert.ok(Math.abs(length - 1) < .001, 'Normals must be unit vectors')
    }
    assert.equal(min, 0)
    assert.ok(Math.abs(max - spec.height) < .02, 'Mesh height should match the interaction volume')

    // A positive dot product checks the winding as well as rejecting collapsed faces.
    for (let i = 0; i < indices.length; i += 3) {
      const a = 3 * indices[i], b = 3 * indices[i + 1], d = 3 * indices[i + 2]
      const x = p[b] - p[a], y = p[b + 1] - p[a + 1], z = p[b + 2] - p[a + 2]
      const u = p[d] - p[a], v = p[d + 1] - p[a + 1], w = p[d + 2] - p[a + 2]
      const nx = n[a] + n[b] + n[d]
      const ny = n[a + 1] + n[b + 1] + n[d + 1]
      const nz = n[a + 2] + n[b + 2] + n[d + 2]
      assert.ok((y*w - z*v)*nx + (z*u - x*w)*ny + (x*v - y*u)*nz > 0, `Invalid triangle ${i / 3}`)
    }
  })
}
