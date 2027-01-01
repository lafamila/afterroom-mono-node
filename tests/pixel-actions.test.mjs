import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createTalk } from '../public/pixel/talk.mjs'

function inspect(item, actions, { held=false, initial='KeyE', current=item } = {}) {
  const selected = []
  const game = {
    me:{ x:0,z:0,held:held ? current : null },
    objects:held || !current ? [] : [current], players:[],
    room:{rects:[{x:0,z:0,w:10,d:10}],doors:[]},
  }
  const talk = createTalk({
    $:() => new EventTarget(),
    choices:() => actions,
    open:() => assert.fail('a direct interaction should not create a dialogue'),
    close:() => {},
    select:(key, target) => selected.push([key,target]),
  })
  talk.show(game,item,held,initial)
  return selected
}

test('one available action works in one press and pickup uses its own action code', () => {
  for (const [kind,key] of [['lamp','E'],['phone','E'],['chalk','F'],['spray','F'],['chair','F'],['board','E']]) {
    const item = {kind,id:kind,x:.5,z:0}
    assert.deepEqual(inspect(item,[[key,'동작']]),[['Key'+key,item]])
  }
})

test('power and pickup are separate shortcuts; using a held device never drops it', () => {
  for (const kind of ['radio','clock']) {
    const item = {kind,id:kind,x:-1,z:0}
    const choices = [['E','전원'],['F','들기']]
    assert.deepEqual(inspect(item,choices),[['KeyE',item]])
    assert.deepEqual(inspect(item,choices,{initial:'KeyF'}),[['KeyF',item]])
    assert.deepEqual(inspect(item,[['R','전원']],{initial:'KeyR',held:true}),[['KeyR',item]])
  }
})

test('a delayed inspection only acts on the matching reachable item in the latest snapshot', () => {
  const item = {kind:'lamp',id:'0-lamp',x:1,z:0,on:false}
  const actions = [['E','전원']]
  const updated = {...item,on:true}
  assert.deepEqual(inspect(item,actions,{current:updated}),[['KeyE',updated]])
  for (const current of [null,{...item,x:5},{...item,id:'other'}])
    assert.deepEqual(inspect(item,actions,{current}),[])
  assert.deepEqual(inspect(item,[['R','전원']],{held:true,initial:'KeyR',current:null}),[])
})
