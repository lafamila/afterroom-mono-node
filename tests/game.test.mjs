import assert from 'node:assert/strict'
import test from 'node:test'
import {createMap} from '../public/journal-map.mjs'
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
function enter(g,p,idx,time=now) {
  const door=g.world.rooms[p.room].doors[idx]
  Object.assign(p,{x:door.x*.9,z:door.z*.9})
  g.act(p.id,{type:'door',id:door.id},time)
}

function follow(g,p,time=now) {
  const {route,links}=g.world
  const next=route[route.indexOf(p.room)+1]
  const exits=links[p.room]
  const index=exits.findIndex(edge=>edge.to===next)
  enter(g,p,(index+exits.length-(g.effect(p)==='redirect'?1:0))%exits.length,time)
}

function approach(g,p,kind) {
  const item=g.objects(p).find(o=>o.kind===kind)
  assert.ok(item,'missing '+kind+' in room '+p.room)
  const length=Math.hypot(item.x,item.z)
  const clearance=kinds[kind].radius+.4
  if (length<clearance) Object.assign(p,{x:item.x,z:item.z+clearance})
  else Object.assign(p,{x:item.x*(1-clearance/length),z:item.z*(1-clearance/length)})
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
    if(origins.some(o=>o.kind==='board')) assert.ok(origins.some(o=>o.kind==='chalk'&&!rooms[o.room].goal))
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
      if(i===count-1) {
        assert.ok(r.goal)
        assert.deepEqual(links[id],[{to:0,past:false}])
        assert.equal(items.filter(o=>o.kind==='phone').length,1)
        continue
      }
      assert.ok(fits(r,items,{x:0,z:1.6}))
      assert.equal(r.goal,false)
      assert.ok(items.length>0)
      for (const item of items) {
        assert.ok(fits(r,items.filter(o=>o!==item),item,kinds[item.kind].radius))
      }
      assert.ok(links[id].some(e=>e.to===route[i+1]))
    }
  }
  assert.equal(themes.size,5)
  assert.ok(shapes.size>1)
  const a=generate('alpha',8), b=generate('beta',8)
  assert.notDeepEqual(a.origins,b.origins)
  assert.notDeepEqual(a.links,b.links)
  assert.ok(a.links.some((edges,id)=>edges.some(e=>!a.links[e.to].some(back=>back.to===id))))
})

test('every sampled door, required object and goal phone can be approached around the seeded furniture',()=>{
  for (const count of [5,8,12,20,30]) {
    const {rooms,origins,gates}=generate('시드-'+count,count)
    for (const room of rooms) {
      const objects=origins.filter(o=>o.room===room.id)
      const pending=new Set([...room.doors,...objects.filter(o=>o.kind==='chalk')])
      for(const gate of gates.get(room.id)??[]) {
        if(gate.item) pending.add(objects.find(o=>o.id===gate.item))
      }
      if(room.goal) pending.add(objects.find(o=>o.kind==='phone'))
      const queue=[{x:0,z:room.goal ? -room.d/2+.5 : 1.5}], visited=new Set()
      for (const p of queue) {
        for (const target of pending) if (reachable(room,p,target)) pending.delete(target)
        if (!pending.size) break
        for (const [dx,dz] of [[0,.25],[0,-.25],[.25,0],[-.25,0]]) {
          const next={x:p.x+dx,z:p.z+dz}
          const key=next.x+','+next.z
          if (visited.has(key)) continue
          visited.add(key)
          if (fits(room,objects,next)) queue.push(next)
        }
      }
      assert.equal(pending.size,0,'door or key inaccessible in room '+room.id+' of '+count)
    }
  }
})

