export const kinds = {
  chalk: {name:'분필', radius:.18, height:.28, portable:true},
  spray: {name:'스프레이', radius:.12, height:.43, portable:true},
  lamp: {name:'스탠드', radius:.29, height:1.74, switchable:true},
  fridge: {name:'냉장고', radius:.55, height:1.96, switchable:true, pushable:true},
  radio: {name:'라디오', radius:.3, height:.4, switchable:true, portable:true},
  notebook: {name:'수첩', radius:.24, height:.05, writable:true, portable:true},
  board: {name:'칠판', radius:1, height:1.95},
  clock: {name:'자명종', radius:.18, height:.36, portable:true, switchable:true},
  chair: {name:'의자', radius:.39, height:.9, portable:true},
  cabinet: {name:'서랍장', radius:.55, height:1.4, pushable:true},
  mobile: {name:'휴대폰', radius:.12, height:.38, portable:true},
  phone: {name:'전화기', radius:.5, height:1.23}
}
export const smallItems = ['spray','notebook','clock','radio','chalk','mobile']
export const sprayCapacity = 12
export const doorRattleSeconds = .46
export const canRecordBoard = held => held?.kind === 'chalk'
export const distance = (a,b) => Math.hypot(a.x-b.x,a.z-b.z)
export const clamp = (x,min,max) => Math.max(min,Math.min(max,x))
export const speed = run => run ? 5.4 : 2.85
export const sprintMs = 5000
export const windedMs = 3000
export const windedSpeed = speed(false) * .6

// A step may cross either end of the recovery window. The client subtracts
// movement that hasn't reached the server snapshot yet.
export function travelDistance(ms, run, sprint, now, pendingMs = 0) {
  const ready = sprint?.windedUntil ? clamp(now-sprint.windedUntil,0,ms) : ms
  if (!run) return (ready*speed(false) + (ms-ready)*windedSpeed) / 1000
  const remaining = sprint?.windedUntil ? sprintMs : sprint?.remaining ?? sprintMs
  const fast = clamp(remaining-pendingMs,0,ready)
  return (fast * speed(true) + (ms-fast) * windedSpeed) / 1000
}

export function fits(room, objects, point, radius=.25) {
  for (const dx of [-radius,radius]) for (const dz of [-radius,radius]) {
    if (!room.rects.some(r=>Math.abs(point.x+dx-r.x)<=r.w/2 && Math.abs(point.z+dz-r.z)<=r.d/2)) return false
  }
  return objects.every(o=>distance(point,o)>=radius+kinds[o.kind].radius)
}

export function walk(room, objects, p, dx, dz) {
  // A past delivery can materialize inside a present-day player.
  const clear = point => fits(room,[],point) && objects.every(o=>
    distance(point,o)>=Math.min(.25+kinds[o.kind].radius,distance(p,o)))
  const steps = Math.ceil(Math.hypot(dx,dz)/.15)
  for (let i=0;i<steps;i++) {
    if (clear({x:p.x+dx/steps,z:p.z})) p.x+=dx/steps
    if (clear({x:p.x,z:p.z+dz/steps})) p.z+=dz/steps
  }
}

// Interaction and server range check share the same wall sampling.
export function reachable(room,p,target) {
  const range = target.kind ? 1.7+kinds[target.kind].radius : 1.65
  if (distance(p,target)>range) return false
  for (let i=1;i<10;i++) {
    if (!fits(room,[],{x:p.x+(target.x-p.x)*i/10,z:p.z+(target.z-p.z)*i/10},0)) return false
  }
  return true
}

// Test the segment from the player's eye to the wall against the same
// furniture footprint used by walking, taking the height of each item into account.
export function sprayReach(origin,point,objects) {
  const dx=point.x-origin.x, dy=point.y-origin.y, dz=point.z-origin.z
  // A nearby wall stays drawable across the field of view, including oblique strokes.
  if(Math.hypot(dx,dy,dz)>5.25) return false
  const length2=dx*dx+dz*dz
  return !objects.some(o=>{
    const t=length2>0?clamp(((o.x-origin.x)*dx+(o.z-origin.z)*dz)/length2,0,1):1
    const kind=kinds[o.kind]
    return origin.y+dy*t<kind.height && Math.hypot(o.x-origin.x-t*dx,o.z-origin.z-t*dz)<kind.radius
  })
}
