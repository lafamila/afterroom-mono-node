// Repack the painted costume and equipment into registered animation cels.
import { drawExplorer, explorerAtlas, explorerPose } from '../public/pixel/explorer.mjs'
import * as art from './pixel-explorer/parts.mjs'
import { writePng } from './sprite-png.mjs'

const { width:w, height:h, columns, upper, poses, stride } = explorerAtlas
const width = columns*w, height = Math.ceil((upper+poses*16)/columns)*h
const atlas = new Uint32Array(width*height)
const proof = process.argv.indexOf('--proof')
const output = process.argv.indexOf('--output')
const { round, abs, sin, cos, atan2, hypot, PI } = Math
const mix = (a,b,t) => a + (b-a)*t
const dark = new Map([
  [0xffb91b,0xf18a1d], [0xc34f18,0x9e3619], [0xffdf44,0xffb91b],
  [0x4d4286,0x322653], [0x9185ce,0x675791], [0xffefd0,0xd7af87],
])

function cel(index, baseline) {
  const pixels = new Uint32Array(w*h)
  const origin = w/2 + baseline*w
  // Rigid pieces rotate about their joints. No perspective or axis scaling.
  function stamp(piece, x, y, flip = false, angle = 0, shadow = false) {
    const { width, height, data } = piece
    const c = cos(angle), s = sin(angle)
    const reach = Math.ceil(hypot(width,height)/2)
    const mx = round(x-width/2)+width/2, my = round(y-height/2)+height/2
    for (let j = Math.floor(my-reach); j <= my+reach; j++) for (let i = Math.floor(mx-reach); i <= mx+reach; i++) {
      const dx = i+.5-mx, dy = j+.5-my
      const u = Math.floor(width/2 + (flip ? -1 : 1)*(dx*c+dy*s))
      const v = Math.floor(height/2 + dy*c-dx*s)
      if (u < 0 || v < 0 || u >= width || v >= height) continue
      const color = data[v*width+u]
      if (color) pixels[origin+i+j*w] = shadow ? dark.get(color) ?? color : color
    }
  }
  function print() {
    const x0 = index%columns*w, y0 = Math.floor(index/columns)*h
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
      const k = j*w+i
      let c = pixels[k]
      if (!c && [k-1,k+1,k-w,k+w].some(k => pixels[k] && pixels[k] !== art.ink)) c = art.ink
      atlas[(y0+j)*width+x0+i] = c
    }
  }
  return { stamp, print }
}

// Each half-cycle goes from heel contact through weight transfer, toe-off
// and recovery. The opposite foot is six cels ahead. During the run both
// feet clear the ground on cels 4, 5, 10 and 11.
const walk = {
  forward:[11,9,5,0,-5,-9,-11,-10,-7,-1,6,10],
  rise:   [0,0,0,0,0,0,0,2,4,4,3,1],
}
const run = {
  forward:[10,5,0,-5,-9,-10,-8,-5,-1,4,8,11],
  rise:   [0,0,0,0,3,5,7,8,7,6,4,3],
}
function boot(view, forward, rise) {
  if (view === 2) return forward > 5 ? art.heel : forward < -4 ? art.push : art.profile
  if (view === 0) return forward >= 6 ? art.tread : art.toe
  if (view === 4) return rise > 1 ? art.sole : art.rear
  return view === 3 && rise > 2 ? art.sole : art.angled
}

