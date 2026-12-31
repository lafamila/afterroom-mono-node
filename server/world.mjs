import {distance, fits, kinds, sprayCapacity} from '../public/rules.mjs'

function randomSource(seed) {
  let state = 2166136261
  for (const ch of seed) state = Math.imul(state ^ ch.codePointAt(0),16777619)
  return n => {
    state = (state+0x6D2B79F5)|0
    let t = Math.imul(state ^ state>>>15,1|state)
    t ^= t + Math.imul(t ^ t>>>7,61|t)
    return Math.floor(((t ^ t>>>14)>>>0)/4294967296*n)
  }
}

export function packedEffect(seed,kind,slot) {
  const draw=randomSource('pack/'+seed+'/'+kind+'/'+slot)
  return ['shift','redirect','relay',null][draw(kinds[kind].switchable?3:4)]
}

// An unmarked edge keeps the traveller's era. In the wrong era the last
// threshold loops to the entrance, where a route to either era is available.
export function passage(world, edge, past, shift = false) {
  const room = past ? edge.fromPast ?? edge.to : edge.to
  const next = edge.past ?? past
  if (world.rooms[room].goal) return { room: next === world.goalPast ? room : 0, past: next }
  return { room, past: shift ? !next : next }
}

function shuffle(values, random) {
  for (let i=values.length-1;i>0;i--) {
    const j=random(i+1)
    ;[values[i],values[j]]=[values[j],values[i]]
  }
  return values
}

function floor(w,d,shape) {
  const full={x:0,z:0,w,d}
  switch (shape) {
    case 1: return [{...full,d:5},{...full,w:5}]
    case 2: return [{...full,d:6},{...full,x:1,w:w-2}]
    case 3: return [{...full,z:1,d:d-2},{...full,w:5}]
    default: return [full]
  }
}

function furnish(room,random,lampPower) {
  const extras=shuffle(['lamp','fridge','chair','cabinet'],random)
  const list=room.id===0 ? ['board','clock','radio','notebook',...extras.slice(0,2)]
    : [random(2)?'board':'notebook',...extras.slice(0,2+random(3)),random(2)?'clock':'radio']
  const objects=[]
  for (const kind of list) {
    const radius=kinds[kind].radius
    for(let attempt=0;attempt<300;attempt++) {
      const x=random(room.w*10)/10-room.w/2, z=random(room.d*10)/10-room.d/2
      if (!fits(room,objects,{x,z},radius+.45) || room.doors.some(d=>distance(d,{x,z})<radius+1.8)) continue
      if (Math.abs(x)<1.15+radius || Math.hypot(x,z)<2+radius) continue
      objects.push({id:room.id+'-'+kind,kind,room:room.id,x,z,yaw:Math.atan2(-x,-z),
        on:kind==='lamp'?!!lampPower(2):kind==='fridge'&&!!random(2),text:'',owner:null})
      break
    }
  }
  return objects
}

// One condition per selected room. Waiting always reveals the forward door.
// Portable keys only guard side routes, so a key in someone else's hands cannot strand a player.
function doorRules(seed,route,rooms,links,origins) {
  const draw=randomSource('doors/'+seed)
  const polarity=randomSource('door-power/'+seed)
  const pool=shuffle(route.slice(1,-1),draw)
  const rules=new Map()
  const pick=items=>items[draw(items.length)]
  const sets=Math.ceil(pool.length/9)
  for(let i=0;i<sets;i++) {
    for(const type of ['wait','carry','use']) {
      const id=pool.pop()
      const doors=rooms[id].doors
      const next=route[route.indexOf(id)+1]
      const forward=doors[links[id].findIndex(edge=>edge.to===next)]
      if(type==='wait') {
        rules.set(id,[{type,door:forward.id,hidden:true,delay:6000+1000*draw(5)}])
        continue
      }
      const items=origins.filter(o=>o.room===id)
      const carry=type==='carry'
      const choices=items.filter(o=>carry?kinds[o.kind].portable:kinds[o.kind].switchable&&!kinds[o.kind].portable)
      const key=pick(carry||choices.length?choices:items.filter(o=>o.kind==='cabinet'||o.kind==='board'))
      if(!key) continue
      const door=pick(carry?doors.filter(d=>d!==forward):doors)
      const rule={type,door:door.id,item:key.id}
      if(!carry&&kinds[key.kind].switchable) Object.assign(rule,{state:'on',openWhen:!!polarity(2)})
      if(key.kind==='cabinet') Object.assign(rule,{state:'open',openWhen:true})
      rules.set(id,[rule])
    }
  }
  return rules
}

