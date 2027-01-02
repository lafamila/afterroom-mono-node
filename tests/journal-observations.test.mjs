import test from 'node:test'
import assert from 'node:assert/strict'
import { createMap } from '../public/journal-map.mjs'
import { ports, trace } from '../public/journal-layout.mjs'
import { journalSnapshot } from '../server/validation.mjs'
import { kinds } from '../public/rules.mjs'
import { insideRoom, objectPoint, outline, roomsOverlap } from '../public/journal-floor.mjs'
import { roomShapes, floor } from '../public/room-shapes.mjs'

test('each offered outline follows the same floor as the four world templates', () => {
  assert.deepEqual(roomShapes,['rect','cross','left','top'])
  for (const shape of roomShapes) {
    const room = {shape}
    const rects = floor(10,10,shape)
    const {corners} = outline(room)
    for (let x=-4.75;x<5;x+=.5) for (let z=-4.75;z<5;z+=.5) {
      const expected = rects.some(b => Math.abs(x-b.x) < b.w/2 && Math.abs(z-b.z) < b.d/2)
      assert.equal(insideRoom(room,x*21.6,z*21.6),expected)
      let crossings = 0
      for (const [i,[u,v]] of corners.entries()) {
        const [a,b] = corners[(i+1)%corners.length]
        assert.ok(u===a || b===v)
        if ((b>z*21.6)!==(v>z*21.6) && u>x*21.6) crossings++
      }
      assert.equal(crossings%2===1,expected)
    }
  }
  const a={shape:'cross',x:0,y:0}
  assert.equal(roomsOverlap(a,{...a,x:180,y:180}),false)
  assert.equal(roomsOverlap(a,{...a,x:175,y:0}),true)
})

test('all sixteen icons remain selectable on every shape and every wall accepts a door', () => {
  for (const shape of roomShapes) for (let count=1;count<=16;count++) {
    const map = createMap(), id = map.addRoom(0,0,shape)
    for(const side of ['top','left','right']) map.addDoor(id,side)
    for(let i=0;i<count;i++) map.addObject(id,'lamp')
    const room=map.data.rooms[0], pins=[...ports([room]).values()]
    for(const item of pins.filter(p=>p.kind)) {
      assert.ok(insideRoom(room,item.x,item.y,item.size/2))
      for(const other of pins) if(item!==other)
        assert.ok(Math.max(Math.abs(item.x-other.x),Math.abs(item.y-other.y)) >= (item.size+other.size)/2)
    }
  }
})

test('manual placement follows the cursor except where it would cover controls or cross the outline', () => {
  const map = createMap(), id = map.addRoom(350,-190,'cross')
  map.addDoor(id,'top')
  const a = map.addObject(id,'lamp')
  map.moveObject(a,id,-44,3)
  const room=map.data.rooms[0], pins=ports([room])
  assert.deepEqual(objectPoint(room,42,12,pins),{x:42,y:12})
  const nearWall=objectPoint(room,91,72,pins)
  assert.ok(insideRoom(room,nearWall.x,nearWall.y,16))
  const onTop=objectPoint(room,-44,3,pins)
  assert.ok(Math.max(Math.abs(onTop.x+44),Math.abs(onTop.y-3))>=32)
  const onDoor=objectPoint(room,0,-104,pins)
  assert.ok(Math.max(Math.abs(onDoor.x),Math.abs(onDoor.y+108))>=38)
})

test('a manually placed object keeps its local position, state and links as rooms move or items are added', () => {
  const map = createMap()
  const a = map.addRoom(0,0,'cross')
  const b = map.addRoom(320,0,'left')
  const lamp = map.addObject(a,'lamp'), door = map.addDoor(b,'left')
  const link = map.connect(lamp,door)
  map.setCondition(link,'off')
  assert.ok(map.setObjectState(lamp,'on'))
  assert.ok(map.moveObject(lamp,a,45,-10))
  assert.equal(map.moveObject(lamp,a,45,-10),false)
  map.addObject(a,'radio')
  map.move(a,128,62)
  const p = ports(map.data.rooms)
  assert.deepEqual([p.get(lamp).x,p.get(lamp).y,p.get(lamp).state],[173,52,'on'])
  assert.match(trace(p.get(lamp),p.get(door),map.data.rooms).d,/^M173 52/)
  const before = map.data
  assert.ok(map.moveObject(lamp,b,-16,42))
  const after = map.data
  assert.equal(after.rooms[0].objects.length,1)
  assert.deepEqual(after.rooms[1].objects,[{id:lamp,kind:'lamp',x:-16,y:42,state:'on'}])
  assert.equal(after.links[0].condition,'off')
  assert.equal(after.links[0].from,lamp)
  assert.ok(map.undo())
  assert.deepEqual(map.data,before)
  assert.ok(map.redo())
  assert.deepEqual(map.data,after)
  assert.deepEqual(createMap(JSON.stringify(after)).data,after)
  assert.deepEqual(journalSnapshot(after),after)
  assert.ok(map.setObjectState(lamp,''))
  assert.ok(!('state' in map.data.rooms[1].objects[0]))
  assert.equal(map.data.links[0].condition,'off')
})

