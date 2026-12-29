import assert from 'node:assert/strict'
import test from 'node:test'
import {distance, fits, kinds, reachable, speed, walk} from '../public/rules.mjs'
import {Game} from '../server/game.mjs'
import {generate} from '../server/world.mjs'

const now=60_000
const members=[{id:'a',name:'민지'},{id:'b',name:'은우'}]

function game(options={}) {
  return new Game({seed:'alpha',count:8,minutes:0,...options},members,now)
}

// Place an explorer within range, leaving the actual door and inventory
// transitions to the server. Movement and floor connectivity are tested separately.
function enter(g,p,idx) {
  const door=g.world.rooms[p.room].doors[idx]
  Object.assign(p,{x:door.x*.9,z:door.z*.9})
  g.act(p.id,{type:'door',id:door.id},now)
}

function follow(g,p) {
  enter(g,p,g.world.links[p.room].findIndex(edge=>edge.guide))
}

function approach(g,p,kind) {
  const item=g.objects(p).find(o=>o.kind===kind)
  assert.ok(item,'missing '+kind+' in room '+p.room)
  const scale=1-(kinds[kind].radius+.4)/Math.hypot(item.x,item.z)
  Object.assign(p,{x:item.x*scale,z:item.z*scale})
  return item.id
}

function pickup(g,p,kind) {
  const id=approach(g,p,kind)
  g.act(p.id,{type:'pickup',id},now)
  return id
}

test('room counts 5–30 have deterministic geometry, furniture, directed connections and a complete route',()=>{
  const themes=new Set(), shapes=new Set()
  for (let count=5;count<=30;count++) {
    const seed='시드-'+count
    const world=generate(seed,count)
    assert.deepEqual(world,generate(seed,count))
    const {rooms,origins,route,links}=world
    assert.equal(rooms.length,count)
    assert.equal(new Set(route).size,count)
    assert.equal(new Set(origins.map(o=>o.id)).size,origins.length)
    assert.equal(route[0],0)
    assert.equal(route.at(-1),count-1)
    for (const [i,id] of route.entries()) {
      const r=rooms[id], items=origins.filter(o=>o.room===id)
      themes.add(r.theme)
      shapes.add(r.rects.length)
      assert.equal(r.id,id)
      assert.ok(r.doors.length>=1 && r.doors.length<=3)
      assert.equal(r.doors.length,links[id].length)
      assert.equal(new Set(links[id].map(e=>e.to)).size,r.doors.length)
      for (const e of links[id]) assert.ok(rooms[e.to] && e.to!==id)
      assert.ok(fits(r,items,{x:0,z:1.6}))
      if(i===count-1) {
        assert.ok(r.goal)
        assert.deepEqual(links[id],[{to:0,past:false}])
        continue
      }
      assert.equal(r.goal,false)
      assert.ok(items.length>0)
      for (const item of items) {
        assert.ok(fits(r,items.filter(o=>o!==item),item,kinds[item.kind].radius))
      }
      assert.equal(links[id].find(e=>e.guide).to,route[i+1])
    }
  }
  assert.equal(themes.size,5)
  assert.ok(shapes.size>1)
  const a=generate('alpha',8), b=generate('beta',8)
  assert.notDeepEqual(a.origins,b.origins)
  assert.notDeepEqual(a.links,b.links)
  assert.ok(a.links.some((edges,id)=>edges.some(e=>!a.links[e.to].some(back=>back.to===id))))
})

test('every sampled door can be approached from spawn around the seeded furniture',()=>{
  for (const count of [5,8,12,20,30]) {
    const {rooms,origins}=generate('시드-'+count,count)
    for (const room of rooms) {
      const objects=origins.filter(o=>o.room===room.id)
      const pending=new Set(room.doors)
      const queue=[{x:0,z:1.5}], visited=new Set()
      for (const p of queue) {
        for (const door of pending) if (reachable(room,p,door)) pending.delete(door)
        if (!pending.size) break
        for (const [dx,dz] of [[0,.25],[0,-.25],[.25,0],[-.25,0]]) {
          const next={x:p.x+dx,z:p.z+dz}
          const key=next.x+','+next.z
          if (visited.has(key)) continue
          visited.add(key)
          if (fits(room,objects,next)) queue.push(next)
        }
      }
      assert.equal(pending.size,0,'door inaccessible in room '+room.id+' of '+count)
    }
  }
})

