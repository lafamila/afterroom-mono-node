import { generate } from './world.mjs'
import { distance, fits, kinds, reachable, speed, walk } from '../public/rules.mjs'

export function requireRule(ok,message,status=400) {
  if (!ok) throw Object.assign(new Error(message),{status})
}

const spawn = (i=1) => ({x:(i%3-1)*.62,z:1.6+Math.floor(i/3)*.64,yaw:0})
const clean = (value,max) => typeof value==='string' ? value.trim().slice(0,max) : ''
const location = (p) => ({x:p.x,z:p.z,room:p.room,past:p.past})

const graphemes = new Intl.Segmenter('ko', {granularity:'grapheme'})

// Distort once at delivery. A recipient cannot recover the original by reloading.
function distort(text) {
  const chars=Array.from(graphemes.segment(text), part=>part.segment)
  const positions=chars.flatMap((ch,i)=>ch.trim()?[i]:[])
  const blocks='░▒▓█'
  const count=Math.ceil(positions.length*.48)
  for(let i=0;i<count;i++) {
    const pick=i+Math.floor(Math.random()*(positions.length-i))
    const index=positions[pick]
    positions[pick]=positions[i]
    const block=blocks[Math.floor(Math.random()*blocks.length)]
    chars[index]=block===chars[index]?'╳':block
  }
  return chars.join('')
}

export class Game {
  constructor(settings,members,now) {
    this.world=generate(settings.seed,settings.count)
    this.started=now
    this.deadline=settings.minutes ? now+settings.minutes*60000 : null
    this.players=members.map(({id,name},i)=>({
      id,name,...spawn(i),
      room:0,past:false,held:null,lastMove:now,budget:.2,chat:[],events:[]
    }))
    this.layers=[structuredClone(this.world.origins),structuredClone(this.world.origins)]
    this.serial=0
    this.result=null
  }

  objects(p) {
    return this.layers[+p.past].filter(o=>o.room===p.room&&!o.owner)
  }

  check(now) {
    if (this.result) return
    if(this.deadline && now>=this.deadline) this.result='timeout'
    else if(this.players.length && this.players.every(p=>this.world.rooms[p.room].goal)) this.result='win'
    if (this.result) this.ended=this.result==='timeout'?this.deadline:now
  }

  remove(id,now) {
    const p=this.players.find(p=>p.id===id)
    if (p?.held) this.restore(p.held.id)
    this.players=this.players.filter(p=>p.id!==id)
    this.check(now)
  }

  restore(id) {
    const origin=this.world.origins.find(o=>o.id===id)
    for(const layer of this.layers) layer[layer.findIndex(o=>o.id===id)]={...origin}
    for(const player of this.players) if(player.held?.id===id) player.held=null
  }

  change(p,item,patch,now,event) {
    Object.assign(item,patch)
    const future=this.layers[0].find(o=>o.id===item.id)
    if (p.past) Object.assign(future,patch)
    for (const other of this.players) {
      if(other===p || other.room!==p.room || (!p.past && other.past)) continue
      other.events.push({id:++this.serial,event,kind:item.kind,...location(p),until:now+1200})
      other.events=other.events.slice(-8)
    }
  }

  effect(p) {
    const item=p.held
    if(!item || (kinds[item.kind].switchable&&!item.on)) return null
    return this.world.effects.get(item.id)
  }

  enter(p,id,now) {
    const room=this.world.rooms[p.room]
    const idx=room.doors.findIndex(d=>d.id===id)
    requireRule(idx>=0&&reachable(room,p,room.doors[idx]),'문 앞으로 다가가세요.')
    const edges=this.world.links[p.room]
    const effect=this.effect(p)
    const edge=edges[effect==='redirect' ? (idx+1)%edges.length : idx]
    const dest=this.world.rooms[edge.to]
    const past=!dest.goal&&!room.goal&&(effect==='shift' ? !edge.past : edge.past)
    if (p.held && dest.goal) this.restore(p.held.id)
    const arrival={room:dest.id,past}
    const nearby=this.players.filter(v=>v!==p&&v.room===dest.id&&v.past===past)
    const objects=this.objects(arrival)
    const slot=[1,0,2,4,3,5].map(spawn).find(pos=>
      fits(dest,objects,pos)&&nearby.every(v=>distance(v,pos)>.55))
    Object.assign(p,slot??spawn(),arrival)
    if (p.held) {
      const carried=this.layers[+past].find(o=>o.id===p.held.id)
      Object.assign(carried,p.held)
      p.held=carried
      if(past) Object.assign(this.layers[0].find(o=>o.id===carried.id),carried)
    }
    this.check(now)
  }

