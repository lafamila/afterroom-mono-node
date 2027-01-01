// node modeling/pixel_props.mjs
// Pack the two original 4×4 illustrations without stretching any axis.
import { readPng, writePng } from './sprite-png.mjs'
import { propAtlas } from '../public/pixel/props.mjs'

const { width, bankHeight, frames } = propAtlas
const atlas = new Uint8Array(width * bankHeight * 2)
const palette = [
  0, 0x241923, 0x351d2a, 0x52242b, 0x74322c, 0x924128, 0xb75830, 0xd87438, 0xeb9851,
  0x743c24, 0x9b5626, 0xc27a2d, 0xe9a03e, 0xffc752, 0xffe583, 0xfff2ac,
  0x5d3430, 0x845542, 0xaf7852, 0xd19464, 0xe9b079, 0xffd193, 0xffe4ac, 0xffefc9, 0xfffae0,
  0x60152b, 0x8a1429, 0xb51d28, 0xd6282c, 0xf34437, 0xff7151, 0xffa370,
  0x2c2b37, 0x413740, 0x594849, 0x72585a, 0x956e62, 0xbfa18a, 0xe2c6aa, 0xffdfc8,
  0x162933, 0x193c3e, 0x205851, 0x246d62, 0x2b8776, 0x45a990, 0x75cda2, 0xb2efb8,
  0x30302a, 0x45452d, 0x60613b, 0x7d8048, 0x989f60, 0xbabd80, 0xd8da9f, 0xf5edbe,
  0x28303a, 0x41404a, 0x5c575e, 0x767071, 0x9a9486, 0xc7c0a5, 0xeee7c9, 0xeefff0,
]

function nearest(r, g, b) {
  let best = 1, error = Infinity
  for (let i = 1; i < palette.length; i++) {
    const rgb = palette[i]
    const d = 2 * (r - (rgb >> 16)) ** 2 + 3 * (g - (rgb >> 8 & 255)) ** 2 + (b - (rgb & 255)) ** 2
    if (d < error) { best = i; error = d }
  }
  return best
}

// Boundaries in the authored sheets. Leave the curling telephone cords inside
// the rightmost cell instead of clipping them on the nominal grid line.
const cuts = [0, 314, 627, 934, 1254]
const rows = [0, 317, 628, 941, 1254]

function isolate(sheet, i) {
  const col = i % 4, row = Math.floor(i / 4)
  const { width, data } = sheet
  let left = width, top = sheet.height, right = 0, bottom = 0
  for (let y = rows[row]; y < rows[row + 1]; y++) {
    for (let x = cuts[col]; x < cuts[col + 1]; x++) {
      const k = (y * width + x) * 4
      const r = data[k], g = data[k+1], b = data[k+2]
      if (r > 80 && b > 86 && b >= .6*r && g < .68*b) {
        data[k+3] = 0
        continue
      }
      left = Math.min(left, x)
      right = Math.max(right, x)
      top = Math.min(top, y)
      bottom = Math.max(bottom, y)
    }
  }
  return { left, top, width:right-left+1, height:bottom-top+1 }
}

function shrink(sheet, source, frame, maxHeight) {
  const { width:w, height:h } = frame
  const step = Math.max(source.width / w, source.height / maxHeight)
  const x0 = source.left - (w * step - source.width) / 2
  const y0 = source.top - (h * step - source.height)
  const out = new Uint8Array(w*h)
  const votes = new Uint8Array(palette.length)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    // Vote on coverage separately from colour so magenta and translucent
    // fringes cannot contaminate the colours of small details.
    votes.fill(0)
    let count = 0, best = 0
    for (let j = 0; j < 8; j++) for (let i = 0; i < 8; i++) {
      const sx = Math.floor(x0 + (x + (i + .5) / 8) * step)
      const sy = Math.floor(y0 + (y + (j + .5) / 8) * step)
      if (sx < source.left || sx >= source.left + source.width ||
          sy < source.top || sy >= source.top + source.height) continue
      const k = (sy * sheet.width + sx) * 4
      if (!sheet.data[k+3]) continue
      const color = nearest(sheet.data[k], sheet.data[k+1], sheet.data[k+2])
      votes[color] += (i >= 2 && i < 6 ? 2 : 1) * (j >= 2 && j < 6 ? 2 : 1)
      if (votes[color] > votes[best]) best = color
      count++
    }
    if (count >= 24) out[y*w+x] = best
  }
  const inked = out.slice()
  for (let i = 0; i < out.length; i++) {
    if (!out[i]) continue
    if (i % w === 0 || i % w === w-1 || !out[i-1] || !out[i+1] || !out[i-w] || !out[i+w]) {
      inked[i] = 1
    } else {
      // Suppress solitary speckles surrounded by one large colour cluster.
      votes.fill(0)
      let common = 0
      for (const d of [-w-1,-w,-w+1,-1,1,w-1,w,w+1])
        if (++votes[out[i+d]] >= 6) common = out[i+d]
      if (common && !votes[out[i]]) inked[i] = common
    }
  }
  return inked
}