function prop(room, kind, x, z, yaw=0) {
  return {id:room+'-'+kind,kind,room,x,z,yaw,on:false,text:'',owner:null}
}

function stockDrawers(world,seed,practice=false) {
  const draw=randomSource('drawers/'+seed)
  const stock=new Map()
  const drawerItems=['spray','notebook','clock','radio']
  for(const item of world.origins) {
    if(item.kind==='spray') item.remaining=sprayCapacity
    if(item.kind!=='cabinet') continue
    const kind=practice
      ? (item.room===0?'clock':null)
      : (draw(100)<42?drawerItems[draw(drawerItems.length)]:null)
    stock.set(item.id,{coins:practice?0:3+draw(10),kind})
    item.open=false
    if(kind&&!practice) world.effects.set(item.id+'-inside',['shift','redirect','relay',null][draw(4)])
  }
  return {...world,stock}
}

export function tutorialWorld(seed=Math.random()) {
  const rooms=[18,10,10,9].map((w,id)=>({
    id,w,d:w,doors:[{id:id+'-0',x:0,z:-w/2,yaw:0}],goal:id===1,
    rects:floor(w,w,id===3?1:0),theme:[0,5,1,3][id],seed:417+id
  }))
  rooms[0].doors.push(
    {id:'0-1',x:9,z:0,yaw:Math.PI/2},
    {id:'0-2',x:-9,z:0,yaw:-Math.PI/2}
  )
  // Both paths visit the same physical room 2. Its sole exit changes with the era.
  const links=[
    [{to:1,past:false},{to:2,past:true},{to:3}],
    [{to:0,past:false}],
    [{to:0,fromPast:3}],
    [{to:2,past:false}]
  ]
  const origins=[
    prop(0,'cabinet',-2.3,3.6,.5),prop(0,'fridge',2.3,3.6,-.5),
    prop(0,'mobile',-1.3,1.8,.4),
    prop(0,'radio',-2.6,.6,.45),prop(0,'spray',2.6,.6,-.45),
    prop(0,'chair',-5.8,-1,.8),prop(0,'lamp',5.8,-1,-.8),
    prop(0,'notebook',-2.6,-2.4,.4),prop(0,'clock',2.6,-2.4,-.4),
    prop(0,'chalk',-3,-4.15,.4),prop(0,'board',-3.6,-5.6,.4),
    prop(1,'phone',0,1.5,Math.PI),
    prop(2,'cabinet',-1.45,-2.65,2.4),prop(2,'lamp',1.25,-2.8,-2.4),
    prop(2,'notebook',-1.8,-.85,2.6),prop(2,'spray',1.65,-.6,-2.6),
    prop(2,'chalk',-1.65,1.25,Math.PI),prop(2,'board',-2.15,2.95,2.65),
    prop(2,'chair',2,1.45,-2.5),
    prop(3,'fridge',-1.7,.6,2.25),prop(3,'radio',1.65,.2,-2.6),
    prop(3,'chair',.65,2.9,-2.95)
  ]
  const power=randomSource('tutorial-power/'+seed)
  const appliances=origins.filter(o=>o.kind==='lamp'||o.kind==='fridge')
  for(const item of appliances) item.on=!!power(2)
  // Both side routes start blocked for practice. Either switch may need to be turned off.
  const switches=shuffle(appliances.filter(o=>o.room===0),randomSource('tutorial/'+seed))
  const gates=new Map([[0,switches.map((item,i)=>({
    type:'use',door:rooms[0].doors[i+1].id,item:item.id,state:'on',openWhen:!item.on,hidden:i===1
  }))]])
  return stockDrawers({rooms,origins,links,goalPast:false,route:[0,1],effects:new Map(),gates,interference:new Set()},seed,true)
}

