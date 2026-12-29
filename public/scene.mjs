import { doorRattleSeconds, kinds } from './rules.mjs'
import { lensFor } from './walls.mjs'
import { createSurfaces, TextLayer } from './graphics/surfaces.mjs'
import { buildPaint, buildRoom, Material, Mesh, rgb, roomGeometryKey } from './graphics/architecture.mjs'
import { lightCapacity, program, upload } from './graphics/program.mjs'

async function loadModel(name) {
  const response = await fetch('/models/' + name + '.json')
  if (!response.ok) throw new Error('모델을 불러오지 못했습니다. ' + name)
  const { positions, normals, colors, indices, handsetFirst } = await response.json()
  const vertices = new Float32Array(positions.length * 4)
  for (let p = 0; p < positions.length; p += 3) {
    const k = p * 4
    vertices.set(positions.slice(p, p + 3), k)
    vertices.set(normals.slice(p, p + 3), k + 3)
    vertices.set(colors.slice(p, p + 3), k + 6)
    if (name === 'phone' && p / 3 >= handsetFirst) vertices[k + 9] = 1
    // The Blender LCD material is #5efbd7, exported with three decimal places.
    const lcd = name === 'mobile' && colors[p] === .369 && colors[p + 1] === .984 && colors[p + 2] === .843
    vertices[k + 11] = lcd ? Material.lit : Material.plain
  }
  return { vertices, indices }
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

export function handlePress(elapsed) {
  // Match the bolt, rattle and spring contacts in Foley's locked sound.
  if (elapsed <= 0 || elapsed >= doorRattleSeconds) return 0
  if (elapsed <= .1) return Math.sin(elapsed * 5 * Math.PI)
  if (elapsed < .3) return 1 - .12 * Math.sin((elapsed - .1) * 15 * Math.PI) ** 2
  if (elapsed < .38) return Math.cos((elapsed - .3) / .08 * Math.PI / 2)
  return -.06 * Math.sin((elapsed - .38) / .08 * Math.PI)
}

export async function createScene(canvas) {
  const gl = canvas.getContext('webgl2', { alpha: false, antialias: true, powerPreference: 'high-performance' })
  if (!gl) throw new Error('WebGL 2를 사용할 수 없습니다. 브라우저의 그래픽 가속을 확인하세요.')
  const shader = program(gl)
  const u = shader.locations
  const meshes = {}
  const models = [...Object.keys(kinds), 'player', 'cabinetOpen', 'sprayEmpty', 'lever', 'pushBar']
  const load = Promise.all(models.map(async kind => {
    meshes[kind] = upload(gl, await loadModel(kind))
  }))
  const surfaces = createSurfaces(gl)
  meshes.shadow = upload(gl, flat(2.96, 2.12, Material.shadow))
  meshes.boardWriting = upload(gl, panel(0, 1.30, .044, 1.58, .95, TextLayer.board))
  meshes.dial = upload(gl, panel(.11, .217, .118, .227, .046, Material.lit, 0xffbb43))
  meshes.pilot = upload(gl, panel(.222, 1.69, .392, .046, .017, Material.lit, 0xa6ff68))
  meshes.alarm = upload(gl, panel(0, .235, .084, .05, .015, Material.lit, 0xff4321))
  meshes.call = upload(gl, panel(0, .822, .288, .029, .029, Material.lit, 0xffdf79))
  meshes.callGlow = upload(gl, panel(0, 0, 0, .64, .64, Material.glow, 0xff7822))
  meshes.aura = upload(gl, panel(0, 1.52, 0, 1.9, 1.6, Material.glow, 0x79481d))
  for (let i = 0; i < 16; i++) meshes['name' + i] = upload(gl, panel(0, 2, 0, 1.1, .22, TextLayer.names + i))
  await load

  gl.enable(gl.DEPTH_TEST)
  gl.depthFunc(gl.LEQUAL)
  gl.clearColor(.12, .11, .07, 1)
  const lamps = new Float32Array(lightCapacity * 4), hues = new Float32Array(lightCapacity * 3)
  const motion = new Map()
  let current, shell, effects, lights, paint, paintKey, handles = []

  function syncRoom(room) {
    const key = roomGeometryKey(room)
    if (key === current) return
    const built = buildRoom(room)
    shell?.dispose()
    effects?.dispose()
    shell = upload(gl, built.mesh)
    effects = upload(gl, built.effects)
    lights = built.lights
    handles = built.handles
    motion.clear()
    current = key
  }

  function tryLockedDoor(room, id, at = performance.now() / 1000) {
    // A relock and a blocked attempt can arrive before the next frame.
    syncRoom(room)
    const handle = handles.find(h => h.id === id)
    if (!handle?.locked || at - (handle.pressedAt ?? -Infinity) < doorRattleSeconds) return false
    handle.pressedAt = at
    return true
  }

  function pose(x = 0, y = 0, z = 0, yaw = 0, size = 1, carryMode = 0, on = false, stride = 0) {
    gl.uniform4f(u.pose, x, y, z, yaw)
    gl.uniform4f(u.state, size, carryMode, +on, stride)
  }

  function object(model) {
    if (model.kind === 'cabinet' && model.open) {
      meshes.cabinetOpen.draw()
      if (model.content) {
        const note = model.content.kind === 'notebook'
        const x = model.x + .475 * Math.sin(model.yaw)
        const z = model.z + .475 * Math.cos(model.yaw)
        pose(x, note ? 1.255 : 1.078, z, model.yaw, drawerSizes[model.content.kind], note ? -1 : 0)
        object(model.content)
      }
      return
    }
    const spent = model.kind === 'spray' && model.remaining === 0
    meshes[spent ? 'sprayEmpty' : model.kind].draw()
    if (model.on) {
      if (model.kind === 'radio') meshes.dial.draw()
      if (model.kind === 'fridge') meshes.pilot.draw()
      if (model.kind === 'clock') meshes.alarm.draw()
    }
    if (model.kind === 'board' && model.text) meshes.boardWriting.draw()
  }

  function draw(room, camera, objects, players, timeSeconds = performance.now() / 1000) {
    if (gl.isContextLost()) return
    const width = canvas.clientWidth, height = canvas.clientHeight
    if (!width || !height) return
    const dpi = Math.min(window.devicePixelRatio || 1, 1.65, Math.sqrt(2400000 / (width * height)))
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
    for (const item of objects) if (item.kind === 'board' && item.text) surfaces.board(item.text)
    players.forEach((p, i) => surfaces.name(i, p.name))
    surfaces.flush()

    const yaw = camera.yaw, pitch = camera.pitch ?? 0
    const s = Math.sin(yaw), c = Math.cos(yaw), sp = Math.sin(pitch), cp = Math.cos(pitch)
    const lens = lensFor(w / h)
    gl.uniform2f(u.resolution, w, h)
    gl.uniform2f(u.lens, lens * h / w, lens)
    gl.uniform3f(u.eye, camera.x, camera.y ?? 1.62, camera.z)
    gl.uniformMatrix3fv(u.view, false, [c, -s * sp, s * cp, 0, cp, sp, s, c * sp, -c * cp])
    gl.uniform1f(u.time, timeSeconds)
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
    for (const light of lights) addLight(...light)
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
    for (const p of players) {
      pose(p.x, 0, p.z, -p.yaw, .81)
      meshes.shadow.draw()
    }
    gl.depthMask(true)
    for (const o of objects) {
      const ringing = o.kind === 'phone' && o.ringing
      pose(o.x, 0, o.z, o.yaw, 1, 0, ringing || (o.on && o.kind === 'lamp'))
      object(o)
      if (ringing && pulse > .165) meshes.call.draw()
    }
    players.forEach((p, i) => {
      if (Math.hypot(camera.x - p.x, camera.z - p.z) < .36) return
      const previous = motion.get(p.id)
      const moved = previous && Math.hypot(p.x - previous.x, p.z - previous.z) > .002
      const step = moved ? timeSeconds : (previous?.step ?? -1)
      const stride = Math.sin(timeSeconds * 12) * Math.max(0, 1 - (timeSeconds - step) * 5)
      motion.set(p.id, { x: p.x, z: p.z, step })
      pose(p.x, Math.abs(stride) * .025, p.z, Math.PI - p.yaw, 1, 0, false, stride)
      meshes.player.draw()
      if (p.held) {
        const x = p.x + .24 * Math.cos(p.yaw) + .28 * Math.sin(p.yaw)
        const z = p.z + .24 * Math.sin(p.yaw) - .28 * Math.cos(p.yaw)
        pose(x, .62, z, Math.PI - p.yaw, carrySizes[p.held.kind])
        object(p.held)
      }
      pose(p.x, 0, p.z, -yaw)
      meshes['name' + i]?.draw()
    })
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
      object(camera.held)
    }
  }

  return {
    draw,
    tryLockedDoor,
    dispose() {
      shell?.dispose()
      effects?.dispose()
      paint?.dispose()
      for (const mesh of Object.values(meshes)) mesh.dispose()
      surfaces.dispose()
      shader.dispose()
    },
  }
}
