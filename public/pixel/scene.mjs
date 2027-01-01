import { clamp, distance } from '../rules.mjs'
import { emoteDuration, emotes } from '../emotes.mjs'
import { doorShape } from '../walls.mjs'
import { drawExplorer } from './explorer.mjs'
import { drawProp, propBounds } from './props.mjs'
import { px, py, fieldView } from './field.mjs'
import { floorArt, paintArt, doorArt, lightFloor } from './room.mjs'

async function loadImage(name) {
  const image = new Image()
  image.src = '/pixel/' + name + '.png'
  await image.decode()
  return image
}

function shadow(ctx, x, y, w, h) {
  ctx.fillStyle = '#2b160b4a'
  ctx.beginPath()
  ctx.ellipse(x + 2, y + 1, w, h, 0, 0, Math.PI * 2)
  ctx.fill()
}

function tag(ctx, view, text, x, y, color) {
  ctx.font = '11px PixelSmall, monospace'
  const w = Math.min(98, Math.ceil(ctx.measureText(text).width))
  const inset = Math.ceil(w / 2) + 5
  x = clamp(x, inset - view.x, view.w - inset - view.x)
  ctx.fillStyle = '#181711e6'
  ctx.fillRect(x - Math.floor(w / 2) - 4, y - 10, w + 8, 16)
  ctx.fillStyle = color
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText(text, x, y - 2, w)
}

function arrow(ctx, x, y, t) {
  y += Math.round(Math.sin(t * 5) * 1.5)
  ctx.fillStyle = '#231e18'
  for (let i = 0; i < 7; i++) ctx.fillRect(x - 6 + i, y + i, 13 - i * 2, 1)
  ctx.fillStyle = '#ffe186'
  for (let i = 0; i < 4; i++) ctx.fillRect(x - 3 + i, y + 1 + i, 7 - i * 2, 1)
}

function heldProp(ctx, atlas, item, past, hand) {
  const bounds = propBounds(item)
  const scale = Math.min(.8, 16 / bounds.width, 16 / bounds.height)
  drawProp(ctx, atlas, item, past, hand.handX, hand.handY + Math.round(scale * (bounds.height / 2 - bounds.below)), scale)
}

function playerArt(ctx, images, actor, past, x, y, pose) {
  const hand = actor.held && drawExplorer(null, images.actor, pose, x, y)
  if (hand?.behind) heldProp(ctx, images.props, actor.held, past, hand)
  drawExplorer(ctx, images.actor, pose, x, y)
  if (actor.held && !hand.behind) heldProp(ctx, images.props, actor.held, past, hand)
}

function newPose(actor, time, now, index, prior, local) {
  const { x, z, yaw, held, emote } = actor
  const p = prior ?? { x, z, phase:0, time, speed:0 }
  const dt = clamp((time - p.time) / 1000, .001, .1)
  const step = distance(p, actor)
  const amount = local || step > 2 ? 1 : 1 - Math.exp(-dt * 15)
  const length = step * amount
  p.speed += (length / dt - p.speed) * Math.min(1, dt * 18)
  p.phase += length * 3.6
  p.x += (x - p.x) * amount
  p.z += (z - p.z) * amount
  const progress = emote ? clamp((now - emote.startedAt) / emoteDuration, 0, 1) : 0
  return Object.assign(p, { time, held, yaw:emote?.kind === 'point' ? emote.yaw : yaw, tint:index,
    moving:p.speed > .19, running:p.speed > 3.7, emote:emote?.kind, progress })
}