test('private clue sets reconstruct the guide path without broadcasting the graph',()=>{
  const g=game()
  const views=members.map(m=>g.view(m.id,now))
  const clues=views.flatMap(v=>v.clues)
  assert.equal(clues.length,g.world.rooms.length-1)
  assert.equal(new Set(clues.map(c=>c.room)).size,clues.length)
  for (const v of views) {
    assert.ok(v.clues.length>0 && v.clues.length<clues.length)
    assert.ok(!('links' in v) && !('route' in v))
    assert.ok(v.room.doors.every(d=>!('to' in d)))
  }
  for (const {room,label} of clues) {
    const idx=g.world.rooms[room].doors.findIndex(d=>d.label===label)
    assert.ok(g.world.links[room][idx].guide)
  }
})

test('walk and run use elapsed time, reject teleport requests, and stop at furniture and walls',()=>{
  const g=game(), [walker,runner]=g.players
  for (const p of g.players) {
    Object.assign(p,{x:0,z:1.5})
    const move={type:'move',dx:0,dz:-2,yaw:0,run:p===runner}
    g.act(p.id,move,now)
    assert.ok(Math.abs(1.5-p.z-speed(move.run)*.2)<1e-6)
    const z=p.z
    g.act(p.id,move,now)
    assert.equal(p.z,z)
    assert.throws(()=>g.act(p.id,{...move,dz:50},now))
    assert.throws(()=>g.act(p.id,{...move,dx:NaN},now))
  }
  assert.ok(runner.z<walker.z)
  const p={x:0,z:1.5}, room=g.world.rooms[0]
  const fridge={x:0,z:0,kind:'fridge'}
  walk(room,[fridge],p,0,-20)
  assert.ok(p.z>=kinds.fridge.radius+.25)
  walk(room,[],p,0,-20)
  assert.ok(fits(room,[],p))
  assert.ok(reachable(room,p,room.doors[0]))
  const corner={rects:[{x:0,z:0,w:6,d:2},{x:0,z:0,w:2,d:6}]}
  assert.equal(reachable(corner,{x:1.8,z:.8},{x:.8,z:1.8}),false)
})

test('doors and objects reject remote access and unsupported actions',()=>{
  const g=game(), [p]=g.players
  const door=g.world.rooms[0].doors[0]
  assert.throws(()=>g.act(p.id,{type:'door',id:door.id},now))
  assert.throws(()=>g.act(p.id,{type:'door',id:'unknown'},now))
  const board=approach(g,p,'board')
  assert.throws(()=>g.act(p.id,{type:'pickup',id:board},now))
  assert.throws(()=>g.act(p.id,{type:'toggle',id:board},now))
  assert.throws(()=>g.act(p.id,{type:'drop'},now))
  Object.assign(p,{x:0,z:0})
  assert.throws(()=>g.act(p.id,{type:'write',id:'missing',text:'1'},now))
  const id=pickup(g,p,'clock')
  assert.throws(()=>pickup(g,p,'radio'))
  assert.equal(p.held.id,id)
  Object.assign(p,{x:0,z:-g.world.rooms[0].d/2+.3,yaw:0})
  assert.throws(()=>g.act(p.id,{type:'drop'},now))
  assert.equal(p.held.id,id)
})

