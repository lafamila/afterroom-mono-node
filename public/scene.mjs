import { doorRattleSeconds, kinds } from './rules.mjs'
import { lensFor } from './walls.mjs'
import { emotes } from './emotes.mjs'
import { createSurfaces, nameCount, TextLayer } from './graphics/surfaces.mjs'
import { buildPaint, buildRoom, Material, Mesh, rgb, roomGeometryKey } from './graphics/architecture.mjs'
import { lightCapacity, program, upload } from './graphics/program.mjs'
import { carriedPose, dyePalette, grips, markPlayer, pivots, playerPose } from './graphics/player.mjs'

async function loadModel(asset, signal) {
  const response = await fetch('/models/' + asset + '.json', { signal })
  if (!response.ok) throw new Error('모델을 불러오지 못했습니다. ' + asset)
  const name = asset.split('/').at(-1)
  const model = await response.json()
  const { positions, normals, colors, indices, handsetFirst, sockets, restArmFirst } = model
  const vertices = new Float32Array(positions.length * 4)
  for (let p = 0; p < positions.length; p += 3) {
    const k = p * 4
    for (let i = 0; i < 3; i++) {
      vertices[k + i] = positions[p + i]
      vertices[k + 3 + i] = normals[p + i]
      vertices[k + 6 + i] = colors[p + i]
    }
    if (name === 'phone' && p / 3 >= handsetFirst) vertices[k + 9] = 1
    // The Blender LCD material is #5efbd7, exported with three decimal places.
    const lcd = name === 'mobile' && colors[p] === .369 && colors[p + 1] === .984 && colors[p + 2] === .843
    vertices[k + 11] = lcd ? Material.lit : Material.plain
  }
  if (model.dyeZones || model.limbs) markPlayer(vertices, model)
  // Blender exports the two resting forearms last, left first then right.
  const leftStart = name === 'player' ? indices.findIndex(i => i >= model.limbs.leftArm.at(-1)[0]) : 0
  return { vertices, indices, sockets, restArmFirst, leftStart }
}

function panel(x, y, z, w, h, layer, color = 0xffffff) {
  const mesh = new Mesh()
  mesh.face([x, y, z], [w, 0, 0], [0, h, 0], [0, 0, 1], rgb(color), layer)
  return mesh
}

function flat(w, d, layer) {
  const mesh = new Mesh()
  mesh.face([0, .005, 0], [w, 0, 0], [0, 0, -d], [0, 1, 0], [1, 1, 1], layer)
  return mesh
}

const drawerSizes = { mobile: 1.1, chalk: 1.2, radio: .94, clock: 1, notebook: 1.16, spray: .9 }
const carrySizes = { mobile: 1, chalk: .9, radio: .62, clock: .8, notebook: .93, chair: .38, spray: .85 }

function hasJournal(item) {
  return item.kind === 'board' && Number.isInteger(item.entries) && item.entries > 0 && item.entries <= nameCount + 1
}

export function handlePress(elapsed) {
  // Match the bolt, rattle and spring contacts in Foley's locked sound.
  if (elapsed <= 0 || elapsed >= doorRattleSeconds) return 0
  if (elapsed <= .1) return Math.sin(elapsed * 5 * Math.PI)
  if (elapsed < .3) return 1 - .12 * Math.sin((elapsed - .1) * 15 * Math.PI) ** 2
  if (elapsed < .38) return Math.cos((elapsed - .3) / .08 * Math.PI / 2)
  return -.06 * Math.sin((elapsed - .38) / .08 * Math.PI)
}

