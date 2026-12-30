import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {test} from 'node:test'
import {kinds} from '../public/rules.mjs'
import {grips, zones} from '../public/graphics/player.mjs'

async function mesh(name) {
  return JSON.parse(await readFile(new URL(`../public/models/${name}.json`, import.meta.url), 'utf8'))
}

const arms = Object.fromEntries(Object.values(grips).map(({mesh}) => [mesh, {arm: true}]))
const fixtures = {
  pointHand: {pointing: true},
  lever: {bounds: [[-.2, .025], [-.025, .025], [-.066, .025]]},
  pushBar: {bounds: [[-.48, .48], [-.041, .041], [-.0325, .0325]]},
}

for (const [name, spec] of Object.entries({...kinds, ...fixtures, ...arms, sprayEmpty: {height: .343}, cabinetOpen: kinds.cabinet, player: {height: 1.81}})) {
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
    if (spec.pointing) {
      assert.ok(min > .67 && min < .70 && max < 1.16, 'Index must extend below the closed fist')
    } else if (spec.arm) {
      assert.ok(min > .82 && max < 1.25, 'Forearms must stay in the elbow/hand range')
    } else if (spec.bounds) {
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

function membership(groups, vertexCount) {
  const names = Array(vertexCount)
  for (const [name, runs] of Object.entries(groups)) {
    let end = -1
    for (const [start, count] of runs) {
      assert.ok(Number.isInteger(start) && Number.isInteger(count))
      assert.ok(start > end && count > 0 && start + count <= vertexCount, name)
      end = start + count
      for (let i = start; i < end; i++) {
        assert.equal(names[i], undefined, 'Vertex groups must not overlap within one channel')
        names[i] = name
      }
    }
  }
  return names
}

test('explorer sockets, dye groups and the right forearm draw boundary agree', async () => {
  const {positions, indices, limbs, sockets, dyeZones, restArmFirst} = await mesh('player')
  const count = positions.length / 3
  const limb = membership(limbs, count)
  const dye = membership(dyeZones, count)
  assert.deepEqual(Object.keys(dyeZones).sort(), Object.keys(zones).sort())
  const expected = ['crown', 'face', 'chest', 'belt', 'back']
  for (const side of ['left', 'right']) {
    for (const joint of ['Shoulder', 'Elbow', 'Hip', 'Knee', 'ShoulderPatch']) {
      const name = side + joint
      expected.push(name)
      assert.equal(Math.sign(sockets[name][0]), side === 'left' ? 1 : -1)
    }
  }
  for (const name of expected) assert.ok(sockets[name].length === 3 && sockets[name].every(Number.isFinite))
  assert.ok(restArmFirst > 0 && restArmFirst < indices.length && restArmFirst % 3 === 0)
  const fixed = new Set(indices.slice(0, restArmFirst))
  const rest = new Set(indices.slice(restArmFirst))
  assert.ok([...fixed].some(i => limb[i] === 'leftArm' && dye[i] === 'gloves'))
  assert.ok([...fixed].some(i => limb[i] === 'rightArm' && positions[3*i+1] > 1.3))
  assert.ok([...fixed].every(i => limb[i] !== 'rightArm' || dye[i] !== 'gloves'))
  assert.ok([...rest].every(i => !fixed.has(i) && limb[i] === 'rightArm' && positions[3*i] < 0))
  for (const name of Object.keys(arms)) {
    const arm = await mesh(name)
    assert.deepEqual(arm.limbs, {rightArm: [[0, arm.positions.length / 3]]})
    assert.deepEqual(Object.keys(arm.dyeZones).sort(), ['gloves', 'suit', 'trim'])
    membership(arm.dyeZones, arm.positions.length / 3)
  }
})

test('pointHand replaces only the left resting forearm and keeps the sealed sleeve', async () => {
  const player = await mesh('player'), arm = await mesh('pointHand')
  const [start, count] = player.limbs.leftArm.at(-1)
  const inForearm = i => i >= start && i < start + count
  const first = player.indices.findIndex(inForearm)
  assert.ok(first > 0 && first % 3 === 0)
  assert.ok(player.indices.slice(first, player.restArmFirst).every(inForearm))
  assert.equal(player.indices.findLastIndex(inForearm), player.restArmFirst - 1)
  assert.deepEqual(arm.limbs, {leftArm: [[0, arm.positions.length / 3]]})
  const dye = membership(arm.dyeZones, arm.positions.length / 3)
  const restDye = membership(player.dyeZones, player.positions.length / 3)
  // Blender exports the gathered sleeve and all five cuff bands before the palm.
  const cuff = 408
  for (const key of ['positions', 'colors', 'normals']) {
    assert.deepEqual(arm[key].slice(0, 3*cuff), player[key].slice(3*start, 3*(start+cuff)))
  }
  assert.deepEqual(dye.slice(0,cuff), restDye.slice(start,start+cuff))
  assert.deepEqual(new Set(dye.slice(cuff)), new Set(['gloves']))
  const end = arm.indices.findIndex(i => i >= cuff)
  assert.ok(end > 0 && end % 3 === 0)
  assert.deepEqual(arm.indices.slice(0,end), player.indices.slice(first,first+end).map(i => i-start))

  const points = Array.from({length: arm.positions.length/3}, (_, i) => arm.positions.slice(i*3, i*3+3))
  const index = points.filter(([,y]) => y < .734)
  assert.ok(index.length >= 16 && index.every(([x,,z]) => Math.hypot(x-.304,z-.117) < .016))
  for (const z of [.088, .062, .036]) {
    assert.ok(points.some(([x,y,d]) => x < .30 && y < .765 && Math.abs(d-z) < .009), 'Curled knuckle')
  }
  assert.ok(points.some(([x,y,z]) => x < .235 && y < .8 && z > .08), 'Thumb closes toward the palm')
})

// Match an actual sampled point to the face underneath it, even on broad flat surfaces
// where no triangle corner is near the pad. Allow 3 mm of soft glove compression.
function hasContact(samples, surface, indices) {
  const sub = (a,b) => [a[0]-b[0], a[1]-b[1], a[2]-b[2]]
  const dot = (a,b) => a[0]*b[0] + a[1]*b[1] + a[2]*b[2]
  const epsilon = .003
  for (let i = 0; i < indices.length; i += 3) {
    const a = surface[indices[i]], b = surface[indices[i+1]], c = surface[indices[i+2]]
    const lo = a.map((n,j) => Math.min(n,b[j],c[j])-epsilon)
    const hi = a.map((n,j) => Math.max(n,b[j],c[j])+epsilon)
    const ab = sub(b,a), ac = sub(c,a)
    const u = dot(ab,ab), v = dot(ab,ac), w = dot(ac,ac)
    const determinant = u*w - v*v
    if (determinant <= 0) continue
    for (const p of samples) {
      if (p[0]<lo[0] || p[0]>hi[0] || p[1]<lo[1] || p[1]>hi[1] || p[2]<lo[2] || p[2]>hi[2]) continue
      const ap = sub(p,a)
      const x = dot(ap,ab), y = dot(ap,ac)
      const s = (w*x-v*y)/determinant, t = (u*y-v*x)/determinant
      if (s >= 0 && t >= 0 && s+t <= 1 && dot(ap,ap)-s*x-t*y <= epsilon**2) return true
    }
  }
  return false
}

test('the carried chair clears the right knee throughout the stride', async () => {
  const player = await mesh('player'), chair = await mesh('chair')
  // Hip and knee rotation are about X. A lateral gap survives every bend.
  const leg = membership(player.limbs, player.positions.length / 3)
  const knee = player.positions.filter((_,i,p) =>
    i%3 === 0 && leg[i/3] === 'rightLeg' && Math.abs(p[i+1] - player.sockets.rightKnee[1]) < .10)
  const feet = chair.positions.filter((_,i,p) => i%3 === 0 && p[i+1] < .4)
  const innerFoot = grips.chair.origin[0] + Math.max(...feet) * grips.chair.scale
  assert.ok(Math.min(...knee) - innerFoot > .01)
})

for (const [name, grip] of Object.entries({...grips, sprayEmpty: grips.spray})) {
  test(`${name} touches the glove at its in-game scale and offset`, async () => {
    const arm = await mesh(grip.mesh), item = await mesh(name)
    const points = p => Array.from({length:p.length/3}, (_, i) => p.slice(i*3,i*3+3))
    const glove = points(arm.positions)
    const held = points(item.positions).map(v => v.map((n,j) => n*grip.scale+grip.origin[j]))
    if (name === 'clock') {
      for (const side of [-1,1]) {
        const foot = held.filter(p => p[1] === grip.origin[1] && (p[0]-grip.origin[0])*side > 0)
        assert.ok(hasContact(foot, glove, arm.indices), 'Both clock feet must sit on the palm')
      }
    } else {
      assert.ok(hasContact(glove.filter(p => p[2] > .25), held, item.indices))
    }
  })
}
