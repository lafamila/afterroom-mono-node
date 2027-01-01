// The three drawings have different native sizes. Keep each cut's aspect
// ratio and let the most frequent material win each screen pixel.
import { readPng } from '../sprite-png.mjs'

const sheets = ['turn', 'suit', 'gear'].map(name => readPng(new URL(name + '.png', import.meta.url)))
export const ink = 0x251427
const colors = [
  ink, 0x8d3518, 0xc34f18, 0xf07c14, 0xffb91b, 0xffdf44, 0xfff79f,
  0x073049, 0x0e596c, 0x178e9b, 0x2ce4db, 0xb1fff4,
  0xffefd0, 0xd7af87, 0x282036, 0x4d3851, 0x766386, 0xd8d6df,
  0x344131, 0x5b713f, 0x92984e, 0x5b2a2c, 0xa94d30, 0xef8852,
  0x322653, 0x4d4286, 0x9185ce,
]
const samples = colors.map(rgb => [rgb >> 16, rgb >> 8 & 255, rgb & 255])

function material(r, g, b) {
  let best = Infinity, index = 0
  for (let i = 0; i < colors.length; i++) {
    const [x, y, z] = samples[i]
    const d = (r-x)**2 + (g-y)**2 + (b-z)**2
    if (d < best) { best = d; index = i }
  }
  return index
}

function cut(sheet, cx, cy, width, height, size) {
  const { width:stride, data } = sheets[sheet]
  const out = new Uint32Array(width * height)
  const votes = new Float32Array(colors.length)
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const left = cx + (x - width/2) * size, top = cy + (y - height/2) * size
    let coverage = 0, total = 0, winner = 0
    votes.fill(0)
    for (let v = Math.floor(top); v < top+size; v++) for (let u = Math.floor(left); u < left+size; u++) {
      const weight = (1 - Math.abs((u+.5-left)/size-.5)) * (1 - Math.abs((v+.5-top)/size-.5))
      total += weight
      const i = (v * stride + u) * 4
      const r = data[i], g = data[i+1], b = data[i+2]
      if (data[i+3] < 128 || (r > 148 && g < 88 && b > 135)) continue
      coverage += weight
      const k = material(r, g, b)
      votes[k] += weight
      if (votes[k] > votes[winner]) winner = k
    }
    if (coverage > total * .5) out[y*width+x] = colors[winner]
  }
  return { width, height, data:out }
}

// Hand registration at the neck keeps the green straps off the separate hood.
export const hoods = [228, 660, 1079.5, 1510, 1941.5].map((cx, i) => {
  const part = cut(0, cx, 183.2, 32, 24, 13.6)
  const last = [22,22,22,21,20][i]
  const left = [10,14,20,21,32][i]
  for (let y = 21; y < 24; y++) for (let x = 0; x < 32; x++) {
    if (y > last || x < left || (!i && x > 21)) part.data[y*32+x] = 0
  }
  return part
})

// Physical parts in the same order as the costume and equipment drawings.
// [source centre x, centre y, logical width, height, source pixels per dot]
export const [front, threeQuarter, side, back, sleeve, bent, reach, raised, knee, leg] = [
  [184,220,18,19,16.5], [548,216,18,19,16.5], [900,216,14,19,16.5], [1266,220,18,19,16.5],
  [179,562,8,12,22], [520,554,11,11,21], [888,559,13,8,22], [1250,550,12,12,22],
  [188,907,10,10,27.5], [530,903,8,11,26.5],
].map(args => cut(1,...args))

export const [toe, angled, profile, rear, heel, push, sole, tread,
  mitten, point, wave, pack, sidePack, pouch] = [
  [156,164,8,9,28], [469,165,9,9,28], [783,164,10,9,26], [1096,164,8,9,28],
  [157,472,10,9,26], [465,472,10,10,26], [783,475,8,10,27], [1096,476,8,10,27],
  [155,779,7,8,31], [780,799,10,7,27.5], [1095,778,9,9,29],
  [156,1093,15,14,18.5], [465,1090,11,12,21.5], [779,1097,6,6,32],
].map(args => cut(2,...args))

// Restore the small shapes that fall between samples at 1×. The filters
// need a single unbroken rim to read against the blue glass.
function detail(part, x, y, rows) {
  const inks = { '#':ink, t:0x24a5aa, l:0x8af8e4, v:0x402f49, m:0x96869a, b:0xffce64 }
  rows.forEach((row,j) => {
    for (let i=0; i<row.length; i++) if (inks[row[i]]) part.data[(y+j)*part.width+x+i] = inks[row[i]]
  })
}
const filter = ['.##.','#tt#','#vv#','.##.']
detail(hoods[0],10,19,filter)
detail(hoods[0],18,19,filter)
detail(hoods[0],14,18,['#mm#','vvvv','v##v','####'])
detail(hoods[1],14,19,filter)
detail(hoods[1],23,19,['.##','#t#','#v#','.##'])
detail(hoods[2],21,19,filter)
for (const [i,x] of [12,16,23].entries()) detail(hoods[i],x,12,['l'])
detail(front,7,12,['mmmm','m##m','mmmm'])
detail(pack,6,5,['mmm','m#m','mmm'])
detail(threeQuarter,10,12,['mmm','m#m','mmm'])
detail(pouch,2,2,['bb'])
