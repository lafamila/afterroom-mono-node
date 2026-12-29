import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {test} from 'node:test'
import {kinds} from '../public/rules.mjs'

async function mesh(name) {
  return JSON.parse(await readFile(new URL(`../public/models/${name}.json`, import.meta.url), 'utf8'))
}

const fixtures = {
  lever: {bounds: [[-.2, .025], [-.025, .025], [-.066, .025]]},
  pushBar: {bounds: [[-.48, .48], [-.041, .041], [-.0325, .0325]]},
}

for (const [name, spec] of Object.entries({...kinds, ...fixtures, sprayEmpty: {height: .343}, cabinetOpen: kinds.cabinet, player: {height: 1.81}})) {
  test(`Blender mesh ${name} is ready for WebGL`, async () => {
    const {positions: p, colors: c, indices, normals: n} = await mesh(name)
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
    if (spec.bounds) {
      const bounds = [0, 1, 2].map(axis => {
        const values = p.filter((_, i) => i % 3 === axis)
        return [Math.min(...values), Math.max(...values)]
      })
      assert.deepEqual(bounds, spec.bounds)
    } else {
      assert.equal(min, 0)
      assert.ok(Math.abs(max - spec.height) < .02, 'Mesh height should match the interaction volume')
    }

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

test('the ringing handset moves independently of its stand, cable and base', async () => {
  const {positions: p, handsetFirst, indices} = await mesh('phone')
  assert.ok(Number.isInteger(handsetFirst) && handsetFirst > 0 && handsetFirst < p.length / 3)
  const handset = p.slice(handsetFirst * 3)
  const y = handset.filter((_, i) => i % 3 === 1)
  assert.ok(Math.min(...y) > 1.05)
  assert.equal(Math.max(...y), 1.23)
  for (let i = 0; i < indices.length; i += 3) {
    const moving = indices[i] >= handsetFirst
    assert.equal(indices[i + 1] >= handsetFirst, moving)
    assert.equal(indices[i + 2] >= handsetFirst, moving)
  }
})

test('the open drawer has a clear floor for every small object', async () => {
  const {positions: p, indices} = await mesh('cabinetOpen')
  // Project vertical rays through the exposed drawer and locate the first surface below them.
  for (const x of [-.34, 0, .34]) for (const z of [.27, .475, .68]) {
    let surface = -Infinity
    for (let i = 0; i < indices.length; i += 3) {
      const a = 3 * indices[i], b = 3 * indices[i + 1], c = 3 * indices[i + 2]
      const ax = p[a]-p[c], az = p[a+2]-p[c+2], bx = p[b]-p[c], bz = p[b+2]-p[c+2]
      const det = ax*bz - az*bx
      if (Math.abs(det) < 1e-9) continue
      const u = ((x-p[c])*bz - (z-p[c+2])*bx)/det
      const v = (ax*(z-p[c+2]) - az*(x-p[c]))/det
      if (u >= 0 && v >= 0 && u+v <= 1) {
        surface = Math.max(surface, u*p[a+1] + v*p[b+1] + (1-u-v)*p[c+1])
      }
    }
    assert.ok(Math.abs(surface - 1.077) < .0001, `Drawer obstructed at ${x}, ${z}`)
  }
})

test('the spent can has a crushed waist and a displaced nozzle', async () => {
  const {positions: p} = await mesh('sprayEmpty')
  const waist = [], tip = []
  for (let i = 0; i < p.length; i += 3) {
    if (p[i+1] > .12 && p[i+1] < .152) waist.push(p[i])
    if (p[i+1] > .34) tip.push(p[i])
  }
  assert.ok(waist.length > 0 && Math.max(...waist) - Math.min(...waist) < .11)
  assert.ok(tip.length > 0 && Math.min(...tip) > .005)
})

test('chalk protrudes from the carton and a white stick rests in front', async () => {
  const {positions: p, colors: c} = await mesh('chalk')
  let protrudes = false, loose = false
  for (let i = 0; i < p.length; i += 3) {
    if (Math.min(c[i], c[i+1], c[i+2]) < .9) continue
    if (p[i+1] > .26) protrudes = true
    if (p[i+1] < .04 && p[i+2] > .09) loose = true
  }
  assert.ok(protrudes && loose)
})

test('the mobile LCD faces the player and keeps the backlight color', async () => {
  const {positions: p, colors: c, normals: n} = await mesh('mobile')
  const x = [], y = []
  for (let i = 0; i < p.length; i += 3) {
    if (c[i] === .369 && c[i+1] === .984 && c[i+2] === .843 && n[i+2] > .99) {
      x.push(p[i])
      y.push(p[i+1])
      assert.ok(p[i+2] >= .043)
    }
  }
  assert.ok(Math.max(...x) - Math.min(...x) >= .11)
  assert.ok(Math.max(...y) - Math.min(...y) >= .06)
})

test('the lever pivots on its round mounting ring and clears the lock face', async () => {
  const {positions: p} = await mesh('lever')
  let ring = 0, pressedTip = 0
  for (let i = 0; i < p.length; i += 3) {
    const [x, y, z] = p.slice(i, i+3)
    if (z === -.066) {
      assert.ok(Math.abs(Math.hypot(x, y) - .025) < .00001)
      ring++
    }
    if (x < -.15) {
      assert.ok(z > -.05, 'The return must clear the keyhole while rotating')
      pressedTip = Math.min(pressedTip, x*Math.sin(.6) + y*Math.cos(.6))
    }
  }
  assert.ok(ring >= 12 && pressedTip < -.11)
})

test('both ends of the push bar seat against the door supports', async () => {
  const {positions: p} = await mesh('pushBar')
  for (const sign of [-1, 1]) {
    let seated = false
    for (let i = 0; i < p.length; i += 3) {
      const [x, y, z] = p.slice(i, i+3)
      if (Math.abs(x - sign*.44) > .037 || .112 + z > .087) continue
      // The support runs from .878 to 1.082 m, including the .065 m downstroke.
      if (1.01 + y - .065 >= .878 && 1.01 + y <= 1.082) seated = true
    }
    assert.ok(seated)
  }
})