function legs(frame, d) {
  const { stamp, print } = cel(frame*8+d,explorerAtlas.hips)
  const a = d*PI/4, s = sin(a), c = cos(a)
  const p = explorerPose(frame <= 2*stride ? frame : 0,d)
  const crouch = Math.max(0,frame-2*stride)
  const gait = p.run ? run : walk
  const feet = [-1,1].map(side => {
    const step = (p.step + (side < 0 ? stride/2 : 0))%stride
    const f = p.walk ? gait.forward[step] : side*2*abs(s)
    const rise = p.walk ? gait.rise[step] : 0
    const depth = s*side*4-c*f
    const x = round(side*c*4.5 + f*s)
    const floor = 1 + round((s*side*1.7 - c*f)*.23) - rise
    return { side, f, rise, depth, x, floor }
  }).sort((a,b) => a.depth-b.depth)
  for (const {side,f,rise,x,floor} of feet) {
    const far = side === feet[0].side
    const hipX = side*c*3.5+p.sway
    const hipY = -12-p.lift+crouch
    const dx = x-hipX, dy = floor-6-hipY
    const flex = rise > 2 || crouch > 0
    const kneeX = hipX + dx*.5 + s*(flex ? 2 : .5)
    const kneeY = hipY + dy*.5 - (flex ? s*dx*.26 : 0)
    if (hypot(dx,dy) > 9 || flex) {
      stamp(art.leg,hipX+dx*.25,hipY+dy*.25,side<0,atan2(-dx,Math.max(1,dy)),far)
      // The shin joins the boot cuff even as the heel folds towards the pack.
      stamp(art.leg,mix(kneeX,x,.6),mix(kneeY,floor-6,.6),side<0,
        atan2(kneeX-x, floor-6-kneeY),far)
    }
    stamp(flex ? art.knee : art.leg,kneeX,kneeY,s<0,flex ? 0 : atan2(-dx,dy),far)
    const shoe = boot(p.view,f,rise)
    const toeOffset = p.view === 2 ? p.facing : 0
    stamp(shoe,x+toeOffset,floor+1-shoe.height/2,s < -.1 || (abs(s)<.1 && side>0),0,far)
  }
  print()
}

function arm(stamp,p,d,side,held) {
  const a = d*PI/4, s = sin(a), c = cos(a)
  const right = side === 1, grip = right && held
  const far = side*s < -.1
  const shoulderX = p.sway + p.lean/2 + side*c*7
  const shoulderY = -22-p.lift + round(side*s)
  const step = (p.step + (right ? 0 : stride/2))%stride
  const swing = p.walk ? [-7,-6,-4,-1,3,6,7,6,4,1,-3,-6][step] : 0
  const forward = swing*(p.run ? 1.4 : 1.05)
  let x = p.sway + side*c*(11-abs(swing)*.21) + s*forward
  let y = shoulderY + 10 - c*forward*.34 - abs(swing)*(p.run ? .65 : .26)
  let hand = art.mitten, tilt = 0
  const spread = side*(abs(c) < .1 ? -s : Math.sign(c))
  if (grip) {
    x = p.gripX
    y = p.gripY
  } else if (p.kind) {
    const t = p.level / 5
    if (p.kind === 'point' && !right) {
      x = mix(x,s*18+side*c*9+(d===1 ? 10 : 0)-(p.view===4 ? 6 : 0),t)
      y = mix(y,-22-c*8,t)
      if (t > .5) { hand = art.point; tilt = atan2(-c,s) }
    } else if (p.kind === 'despair') {
      x = mix(x, p.hx+spread*9,t)
      y = mix(y, p.hy+13,t)
    } else if (p.kind === 'cheer') {
      x = mix(x,spread*15,t)
      y = mix(y,-40,t)
    } else if (p.kind === 'confused') {
      x = mix(x,spread*18,t)
      y = mix(y,-24,t)
      if (t >= .6) { hand = art.wave; tilt = spread*.95 }
    } else if (p.kind === 'follow' && !right) {
      x = mix(spread*19,spread*12,t)
      y = mix(-19,-33,t)
      hand = art.wave
      tilt = spread*(1.1-t*1.45)
    }
  }
  const dx = x-shoulderX, dy = y-shoulderY
  const angle = atan2(-dx,dy)
  const reach = hypot(dx,dy)
  if (reach > 13) stamp(art.sleeve,shoulderX+dx*.23,shoulderY+dy*.23,false,angle,far)
  if (grip && reach > 13) {
    stamp(art.reach,x-dx*6/reach,y-dy*6/reach,false,atan2(dy,dx),far)
  } else if (grip && abs(dx)>6) {
    stamp(art.bent,shoulderX+dx*.44,shoulderY+dy*.55,dx<0,0,far)
  } else if (p.run && !grip && swing>4 && p.view===2) {
    stamp(art.raised,shoulderX+dx*.5,shoulderY+dy*.5,dx<0,0,far)
  } else {
    const extent = Math.min(7,reach*.5)
    stamp(art.sleeve,x+sin(angle)*extent,y-cos(angle)*extent,side<0,angle,far)
  }
  if (hand === art.mitten) tilt = grip ? Math.sign(dx)*-.72 : angle
  stamp(hand,x,y,hand === art.mitten && !right,tilt,far)
}