test('views never disclose routes, history, door labels or hidden effects',()=>{
  const g=game()
  const p=g.players[0]
  pickup(g,p,'clock')
  follow(g,p)
  for(const {id} of members) {
    const v=g.view(id,now)
    assert.doesNotMatch(JSON.stringify(v),/"(links|route|clues|trail|effect|effects|interference|label|guide|to)":/)
    assert.ok(v.room.doors.every(d=>Object.keys(d).sort().join()===(d.locked?'id,locked,x,yaw,z':'id,x,yaw,z')))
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
  const read=(p,id)=>g.view(p.id,now).objects.find(o=>o.id===id)
  const nextPower=!read(past,lamp).on
  g.act(past.id,{type:'toggle',id:lamp},now)
  assert.equal(read(past,lamp).on,nextPower)
  assert.equal(read(future,lamp).on,nextPower)
  assert.ok(g.view(future.id,now).events.some(e=>e.event===(nextPower?'toggleOn':'toggleOff')))
  const pastEvents=g.view(past.id,now).events.slice()
  const id=approach(g,past,'notebook')
  g.act(past.id,{type:'write',id,text:'  B로 이동  '},now)
  assert.equal(read(future,id).text,'B로 이동')
  approach(g,future,'notebook')
  g.act(future.id,{type:'write',id,text:'C로 이동'},now)
  assert.equal(read(future,id).text,'C로 이동')
  assert.equal(read(past,id).text,'B로 이동')
  assert.deepEqual(g.view(past.id,now).events,pastEvents)
  pickup(g,past,'notebook')
  assert.equal(read(future,id),undefined)
  Object.assign(past,{x:0,z:1.6,yaw:0})
  g.act(past.id,{type:'drop'},now)
  assert.ok(distance(read(future,id),read(past,id))<.001)
  assert.equal(read(future,id).room,past.room)
  assert.deepEqual(g.view(future.id,now+1200).events,[])
})

test('a board requires chalk in hand for every write, including replacing an existing page',()=>{
  const g=game(), [a,b]=g.players
  const board=approach(g,a,'board')
  const journal=createMap()
  const save=p=>g.act(p.id,{type:'saveBoard',id:board,map:journal.data},now)
  const count=p=>g.view(p.id,now).objects.find(o=>o.id===board).entries
  assert.equal(count(b)??0,0)
  assert.throws(()=>g.act(a.id,{type:'read',id:board},now))
  assert.throws(()=>g.act(a.id,{type:'write',id:board,text:'라디오를 켜세요'},now))
  assert.throws(()=>save(a),/분필/)

  const chalk=g.world.origins.find(o=>o.kind==='chalk')
  a.room=chalk.room
  pickup(g,a,'chalk')
  a.room=0
  approach(g,a,'board')
  save(a)
  journal.addRoom(0,0)
  save(a)
  assert.equal(count(b),1)
  assert.equal(a.held.id,chalk.id)
  Object.assign(a,{x:0,z:1.22,yaw:0})
  g.act(a.id,{type:'drop'},now)
  Object.assign(b,{x:0,z:1.22,yaw:0})
  g.act(b.id,{type:'pickup',id:chalk.id},now)
  approach(g,b,'board')
  assert.throws(()=>g.act(b.id,{type:'write',id:board,text:'B'},now))
  assert.deepEqual(g.act(b.id,{type:'readBoard',id:board},now).authors,[members[0]])
  save(b)
  assert.equal(b.held.id,chalk.id)
  approach(g,a,'board')
  journal.addRoom(120,0)
  assert.throws(()=>save(a),/분필/)
  assert.equal(g.act(a.id,{type:'readBoard',id:board,authorId:a.id},now).map.rooms.length,1)
  assert.equal(count(a),2)
  assert.equal(count(b),2)
})

test('carrying a notebook keeps its editable text across rooms',()=>{
  const g=game(), [a,b]=g.players
  const id=pickup(g,a,'notebook')
  g.act(a.id,{type:'write',id,text:'다음 방'},now)
  follow(g,a)
  Object.assign(a,{x:0,z:1.6,yaw:0})
  g.act(a.id,{type:'drop'},now)
  assert.equal(a.held,null)
  assert.ok(!g.objects(b).some(o=>o.id===id))
  follow(g,b)
  const moved=g.objects(b).find(o=>o.id===id)
  assert.equal(moved.text,'다음 방')
  assert.equal(moved.room,b.room)
})

test('each portable kind can have different effects and each seed reproduces them',()=>{
  const byKind=new Map()
  let sameKindDifferentEffect=false
  for(let i=0;i<48;i++) {
    const g=game({seed:'discovery-'+i})
    const {origins,effects}=g.world
    assert.deepEqual(effects,generate('discovery-'+i,8).effects)
    const seen=new Map()
    for(const o of origins) {
      assert.equal(effects.has(o.id),!!kinds[o.kind].portable)
      if(!kinds[o.kind].portable) continue
      const effect=effects.get(o.id)
      if(!byKind.has(o.kind)) byKind.set(o.kind,new Set())
      byKind.get(o.kind).add(effect)
      if(seen.has(o.kind)&&seen.get(o.kind)!==effect) sameKindDifferentEffect=true
      seen.set(o.kind,effect)
    }
  }
  assert.ok(sameKindDifferentEffect)
  for(const [name,kind] of Object.entries(kinds)) {
    if(kind.portable) assert.deepEqual(byKind.get(name),new Set(['shift','redirect','relay',null]))
  }
})

test('door effects follow the individual object, with switchable objects requiring power',()=>{
  const covered=new Set()
  for(let i=0;i<16;i++) for(const kind of ['clock','radio','notebook']) {
    const g=game({seed:'effects-'+i}),[a,b]=g.players
    const id=pickup(g,a,kind)
    const effect=g.world.effects.get(id)
    if(kinds[kind].switchable) {
      assert.equal(g.effect(a),null)
      g.act(a.id,{type:'toggle',id},now)
    }
    covered.add(effect)
    enter(g,a,0)
    enter(g,b,0)
    const edge=g.world.links[0][effect==='redirect'?1:0]
    assert.equal(a.room,edge.to)
    const normal=edge.past??false
    assert.equal(a.past,effect==='shift'?!normal:normal)
    assert.equal(b.room,g.world.links[0][0].to)
    assert.equal(g.effect(a),effect)
  }
  assert.equal(covered.size,4)
})

test('interference is seeded, avoids start and goal, and corrupts only delivered copies',()=>{
  const maps=new Set()
  for(let i=5;i<=30;i++) {
    const {interference}=generate('quiet',i)
    assert.deepEqual(interference,generate('quiet',i).interference)
    assert.ok(interference.size>=1&&interference.size<i-2)
    assert.ok(!interference.has(0)&&!interference.has(i-1))
  }
  for(let i=0;i<12;i++) maps.add([...generate('static-'+i,8).interference].join())
  assert.ok(maps.size>1)
  const g=game(),[a,b]=g.players
  a.room=b.room=[...g.world.interference][0]
  const text='서쪽 문 옆에 빨간 전등이 있어요 🔦'
  g.act(a.id,{type:'chat',text},now)
  const mine=g.view(a.id,now).chat[0],theirs=g.view(b.id,now).chat[0]
  assert.equal(mine.text,text)
  assert.notEqual(theirs.text,text)
  assert.ok(/[░▒▓█]/.test(theirs.text)&&/[가-힣]/.test(theirs.text))
  assert.equal(theirs.until,mine.until)
  assert.ok(!JSON.stringify(g.view(b.id,now)).includes(text))
  b.room=0
  assert.equal(g.view(b.id,now+9999).chat[0].text,theirs.text)
  assert.deepEqual(g.view(b.id,now+10000).chat,[])
  b.room=a.room
  b.past=true
  g.act(a.id,{type:'chat',text:'비밀'},now+11000)
  assert.deepEqual(g.view(b.id,now+11000).chat,[])
  b.past=false
  g.act(b.id,{type:'chat',text:'👩‍🚀'},now+12000)
  assert.equal(g.view(b.id,now+12000).chat[0].text,'👩‍🚀')
  assert.match(g.view(a.id,now+12000).chat.at(-1).text,/^[░▒▓█]$/)
})

test('chat lasts exactly ten seconds and silently observes noise, distance, eras and relay range',()=>{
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
  const relay=g.objects(a).find(o=>g.world.effects.get(o.id)==='relay')
  const id=approach(g,a,relay.kind)
  g.act(a.id,{type:'pickup',id},now+13500)
  if(kinds[relay.kind].switchable) g.act(a.id,{type:'toggle',id},now+13500)
  send('수신',14000)
  assert.deepEqual(texts(b,14000),['조용','수신'])
  assert.deepEqual(texts(a,14000),['소음','조용','과거','멀리','수신'])
  for (const msg of g.view(a.id,now+14000).chat) {
    assert.deepEqual(Object.keys(msg).sort(),['id','name','text','until'])
  }
})

test('goal keeps salvaged items, offers a single return door and requires an answered call',()=>{
  const g=game(), [a,b]=g.players
  const id=pickup(g,a,'notebook')
  g.act(a.id,{type:'write',id,text:'원위치'},now)
  let time=now
  const reachGoal=p=>{
    for(let i=0;i<g.world.route.length-1;i++) {
      const gate=g.closedGate(p)
      if(gate?.type==='wait') time+=gate.delay
      follow(g,p,time)
    }
    assert.ok(g.world.rooms[p.room].goal)
  }
  reachGoal(a)
  assert.equal(g.result,null)
  assert.equal(g.view(b.id,time).reached,1)
  assert.equal(a.held.id,id)
  assert.equal(a.held.text,'원위치')
  assert.ok(!g.objects(b).some(o=>o.id===id))
  assert.equal(g.view(a.id,time).room.doors.length,1)
  enter(g,a,0,time)
  assert.equal(a.room,0)
  assert.equal(a.past,false)
  reachGoal(b)
  assert.equal(g.result,null)
  reachGoal(a)
  assert.equal(g.result,null)
  const phone=approach(g,b,'phone')
  g.act(b.id,{type:'answer',id:phone},++time)
  assert.equal(g.result,'win')
  assert.deepEqual(g.loot,['notebook'])
  assert.equal(g.ended,time)
  assert.throws(()=>enter(g,a,0,time))
})

test('deadline applies without any player input, while unlimited mode survives and restores items on leave',()=>{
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
  assert.ok(!('clues' in v))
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
  const id=pickup(g,a,'radio')
  enter(g,a,g.world.links[0].findIndex(e=>e.past))
  assert.ok(a.past)
  follow(g,a)
  assert.ok(a.past)
  follow(g,a)
  assert.ok(a.past)
  enter(g,a,g.world.links[a.room].findIndex(e=>e.past===false))
  assert.ok(!a.past)
  Object.assign(a,{x:0,z:1.6,yaw:0})
  g.act(a.id,{type:'drop'},now)
  Object.assign(b,{room:a.room,past:true})
  assert.ok(!g.objects(b).some(o=>o.id===id))
  assert.equal(g.objects(a).filter(o=>o.id===id).length,1)
})

test('static affects a nearby receiver across a room boundary, without changing a clean copy',()=>{
  const g=new Game({seed:'alpha',count:8,minutes:0},[...members,{id:'c',name:'서연'}],now)
  const [a,b,c]=g.players
  const noisy=[...g.world.interference].find(n=>n%5!==0&&!g.world.interference.has(n-1))
  assert.ok(noisy)
  Object.assign(a,{room:noisy-1,x:4,z:0})
  Object.assign(b,{room:noisy,x:-4,z:0})
  Object.assign(c,{room:noisy-1,x:3,z:0})
  for(const item of g.layers[0]) if(item.kind==='fridge') item.on=false
  const text='왼쪽에 있는 나무 문'
  g.act(a.id,{type:'chat',text},now)
  assert.equal(g.view(a.id,now).chat[0].text,text)
  assert.equal(g.view(c.id,now).chat[0].text,text)
  assert.notEqual(g.view(b.id,now).chat[0].text,text)
  g.act(b.id,{type:'chat',text},now+500)
  assert.equal(g.view(b.id,now+500).chat.at(-1).text,text)
  assert.notEqual(g.view(a.id,now+500).chat.at(-1).text,text)
})