test('two paths converge on opposite eras, with one-way object and message updates',()=>{
  const g=game(), [past,future]=g.players
  assert.equal(g.view(past.id,now).players[0].id,future.id)
  enter(g,past,g.world.links[0].findIndex(e=>e.past&&e.to===g.world.route[2]))
  follow(g,future)
  follow(g,future)
  assert.equal(past.room,future.room)
  assert.equal(past.past,true)
  assert.equal(future.past,false)
  for (const p of g.players) assert.deepEqual(g.view(p.id,now).players,[])
  const lamp=approach(g,past,'lamp')
  g.act(past.id,{type:'toggle',id:lamp},now)
  const read=(p,id)=>g.view(p.id,now).objects.find(o=>o.id===id)
  assert.equal(read(past,lamp).on,false)
  assert.equal(read(future,lamp).on,false)
  assert.equal(g.view(future.id,now).events.at(-1).event,'toggleOff')
  const id=approach(g,past,'notebook')
  g.act(past.id,{type:'write',id,text:'  B로 이동  '},now)
  assert.equal(read(future,id).text,'B로 이동')
  approach(g,future,'notebook')
  g.act(future.id,{type:'write',id,text:'C로 이동'},now)
  assert.equal(read(future,id).text,'C로 이동')
  assert.equal(read(past,id).text,'B로 이동')
  assert.deepEqual(g.view(past.id,now).events,[])
  pickup(g,past,'notebook')
  assert.equal(read(future,id),undefined)
  Object.assign(past,{x:0,z:1.6,yaw:0})
  g.act(past.id,{type:'drop'},now)
  assert.ok(distance(read(future,id),read(past,id))<.001)
  assert.equal(read(future,id).room,past.room)
  assert.deepEqual(g.view(future.id,now+1200).events,[])
})

test('overwriting a board replaces its contents and carrying a note keeps its text across rooms',()=>{
  const g=game(), [a,b]=g.players
  const board=approach(g,a,'board')
  g.act(a.id,{type:'write',id:board,text:'라디오를 켜세요'},now)
  assert.equal(g.view(b.id,now).objects.find(o=>o.id===board).text,'라디오를 켜세요')
  approach(g,b,'board')
  g.act(b.id,{type:'write',id:board,text:'B'},now)
  assert.equal(g.view(a.id,now).objects.find(o=>o.id===board).text,'B')
  const id=pickup(g,a,'notebook')
  g.act(a.id,{type:'write',id,text:'다음 방'},now)
  follow(g,a)
  g.act(a.id,{type:'drop'},now)
  assert.equal(a.held,null)
  assert.ok(!g.objects(b).some(o=>o.id===id))
  follow(g,b)
  const moved=g.objects(b).find(o=>o.id===id)
  assert.equal(moved.text,'다음 방')
  assert.equal(moved.room,b.room)
})

test('powered clock changes era and powered radio changes destination at the same door',()=>{
  for (const kind of ['clock','radio']) {
    const g=game(), [powered,off]=g.players
    const id=pickup(g,powered,kind)
    g.act(powered.id,{type:'toggle',id},now)
    enter(g,powered,0)
    enter(g,off,0)
    if (kind==='clock') {
      assert.equal(powered.room,off.room)
      assert.notEqual(powered.past,off.past)
    } else assert.notEqual(powered.room,off.room)
    assert.equal(powered.held.id,id)
    assert.equal(powered.held.on,true)
  }
})

test('chat lasts exactly ten seconds and silently observes noise, distance, eras and radio range',()=>{
  const g=game(), [a,b]=g.players
  const send=(text,elapsed)=>g.act(a.id,{type:'chat',text},now+elapsed)
  const texts=(p,elapsed)=>g.view(p.id,now+elapsed).chat.map(m=>m.text)
  send('근처',0)
  assert.throws(()=>send('중복',100))
  assert.deepEqual(texts(b,9999),['근처'])
  assert.deepEqual(texts(b,10000),[])
  assert.deepEqual(texts(a,10000),[])
  const fridge=approach(g,a,'fridge')
  assert.ok(g.objects(a).find(o=>o.id===fridge).on)
  Object.assign(b,{x:0,z:a.z>0?-3:3})
  assert.ok(distance(a,b)>4 && distance(a,b)<12)
  send('소음',10000)
  assert.deepEqual(texts(b,10000),[])
  g.act(a.id,{type:'toggle',id:fridge},now+10500)
  send('조용',11000)
  assert.deepEqual(texts(b,11000),['조용'])
  b.past=true
  send('과거',12000)
  Object.assign(b,{past:false,room:1,x:0,z:0})
  Object.assign(a,{x:0,z:0})
  send('멀리',13000)
  assert.deepEqual(texts(b,13000),['조용'])
  const id=approach(g,a,'radio')
  g.act(a.id,{type:'pickup',id},now+13500)
  g.act(a.id,{type:'toggle',id},now+13500)
  send('수신',14000)
  assert.deepEqual(texts(b,14000),['조용','수신'])
  assert.deepEqual(texts(a,14000),['소음','조용','과거','멀리','수신'])
  for (const msg of g.view(a.id,now+14000).chat) {
    assert.deepEqual(Object.keys(msg).sort(),['id','name','text','until'])
  }
})