  audible(a,b) {
    const noise = p => this.objects(p).some(o=>o.kind==='fridge'&&o.on)
    const relay = p => this.effect(p)==='relay'
    const worldPoint=p=>({x:p.x+(p.room%5)*15,z:p.z+Math.floor(p.room/5)*15})
    const limit=relay(a)||relay(b) ? 36 : noise(a)||noise(b) ? 4 : 12
    return a.past===b.past && distance(worldPoint(a),worldPoint(b))<=limit
  }

  act(id,a,now) {
    this.check(now)
    requireRule(!this.result,'이미 끝난 탐사입니다.')
    const p=this.players.find(v=>v.id===id)
    const room=this.world.rooms[p.room]
    const objects=this.objects(p)
    if(a.type==='move') {
      requireRule([a.dx,a.dz,a.yaw].every(Number.isFinite)&&Math.hypot(a.dx,a.dz)<=2,'잘못된 이동입니다.')
      const available=Math.min(.45,p.budget+(now-p.lastMove)/1000)
      const seconds=Math.hypot(a.dx,a.dz)/speed(a.run)
      const scale=seconds>available?available/seconds:1
      walk(room,objects,p,a.dx*scale,a.dz*scale)
      p.yaw=a.yaw%(2*Math.PI)
      p.lastMove=now
      p.budget=Math.max(0,available-seconds)
      return
    }
    if(a.type==='chat') {
      const text=clean(a.text,180)
      requireRule(text&&(!p.lastChat||now-p.lastChat>=400),'잠시 후 다시 보내세요.')
      p.lastChat=now
      const msg={id:++this.serial,name:p.name,text,until:now+10000}
      const {interference}=this.world
      let noisy
      for(const other of this.players) {
        if(p!==other&&!this.audible(p,other)) continue
        other.chat=other.chat.filter(m=>m.until>now)
        if(other!==p&&(interference.has(p.room)||interference.has(other.room))) {
          noisy ??= {...msg,text:distort(text)}
          other.chat.push(noisy)
        } else other.chat.push(msg)
      }
      return
    }
    if(a.type==='door') return this.enter(p,a.id,now)
    if(a.type==='drop') {
      const item=p.held
      requireRule(item,'든 물건이 없습니다.')
      const radius=kinds[item.kind].radius
      const pos={x:p.x+Math.sin(p.yaw)*1.22,z:p.z-Math.cos(p.yaw)*1.22}
      const freeInFuture=!p.past||fits(room,this.objects({...p,past:false}).filter(o=>o.id!==item.id),pos,radius+.1)
      const reserved=this.world.origins.some(o=>o.room===p.room&&o.id!==item.id&&
        kinds[o.kind].portable&&distance(o,pos)<radius+kinds[o.kind].radius+.1)
      requireRule(!reserved&&freeInFuture&&fits(room,objects,pos,radius+.1)&&room.doors.every(d=>distance(d,pos)>1.2)
        &&distance(pos,spawn())>radius+.45,'조금 더 넓은 곳을 바라보세요.')
      this.change(p,item,{...pos,room:p.room,yaw:-p.yaw,owner:null},now,'drop')
      p.held=null
      return
    }
    const held=p.held?.id===a.id&&p.held
    const item=held||objects.find(v=>v.id===a.id)
    requireRule(item&&(held||reachable(room,p,item)),'물건에 가까이 다가가세요.')
    const kind=kinds[item.kind]
    if(a.type==='pickup'&&kind.portable) {
      requireRule(!p.held,'먼저 든 물건을 내려놓으세요.')
      requireRule(!this.players.some(v=>v.held?.id===item.id),'지금은 들 수 없습니다.')
      this.change(p,item,{owner:p.id},now,'pickup')
      p.held=item
    } else if(a.type==='toggle'&&kind.switchable) {
      this.change(p,item,{on:!item.on},now,item.on?'toggleOff':'toggleOn')
    } else if(a.type==='write'&&kind.writable) {
      this.change(p,item,{text:clean(a.text,240)},now,'write')
    } else requireRule(false,'할 수 없는 행동입니다.')
  }

  view(id,now) {
    this.check(now)
    const me=this.players.find(p=>p.id===id)
    const {rooms}=this.world
    me.chat=me.chat.filter(m=>m.until>now)
    me.events=me.events.filter(m=>m.until>now)
    return {
      started:this.started,deadline:this.deadline,result:this.result,ended:this.ended,
      reached:this.players.filter(p=>rooms[p.room].goal).length,
      room:{...rooms[me.room],past:me.past},me:{...location(me),yaw:me.yaw,held:me.held},
      players:this.players.filter(p=>p!==me&&me.room===p.room&&me.past===p.past)
        .map(p=>({id:p.id,name:p.name,x:p.x,z:p.z,yaw:p.yaw,held:p.held})),
      objects:this.objects(me),chat:me.chat,events:me.events
    }
  }
}