export function createPixelScene(canvas, failed) {
  let images, timer, revision = 0, ctx
  let floor, paint, signature, paintVersion, view, entered, currentRoom
  const poses = new Map(), handles = new Map()
  let targets = []

  function start() {
    canvas.hidden = false
    ctx = canvas.getContext('2d', { alpha:false })
    if (images) return
    const ticket = ++revision
    void document.fonts.load('11px PixelSmall', '탐사원').catch(() => {})
    clearTimeout(timer)
    timer = setTimeout(() => failed(new Error('Pixel artwork timed out')), 20000)
    Promise.all(['room', 'props', 'explorer'].map(loadImage)).then(([room, props, actor]) => {
      if (revision !== ticket) return
      clearTimeout(timer)
      images = { room, props, actor }
    }).catch(error => {
      if (revision !== ticket) return
      clearTimeout(timer)
      failed(error)
    })
  }

  function stop(keepSprites = false) {
    clearTimeout(timer)
    revision++
    canvas.hidden = true
    canvas.width = canvas.height = 1
    delete canvas.dataset.ready
    poses.clear()
    handles.clear()
    targets = []
    floor = paint = signature = view = currentRoom = null
    if (!keepSprites) images = null
  }

  function tryLockedDoor(room, id) {
    const time = performance.now()
    if (!room.doors.some(door => door.id === id && door.locked) || time - handles.get(id) < 460) return false
    handles.set(id, time)
    return true
  }

  function portrait(el, item, past) {
    if (!images || !el) return
    const c = el.getContext('2d')
    const x = el.width / 2, y = el.height / 2
    c.clearRect(0, 0, el.width, el.height)
    c.imageSmoothingEnabled = false
    if (item.kind) {
      const dim = propBounds(item)
      const scale = Math.min((el.width - 5) / dim.width, (el.height - 5) / dim.height)
      drawProp(c, images.props, item, past, x, y + (dim.height / 2 - dim.below) * scale, scale)
    } else if (item.name) {
      drawExplorer(c,images.actor,{yaw:Math.PI,phase:0,held:null,tint:1},x,y + 19)
    } else {
      const style = Math.min(3, doorShape(currentRoom, item).style)
      c.drawImage(images.room, style*36,64,36,58,x-13,y-21,26,42)
    }
  }

  function draw(game, camera, roster, self, target, time, now, touch, reduced) {
    if (!images) return
    const room = game.room, past = !!room.propSet, t = time / 1000
    currentRoom = room
    const next = [game.started,room.id,room.seed,room.propSet,room.goal].join(':')
    if (next !== signature) {
      signature = next
      poses.clear()
      handles.clear()
      floor = floorArt(room, images.room)
      paintVersion = -1
      entered = time
    }
    const paintKey = room.paintVersion + '/' + room.doors.map(d => d.id).join(',')
    if (paintKey !== paintVersion) {
      paintVersion = paintKey
      paint = room.paint.length ? paintArt(room) : null
    }
    view = fieldView(room, camera, canvas.clientWidth, canvas.clientHeight, touch)
    const {w,h} = view
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w
      canvas.height = h
    }
    ctx.imageSmoothingEnabled = false
    ctx.fillStyle = '#0f100d'
    ctx.fillRect(0, 0, w, h)
    ctx.save()
    view.x += Math.round(camera.roll * 320)
    view.y += Math.round(camera.roll * 210)
    ctx.translate(view.x, view.y)
    const left = -floor.width / 2, top = -floor.height / 2
    ctx.drawImage(floor, left, top)
    if (paint) ctx.drawImage(paint, left, top)

    targets = []
    for (const door of room.doors) {
      const elapsed = (time - handles.get(door.id)) / 460
      const movement = elapsed >= 0 && elapsed < 1 ? Math.sin(elapsed * Math.PI) : 0
      doorArt(ctx, images.room, room, door, movement, t)
      const side = Math.sign(door.yaw)
      targets.push({ item:door, x:px(door.x)+12*side, y:py(door.z)-(side ? 0 : 25), w:38,h:side?42:58, depth:-Infinity })
    }

    const rows = game.objects.map(item => {
      const { width, height, below } = propBounds(item)
      const x = px(item.x), y = py(item.z)
      targets.push({ item,x,y:y+below-height/2,w:width,h:height,depth:y })
      if (item.kind === 'lamp' && item.on) lightFloor(ctx,room,x,y-20,108,'#fff19eb8')
      if (item.kind === 'phone' && item.ringing) lightFloor(ctx,room,x,y-15,49,'#f3da61b0')
      return { item, x, y, width, height, below, pose:null, local:false }
    })
    const localId = roster.findIndex(p => p.id === self)
    for (const actor of [...game.players,camera]) {
      const local = actor === camera, id = local ? self : actor.id
      const idx = local ? localId : roster.findIndex(p => p.id === id)
      const pose = newPose(actor,time,now,idx,poses.get(id),local)
      poses.set(id,pose)
      const x = px(pose.x), y = py(pose.z)
      if (!local) targets.push({ item:actor,x,y:y-18,w:27,h:44,depth:y })
      rows.push({ item:actor,x,y,width:26,height:43,below:3,pose,local })
    }
    rows.sort((a,b) => a.y - b.y)
    for (const row of rows) shadow(ctx,row.x,row.y,Math.ceil(row.width*.49),Math.min(7,2+row.below))
    // A tall prop between the camera and the player should not hide them.
    const heroX = px(camera.x), heroY = py(camera.z)
    for (const { item,x,y,width,height,pose,local } of rows) {
      if (pose) {
        playerArt(ctx,images,item,past,x,y,pose)
      } else {
        const inFront = y > heroY && y - height < heroY - 3 && Math.abs(heroX - x) < width/2 + 9
        if (inFront) ctx.globalAlpha = .55
        const shaking = item.ringing || (item.kind === 'clock' && item.on)
        const jitter = shaking && !reduced ? Math.round(Math.sin(time * .034)) : 0
        drawProp(ctx,images.props,item,past,x+jitter,y)
        ctx.globalAlpha = 1
        if (shaking && Math.sin(t * 9) > -.1) {
          ctx.fillStyle = '#ffed85'
          for (const side of [-1,1]) {
            ctx.fillRect(x + side * Math.ceil(width/2 + 2), y - height + 1, 2, 6)
            ctx.fillRect(x + side * Math.ceil(width/2 + 5), y - height + 3, 2, 4)
          }
        }
      }
      if (pose && !local) tag(ctx,view,item.name,x,y-49,'#fff3c6')
      if (pose?.emote && pose.progress < 1) {
        const emote = emotes.find(e => e.kind === pose.emote)
        if (emote) tag(ctx,view,emote.label,x,y-(local ? 51 : 66),emote.color)
      }
    }
    const focused = targets.find(t => t.item.id === target?.id)
    if (focused && !focused.item.emote) arrow(ctx,focused.x,focused.y - focused.h/2 - (focused.item.name ? 32 : 12),reduced ? 0 : t)
    else if (game.players.length && !camera.emote) {
      ctx.fillStyle = '#ffed9d'
      ctx.fillRect(heroX - 4, heroY + 7, 9, 2)
    }
    ctx.restore()

    const shade = ctx.createRadialGradient(w/2,h/2,Math.min(w,h)*.22,w/2,h/2,Math.hypot(w,h)*.54)
    shade.addColorStop(0,'#130e0900')
    shade.addColorStop(1,'#110b0778')
    ctx.fillStyle = shade
    ctx.fillRect(0,0,w,h)
    if (camera.warning) {
      ctx.fillStyle = 'rgba(215,22,7,' + camera.warning * (.49 + .08 * Math.sin(t * 8)) + ')'
      ctx.fillRect(0,0,w,h)
    }
    if (!reduced && time - entered < 165) {
      ctx.fillStyle = 'rgba(33,27,17,' + .24 * (1-(time-entered)/165) + ')'
      ctx.fillRect(0,0,w,h)
    }
    if (!canvas.dataset.ready) canvas.dataset.ready = 'true'
  }

  function pick(clientX, clientY) {
    if (!view) return null
    const rect = canvas.getBoundingClientRect()
    const x = (clientX - rect.left) / rect.width * view.w - view.x
    const y = (clientY - rect.top) / rect.height * view.h - view.y
    return targets.filter(r => Math.abs(r.x - x) <= Math.max(12, r.w/2) &&
        Math.abs(r.y - y) <= Math.max(12, r.h/2))
      .sort((a,b) => b.depth-a.depth)[0]?.item
  }

  return { start, stop, pick, draw, portrait, tryLockedDoor, get ready() { return !!images } }
}