test('goal restores the held item, has only a return door, and requires everyone to be there together',()=>{
  const g=game(), [a,b]=g.players
  const id=pickup(g,a,'notebook')
  g.act(a.id,{type:'write',id,text:'원위치'},now)
  const reachGoal=p=>{
    for(let i=0;i<g.world.route.length-1;i++) follow(g,p)
    assert.ok(g.world.rooms[p.room].goal)
  }
  reachGoal(a)
  assert.equal(g.result,null)
  assert.equal(g.view(b.id,now).reached,1)
  assert.equal(a.held,null)
  const origin=g.world.origins.find(o=>o.id===id)
  assert.deepEqual(g.objects(b).find(o=>o.id===id),origin)
  assert.equal(g.view(a.id,now).room.doors.length,1)
  enter(g,a,0)
  assert.equal(a.room,0)
  assert.equal(a.past,false)
  reachGoal(b)
  assert.equal(g.result,null)
  reachGoal(a)
  assert.equal(g.result,'win')
  assert.equal(g.ended,now)
  assert.throws(()=>enter(g,a,0))
})

test('deadline applies without any player input, while unlimited mode survives and redistributes clues on leave',()=>{
  const timed=game({minutes:10})
  assert.equal(timed.view('a',now+599999).result,null)
  assert.equal(timed.view('a',now+600000).result,'timeout')
  assert.throws(()=>timed.act('b',{type:'chat',text:'늦음'},now+600001))
  const g=game()
  const item=pickup(g,g.players[0],'radio')
  g.remove('a',now+1000)
  const v=g.view('b',now+86400000)
  assert.equal(v.result,null)
  assert.equal(v.deadline,null)
  assert.equal(v.clues.length,g.world.rooms.length-1)
  assert.ok(v.objects.some(o=>o.id===item))
})

test('a past drop at a future player’s feet still allows that player to walk clear',()=>{
  const g=game(), [a,b]=g.players
  a.past=true
  const id=pickup(g,a,'radio')
  Object.assign(a,{x:0,z:1.22,yaw:0})
  Object.assign(b,{x:0,z:0})
  g.act(a.id,{type:'drop'},now)
  const radio=g.objects(b).find(o=>o.id===id)
  assert.equal(distance(b,radio),0)
  g.act(b.id,{type:'move',dx:0,dz:-1,yaw:0,run:true},now+200)
  assert.ok(fits(g.world.rooms[b.room],g.objects(b),b))
  assert.ok(distance(b,radio)>.55)
})

test('late timeout polling reports deadline and entrants have separate positions',()=>{
  const g=game({minutes:5})
  for(const p of g.players) follow(g,p)
  assert.ok(distance(...g.players)>.4)
  const late=g.view('a',now+320000)
  assert.equal(late.ended,late.deadline)
})

test('past delivery cannot bury a present-day item',()=>{
  const g=game(),[past,present]=g.players
  past.past=true
  pickup(g,past,'radio')
  pickup(g,present,'clock')
  for(const p of [past,present]) Object.assign(p,{x:0,z:1.6,yaw:0})
  g.act(present.id,{type:'drop'},now)
  assert.throws(()=>g.act(past.id,{type:'drop'},now))
  assert.equal(past.held.kind,'radio')
})

test('carrying something into the past cannot create a duplicate copy and a future drop stays in the future',()=>{
  const g=game(),[a,b]=g.players
  const id=pickup(g,a,'notebook')
  enter(g,a,g.world.links[0].findIndex(e=>e.past))
  assert.ok(a.past)
  follow(g,a)
  assert.ok(!a.past)
  Object.assign(a,{x:0,z:1.6,yaw:0})
  g.act(a.id,{type:'drop'},now)
  Object.assign(b,{room:a.room,past:true})
  assert.ok(!g.objects(b).some(o=>o.id===id))
  assert.equal(g.objects(a).filter(o=>o.id===id).length,1)
})
