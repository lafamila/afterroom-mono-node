import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { inflateSync } from 'node:zlib'
import { kinds, smallItems } from '../public/rules.mjs'
import { drawProp, drawPropPortrait, propBounds } from '../public/pixel/props.mjs'

const png = readFileSync(new URL('../public/pixel/props.png', import.meta.url))
const width = png.readUInt32BE(16), height = png.readUInt32BE(20)
const chunks = {}
for (let i = 8; i < png.length; i += png.readUInt32BE(i) + 12) {
  chunks[png.toString('ascii', i + 4, i + 8)] = png.subarray(i + 8, i + 8 + png.readUInt32BE(i))
}
const pixels = inflateSync(chunks.IDAT)

function crop([x,y,w,h]) {
  return Array.from({length:h}, (_, row) => {
    const start = (y+row)*(width+1) + x + 1
    return pixels.subarray(start, start+w)
  })
}

function bounds(rows) {
  const ink = rows.filter(row => row.some(Boolean))
  const left = Math.min(...ink.map(row => row.findIndex(Boolean)))
  const right = Math.max(...ink.map(row => row.findLastIndex(Boolean)))
  return { width:right-left+1, height:ink.length }
}

function draw(item, past, scale = 1) {
  const calls = []
  const ctx = { imageSmoothingEnabled:true, drawImage(image, ...args) {
    assert.equal(image, png)
    assert.equal(this.imageSmoothingEnabled, false)
    assert.ok(args.every(Number.isInteger))
    calls.push(args)
  } }
  drawProp(ctx, png, item, past, 80, 90, scale)
  assert.equal(ctx.imageSmoothingEnabled, true)
  return calls
}

test('props use a shared indexed palette with binary transparency', () => {
  assert.equal(png[24], 8)
  assert.equal(png[25], 3)
  assert.deepEqual([...chunks.tRNS], [0])
  assert.ok(chunks.PLTE.length <= 64 * 3)
  for (let i=3; i<chunks.PLTE.length; i+=3) {
    const [r,g,b] = chunks.PLTE.subarray(i, i+3)
    assert.ok(r < 175 || b < 145 || g > 95, 'magenta key leaked into the palette')
  }
  assert.equal(pixels.length, height * (width + 1))
  for (let y = 0; y < height; y++) assert.equal(pixels[y * (width + 1)], 0)
})

test('every period and interactive state has distinct pixels within its floor-anchored bounds', () => {
  const items = Object.keys(kinds).map(kind => ({ kind }))
  for (const [kind, data] of Object.entries(kinds)) if (data.switchable) items.push({kind, on:true})
  items.push({kind:'cabinet', open:true}, {kind:'spray', remaining:0}, {kind:'phone', ringing:true})
  for (let entries = 1; entries <= 6; entries++) items.push({kind:'board', entries})
  const seen = new Set()
  for (const past of [false, true]) for (const item of items) {
    const { width:w, height:h, below } = propBounds(item)
    const [call] = draw(item, past, 2)
    const [x,y,sw,sh,dx,dy,dw,dh] = call
    assert.deepEqual([sw, sh, dx, dy, dw, dh], [w, h, 80-w, 90-(h-below)*2, w*2, h*2])
    assert.ok(x >= 0 && x+w <= width && y >= 0 && y+h <= height)
    const rows = crop(call)
    const sprite = Buffer.concat(rows)
    assert.ok(new Set(sprite).size >= 5 && sprite.includes(0))
    // Each pair shares a floor anchor, but different shapes leave different
    // amounts of transparent space without squashing the original art.
    const silhouette = bounds(rows)
    assert.ok(rows.at(-1).some(Boolean))
    assert.ok(silhouette.width >= .72*w && silhouette.height >= .78*h)
    const key = sprite.toString('base64')
    assert.ok(!seen.has(key), JSON.stringify({past, item}))
    seen.add(key)
  }
})

test('original artwork keeps its aspect and small objects stay readable next to the explorer', () => {
  // Width / height of each source cutout. Allow one pixel of rounding per edge.
  const aspects = {
    chalk:[1,.87], spray:[.5,.47], lamp:[.6,.68], fridge:[.65,.72],
    radio:[.96,.96], notebook:[.98,.95], board:[1.2,1.19], clock:[.83,.74],
    chair:[.74,.69], cabinet:[.68,.86], mobile:[.47,.54], phone:[1.27,1.19],
  }
  for (const past of [false,true]) for (const kind of Object.keys(kinds)) {
    const {width:sw,height:sh} = bounds(crop(draw({kind}, past)[0]))
    assert.ok(Math.abs(sw - aspects[kind][+past]*sh) < 1.6, kind + ' proportions')
    if (smallItems.includes(kind)) assert.ok(sh >= 17 && sh <= 28, kind)
    if (kind === 'fridge' || kind === 'lamp') assert.ok(sh >= 45 && sh <= 64, kind)
  }
})

test('lit lamps and ringing phones keep their bases in place', () => {
  for (const past of [false,true]) for (const active of [{kind:'lamp',on:true}, {kind:'phone',ringing:true}]) {
    const [rest] = draw({kind:active.kind}, past)
    const [changed] = draw(active, past)
    assert.deepEqual(changed.slice(4), rest.slice(4))
    assert.deepEqual(crop(changed).slice(-14), crop(rest).slice(-14))
    assert.notDeepEqual(crop(changed).slice(0,14), crop(rest).slice(0,14))
  }
})

test('item portraits keep their aspect ratio and clear the frame in all four UI sizes', () => {
  for (const [width,height] of [[80,64],[54,52],[36,36],[34,34]]) {
    for (const kind of Object.keys(kinds)) {
      const config = {canvas:{width,height}, imageSmoothingEnabled:false, drawImage(_,sx,sy,w,h,x,y,dw,dh) {
        assert.ok(x >= 2 && y >= 2 && x+dw <= width-2 && y+dh <= height-2,kind)
        assert.ok(Math.abs(dw*h-dh*w) <= Math.max(w,h))
        assert.ok(Math.max(dw,dh) >= Math.min(width,height)*.6,kind)
      }}
      drawPropPortrait(config,png,{kind},false)
    }
  }
})

test('only open drawers display their actual contents in the matching era', () => {
  for (const past of [false,true]) for (const kind of smallItems) {
    const content = {kind, on:true, remaining:0}
    const cabinet = {kind:'cabinet', content}
    assert.equal(draw(cabinet, past).length, 1)
    const [drawer, object, lip] = draw({...cabinet, open:true}, past)
    assert.deepEqual(object.slice(0,4), draw(content, past)[0].slice(0,4))
    assert.ok(object[4] > drawer[4] && object[4]+object[6] < drawer[4]+drawer[6])
    assert.ok(object[5] >= drawer[5])
    assert.ok(object[5]+object[7] > lip[5])
  }
})

test('only an exhausted can, a ringing phone or recorded journals replace their base sprites', () => {
  for (const past of [false, true]) {
    assert.deepEqual(draw({kind:'spray', remaining:1}, past), draw({kind:'spray'}, past))
    assert.deepEqual(draw({kind:'phone', ringing:false}, past), draw({kind:'phone'}, past))
    for (const entries of [0, -1, 7, '1']) {
      assert.deepEqual(draw({kind:'board', entries}, past), draw({kind:'board'}, past))
    }
  }
})
