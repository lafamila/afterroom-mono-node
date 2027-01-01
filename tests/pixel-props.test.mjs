import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { inflateSync } from 'node:zlib'
import { kinds, smallItems } from '../public/rules.mjs'
import { drawProp, propBounds } from '../public/pixel/props.mjs'

const png = readFileSync(new URL('../public/pixel/props.png', import.meta.url))
const width = png.readUInt32BE(16), height = png.readUInt32BE(20)
const chunks = {}
for (let i = 8; i < png.length; i += png.readUInt32BE(i) + 12) {
  chunks[png.toString('ascii', i + 4, i + 8)] = png.subarray(i + 8, i + 8 + png.readUInt32BE(i))
}
const pixels = inflateSync(chunks.IDAT)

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
    const [[x,y,sw,sh,dx,dy,dw,dh]] = draw(item, past, 2)
    assert.deepEqual([sw, sh, dx, dy, dw, dh], [w, h, 80-w, 90-(h-below)*2, w*2, h*2])
    assert.ok(x >= 0 && x+w <= width && y >= 0 && y+h <= height)
    const rows = Array.from({length:h}, (_, i) => {
      const start = (y+i)*(width+1) + x + 1
      return pixels.subarray(start, start+w)
    })
    const sprite = Buffer.concat(rows)
    assert.ok(new Set(sprite).size >= 5 && sprite.includes(0))
    // The crop and the baked mesh must agree, even for the crushed can.
    assert.ok(rows[0].some(Boolean) && rows.at(-2).some(Boolean))
    assert.ok(rows.some(row => row[0]) && rows.some(row => row.at(-1)))
    const key = sprite.toString('base64')
    assert.ok(!seen.has(key), JSON.stringify({past, item}))
    seen.add(key)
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
