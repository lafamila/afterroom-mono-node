import assert from 'node:assert/strict'
import test from 'node:test'
import { Game } from '../server/game.mjs'
import { speed } from '../public/rules.mjs'

const start = 60000
const normal = { remaining:5000, windedUntil:0 }
const members = [{id:'a',name:'민지'}, {id:'b',name:'은우'}]

function track(pixel = false) {
  const game = new Game({seed:'stride', tutorial:true, pixel, minutes:0}, members, start)
  const [player] = game.players
  let now = start
  function move(ms,run = true,amount = ms*speed(run)/1000) {
    now += ms
    const before = player.z
    game.act('a',{type:'move',dx:0,dz:amount*(before>0?-1:1),yaw:0,run},now)
    return Math.abs(player.z-before)
  }
  const view = (delta=0) => game.view('a',now+delta)
  return {game,player,move,view}
}

for (const pixel of [false,true]) {
  test('five seconds of running force three seconds below walking speed in '+(pixel?'2D':'3D'),()=>{
    const {game,move,view} = track(pixel)
    assert.deepEqual(view().me.sprint,normal)
    for (let i=0;i<50;i++) assert.ok(Math.abs(move(100)-.54)<1e-6)
    assert.deepEqual(view().me.sprint,{remaining:0,windedUntil:start+8000})
    // Neither releasing Shift nor echoing a false run flag restores walk speed.
    for (let i=0;i<29;i++) assert.ok(Math.abs(move(100,i%2===0,2)-.171)<1e-6)
    assert.deepEqual(view(99).me.sprint,{remaining:0,windedUntil:start+8000})
    assert.deepEqual(view(100).me.sprint,normal)
    assert.ok(Math.abs(move(200)-1.08)<1e-6)
    const peer = game.view('b',start+8100)
    assert.deepEqual(peer.me.sprint,normal)
    assert.equal('sprint' in peer.players[0],false)
  })
}

test('part of a packet can be a sprint without banking faster movement for the slowdown',()=>{
  const {move,view} = track()
  for (let i=0;i<62;i++) move(80)
  assert.ok(Math.abs(view().me.sprint.remaining-40)<1e-6)
  assert.ok(move(80,true,2) <= .04*5.4+.04*1.71+1e-6)
  assert.equal(view().me.sprint.remaining,0)
  assert.ok(move(100,false,2)<=.171+1e-6)
  assert.equal(move(0,true,2),0)
})

test('stopping early recovers gradually and turning in place or pushing into a wall costs nothing',()=>{
  const {game,player,move,view} = track()
  for(let i=0;i<20;i++) move(100)
  const before = view().me.sprint.remaining
  assert.ok(Math.abs(before-3000)<1e-6)
  move(80,false,0)
  assert.ok(Math.abs(view().me.sprint.remaining-before)<1e-6)
  assert.ok(view(1000).me.sprint.remaining > before)
  assert.ok(view(1000).me.sprint.remaining < 5000)
  assert.deepEqual(view(3000).me.sprint,normal)
  player.z = -8.75
  for (let i=0;i<60;i++) game.act('a',{type:'move',run:true,dx:0,dz:-.5,yaw:1},start+5000+i*100)
  assert.deepEqual(game.view('a',start+11000).me.sprint,normal)
})

test('an analog run is limited by time, not just distance, and fatigue survives a door',()=>{
  const {game,player,move,view} = track()
  for (let i=0;i<51;i++) move(100,true,.49)
  const before=view().me.sprint
  assert.equal(before.remaining,0)
  Object.assign(player,{x:0,z:-8})
  game.act('a',{type:'door',id:'0-0'},start+5110)
  assert.equal(view(10).room.goal,true)
  assert.deepEqual(view(10).me.sprint,before)
})