// Deliberate 1× accents where the source details are finer than a game pixel.
// A space leaves the illustration intact, a dot cuts through to the background.
const inks = {
  '.':0, '#':1, v:2, b:4, h:10, y:12, g:13, l:14, w:24, c:23, k:21, f:18,
  r:27, R:29, a:31, s:57, m:60, M:62, t:40, e:42, T:44, J:46, F:47,
}
function detail(sprites, name, x, y, ...rows) {
  const { width:w, height:h } = frames[name]
  rows.forEach((row, j) => {
    if (x + row.length > w || y + j >= h) throw new RangeError('Detail outside ' + name)
    for (let i = 0; i < row.length; i++) {
      const key = row[i]
      if (key === ' ') continue
      if (inks[key] === undefined) throw new Error('Unknown ink ' + key)
      sprites[name][(y+j)*w+x+i] = inks[key]
    }
  })
}

function finish(sprites, past) {
  const paint = (name, x, y, ...rows) => detail(sprites, name, x, y, ...rows)
  paint('clock', 4, past ? 10 : 9,
    '    kkkk    ', '  kwwwwcck  ', ' kwwwwwwcck ', ' cwwwwwwc#c ',
    'kw##wwww#ccc', 'kww##ww##ccc', 'kwww###ccccc', ' cwwwvccccc ',
    ' ccccccccck ', '  kcccccck  ', '    kkkk    ')
  if (past) {
    paint('clock', 6, 2, '  wgyh', ' wggyhh', 'ggyyyhhb')
    paint('mobile', 1, 1, 'g#', 'g#', 'y#', 'h#')
    paint('mobile', 3, 8, 'gJJJJJJh', 'gFwFFJJh', 'gFFFFJJh', 'hJJJJJJh', 'hJJJJJJh', 'bhhhhhhb')
    paint('radio', 3, 15, 'kttkttktt', ...Array(7).fill('cTtcTtcTt'), 'kttkttktt')
    paint('radio', 13, 15, 'hhhhhhhhhhh', 'tJJJJrJJJJt', 'tTTTTRTTTTt', 'teeeereeeet', 'hhhhhhhhhhh',
      'ckkkkkkkkkc', 'cJTeccJTeck', 'cTetccTetck', 'kethkkethkk')
    paint('radio', 18, 1, '  w', '  l', ' g', ' g', ' g', 'y', 'y', 'h')
    paint('notebook', 7, 4, '   g', '  glg', 'ggggggg', ' ygggy', '  ygy', ' g   g')
    paint('spray', 3, 12, ' kkkkk', 'kkckck', 'kkRkRkr', 'kRkRkrk', 'RkRkrkk', ' kkkkk')
    paint('spray', 2, 21, 'eggggyyyh', 'eTeeeeett')
    paint('fridge', 7, 50, 'm'.repeat(24), 's'+'#'.repeat(22)+'s', 's'+'m'.repeat(22)+'s',
      's'+'#'.repeat(22)+'s', 's'.repeat(24))
    for (const x of [8,12,15]) paint('chair', x, 7, 'b', 'f', 'b', 'b', 'b', 'b', 'v')
    paint('chair', 5, 16, 'FJJJJJ')
    paint('chair', 5, 25, 'bbbbbbbbbb')
  } else {
    paint('mobile', 4, 7, 's####s')
    paint('mobile', 3, 9, '########', 'tFwwJJJt', 'tFFJJJJt', 'tJJJJJJt', 'teeeeett')
    paint('radio', 3, 15, '  kkkkkk', ' k######k', 'k########k', 'kbbbbbbbbk',
      'k########k', 'kbbbbbbbbk', 'k########k', 'kbbbbbbbbk', ' k######k', '  kkkkkk')
    paint('radio', 14, 15, '##########', 'wcccrcccck', 'hhhhhRhhhh', 'ckkkRkkkkk', '##########',
      'bbbbbbbbbb', 'vglyvvglyv', 'vyyhvvyyhv', 'vhbhvvhbhv', ' vvv  vvv')
    paint('radio', 15, 1, '      w', '     M', '     M', '    m', '    m', '   M', '  M', '  M', ' M', 'm')
    paint('chalk', 4, 4, '      #wc#', '   #wc#wk#', '   #wk#wk#wc#', '#wc#wk#wk#wk#',
      '#wk#wk#wc#wk#', '#wk#wk#wk#wk#', '#wk#wk#wk#wf#', '  kkkf#wf# f ')
    paint('spray', 1, 5, ' mMwwMMmms ', 'mMMmmmmmsss', 'ssvvvvvvvvs', 'rRarrrrrrrv', 'rRwrrrrrrrv')
    paint('spray', 3, 10, 'w', 'a', 'a')
    paint('spray', 3, 17, 'a', 'a', 'a', 'a')
    paint('notebook', 8, 3, 'hkkkkkkkkh', 'kccwwwwwkh', 'kccccccckh', 'kkkkkkkkkh', 'hhhhhhhhh')
    for (const x of [7,19]) paint('chair', x, 3, 'c', 'v', ' ', 'c', 'v')
    paint('chair', 6, 8, 'b'.repeat(14))
    paint('fridge', 22, 32, 'fffff', '    ', 'fff')
  }
  for (let y = 15; y <= 21; y += 3)
    paint('mobile', 3, y, 'cc#cc#cc', 'kk#kk#kk', 'ssssssss')

  // Same dial, body and feet when ringing. The receiver alone lifts off.
  for (const name of ['phone','phoneRing']) {
    const dial = sprites[name]
    const cy = past ? 19 : 21
    for (let y = -6; y <= 6; y++) for (let x = -6; x <= 6; x++) {
      const d = x*x + y*y
      if (d > 42) continue
      const rim = past ? inks.h : inks.v
      const center = past ? inks.g : inks.w
      dial[(cy+y)*frames.phone.width + 18+x] = d > 32 ? rim : d < 4 ? center : d <= 6 ? inks.f : inks.c
    }
    for (const [x,y] of [[0,-4],[3,-3],[4,0],[3,3],[0,4],[-3,3],[-4,0],[-3,-3]])
      dial[(cy+y)*frames.phone.width + 18+x] = inks['#']
  }
  paint('phoneRing', 0, 0, '...gg....', '...gl....', '....g....', '.gg... ', '..lg..')
  paint('phoneRing', 26, 0, '....gg..', '....lg..', '...g....', ' ... .gg', '   ..gl.')
}

