import {distance, fits, kinds} from '../public/rules.mjs'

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

function furnish(room,random) {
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
        on:kind==='lamp'||(kind==='fridge'&&!!random(2)),text:'',owner:null})
      break
    }
  }
  return objects
}

export function generate(seed,count) {
  const random=randomSource(seed)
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
      links[id]=[{to:0,past:false}]
      continue
    }
    origins.push(...furnish(room,random))
    // A spanning route keeps every seed solvable. Side links can lead to an earlier
    // room or to a different era of a later room, independently of its return door.
    const edges=[{to:route[index+1],past:false}]
    if (!index) edges.push({to:route[2],past:true})
    const candidates=shuffle(route.slice(0,-1).filter(n=>n!==id&&!edges.some(e=>e.to===n)),random)
    while(edges.length<doors.length) edges.push({to:candidates.pop()??0,past:!!random(3)})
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
  return {rooms,links,origins,route,effects,interference}
}
