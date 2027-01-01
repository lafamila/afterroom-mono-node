import test from 'node:test'
import assert from 'node:assert/strict'
import { generate, tutorialWorld } from '../server/world.mjs'
import { fieldView, px, py, pixelMotion, faceTarget, markPosition } from '../public/pixel/field.mjs'
import { FLOOR, walls, wallPoint } from '../public/walls.mjs'
import { doorArt } from '../public/pixel/room.mjs'

test('arrows, WASD and the stick walk north, east, south and west regardless of prior facing', () => {
  for (const [code, arrow, x, z] of [
    ['KeyW','ArrowUp',0,-1], ['KeyD','ArrowRight',1,0],
    ['KeyS','ArrowDown',0,1], ['KeyA','ArrowLeft',-1,0],
  ]) {
    const expected = { x,z,yaw:Math.atan2(x,-z) }
    assert.deepEqual(pixelMotion(new Set([code]),0,0),expected)
    assert.deepEqual(pixelMotion(new Set([arrow]),0,0),expected)
    assert.deepEqual(pixelMotion(new Set(),x,z),expected)
  }
  assert.equal(pixelMotion(new Set(),.02,.04).yaw,null)
  assert.equal(pixelMotion(new Set(['KeyD','KeyW']),0,0).yaw,Math.PI/4)
})

test('approach from the front, respecting reach, wall gaps and temporally filtered players', () => {
  const room = { rects:[{x:0,z:0,w:6,d:2},{x:0,z:0,w:2,d:6}],doors:[] }
  const radio = { kind:'radio',x:0,z:-1 }
  const state = {room,objects:[radio],players:[]}
  assert.equal(faceTarget(state,{x:0,z:0,yaw:0}),radio)
  assert.equal(faceTarget(state,{x:0,z:0,yaw:Math.PI}),undefined)
  assert.equal(faceTarget(state,{x:0,z:2,yaw:0}),undefined)
  state.objects = []
  const peer = {name:'나리',x:.8,z:1.8}
  state.players = [peer]
  assert.equal(faceTarget(state,{x:1.8,z:.8,yaw:-Math.PI*.75}),undefined)
  assert.equal(faceTarget(state,{x:0,z:1.8,yaw:Math.PI/2}),peer)
  state.sharing = {}
  assert.equal(faceTarget(state,{x:0,z:1.8,yaw:Math.PI/2}),undefined)
})

test('all seeded doors, the avatar and the whole starting area are reachable by the tracking camera', () => {
  for (const room of [...tutorialWorld(8).rooms,...generate('field',30).rooms]) {
    for (const player of [...room.doors,{x:0,z:0}]) {
      for (const [w,h,mobile] of [[390,844,true],[844,390,true],[320,568,true],[1366,850,false],[1920,1080,false]]) {
        const v = fieldView(room,player,w,h,mobile)
        const x = v.x + px(player.x), y = v.y + py(player.z)
        assert.ok(x >= 18 && x <= v.w-18 && y >= 45 && y <= v.h-8)
        for (const n of Object.values(v)) assert.ok(Number.isInteger(n))
      }
    }
  }
})

test('a smaller room takes less space without zooming its occupants or moving its centre', () => {
  const rooms = [...tutorialWorld(8).rooms,...generate('fixed-scale',30).rooms]
  for (const [width,height,touch] of [[1366,850,false],[1920,1080,false],[390,844,true],[844,390,true]]) {
    const reference = fieldView(rooms[0],{x:0,z:0},width,height,touch)
    for (const room of rooms) {
      const view = fieldView(room,room.doors[0],width,height,touch)
      assert.equal(view.w,reference.w)
      assert.equal(view.h,reference.h)
      if (!touch && room.w <= 10) {
        assert.deepEqual(view,fieldView(room,{x:room.w/2,z:room.d/2},width,height,touch))
        assert.ok(Math.abs(view.x-view.w/2) <= .5)
      }
    }
  }
})

test('every visible wall and floor shares the same surface coordinates as existing 3D paint', () => {
  for (const room of generate('paint-uv',10).rooms) {
    assert.deepEqual(markPosition(room,FLOOR,.5,.5),{x:0,y:0})
    for (const [index,edge] of walls(room).entries()) {
      const p = wallPoint(room,index,.18,.4)
      const q = markPosition(room,index,.18,.4)
      if (!p) { assert.equal(q,null); continue }
      assert.ok((q.x-px(p.x))*edge.s - (q.y-py(p.z))*edge.c > 0)
    }
  }
})

test('standing and cutaway doors each use their own pixels at 1:1, even when partly open', () => {
  const cuts = new Set()
  for (let seed=0; seed<4; seed++) for (const yaw of [0,Math.PI/2,-Math.PI/2]) {
    for (const locked of [false,true]) {
      const draws = []
      const ctx = {
        save() {}, restore() {}, transform() {}, fillRect() {}, beginPath() {}, rect() {}, clip() {},
        createRadialGradient:()=>({addColorStop(){}}),
        drawImage(_,sx,sy,w,h,x,y,dw,dh) {
          assert.deepEqual([w,h],[dw,dh])
          assert.ok(sx>=0 && sx+w<=288 && sy>=64 && sy+h<=122)
          draws.push([sx,sy,w,h])
        },
      }
      doorArt(ctx,{}, {seed}, {yaw,locked,x:0,z:0},0,0)
      assert.ok(draws.length)
      cuts.add(draws[0].join())
    }
  }
  assert.equal(cuts.size,8)
})