test('the states that can be written on an object are separate from door conditions', () => {
  const map = createMap(), room = map.addRoom(0,0)
  for (const [kind, spec] of Object.entries(kinds)) {
    const id = map.addObject(room,kind)
    for (const state of ['on','off','open','closed','usable','empty','ringing','quiet','carry','use','past','present','other',null,['off']]) {
      const allowed = (spec.switchable && ['on','off'].includes(state)) ||
        (kind === 'cabinet' && ['open','closed'].includes(state)) ||
        (kind === 'spray' && ['usable','empty'].includes(state)) ||
        (kind === 'phone' && ['ringing','quiet'].includes(state))
      assert.equal(map.setObjectState(id,state),allowed,kind+' '+state)
      assert.equal(map.setObjectState(id,state),false)
    }
  }
  assert.equal(map.setObjectState(room,'on'),false)
  assert.equal(map.setObjectState(999,'on'),false)
})

test('invalid outlines, impossible positions and foreign states are rejected without losing the old entry', () => {
  const map = createMap()
  for (const bad of ['unknown',null,'__proto__',['cross']]) assert.equal(map.addRoom(0,0,bad),null)
  const id = map.addRoom(0,0,'cross')
  const pin = map.addObject(id,'radio')
  const before = map.data
  for (const [x,y] of [[83,85],[-75,-75],[110,0],[0,-120],[.4,1],[NaN,0],[5,'10']])
    assert.equal(map.moveObject(pin,id,x,y),false)
  assert.equal(map.moveObject(pin,999,0,0),false)
  assert.equal(map.moveObject(id,id,0,0),false)
  assert.equal(map.data,before)
  const full = map.addRoom(330,0,'top')
  for (let i=0;i<16;i++) map.addObject(full,'chair')
  assert.equal(map.moveObject(pin,full,10,10),false)
  for(const fields of [{x:90,y:90},{x:3},{x:-8555,y:3},{state:'open'},{state:'carry'},{x:'0',y:'0'}]) {
    const saved = structuredClone(before)
    Object.assign(saved.rooms[0].objects[0],fields)
    assert.throws(()=>journalSnapshot(saved),/탐사일지/)
    assert.deepEqual(createMap(saved).data,before)
  }
  const corrupt = structuredClone(before)
  corrupt.rooms[0].shape = 'not-a-room'
  assert.throws(()=>journalSnapshot(corrupt),/탐사일지/)
  const repaired = createMap(corrupt).data
  assert.equal(repaired.rooms[0].shape??'rect','rect')
  assert.equal(repaired.rooms[0].objects[0].id,pin)
})

test('old square rooms without placement information load with the original layout', () => {
  const map = createMap(), room = map.addRoom(55,70)
  const pin = map.addObject(room,'fridge')
  assert.ok(!('shape' in map.data.rooms[0]))
  assert.deepEqual(map.data.rooms[0].objects,[{id:pin,kind:'fridge'}])
  const loaded = createMap(JSON.stringify(map.data))
  assert.deepEqual(journalSnapshot(loaded.data),map.data)
  const obj = ports(loaded.data.rooms).get(pin)
  assert.deepEqual([obj.x,obj.y],[55,76])
  assert.ok(loaded.moveObject(pin,room,-54,24))
  assert.ok(loaded.undo())
  assert.deepEqual(loaded.data,map.data)
})

test('a door added after a wall item remains selectable, and undo restores its exact position', () => {
  const map=createMap(), room=map.addRoom(0,0)
  const lamp=map.addObject(room,'lamp')
  assert.ok(map.moveObject(lamp,room,0,-90))
  const before=ports(map.data.rooms).get(lamp)
  const top=map.addDoor(room,'top')
  const pins=ports(map.data.rooms), p=pins.get(lamp), door=pins.get(top)
  assert.ok(Math.abs(p.y-door.y) >= (p.size+door.size)/2)
  assert.ok(map.undo())
  assert.deepEqual(ports(map.data.rooms).get(lamp),before)
})

test('new objects find remaining space around a hand-drawn cluster', () => {
  const map=createMap(), room=map.addRoom(0,0,'cross')
  const manual=[[-51,-17],[51,17],[17,-51],[-17,51]]
  for (const [x,y] of manual) assert.ok(map.moveObject(map.addObject(room,'radio'),room,x,y))
  for (let n=5;n<=16;n++) {
    assert.ok(map.addObject(room,'lamp'))
    const pins=[...ports(map.data.rooms).values()]
    assert.deepEqual(pins.slice(0,4).map(({x,y})=>[x,y]),manual)
    for (const p of pins) for (const q of pins) if (p!==q) {
      assert.ok(Math.max(Math.abs(p.x-q.x),Math.abs(p.y-q.y)) >= (p.size+q.size)/2,'overlap at '+n)
    }
  }
})

test('one added object uses empty space before shrinking either icon', () => {
  const map=createMap(), room=map.addRoom(0,0,'top')
  map.moveObject(map.addObject(room,'fridge'),room,15,12)
  map.addObject(room,'cabinet')
  const icons = [...ports(map.data.rooms).values()]
  assert.deepEqual([icons[0].x,icons[0].y],[15,12])
  assert.ok(icons.every(p => p.size >= 48))
})

test('recorded positions in a dense room stay fixed when a neighbour is added or removed', () => {
  const map=createMap(), room=map.addRoom(0,0,'cross')
  const a=map.addObject(room,'lamp'), b=map.addObject(room,'clock')
  map.moveObject(a,room,-12,0)
  map.moveObject(b,room,12,0)
  const points=()=>{
    const pins=ports(map.data.rooms)
    return [a,b].map(id=>pins.get(id).x)
  }
  assert.deepEqual(points(),[-12,12])
  const another=map.addObject(room,'chair')
  assert.deepEqual(points(),[-12,12])
  map.remove(another)
  assert.deepEqual(points(),[-12,12])
})
