import test from 'node:test'
import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { emotes, emoteDuration } from '../public/emotes.mjs'
import { carriedPose, grips, markPlayer, playerPose } from '../public/graphics/player.mjs'
import { waist } from '../public/graphics/gestures.mjs'

const model = JSON.parse(readFileSync(new URL('../public/models/player.json', import.meta.url), 'utf8'))
const actor = { x: 2, z: -.7, yaw: 0 }
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-5, a + ' ≠ ' + b)
const at = (kind, ms, held = null) => playerPose(
  { ...actor, emote: { kind, startedAt: 0, yaw: 0 }, held }, ms/1000, null, model.sockets)
function rotate(m, [x, y, z]) {
  return [0,1,2].map(i => m[i]*x + m[i+3]*y + m[i+6]*z)
}
function around(m, v, pivot) {
  return rotate(m, v.map((x,i) => x - pivot[i])).map((x,i) => x + pivot[i])
}
function bend(angle) {
  return [1,0,0,0,Math.cos(angle),Math.sin(angle),0,-Math.sin(angle),Math.cos(angle)]
}
// Follow the same nested pivots as the GPU for one rigid finger tip.
function hand(body, side = 1) {
  const left = side === 1
  const elbow = model.sockets[left ? 'leftElbow' : 'rightElbow']
  const shoulder = model.sockets[left ? 'leftShoulder' : 'rightShoulder']
  const fingertip = left && body.gesture.kind === 'point' ? [.304, .685, .117] : [side*.29, .72, .09]
  const lower = around(bend(body.angles[left ? 5 : 7]), fingertip, elbow)
  const arm = around(bend(body.angles[left ? 4 : 6]), lower, shoulder)
  const offset = around(left ? body.gesture.left : body.gesture.right, arm, shoulder)
  return around(body.gesture.torso, offset, [0, waist, 0])
}

test('each gesture has a distinct readable pose and movement', () => {
  const finger = hand(at('point', 1000))
  assert.ok(finger[2] > .66 && Math.abs(finger[1] - 1.42) < .13)
  const sad = at('despair', 1100)
  assert.ok(sad.angles[1] > .9 && sad.gesture.torso[5] > .48 && sad.gesture.head[5] > .3)
  const cheer = at('cheer', 500)
  for (const side of [1, -1]) {
    assert.ok(hand(cheer, side)[1] > model.sockets.crown[1])
    assert.ok(hand(cheer, side)[1] - hand(at('cheer', 885), side)[1] > .23)
  }
  assert.ok(hand(at('confused', 950))[0] > .55)
  assert.ok(at('confused', 950).gesture.head[1] * at('confused', 2210).gesture.head[1] < 0)
  assert.ok(hand(at('follow', 1150))[2] - hand(at('follow', 1580))[2] > .26)
})

test('turning past 180 degrees during a pointing recovery never flips the body', () => {
  const signal = { kind: 'point', startedAt: 0, yaw: 0 }
  const pose = (time, yaw, prev) => playerPose({ ...actor, yaw, emote: signal }, time, prev, model.sockets)
  const held = pose(2.72, 1.35)
  near(Math.cos(held.yaw), -1)
  const a = pose(2.962, Math.PI - .004, held)
  const b = pose(2.978, Math.PI + .004, a)
  assert.ok(Math.cos(b.yaw - a.yaw) > .94)
})

test('all poses ease back to neutral and both knees support planted feet', () => {
  for (const {kind} of emotes) {
    for (const ms of [-100, 0, emoteDuration, emoteDuration + 10]) {
      const body = at(kind, ms)
      assert.equal(body.gesture.kind, '')
      assert.ok(body.angles.every(a => a === 0))
    }
    for (let ms=0; ms <= emoteDuration; ms+=35) {
      const body = at(kind, ms)
      near(Math.min(...body.feet.map(f => body.y + f.y)), 0)
      for (const key of ['head','torso','left','right']) {
        const m = body.gesture[key]
        for (const axis of [[1,0,0],[0,1,0],[0,0,1]]) near(Math.hypot(...rotate(m,axis)), 1)
      }
    }
  }
})

test('every carried object shares the torso transform with the fixed right-hand grip', () => {
  const contact = [-.30, 1.105, .345]
  for (const {kind} of emotes) for (const [item, grip] of Object.entries(grips)) {
    for (const ms of [170, 625, 1180, 1790, 2600, 3080]) {
      const body = at(kind, ms, {kind:item})
      assert.deepEqual(body.angles.slice(6), [0, 0])
      body.gesture.right.forEach((v, i) => near(v, i % 4 ? 0 : 1))
      const m = body.gesture.torso
      const palm = around(m, contact, [0, waist, 0])
      const [x,y,z,yaw,size] = carriedPose(body, grip)
      const c = Math.cos(yaw), s = Math.sin(yaw)
      const origin = [(x-body.x)*c-(z-body.z)*s, y-body.y, (x-body.x)*s+(z-body.z)*c]
      const delta = rotate(m, contact.map((v,i) => v-grip.origin[i]))
      for (let i=0;i<3;i++) near(origin[i]+delta[i],palm[i])
      near(size,grip.scale)
    }
  }
})

test('the head moves as one piece while the air supply stays with the torso', () => {
  const vertices = new Float32Array(model.positions.length * 4)
  markPlayer(vertices, model)
  const region = i => vertices[i * 12 + 10]
  for (const zone of ['hood', 'visor', 'pack'])
    for (const [start, count] of model.dyeZones[zone]) for (let i=start;i<start+count;i++)
      assert.equal(region(i), zone === 'pack' ? 0 : 5)
})
