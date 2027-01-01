import { generate, packedEffect, passage, tutorialWorld } from './world.mjs'
import { canRecordBoard, distance, doorRattleSeconds, kinds, reachable, smallItems, speed, sprayCapacity, sprayReach, walk } from '../public/rules.mjs'
import { emoteDuration, emotes } from '../public/emotes.mjs'
import { meterPaint } from '../public/paint-budget.mjs'
import { paintHit, paintPoint } from '../public/walls.mjs'

import { arrivalPose, rendezvousPose, canPlace, displayObject, drawerContent, initialItems, recoveredItems } from './interactions.mjs'
import { requireRule, journalSnapshot } from './validation.mjs'
import { JournalSharing } from './journal-sharing.mjs'
import { tutorialJournal } from './tutorial-journal.mjs'

const spawn = (i=1) => ({x:(i%3-1)*.62,z:1.6+Math.floor(i/3)*.64,yaw:0})
const clean = (value,max) => typeof value==='string' ? value.trim().slice(0,max) : ''

const visiblePose = p => ({
  x:p.x,z:p.z,yaw:p.yaw,held:p.held,...(p.emote ? {emote:p.emote} : {})
})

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
  constructor(settings,members,now,ops={}) {
    this.tutorial=!!settings.tutorial
    this.pixel=settings.pixel===true
    this.ops=ops
    this.seed=settings.seed
    this.world=this.tutorial?tutorialWorld(settings.seed):generate(settings.seed,settings.count)
    this.origins=initialItems(this.world)
    this.coins=0
    this.loot=[]
    this.searched=new Set()
    this.started=now
    this.deadline=settings.minutes ? now+settings.minutes*60000 : null
    this.players=members.map(({id,name,loadout},i)=>({
      id,name,...(this.tutorial?{x:0,z:6,yaw:0}:spawn(i)),
      bag:this.tutorial?[]:[...(loadout??[])],
      room:0,past:false,jumps:0,held:null,emote:null,stillSince:now,lastMove:now,budget:.2,chat:[],events:[]
    }))
    this.layers=[structuredClone(this.origins),structuredClone(this.origins)]
    const other=this.world.goalPast ? 0 : 1
    this.layers[other]=this.layers[other].filter(o=>o.kind!=='phone')
    this.opened=[new Set(),new Set()]
    this.paint=[new Map(),new Map()]
    this.records=new WeakMap()
    if(this.tutorial) {
      const guide=tutorialJournal(this.world)
      for(const layer of this.layers) for(const item of layer) {
        if(item.kind==='board') this.storePage(item,guide)
      }
    }
    this.sharing=new JournalSharing()
    this.serial=0
    this.result=null
  }

  objects(p) {
    return this.layers[+p.past].filter(o=>o.room===p.room&&!o.owner&&!o.container)
  }

  atGoal(p) {
    return this.world.rooms[p.room].goal && p.past===this.world.goalPast
  }

  ringing() {
    return !this.result && this.players.length>0 && this.players.every(p=>this.atGoal(p))
  }

  finish(result,now) {
    this.result=result
    this.ended=now
    this.records=new WeakMap()
    this.sharing.check(this,now)
    for (const p of this.players) p.emote=null
  }

  check(now) {
    if (this.result) return
    if(this.deadline && now>=this.deadline) return this.finish('timeout',this.deadline)
    this.sharing.check(this,now)
    for (const p of this.players) {
      if(p.emote && now-p.emote.startedAt>=emoteDuration) p.emote=null
      const gate=this.closedGate(p,g=>g.type==='wait')
      if(gate && now-p.stillSince>=gate.delay) this.unlock(p,gate,now)
    }
  }

  closedGate(p,match=(_gate)=>true) {
    const layer=+p.past
    return this.world.gates.get(p.room)?.find(gate=>{
      if(!match(gate)) return false
      if(!gate.state) return !this.opened[layer].has(gate.door)
      const item=this.layers[layer].find(o=>o.id===gate.item)
      return item?.[gate.state]!==gate.openWhen
    })
  }

  sound(listener,event,source,now) {
    const sound={id:++this.serial,event,kind:source.kind,x:source.x,z:source.z,until:now+1200}
    if(event==='locked') sound.doorId=source.id
    listener.events.push(sound)
    listener.events=listener.events.slice(-8)
  }

  gateSound(room,gate,layer,open,now) {
    const door=this.world.rooms[room].doors.find(d=>d.id===gate.door)
    for(const listener of this.players) {
      if(listener.room===room&&+listener.past===layer) this.sound(listener,open?'unlock':'lock',door,now)
    }
  }

  unlock(p,gate,now) {
    for(const layer of p.past?[1,0]:[0]) {
      if(this.opened[layer].has(gate.door)) continue
      this.opened[layer].add(gate.door)
      this.gateSound(p.room,gate,layer,true,now)
    }
  }

  remove(id,now) {
    const p=this.players.find(p=>p.id===id)
    if (p?.held) this.restore(p.held.id)
    this.players=this.players.filter(p=>p.id!==id)
    this.check(now)
  }

  restore(id) {
    const origin=this.origins.find(o=>o.id===id)
    for(const layer of this.layers) {
      const index=layer.findIndex(o=>o.id===id)
      if(index<0) continue
      if(!origin || (origin.container && layer.some(o=>o.id!==id&&o.container===origin.container))) layer.splice(index,1)
      else layer[index]=origin.kind==='spray'?{...origin,remaining:layer[index].remaining}:{...origin}
    }
    for(const player of this.players) if(player.held?.id===id) player.held=null
  }

  nearbySound(p,item,now,event) {
    for (const other of this.players) {
      if(other===p || other.room!==p.room || (!p.past && other.past)) continue
      this.sound(other,event,{x:p.x,z:p.z,kind:item.kind},now)
    }
  }

  change(p,item,patch,now,event) {
    this.nearbySound(p,item,now,event)
    const gate=this.world.gates.get(p.room)?.find(g=>g.item===item.id&&g.state&&g.state in patch)
    // The present may already match a change arriving from the past.
    const apply=(target,layer)=>{
      if(gate&&target[gate.state]!==patch[gate.state]) {
        this.gateSound(p.room,gate,layer,patch[gate.state]===gate.openWhen,now)
      }
      Object.assign(target,patch)
    }
    apply(item,+p.past)
    if(p.past) {
      const future=this.layers[0].find(o=>o.id===item.id)
      if(future) apply(future,0)
      else if(!item.container) this.layers[0].push({...item})
    }
  }

  effect(p) {
    const item=p.held
    if(!item || (kinds[item.kind].switchable&&!item.on)) return null
    return this.world.effects.get(item.id)
  }

  // Door acoustics and traversal must resolve the same directed edge and era.
  destination(p,idx) {
    const room=this.world.rooms[p.room]
    const edges=this.world.links[p.room]
    const effect=this.effect(p)
    let exit=idx
    if(effect==='redirect') {
      do { exit=(exit+1)%edges.length } while(this.closedGate(p,g=>g.door===room.doors[exit].id))
    }
    return {...passage(this.world,edges[exit],p.past,!room.goal&&effect==='shift'),exit}
  }

  // Held objects follow their actual carrier. Stored objects follow the drawer,
  // including when another player has pushed it across the room.
  powered({room,past},kind) {
    const sources=[]
    const layer=this.layers[+past]
    for(const o of layer) {
      if(o.room!==room||o.kind!==kind||!o.on||o.owner) continue
      const source=o.container?layer.find(box=>box.id===o.container):o
      if(source) sources.push(source)
    }
    for(const p of this.players) {
      if(p.room===room&&p.past===past&&p.held?.kind===kind&&p.held.on) sources.push(p)
    }
    return sources
  }

  alarms(p,room) {
    const sources=this.powered(p,'clock').map(({x,z})=>({x,z,throughDoor:false}))
    for(const door of room.doors) {
      if(distance(p,door)>2.5) continue
      const idx=this.world.rooms[p.room].doors.findIndex(d=>d.id===door.id)
      const destination=this.destination(p,idx)
      if(this.powered(destination,'clock').length) sources.push({x:door.x,z:door.z,throughDoor:true})
    }
    return sources
  }

  tryDoor(p,id,now,rattle) {
    const room=this.world.rooms[p.room]
    const gate=this.closedGate(p,g=>g.door===id)
    const idx=room.doors.findIndex(d=>d.id===id)
    const door=room.doors[idx]
    const near=door&&!gate?.hidden&&reachable(room,p,door)
    if(rattle) {
      // An unlock can arrive between the local press and this request. Never
      // turn the late sound event into a traversal.
      if(!near||!gate||now<(p.rattleUntil??0)) return
      p.rattleUntil=now+doorRattleSeconds*1000
    } else {
      requireRule(near,'문 앞으로 다가가세요.')
      requireRule(!gate,'문을 열 수 없습니다.')
    }
    for(const other of this.players) {
      if(other!==p&&other.room===p.room&&other.past===p.past) this.sound(other,rattle?'locked':'door',door,now)
    }
    if(rattle) return
    const {room:roomId,past,exit}=this.destination(p,idx)
    const dest=this.world.rooms[roomId]
    if(dest.goal&&p.held&&!smallItems.includes(p.held.kind)) this.restore(p.held.id)
    const arrival={room:dest.id,past}
    const nearby=this.players.filter(v=>v!==p&&v.room===dest.id&&v.past===past)
    const objects=this.objects(arrival)
    const position=arrivalPose(this.world,p.room,exit,this.visibleRoom(arrival),objects,nearby,past)
    Object.assign(p,position,arrival,{emote:null,stillSince:now,events:[]})
    if (p.held) {
      const layer=this.layers[+past]
      let carried=layer.find(o=>o.id===p.held.id)
      if(!carried) {carried={...p.held};layer.push(carried)}
      if(carried.kind==='spray') p.held.remaining=Math.min(p.held.remaining,carried.remaining)
      Object.assign(carried,p.held,{room:dest.id})
      p.held=carried
      if(past) {
        const current=this.layers[0].find(o=>o.id===carried.id)
        // The pickup already propagated ownership. Travel only moves the item,
        // so a later depletion, inscription or power state must survive.
        if(current) current.room=dest.id
        else this.layers[0].push({...carried})
      }
    }
    this.check(now)
  }

  teleport(p,action,now) {
    const phone=p.held
    requireRule(phone?.kind==='mobile'&&phone.id===action.id,'휴대폰을 손에 들어야 합니다.')
    const target=this.players.find(other=>other.id===action.targetId&&other!==p)
    requireRule(target && (!this.ops.online||this.ops.online(target.id,now)), '연결할 수 없는 동료입니다.')
    const {room,past}=target
    const occupants=this.players.filter(other=>other!==p&&other.room===room&&other.past===past)
    const pose=rendezvousPose(this.world.rooms[room],this.objects(target),occupants,target)
    requireRule(pose,'동료 옆에 설 공간이 없습니다.')
    // A single physical handset can only complete one call across both eras.
    for(const layer of this.layers) {
      const index=layer.findIndex(o=>o.id===phone.id)
      if(index>=0) layer.splice(index,1)
    }
    this.world.effects.delete(phone.id)
    Object.assign(p,pose,{room,past,held:null,emote:null,jumps:p.jumps+1,events:[],stillSince:now,lastMove:now,budget:0})
    this.check(now)
  }

  audible(a,b) {
    if(a.past!==b.past) {
      return a.room===b.room && (this.powered(a,'radio').length>0||this.powered(b,'radio').length>0)
    }
    const noise = p => this.objects(p).some(o=>o.kind==='fridge'&&o.on)
    const relay = p => this.effect(p)==='relay'
    const worldPoint=p=>({x:p.x+(p.room%5)*15,z:p.z+Math.floor(p.room/5)*15})
    const limit=relay(a)||relay(b) ? 36 : noise(a)||noise(b) ? 4 : 12
    return distance(worldPoint(a),worldPoint(b))<=limit
  }

  // Each layer has its own board object. Keep the copies off the public prop,
  // and propagate just this author's page when writing from the past.
  storePage(board,page) {
    const records=this.records.get(board)??new Map()
    records.set(page.id,page)
    this.records.set(board,records)
    board.entries=records.size
  }

  record(p,board,input,now) {
    requireRule(canRecordBoard(p.held),'분필을 손에 들어야 합니다.')
    const page={id:p.id,name:p.name,map:journalSnapshot(input)}
    this.storePage(board,page)
    if(p.past) this.storePage(this.layers[0].find(o=>o.id===board.id),page)
    this.nearbySound(p,board,now,'write')
    return {saved:true}
  }

  readBoard(board,authorId) {
    const records=this.records.get(board)
    if(authorId===undefined) return {authors:Array.from(records?.values()??[],({id,name})=>({id,name}))}
    const page=records?.get(authorId)
    requireRule(page,'이 칠판에 해당 기록이 없습니다.')
    return {map:page.map}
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
      const {x,z}=p
      walk(room,objects,p,a.dx*scale,a.dz*scale)
      if(p.x!==x||p.z!==z) p.stillSince=now
      p.yaw=a.yaw%(2*Math.PI)
      p.lastMove=now
      p.budget=Math.max(0,available-seconds)
      return
    }
    if(a.type==='emote') {
      requireRule(emotes.some(e=>e.kind===a.kind),'알 수 없는 동작입니다.')
      requireRule(a.yaw===undefined||Number.isFinite(a.yaw),'잘못된 방향입니다.')
      requireRule(!p.emote,'동작이 끝나면 다시 시도하세요.',429)
      if(a.yaw!==undefined) p.yaw=a.yaw%(2*Math.PI)
      p.emote={kind:a.kind,startedAt:now,yaw:p.yaw}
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
    if(a.type==='teleport') return this.teleport(p,a,now)
    if(a.type==='door'||a.type==='rattle') return this.tryDoor(p,a.id,now,a.type==='rattle')
    if(a.type==='spray') return this.spray(p,a,now)
    if(a.type==='deploy') {
      const kind=Number.isInteger(a.slot)?p.bag[a.slot]:null
      requireRule(!this.tutorial&&!p.held&&smallItems.includes(kind),'사용할 수 없는 물건입니다.')
      this.ops.consume?.(id,kind)
      p.bag[a.slot]=null
      p.held={id:'pack-'+(++this.serial),kind,room:p.room,x:p.x,z:p.z,yaw:0,owner:id,on:false,text:'',deployed:true}
      if(kind==='spray') p.held.remaining=sprayCapacity
      this.world.effects.set(p.held.id,packedEffect(this.seed,kind,a.slot))
      this.layers[+p.past].push(p.held)
      if(p.past) this.layers[0].push({...p.held})
      return
    }
    if(a.type==='drop') {
      const item=p.held
      requireRule(item,'든 물건이 없습니다.')
      const pos={x:p.x+Math.sin(p.yaw)*1.22,z:p.z-Math.cos(p.yaw)*1.22}
      requireRule(this.placeable(p,item,pos),'조금 더 넓은 곳을 바라보세요.')
      this.change(p,item,{...pos,room:p.room,yaw:-p.yaw,owner:null,container:null},now,'drop')
      p.held=null
      return
    }
    const held=p.held?.id===a.id&&p.held
    const item=held||objects.find(v=>v.id===a.id)
    requireRule(item&&(held||reachable(room,p,item)),'물건에 가까이 다가가세요.')
    const kind=kinds[item.kind]
    if(a.type==='answer'&&item.kind==='phone') {
      requireRule(this.atGoal(p)&&this.ringing(),'지금은 신호가 없습니다.')
      const loot=this.tutorial?[]:recoveredItems(this.players)
      if(!this.tutorial) this.ops.finish?.(this.players.map(({id,name})=>({id,name})),this.coins,loot,now)
      this.loot=loot
      return this.finish('win',now)
    }
    if(a.type==='push'&&kind.pushable) return this.push(p,item,now)
    let response
    if(a.type==='readBoard'&&item.kind==='board') {
      response=this.readBoard(item,a.authorId)
    } else if(a.type==='saveBoard'&&item.kind==='board') {
      response=this.record(p,item,a.map,now)
    } else if(a.type==='drawer'&&item.kind==='cabinet') {
      this.change(p,item,{open:!item.open},now,item.open?'drawerClose':'drawerOpen')
      if(item.open&&!this.searched.has(item.id)) {
        this.searched.add(item.id)
        this.coins+=this.world.stock.get(item.id).coins
      }
    } else if(a.type==='store'&&item.kind==='cabinet'&&item.open) {
      requireRule(p.held&&smallItems.includes(p.held.kind),'작은 물건만 넣을 수 있습니다.')
      requireRule(!drawerContent(this.layers[+p.past],item)&&(!p.past||!drawerContent(this.layers[0],item)),'서랍에 자리가 없습니다.')
      this.change(p,p.held,{container:item.id,owner:null,room:p.room},now,'drop')
      p.held=null
      return
    } else if(a.type==='take'&&item.kind==='cabinet'&&item.open) {
      const inside=drawerContent(this.layers[+p.past],item)
      requireRule(!p.held&&inside&&!this.players.some(v=>v.held?.id===inside.id),'꺼낼 수 없습니다.')
      this.change(p,inside,{container:null,owner:p.id},now,'pickup')
      p.held=inside
      return
    } else if(a.type==='pickup'&&kind.portable) {
      requireRule(!p.held,'먼저 든 물건을 내려놓으세요.')
      requireRule(!this.players.some(v=>v.held?.id===item.id),'지금은 들 수 없습니다.')
      this.change(p,item,{owner:p.id,container:null},now,'pickup')
      p.held=item
    } else if(a.type==='toggle'&&kind.switchable) {
      this.change(p,item,{on:!item.on},now,item.on?'toggleOff':'toggleOn')
    } else if(a.type==='write'&&kind.writable) {
      this.change(p,item,{text:clean(a.text,240)},now,'write')
    } else requireRule(a.type==='read'&&kind.writable,'할 수 없는 행동입니다.')

    const gate=this.closedGate(p,g=>!g.state&&g.item===item.id)
    if(gate && (gate.type==='carry'?p.held===item:gate.type==='use')) {
      this.unlock(p,gate,now)
    }
    return response
  }

  placeable(p,item,point) {
    const room=this.world.rooms[p.room]
    return (p.past?[true,false]:[false]).every(past=>{
      const occupants=kinds[item.kind].pushable?this.players.filter(v=>v.room===p.room&&v.past===past):[]
      return canPlace(this.world,room,this.objects({room:p.room,past}),item,point,occupants)
    })
  }

  push(p,item,now) {
    const dx=Math.sin(p.yaw),dz=-Math.cos(p.yaw)
    const range=distance(item,p)
    requireRule(range<=kinds[item.kind].radius+1.1&&
      ((item.x-p.x)*dx+(item.z-p.z)*dz)>.65*range,'가구 앞에 서세요.')
    const elapsed=Math.max(0,Math.min(250,now-(p.lastPush??now-150)))
    const step=.00042*elapsed
    const next={x:item.x+dx*step,z:item.z+dz*step}
    if(!step||!this.placeable(p,item,next)) return
    p.lastPush=now
    this.change(p,item,next,now,'push')
    this.sound(p,'push',item,now)
  }

  visibleRoom(p) {
    const room=this.world.rooms[p.room]
    const doors=room.doors.flatMap(d=>{
      const gate=this.closedGate(p,g=>g.door===d.id)
      if(!gate) return [d]
      return gate.hidden?[]:[{...d,locked:true}]
    })
    return {...room,goal:this.atGoal(p),doors}
  }

  spray(p,{room,wall,points,id},now) {
    requireRule(p.held?.kind==='spray'&&room===p.room,'스프레이를 들고 있어야 합니다.')
    const can=p.held
    requireRule(!id||id===can.id,'들고 있는 스프레이를 확인하세요.')
    if(can.remaining===0) return
    requireRule(Array.isArray(points)&&points.length>0&&points.length<=32,'잘못된 선입니다.')
    const visible=this.visibleRoom(p)
    const origin={x:p.x,y:1.59,z:p.z}
    const objects=this.objects(p)
    let previous
    for(const pair of points) {
      requireRule(Array.isArray(pair)&&pair.length===2,'잘못된 좌표입니다.')
      const point=paintPoint(visible,wall,pair[0],pair[1])
      requireRule(point&&sprayReach(origin,point,objects),'칠할 곳에 가까이 다가가세요.')
      const direction={x:point.x-origin.x,y:point.y-origin.y,z:point.z-origin.z}
      requireRule(paintHit(visible,origin,direction)?.wall===wall,'가려진 곳입니다.')
      if(previous) requireRule(Math.hypot(point.x-previous.x,point.y-previous.y,point.z-previous.z)<=.25,'선이 끊겼습니다.')
      previous=point
    }
    const metered=meterPaint(visible,wall,points,can.remaining)
    points=metered.points
    const used=can.remaining-metered.remaining
    can.remaining=metered.remaining
    if(p.past) {
      const future=this.layers[0].find(o=>o.id===can.id)
      if(future) future.remaining=Math.max(0,future.remaining-used)
    }
    for(const index of p.past?[1,0]:[0]) {
      const layer=this.paint[index]
      const mural=layer.get(room)??{strokes:[],size:0}
      mural.strokes.push({wall,points})
      mural.size+=points.length
      while(mural.size>1536) mural.size-=mural.strokes.shift().points.length
      mural.version=++this.serial
      layer.set(room,mural)
    }
    if(can.remaining===0) {
      for(const listener of this.players) {
        if(listener.room===p.room&&(p.past||!listener.past)) this.sound(listener,'empty',{...p,kind:'spray'},now)
      }
    } else if(!p.lastSpray || now-p.lastSpray>=120) {
      p.lastSpray=now
      for(const other of this.players) {
        if(other!==p&&other.room===p.room&&(p.past||!other.past)) this.sound(other,'spray',p,now)
      }
    }
  }

  view(id,now) {
    this.check(now)
    const me=this.players.find(p=>p.id===id)
    const mural=this.paint[+me.past].get(me.room)
    const room=this.visibleRoom(me)
    const pixel=this.pixel || this.ops.pixelRooms?.has(me.room)===true
    const ringing=room.goal&&this.ringing()
    me.chat=me.chat.filter(m=>m.until>now)
    me.events=me.events.filter(m=>m.until>now)
    return {
      tutorial:this.tutorial,coins:this.coins,started:this.started,deadline:this.deadline,result:this.result,ended:this.ended,
      reached:this.players.filter(p=>this.atGoal(p)).length,sharing:this.sharing.view(id),
      room:{...room,pixel,propSet:+me.past,alarms:this.alarms(me,room),paint:mural?.strokes??[],paintVersion:mural?.version??0},me:{...visiblePose(me),bag:me.bag,jumps:me.jumps},
      players:this.players.filter(p=>p!==me&&me.room===p.room&&me.past===p.past)
        .map(p=>({id:p.id,name:p.name,...visiblePose(p)})),
      objects:this.objects(me).map(o=>displayObject(o,this.layers[+me.past],ringing)),chat:me.chat,events:me.events
    }
  }
}
