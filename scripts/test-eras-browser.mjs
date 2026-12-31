import assert from 'node:assert/strict'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { gameServer } from '../server/http.mjs'
import { kinds } from '../public/rules.mjs'
import { act, reloadGame, state, walkTo } from './browser-walk.mjs'

const { chromium } = await import(process.env.PLAYWRIGHT_CORE_PATH || 'playwright-core')
const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader'] })
const server = gameServer({})
const output = process.env.SHOT_DIR
const errors = []
let base

async function open(path = '/') {
  const page = await browser.newPage({ viewport: { width: 1000, height: 660 } })
  page.setDefaultTimeout(25000)
  page.on('pageerror', error => errors.push(error.message))
  page.on('response', r => { if (r.status() >= 400) errors.push(r.status() + ' ' + r.url()) })
  await page.goto(base + path)
  return page
}

// Compare actual WebGL draws under identical lighting, camera and animation time.
async function compare() {
  const page = await open('/health')
  const models = [...Object.keys(kinds), 'sprayEmpty', 'cabinetOpen']
  const expected = {}
  for (const name of models) {
    expected[name] = await Promise.all(['', 'past/'].map(async series => {
      const file = new URL('../public/models/' + series + name + '.json', import.meta.url)
      return JSON.parse(await readFile(file, 'utf8')).indices.length
    }))
  }
  const results = await page.evaluate(async ({ models, capture }) => {
    const { createScene } = await import('/scene.mjs')
    const { kinds } = await import('/rules.mjs')
    const canvas = document.body.appendChild(document.createElement('canvas'))
    canvas.style.cssText = 'width:480px;height:360px'
    const scene = await createScene(canvas, { compact: true })
    const gl = canvas.getContext('webgl2')
    const draw = gl.drawElements.bind(gl)
    let counts
    gl.drawElements = (mode, n, type, offset) => {
      counts.push(n)
      draw(mode, n, type, offset)
    }
    const rect = { x: 0, z: 0, w: 12, d: 12 }
    const room = { ...rect, id: 0, doors: [], rects: [rect], theme: 0, seed: 117 }
    const here = { x: 0, z: 0, yaw: -.18 }
    const actor = { ...here, name: '동료', id: 'peer', yaw: Math.PI }
    function frame(set, camera, objects = [], players = []) {
      counts = []
      scene.draw({ ...room, propSet: set }, camera, objects, players, .25, 250)
      if (gl.getError()) throw new Error('failed to draw prop set ' + set)
      return counts
    }
    const results = []
    for (const name of models) {
      const kind = name === 'sprayEmpty' ? 'spray' : name === 'cabinetOpen' ? 'cabinet' : name
      const spec = kinds[kind]
      const item = { ...here, kind, on: !!spec.switchable, ringing: kind === 'phone' }
      if (name === 'sprayEmpty') item.remaining = 0
      if (name === 'cabinetOpen') Object.assign(item, { open: true, content: { kind: 'clock', on: true } })
      const size = Math.max(spec.height, spec.radius * 2)
      const z = size * 1.35
      const y = spec.height * .5 + size * (kind === 'notebook' ? 1.1 : .42)
      const camera = { x: 0, z, yaw: 0, y, pitch: -Math.atan2(y - spec.height * .5, z) }
      const result = { name, floor: [], held: [], peer: [], pictures: [], changed: 0 }
      let original
      for (const set of [0, 1]) {
        result.floor.push(frame(set, camera, [item]))
        const bitmap = new Uint8Array(canvas.width * canvas.height * 4)
        gl.readPixels(0, 0, canvas.width, canvas.height, gl.RGBA, gl.UNSIGNED_BYTE, bitmap)
        if (!original) original = bitmap
        else for (let i = 0; i < bitmap.length; i += 4)
          if (Math.abs(bitmap[i] - original[i]) + Math.abs(bitmap[i+1] - original[i+1]) > 16) result.changed++
        if (capture) result.pictures.push(canvas.toDataURL('image/png').split(',')[1])
        if (spec.portable) {
          const pose = { x: 0, y: 1.59, z: 3, yaw: 0 }
          result.held.push(frame(set, { ...pose, held: item }))
          result.peer.push(frame(set, pose, [], [{ ...actor, held: item }]))
        }
      }
      results.push(result)
    }
    scene.dispose()
    return results
  }, { models, capture: !!output })
  for (const r of results) {
    assert.ok(r.changed > 500, r.name + ' looks identical across eras')
    for (const set of [0, 1]) {
      for (const draws of [r.floor, r.held, r.peer]) {
        if (!draws.length) continue
        assert.ok(draws[set].includes(expected[r.name][set]), r.name + ' missing from set ' + set)
      }
      if (r.name === 'cabinetOpen') assert.ok(r.floor[set].includes(expected.clock[set]))
      if (output) await writeFile(join(output, r.name + '-' + set + '.png'), Buffer.from(r.pictures[set], 'base64'))
    }
  }
  await page.close()
  console.log('Both sets of all 14 prop meshes differ on screen. Hands, peer and drawer use the same set as the room.')
}

async function visit(seed, route) {
  const page = await open()
  await page.waitForSelector('.online')
  await act(page, 'create')
  await act(page, 'settings', { seed, count: 5, minutes: 0 })
  await act(page, 'start')
  await reloadGame(page)
  let { game } = await state(page)
  for (const [index, expectedRoom, set] of route) {
    const { room } = game
    const door = room.doors.find(d => d.id === room.id + '-' + index)
    assert.ok(door && !door.locked)
    // The two lobbies contain different furniture near their side passages.
    const offset = room.id === 0 && door.x ? (seed === 'paint1' ? .55 : -.15) : 0
    await walkTo(page, 0, offset)
    await walkTo(page, door.x - Math.sin(door.yaw), door.z + Math.cos(door.yaw) + offset)
    game = (await act(page, 'door', { id: door.id })).game
    assert.equal(game.room.id, expectedRoom)
    assert.equal(game.room.propSet, set)
    assert.equal(game.room.goal, expectedRoom === 4)
    assert.equal(game.reached, expectedRoom === 4 ? 1 : 0)
    assert.equal(game.objects.some(o => o.kind === 'phone'), expectedRoom === 4)
    assert.doesNotMatch(JSON.stringify(game), /"(past|fromPast|goalPast|route|links|to)":/)
  }
  await walkTo(page, 0, 0)
  await reloadGame(page)
  await page.waitForFunction(() => document.getElementById('hint').textContent.includes('전화 받기'))
  if (output) await page.screenshot({ path: join(output, seed + '-goal.png') })
  await page.keyboard.press('e')
  await page.getByText('전원 탈출 성공').waitFor()
  await page.close()
  console.log(seed, 'confirmed exit set', game.room.propSet, 'and answered the ringing phone.')
}

try {
  if (output) await mkdir(output, { recursive: true })
  await new Promise((ok, fail) => server.on('error', fail).listen(0, '127.0.0.1', ok))
  base = 'http://127.0.0.1:' + server.address().port
  await compare()
  // The same north door in room 1 loops from the present, then leads to the past exit.
  await visit('signal53', [[2, 1, 0], [0, 0, 0], [1, 3, 1], [0, 1, 1], [0, 4, 1]])
  await visit('paint1', [[1, 3, 0], [0, 4, 0]])
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
  server.close()
}