export async function createScene(canvas, { compact = false, signal = undefined } = {}) {
  const gl = canvas.getContext('webgl2', {
    alpha: false, antialias: !compact, powerPreference: compact ? 'default' : 'high-performance',
  })
  function checkContext() {
    if (signal?.aborted) throw new DOMException('탐사를 종료했습니다.', 'AbortError')
    if (!gl || gl.isContextLost()) throw new Error('그래픽 연결이 끊어졌습니다.')
  }
  function checkMemory() {
    if (gl.getError() === gl.OUT_OF_MEMORY) throw new Error('그래픽 메모리가 부족합니다.')
  }
  checkContext()
  const shader = program(gl)
  const u = shader.locations
  const meshes = {}
  const arms = new Set(Object.values(grips).map(grip => grip.mesh))
  const props = [...Object.keys(kinds), 'cabinetOpen', 'sprayEmpty']
  const models = [...props, ...props.map(name => 'past/' + name), 'player', ...arms, 'pointHand', 'lever', 'pushBar']
  let restArmFirst, leftStart, rightCount, sockets
  const originalColors = dyePalette()
  // Bound JSON parsing and buffer uploads on memory-constrained devices.
  // A restored WebGL context has the same JS identity but none of its former resources.
  let surfaces, released = false
  async function loadNext() {
    while (models.length) {
      const kind = models.pop()
      const model = await loadModel(kind, signal)
      if (released) return
      checkContext()
      meshes[kind] = upload(gl, model)
      if (kind === 'player') {
        restArmFirst = model.restArmFirst
        leftStart = model.leftStart
        rightCount = model.indices.length - restArmFirst
        sockets = model.sockets
        gl.uniform3fv(u.joints, pivots(sockets))
      }
    }
  }
  function release() {
    if (released) return
    released = true
    models.length = 0
    if (gl.isContextLost()) return
    for (const mesh of Object.values(meshes)) mesh.dispose()
    surfaces?.dispose()
    shader.dispose()
  }
  // Release in-flight allocations synchronously, before another game can
  // bind its own program on this canvas.
  signal?.addEventListener('abort', release, { once: true })
  try {
    surfaces = createSurfaces(gl, compact)
    checkMemory()
    meshes.shadow = upload(gl, flat(2.96, 2.12, Material.shadow))
    meshes.bootShadow = upload(gl, flat(.39, .7, Material.shadow))
    meshes.boardWriting = upload(gl, panel(0, 1.30, .044, 1.58, .95, TextLayer.board))
    meshes.dial = upload(gl, panel(.11, .217, .118, .227, .046, Material.lit, 0xffbb43))
    meshes.pilot = upload(gl, panel(.222, 1.69, .392, .046, .017, Material.lit, 0xa6ff68))
    meshes.alarm = upload(gl, panel(0, .235, .084, .05, .015, Material.lit, 0xff4321))
    meshes.call = upload(gl, panel(0, .822, .288, .029, .029, Material.lit, 0xffdf79))
    meshes.callGlow = upload(gl, panel(0, 0, 0, .64, .64, Material.glow, 0xff7822))
    meshes.aura = upload(gl, panel(0, 1.52, 0, 1.9, 1.6, Material.glow, 0x79481d))
    for (let i = 0; i < nameCount; i++) meshes['name' + i] = upload(gl, panel(0, 0, 0, 1.1, .22, TextLayer.names + i))
    for (const [i, emote] of emotes.entries())
      meshes['emote-' + emote.kind] = upload(gl, panel(0, 0, 0, 1.52, .57, TextLayer.emotes + i))
    await Promise.all(Array.from({ length: compact ? 3 : 6 }, loadNext))
    checkContext()
    checkMemory()
  } catch (error) {
    release()
    throw error
  } finally {
    signal?.removeEventListener('abort', release)
  }

  gl.enable(gl.DEPTH_TEST)
  gl.depthFunc(gl.LEQUAL)
  gl.clearColor(.12, .11, .07, 1)
  const lamps = new Float32Array(lightCapacity * 4), hues = new Float32Array(lightCapacity * 3)
  const motion = new Map()
  let current, shell, effects, lights, paint, paintKey, handles = [], fixtureCount

  function syncRoom(room) {
    const key = roomGeometryKey(room)
    if (key === current) return
    const built = buildRoom(room)
    shell?.dispose()
    effects?.dispose()
    shell = upload(gl, built.mesh)
    effects = upload(gl, built.effects)
    checkMemory()
    lights = built.lights
    fixtureCount = built.fixtureCount
    handles = built.handles
    motion.clear()
    current = key
  }

  function tryLockedDoor(room, id, at = performance.now() / 1000) {
    if (gl.isContextLost()) return false
    // A relock and a blocked attempt can arrive before the next frame.
    syncRoom(room)
    const handle = handles.find(h => h.id === id)
    if (!handle?.locked || at - (handle.pressedAt ?? -Infinity) < doorRattleSeconds) return false
    handle.pressedAt = at
    return true
  }

  function pose(x = 0, y = 0, z = 0, yaw = 0, size = 1, carryMode = 0, on = false) {
    gl.uniform4f(u.pose, x, y, z, yaw)
    gl.uniform3f(u.state, size, carryMode, +on)
  }

  function object(model, series) {
    if (model.kind === 'cabinet' && model.open) {
      meshes[series + 'cabinetOpen'].draw()
      if (model.content) {
        const note = model.content.kind === 'notebook'
        const x = model.x + .475 * Math.sin(model.yaw)
        const z = model.z + .475 * Math.cos(model.yaw)
        pose(x, note ? 1.255 : 1.078, z, model.yaw, drawerSizes[model.content.kind], note ? -1 : 0)
        object(model.content, series)
      }
      return
    }
    const spent = model.kind === 'spray' && model.remaining === 0
    meshes[series + (spent ? 'sprayEmpty' : model.kind)].draw()
    if (model.on) {
      if (model.kind === 'radio') meshes.dial.draw()
      if (model.kind === 'fridge') meshes.pilot.draw()
      if (model.kind === 'clock') meshes.alarm.draw()
    }
    if (hasJournal(model)) meshes.boardWriting.draw()
  }

  function explorer(p, body, series) {
    const { grip, gesture } = body
    gl.uniform2fv(u.gait, body.angles)
    gl.uniformMatrix3fv(u.torso, false, gesture.torso)
    gl.uniformMatrix3fv(u.head, false, gesture.head)
    gl.uniformMatrix3fv(u.leftArm, false, gesture.left)
    gl.uniformMatrix3fv(u.rightArm, false, gesture.right)
    gl.uniform3fv(u.dyes, p.dyes ? dyePalette(p.dyes) : originalColors)
    pose(body.x, body.y, body.z, body.yaw)
    if (gesture.kind === 'point') {
      meshes.player.draw(leftStart)
      meshes.pointHand.draw()
      if (!grip) meshes.player.draw(rightCount, restArmFirst)
    } else meshes.player.draw(grip ? restArmFirst : undefined)
    if (grip) {
      meshes[grip.mesh].draw()
      const [x, y, z, angle, size] = carriedPose(body, grip)
      pose(x, y, z, angle, size)
      gl.uniform1i(u.attached, 1)
      object(p.held, series)
      gl.uniform1i(u.attached, 0)
    }
  }

  function draw(room, camera, objects, players, timeSeconds = performance.now() / 1000, now = Date.now()) {
    if (gl.isContextLost()) return
    // One prop set for the whole frame, including hands and drawer contents.
    const series = room.propSet === 1 ? 'past/' : ''
    const width = canvas.clientWidth, height = canvas.clientHeight
    if (!width || !height) return
    const pixels = compact ? 760000 : 2400000
    const dpi = Math.min(window.devicePixelRatio || 1, compact ? 1.25 : 1.65, Math.sqrt(pixels / (width * height)))
    const w = Math.round(width * dpi), h = Math.round(height * dpi)
    if (w !== canvas.width || h !== canvas.height) {
      canvas.width = w
      canvas.height = h
    }
    gl.viewport(0, 0, w, h)
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT)
    syncRoom(room)
    const nextPaint = current + ':' + (room.paintVersion ?? 0) + ':' + (room.paint?.length ?? 0)
    if (nextPaint !== paintKey) {
      paint?.dispose()
      paint = room.paint?.length ? upload(gl, buildPaint(room)) : null
      paintKey = nextPaint
    }
    for (const item of objects) if (hasJournal(item)) surfaces.board(item.entries)
    players.forEach((p, i) => surfaces.name(i, p.name))
    surfaces.flush()

    const yaw = camera.yaw, pitch = camera.pitch ?? 0
    const s = Math.sin(yaw), c = Math.cos(yaw), sp = Math.sin(pitch), cp = Math.cos(pitch)
    const lens = lensFor(w / h), eyeY = camera.y ?? 1.62
    gl.uniform2f(u.resolution, w, h)
    gl.uniform2f(u.lens, lens * h / w, lens)
    gl.uniform3f(u.eye, camera.x, eyeY, camera.z)
    gl.uniformMatrix3fv(u.view, false, [c, -s * sp, s * cp, 0, cp, sp, s, c * sp, -c * cp])
    gl.uniform1f(u.time, timeSeconds)
    const warning = camera.warning ?? 0
    gl.uniform2f(u.warning, warning, camera.roll ?? 0)
    let count = 0
    function addLight(x, y, z, power, r, g, b) {
      if (count >= lightCapacity) return
      lamps.set([x, y, z, power], count * 4)
      hues.set([r, g, b], count * 3)
      count++
    }
    const pulse = (.5 + .5 * Math.cos(timeSeconds * 9.42)) ** 2
    for (const o of objects) {
      if (o.kind === 'phone' && o.ringing) {
        addLight(o.x + Math.sin(o.yaw) * .43, .95, o.z + Math.cos(o.yaw) * .43, .12 + pulse * 1.47, 1, .29, .045)
      }
      if (!o.on) continue
      if (o.kind === 'lamp') addLight(o.x, 1.52, o.z, 1.42, 1, .58, .19)
      if (o.kind === 'fridge') addLight(o.x + Math.sin(o.yaw) * .62, 1.65, o.z + Math.cos(o.yaw) * .62, .36, .35, .83, .84)
    }
    // Warm the actual ceiling sources. Door signals and powered appliances
    // retain their own light colors, so they remain distinguishable.
    for (let i = 0; i < lights.length; i++) {
      const [x, y, z, power, r, g, b] = lights[i]
      const red = i < fixtureCount ? warning : 0
      addLight(x, y, z, power, r + red * .6, g * (1 - .84 * red), b * (1 - .85 * red))
    }
    gl.uniform1i(u.count, count)
    gl.uniform4fv(u.lamps, lamps)
    gl.uniform3fv(u.hues, hues)

    pose()
    shell.draw()
    for (const { x, y, z, yaw, bar, pressedAt = -Infinity } of handles) {
      const press = handlePress(timeSeconds - pressedAt)
      pose(x, y - (bar ? .065 * press : 0), z, -yaw)
      if (bar) meshes.pushBar.draw()
      else {
        if (press) gl.uniform1f(u.roll, press * .6)
        meshes.lever.draw()
        if (press) gl.uniform1f(u.roll, 0)
      }
    }
    pose()
    gl.enable(gl.BLEND)
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA)
    gl.depthMask(false)
    paint?.draw()
    for (const o of objects) {
      const size = kinds[o.kind].radius
      pose(o.x, 0, o.z, o.yaw, Math.max(.41, size * 1.97))
      meshes.shadow.draw()
      if (o.kind === 'phone') {
        const c = Math.cos(o.yaw), s = Math.sin(o.yaw)
        for (const dx of [-.285, .285]) for (const dz of [-.208, .208]) {
          pose(o.x + c*dx + s*dz, 0, o.z - s*dx + c*dz, o.yaw, .21)
          meshes.shadow.draw()
        }
      }
      if (o.kind === 'board') {
        for (const side of [-.789, .789]) {
          pose(o.x + side * Math.cos(o.yaw), 0, o.z - side * Math.sin(o.yaw), o.yaw, .42)
          meshes.shadow.draw()
        }
      }
    }
    const visible = []
    const halfWidth = w / (h * lens), halfHeight = 1 / lens
    // Enclose the full stride, name, held chair and floor shadow in a sphere.
    const radius = 1.8
    for (const [i, p] of players.entries()) {
      const body = playerPose(p, timeSeconds, motion.get(p.id), sockets, now)
      motion.set(p.id, body)
      const dx = body.x - camera.x, dz = body.z - camera.z, dy = 1 - eyeY
      const forward = dx * s - dz * c, depth = forward * cp + dy * sp
      if (depth < -radius ||
          Math.abs(dx * c + dz * s) > depth * halfWidth + radius * Math.hypot(1, halfWidth) ||
          Math.abs(dy * cp - forward * sp) > depth * halfHeight + radius * Math.hypot(1, halfHeight)) continue
      visible.push(i)
      pose(body.x, 0, body.z, body.yaw, .78)
      meshes.shadow.draw()
      const cos = Math.cos(body.yaw), sin = Math.sin(body.yaw)
      for (const foot of body.feet) {
        const x = body.x + cos * foot.x + sin * foot.z
        const z = body.z - sin * foot.x + cos * foot.z
        pose(x, 0, z, body.yaw, Math.max(.3, 1 - (body.y + foot.y) * 6))
        meshes.bootShadow.draw()
      }
    }
    gl.depthMask(true)
    for (const o of objects) {
      const ringing = o.kind === 'phone' && o.ringing
      pose(o.x, 0, o.z, o.yaw, 1, 0, ringing || (o.on && o.kind === 'lamp'))
      object(o, series)
      if (ringing && pulse > .165) meshes.call.draw()
    }
    for (const i of visible) {
      const p = players[i]
      const body = motion.get(p.id)
      if (Math.hypot(camera.x - body.x, camera.z - body.z) < .36) continue
      explorer(p, body, series)
      const { kind, amount } = body.gesture
      const forward = (body.x - camera.x) * s - (body.z - camera.z) * c
      const size = Math.min(1, Math.max(.32, forward * 258 / (height * lens)))
      const rise = kind === 'cheer' ? .20 * amount : kind === 'despair' && !body.grip ? -.11 * amount : 0
      const baseline = body.y + 1.89 + rise
      pose(body.x, baseline + .11 * size, body.z, -yaw, size)
      meshes['name' + i]?.draw()
      if (kind) {
        pose(body.x, baseline + .47 * size, body.z, -yaw, size * (.82 + .18 * amount))
        meshes['emote-' + kind].draw()
      }
    }
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE)
    gl.depthMask(false)
    pose()
    effects.draw()
    for (const o of objects) {
      if (o.kind === 'lamp' && o.on) {
        pose(o.x - s * .25, 0, o.z + c * .25, -yaw)
        meshes.aura.draw()
      } else if (o.kind === 'phone' && o.ringing && pulse > .165) {
        pose(o.x + Math.sin(o.yaw) * .29, .822, o.z + Math.cos(o.yaw) * .29, -yaw, pulse)
        meshes.callGlow.draw()
      }
    }
    gl.depthMask(true)
    gl.disable(gl.BLEND)
    if (camera.held) {
      gl.clear(gl.DEPTH_BUFFER_BIT)
      const bob = Math.sin(timeSeconds * 1.55) * .006
      const note = camera.held.kind === 'notebook'
      const portrait = w < h
      const x = portrait ? .47 : .58
      const y = portrait ? (note ? -.66 : -.76) : note ? -.748 : camera.held.kind === 'spray' ? -1.055 : -.9
      pose(x * w / h / lens, y / lens + bob, -1, -.3, carrySizes[camera.held.kind], note ? 2 : 1)
      object(camera.held, series)
    }
    // Render a small live view of the same rig while the sender stays in first
    // person. It has a separate depth pass and never changes world coordinates.
    if (!compact && camera.preview && camera.emote) {
      const rect = camera.preview.getBoundingClientRect()
      if (!rect.width || !rect.height) return
      const body = playerPose(camera, timeSeconds, null, sockets, now)
      body.x = body.z = 0
      body.yaw = body.gesture.kind === 'point' ? 1.06 : .38
      const x = Math.round(rect.left * dpi), y = h - Math.round(rect.bottom * dpi)
      const pw = Math.round(rect.width * dpi), ph = Math.round(rect.height * dpi)
      gl.viewport(x, y, pw, ph)
      gl.enable(gl.SCISSOR_TEST)
      gl.scissor(x, y, pw, ph)
      gl.clear(gl.DEPTH_BUFFER_BIT)
      gl.disable(gl.SCISSOR_TEST)
      gl.uniform2f(u.warning, 0, 0)
      gl.uniform3f(u.eye, 0, 1.1, 3.3)
      gl.uniformMatrix3fv(u.view, false, [1, 0, 0, 0, 1, 0, 0, 0, -1])
      gl.uniform2f(u.lens, 2.72 * rect.height / rect.width, 2.72)
      gl.uniform1i(u.count, 2)
      gl.uniform4fv(u.lamps, [1.6, 2.8, 2.2, 3.6, -1.3, 2.2, .4, 1.6])
      gl.uniform3fv(u.hues, [1, .94, .84, .8, .9, 1])
      explorer(camera, body, series)
      gl.viewport(0, 0, w, h)
    }
  }

  return {
    draw,
    tryLockedDoor,
    dispose() {
      shell?.dispose()
      effects?.dispose()
      paint?.dispose()
      release()
    },
  }
}
