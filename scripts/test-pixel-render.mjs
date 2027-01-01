import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { gameServer } from '../server/http.mjs'
import { Game } from '../server/game.mjs'
import { walls } from '../public/walls.mjs'

const { chromium } = await import(process.env.PLAYWRIGHT_CORE_PATH || 'playwright-core')
const server = gameServer({})
const shots = process.env.SHOT_DIR
const browser = await chromium.launch({ args:['--disable-webgl'] })
const roster = [{ id:'a', name:'유진' }, { id:'b', name:'준' }]
const layouts = new Map()
const themes = [0,1,2,3,4]
const game = new Game({ count:30, seed:'pixel-lab', pixel:true }, roster, 1000)
const [actor, peer] = game.players
for (const room of game.world.rooms) {
  if (room.goal || room.id === 0) continue
  const shape = room.rects.length === 1 ? 'box' :
    room.rects[0].d === 5 ? 'cross' : room.rects[0].d === 6 ? 'inset' : 'alcove'
  Object.assign(actor,{ room:room.id, x:0, z:0, yaw:Math.PI })
  Object.assign(peer,{ room:room.id, x:1.4, z:-.6, yaw:-Math.PI/2 })
  const view = game.view(actor.id, 1000)
  if (!layouts.has(shape)) layouts.set(shape,view)
  const label = 'theme-' + room.theme
  if (!layouts.has(label)) layouts.set(label,view)
}
for (const key of ['box','cross','inset','alcove',...themes.map(i=>'theme-'+i)]) assert.ok(layouts.has(key),key)

const tutorial = new Game({ tutorial:true, seed:'pixel-paper', pixel:true }, roster, 1000)
const blank = tutorial.view('a', 1000)
const hidden = tutorial.world.rooms[0].doors.find(d=>d.id==='0-2')
const wall = walls(blank.room).findIndex(edge=>edge.yaw===hidden.yaw)
assert.ok(wall >= 0 && !blank.room.doors.some(d=>d.id===hidden.id))
const old = tutorial.players[0]
Object.assign(old,{ room:2, x:0, z:0, yaw:Math.PI })
const present = tutorial.view('a', 1000)
old.past = true
const past = tutorial.view('a',1000)
const errors = []

try {
  if (shots) await mkdir(shots,{ recursive:true })
  await new Promise((resolve,reject) => server.on('error',reject).listen(0,'127.0.0.1',resolve))
  const page = await browser.newPage({ viewport:{width:1100,height:780} })
  page.on('pageerror', error=>errors.push(error.message))
  await page.goto('http://127.0.0.1:' + server.address().port + '/health')
  await page.evaluate(async roster => {
    const { createPixelScene } = await import('/pixel/scene.mjs')
    const { fieldView, markPosition } = await import('/pixel/field.mjs')
    const canvas = document.createElement('canvas')
    document.body.replaceChildren(canvas)
    document.body.style.cssText='margin:0;background:#111'
    canvas.style.cssText='display:block;width:100vw;height:100dvh;image-rendering:pixelated'
    const ctx = canvas.getContext('2d',{alpha:false})
    const scene = createPixelScene(canvas, error=>{ throw error })
    scene.start()
    window.scene=scene
    window.draw = (g,time=1000,level=0) => {
      const camera = {...g.me, warning:level, roll:0}
      scene.draw(g,camera,roster,'a',null,time,1000,false,true)
      const view = fieldView(g.room,camera,canvas.clientWidth,canvas.clientHeight,false)
      const data = ctx.getImageData(0,0,canvas.width,canvas.height).data
      let red = 0, sum = 0
      for (let i=0;i<data.length;i+=4) {
        red += data[i]
        sum += data[i]+data[i+1]+data[i+2]
      }
      return { view, red, sum }
    }
    window.checkPaint = (g,wall) => {
      const {view} = window.draw(g)
      const p = markPosition(g.room,wall,.5,.44)
      if (!p) return false
      const [r,gc,b] = ctx.getImageData(p.x+view.x, p.y+view.y,1,1).data
      return r > 110 && gc < 70 && b < 70
    }
  },roster)
  await page.waitForFunction(()=>window.scene.ready)
  async function render(view, name) {
    const result = await page.evaluate(g=>window.draw(g),view)
    if (shots) await page.screenshot({path:join(shots,name+'.png')})
    return result
  }
  const tones = new Set()
  for (const [key, view] of layouts) {
    const result=await render(view,key)
    assert.ok(result.sum>1000000)
    if (key.startsWith('theme')) tones.add(result.sum)
  }
  assert.equal(tones.size,5)
  const before = await render(present,'present')
  const after = await render(past,'past')
  assert.notEqual(before.sum,after.sum)
  const warning = await page.evaluate(g=>window.draw(g,2000,1),past)
  assert.ok(warning.red > after.red)
  if (shots) await page.screenshot({ path:join(shots,'deadline.png') })

  // A revealed door masks the old wall drawing. Hiding the door must expose
  // the stroke again, even without another edit to the paint version.
  blank.room.paint=[{wall,points:[[.5,.44]]}]
  blank.room.paintVersion = 1
  const marked = () => page.evaluate(([g,w])=>window.checkPaint(g,w),[blank,wall])
  assert.ok(await marked())
  blank.room.doors.push(hidden)
  blank.room.paint.push({wall,points:[[.8,.55]]})
  blank.room.paintVersion++
  assert.equal(await marked(),false)
  blank.room.doors.pop()
  assert.ok(await marked())
  const picked = await page.evaluate(g=>{
    g.objects = [{ id:'note',kind:'notebook',x:0,z:0 }]
    g.players = [{ id:'b',name:'준',x:0,z:.5,yaw:0 }]
    const {view}=window.draw(g,3000)
    const canvas = document.querySelector('canvas')
    return window.scene.pick(view.x / view.w * canvas.clientWidth,(view.y-2) / view.h * canvas.clientHeight)?.id
  },blank)
  assert.equal(picked,'b')
  await page.evaluate(()=>window.scene.stop())
  assert.deepEqual(errors,[])
  console.log('All five themes, four layouts, both eras, warning light, hidden-door paint and depth picking passed without WebGL.')
} finally {
  await browser.close()
  server.close()
}
