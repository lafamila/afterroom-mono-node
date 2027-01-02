import { clamp } from './rules.mjs'
import { floor, roomShapes } from './room-shapes.mjs'

export const half = 108
const scale = half/5
const inset = 18
const outlines = new Map(roomShapes.map(shape => {
  const boxes = floor(10,10,shape).map(({x,z,w,d}) => ({
    left:Math.round((x-w/2)*scale), right:Math.round((x+w/2)*scale),
    top:Math.round((z-d/2)*scale), bottom:Math.round((z+d/2)*scale),
  }))
  const [across, down = across] = boxes
  const {left,right} = down, {top,bottom} = across
  const points = [
    [left,-half],[right,-half],[right,top],[half,top],[half,bottom],[right,bottom],
    [right,half],[left,half],[left,bottom],[-half,bottom],[-half,top],[left,top],
  ]
  const corners = points.filter(([x,y],i) => !i || x !== points[i-1][0] || y !== points[i-1][1])
  return [shape,{ corners, boxes, left, right }]
}))

export const outline = room => outlines.get(room.shape ?? 'rect')
export const numberTab = room => ({x:outline(room).left+16, y:-half+12})

export function insideRoom(room, x, y, margin = 0) {
  return outline(room).boxes.some(b => x >= b.left+margin && x <= b.right-margin &&
    y >= b.top+margin && y <= b.bottom-margin)
}

export function validObjectPoint(room, x, y) {
  return Number.isInteger(x) && Number.isInteger(y) && insideRoom(room,x,y,inset)
}

export function roomsOverlap(a,b) {
  const dx = b.x-a.x, dy = b.y-a.y
  if (Math.abs(dx)>=half*2 || Math.abs(dy)>=half*2) return false
  return outline(a).boxes.some(p => outline(b).boxes.some(q =>
    p.left < q.right+dx && p.right > q.left+dx && p.top < q.bottom+dy && p.bottom > q.top+dy))
}

// Keep the user's exact drop point whenever possible. If blocked, the nearest
// free point lies on a wall inset or along the edge of a neighbouring icon.
export function objectPoint(room, x, y, pins, movingId = null, spacing = 32) {
  const neighbours = [...pins.values()].filter(p => p.room.id === room.id && p.id !== movingId)
  for (const gap of [spacing, ...[32,24,16].filter(n => n < spacing)]) {
    const point = nearestFree(room, Math.round(x), Math.round(y), neighbours, gap)
    if (point) return point
  }
}

function nearestFree(room, x, y, neighbours, spacing) {
  const {boxes} = outline(room)
  const edge = Math.max(inset,spacing/2+2)
  const obstacles = [
    {...numberTab(room), margin:edge+14},
    {x:half-19, y:-half+10, margin:edge+18},
  ]
  for (const p of neighbours)
    obstacles.push({x:p.x-room.x, y:p.y-room.y, margin:p.kind ? spacing : edge+21})
  let best, cost = Infinity
  const clear = (u,v) => obstacles.every(p => Math.abs(u-p.x)>=p.margin || Math.abs(v-p.y)>=p.margin)
  if (insideRoom(room,x,y,edge) && clear(x,y)) return {x,y}
  for (const box of boxes) {
    const xs = new Set([clamp(x,box.left+edge,box.right-edge),box.left+edge,box.right-edge])
    const ys = new Set([clamp(y,box.top+edge,box.bottom-edge),box.top+edge,box.bottom-edge])
    for (const p of obstacles) {
      xs.add(p.x-p.margin).add(p.x+p.margin)
      ys.add(p.y-p.margin).add(p.y+p.margin)
    }
    for (const u of xs) for (const v of ys) {
      const score = (u-x)**2 + (v-y)**2
      if (score >= cost || !insideRoom(room,u,v,edge)) continue
      if (!clear(u,v)) continue
      best = {x:u,y:v}
      cost = score
    }
  }
  return best
}