function torso(frame, d, held) {
  const p = explorerPose(frame,d)
  const { stamp, print } = cel(upper+frame*16+(held ? 8 : 0)+d,explorerAtlas.top)
  const flip = p.facing < 0, side = p.facing
  const x = p.sway + round(p.lean/2), y = -21-p.lift
  const packShift = p.walk && [3,4,9,10].includes(p.step) ? 1 : 0
  const far = d>0 && d<4 ? -1 : 1
  const upright = p.view === 0 || p.view === 4
  const bowed = p.kind === 'despair'
  if (!upright && !bowed) arm(stamp,p,d,far,held)
  if (p.view <= 2) stamp(p.view ? art.sidePack : art.pack,x-side*7,y-1+packShift,flip)
  const jacket = [art.front,art.threeQuarter,art.side,art.back,art.back][p.view]
  stamp(jacket,x,y,flip)
  if (p.view === 1) stamp(art.pouch,x-side*4,y+5,flip)
  if (p.view >= 3) stamp(art.pack,x-(p.view===3 ? side*4 : 0),y-1+packShift,flip)
  if (!bowed) {
    if (upright) arm(stamp,p,d,far,held)
    arm(stamp,p,d,-far,held)
  }
  stamp(art.hoods[p.view],p.hx,p.hy+12,flip,p.kind === 'confused' ? p.level*.037 : 0)
  if (bowed) {
    arm(stamp,p,d,far,held)
    arm(stamp,p,d,-far,held)
  }
  print()
}

for (let d=0; d<8; d++) {
  for (let i=0; i<upper/8; i++) legs(i,d)
  for (let i=0; i<poses; i++) {
    torso(i,d,false)
    torso(i,d,true)
  }
}
writePng(output < 0 ? 'public/pixel/explorer.png' : process.argv[output+1],width,height,atlas)
// Proofs use the production draw calls, including the returned hand contact.
function sheet(name, rows, cols, display, scale = 4) {
  const widthOut = cols * w * scale, heightOut = rows * 58 * scale
  const image = new Uint32Array(widthOut * heightOut).fill(0xba9c67)
  function put(x, y, color) {
    if (!color) return
    for (let j = 0; j < scale; j++) {
      const start = (y * scale + j) * widthOut + x * scale
      image.fill(color, start, start + scale)
    }
  }
  const ctx = {
    drawImage(image, sx, sy, w, h, x, y) {
      for (let j = 0; j < h; j++) for (let i = 0; i < w; i++)
        put(x+i, y+j, image[(sy+j)*width+sx+i])
    },
    fillRect(x, y, w, h) {
      for (let j = 0; j < h; j++) for (let i = 0; i < w; i++)
        put(x+i, y+j, parseInt(this.fillStyle.slice(1),16))
    },
  }
  for (let row = 0; row < rows; row++) for (let col = 0; col < cols; col++) {
    const pose = display(row, col), x = col*w + w/2, y = 48 + row*58
    const hand = drawExplorer(ctx, atlas, pose, x, y)
    if (pose.held) put(hand.handX, hand.handY, 0xff247d)
  }
  writePng(process.argv[proof+1] + '/' + name + '.png', widthOut, heightOut, image)
}

if (proof >= 0) {
  const directions = (row, i) => ({ yaw: i*Math.PI/4, held: row ? {kind:'radio'} : null, tint: i%6 })
  sheet('headings', 2, 8, directions, 3)
  sheet('native', 2, 8, directions, 1)
  const gestures = ['point','despair','cheer','confused','follow']
  sheet('gestures', 5, 8, (r,i) => ({ yaw: i*Math.PI/4, emote: gestures[r], progress: [.5,.65,.15,.34,.19][r] }), 3)
  sheet('motion', 6, 12, (r,i) => ({ yaw: [Math.PI, Math.PI/2,0][r%3], moving:true, running:r>=3, phase:i*Math.PI/6 }), 2)
  sheet('performance', 5, 12, (r,i) => ({ yaw:Math.PI*.75, emote:gestures[r], progress:(i+.5)/12 }), 2)
}