function journal(frame, count, stride) {
  // Deliberately anonymous lines and tally marks. Never use a player's map.
  const line = (x, y, w, h) => {
    for (let j = y; j < y+h; j++) for (let i = x; i < x+w; i++) frame[j*stride+i] = 62
  }
  function box(x,y,w,h) {
    line(x,y,w,1)
    line(x,y+h-1,w,1)
    line(x,y,1,h)
    line(x+w-1,y,1,h)
  }
  box(12,12,10,7)
  line(21,15,6,1)
  line(26,15,1,10)
  line(26,24,5,1)
  box(30,21,7,7)
  line(16,19,1,6)
  box(12,24,9,5)
  box(41,12,10,8)
  line(43,14,5,1)
  line(43,16,3,1)
  for (let i = 0; i < count; i++) {
    line(41+i*2,24,1,3)
    line(40+i*2,27,1,2)
  }
}

const subjects = [
  'chalk', 'spray', 'lamp', 'fridge', 'radio', 'notebook', 'board', 'clock',
  'chair', 'cabinet', 'mobile', 'phone', 'cabinetOpen', 'sprayEmpty', 'lampOn', 'phoneRing',
]

for (const era of ['present','past']) {
  const sheet = readPng(new URL('pixel-props-' + era + '.png', import.meta.url))
  if (sheet.width !== cuts.at(-1) || sheet.height !== rows.at(-1))
    throw new Error('Review crop boundaries for ' + era)
  const sprites = {}
  for (const [i, name] of subjects.entries()) {
    const frame = frames[name], source = isolate(sheet, i)
    sprites[name] = shrink(sheet, source, frame, name === 'cabinetOpen' ? frames.cabinet.height : frame.height)
  }
  // Anchor both state illustrations to the same base. Only the lit shade
  // and lifted handset should move when the player changes the state.
  for (const [base, state, row] of [['phone', 'phoneRing', 19], ['lamp', 'lampOn', 20]]) {
    const start = row * frames[base].width
    sprites[state].set(sprites[base].subarray(start), start)
  }
  finish(sprites, era === 'past')
  for (const [name, x, y] of [['fridge', 25, 13], ['radio', 16, 16], ['clock', 7, era === 'past' ? 7 : 6]]) {
    sprites[name+'On'] = sprites[name].slice()
    detail(sprites, name+'On', x, y, 'tttttt', 'tJwwJt', 'tJJJJt', 'teeeet')
  }
  for (let i = 1; i <= 6; i++) {
    const page = sprites.board.slice()
    journal(page, i, frames.board.width)
    sprites['board'+i] = page
  }
  for (const [name, frame] of Object.entries(frames)) {
    const offset = frame.x + (frame.y + (era === 'past' ? bankHeight : 0)) * width
    for (let y = 0; y < frame.height; y++)
      atlas.set(sprites[name].subarray(y * frame.width, (y+1) * frame.width), offset + y*width)
  }
}

writePng(new URL('../public/pixel/props.png', import.meta.url), width, bankHeight * 2, atlas, palette)