export function generate(seed,count) {
  const random=randomSource(seed)
  // Keep new lamp rolls out of the stream that places furniture and links rooms.
  const lampPower=randomSource('lamp-power/'+seed)
  const eras=randomSource('goal-era/'+seed)
  const goalPast=!!eras(2)
  // The main path first returns to the present. A past goal gets a seeded
  // crossing followed by at least two ordinary doors, including the final one.
  const crossing=goalPast ? (count===5 ? 1 : 2+eras(count-5)) : -1
  const route=[0,...shuffle(Array.from({length:count-2},(_,i)=>i+1),random),count-1]
  const links=[], rooms=[], origins=[]
  for (const [index,id] of route.entries()) {
    const goal=index===count-1
    const w=10+2*random(3), d=9+2*random(3)
    const positions=[{x:0,z:-d/2,yaw:0},{x:w/2,z:0,yaw:Math.PI/2},{x:-w/2,z:0,yaw:-Math.PI/2}]
    const doors=positions.slice(0,goal?1:index===0?3:2+random(2)).map((pos,i)=>({
      ...pos,id:id+'-'+i
    }))
    const room={id,w,d,doors,goal,rects:floor(w,d,id===0?0:random(4)),theme:random(5),seed:random(1e8)}
    rooms[id]=room
    if (goal) {
      origins.push(prop(id,'phone',0,1.5,Math.PI))
      links[id]=[{to:0,past:false}]
      continue
    }
    origins.push(...furnish(room,random,lampPower))
    const forward={to:route[index+1]}
    if (!index || index===crossing) forward.past=index===crossing
    const edges=[forward]
    if (!index) edges.push({to:route[2],past:true})
    const candidates=shuffle(route.slice(0,-1).filter(n=>n!==id&&!edges.some(e=>e.to===n)),random)
    while(edges.length<doors.length) {
      const branch={to:candidates.pop()??0}
      const transition=random(5)
      if (transition<2) branch.past=transition===1
      edges.push(branch)
    }
    links[id]=shuffle(edges,random)
  }
  // Keep anomalies independent of the random stream for geometry and door links.
  const draw=randomSource('items/'+seed)
  const effects=new Map()
  let deck=[]
  for(const item of origins) {
    if(!kinds[item.kind].portable) continue
    if(!deck.length) deck=shuffle(['shift','redirect','relay',null],draw)
    effects.set(item.id,deck.pop())
  }
  const candidates=shuffle(route.slice(1,-1),randomSource('static/'+seed))
  const interference=new Set(candidates.slice(0,Math.ceil(candidates.length/4)))
  const gates=doorRules(seed,route,rooms,links,origins)
  // The clear strip by the entrance is outside the spawn slots and walking lane.
  const paint=randomSource('spray/'+seed)
  for(const id of route.slice(0,-1)) {
    if(id!==0 && paint(5)!==0) continue
    const item={id:id+'-spray',kind:'spray',room:id,x:1.03,z:1.05+paint(25)/100,
      yaw:-Math.PI/2,on:false,text:'',owner:null}
    origins.push(item)
    effects.set(item.id,['shift','redirect','relay',null][paint(4)])
  }
  if(!origins.some(o=>o.room===0&&o.kind==='cabinet')) {
    origins.push(prop(0,'cabinet',0,rooms[0].d/2-.95,Math.PI))
  }
  // A separate stream preserves existing room layouts and object effects.
  // The strip beside the center aisle is clear of furniture and entry slots.
  const boards=origins.filter(o=>o.kind==='board').length
  const chalk=randomSource('chalk/'+seed)
  const candidatesForChalk=shuffle(route.slice(0,-1),chalk)
  for(const id of candidatesForChalk.slice(0,Math.ceil(boards/4))) {
    const box=prop(id,'chalk',chalk(2)?1.1:-1.1,-.8+chalk(80)/100,0)
    origins.push(box)
    effects.set(box.id,['shift','redirect','relay',null][chalk(4)])
  }
  const mobile=randomSource('mobile/'+seed)
  const room=route[1+mobile(route.length-2)]
  const handset=prop(room,'mobile',-1.04,1.02+mobile(26)/100,Math.PI/2)
  origins.push(handset)
  effects.set(handset.id,['shift','redirect','relay',null][mobile(4)])
  return stockDrawers({rooms,links,origins,route,goalPast,effects,interference,gates},seed)
}
