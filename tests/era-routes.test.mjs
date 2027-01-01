import assert from 'node:assert/strict'
import test from 'node:test'
import { createMap } from '../public/journal-map.mjs'
import { kinds, reachable, walk } from '../public/rules.mjs'
import { Game } from '../server/game.mjs'

const start = 60_000
const player = { id: 'solo', name: '윤' }

function* samples() {
  for (let count = 5; count <= 30; count++) {
    for (const prefix of ['태엽', 'return', '0', 'echo']) {
      const seed = prefix + '/' + count
      yield new Game({ count, seed, minutes: 0 }, [player], start)
    }
  }
}

const node = (room, past) => 2 * room + Number(past)

test('every ordinary room in both eras can reach exactly the seeded goal without a portable key', () => {
  const goals = new Set()
  for (const g of samples()) {
    const { rooms, links, gates, goalPast } = g.world
    assert.equal(typeof goalPast, 'boolean', g.seed)
    goals.add(goalPast)
    const targets = rooms.filter(r => r.goal)
    assert.equal(targets.length, 1, g.seed)
    const goal = targets[0].id
    const incoming = Array.from({ length: rooms.length * 2 }, () => [])
    const transitions = new Set()
    for (const room of rooms) {
      if (room.goal) continue
      for (const past of [false, true]) {
        const source = { room: room.id, past, held: null }
        for (const [i, door] of room.doors.entries()) {
          const edge = links[room.id][i]
          const next = g.destination(source, i)
          const label = g.seed + ' door ' + door.id + ' past=' + past
          assert.ok(rooms[next.room], label)
          if (edge.to === goal) {
            assert.equal(next.room === goal, past === goalPast, label)
            assert.equal(next.past, past, label)
          } else {
            assert.equal(next.room, edge.to, label)
            assert.equal(next.past, edge.past ?? past, label)
            transitions.add(edge.past)
          }
          // Ignore every optional key route, even if it would shorten the escape.
          if (gates.get(room.id)?.some(r => r.door === door.id && r.type === 'carry')) continue
          incoming[node(next.room, next.past)].push(node(room.id, past))
        }
      }
    }
    assert.deepEqual(transitions, new Set([undefined, false, true]), g.seed)
    // Reverse reachability is independent of the generator's advertised solution.
    const solved = new Set([node(goal, goalPast)])
    for (const target of solved) for (const prior of incoming[target]) solved.add(prior)
    assert.ok(solved.has(node(0, false)), g.seed)
    assert.equal(solved.size, (rooms.length - 1) * 2 + 1, g.seed)
  }
  assert.deepEqual(goals, new Set([false, true]))
})

// Search the walkable floor from the actual arrival point. Replay the path
// through the same movement and interaction rules as a connected client.
function use(g, target, type, now) {
  const [p] = g.players
  const room = g.world.rooms[p.room], objects = g.objects(p)
  const queue = [{ x: p.x, z: p.z, i: 0, j: 0, parent: null }]
  const visited = new Set(['0,0'])
  for (const point of queue) {
    if (reachable(room, point, target)) {
      const path = []
      for (let step = point; step.parent; step = step.parent) path.push(step)
      for (const step of path.reverse()) {
        now += 120
        g.act(p.id, { type: 'move', dx: (step.i - step.parent.i) * .25, dz: (step.j - step.parent.j) * .25, yaw: 0 }, now)
        assert.ok(Math.hypot(p.x - step.x, p.z - step.z) < .001, g.seed + ' missed step near ' + target.id)
      }
      g.act(p.id, { type, id: target.id, map: type === 'saveBoard' ? createMap().data : undefined }, ++now)
      return now
    }
    for (const [di, dj] of [[0, -1], [0, 1], [-1, 0], [1, 0]]) {
      const i = point.i + di, j = point.j + dj
      const key = i + ',' + j
      if (visited.has(key)) continue
      const next = { x: point.x, z: point.z, i, j, parent: point }
      walk(room, objects, next, di * .25, dj * .25)
      if (Math.hypot(next.x - point.x, next.z - point.z) < .249) continue
      visited.add(key)
      queue.push(next)
    }
  }
  assert.fail(g.seed + ' cannot walk to ' + target.id)
}

function traverse(g, next, time) {
  const [p] = g.players
  const { rooms, links, gates } = g.world
  const index = links[p.room].findIndex(edge => edge.to === next)
  const door = rooms[p.room].doors[index]
  assert.ok(door, g.seed + ' missing edge ' + p.room + ' -> ' + next)
  for (const gate of gates.get(p.room) ?? []) {
    if (gate.door !== door.id) continue
    assert.notEqual(gate.type, 'carry', g.seed)
    if (gate.type === 'wait') {
      time += gate.delay
      continue
    }
    const item = g.objects(p).find(o => o.id === gate.item)
    assert.ok(item && !kinds[item.kind].portable, g.seed)
    if (gate.state && item[gate.state] === gate.openWhen) continue
    const action = item.kind === 'cabinet' ? 'drawer' : item.kind === 'board' ? 'saveBoard' : 'toggle'
    time = use(g, item, action, time)
  }
  assert.ok(g.view(p.id, time).room.doors.some(d => d.id === door.id && !d.locked), g.seed)
  time = use(g, door, 'door', time)
  assert.equal(p.held, null, g.seed)
  return time
}

test('the guaranteed route is playable empty-handed through the final call in either era', () => {
  for (const g of samples()) {
    const [p] = g.players
    const { route, goalPast } = g.world
    assert.equal(p.room, 0)
    assert.equal(p.past, false)
    let now = start
    for (const next of route.slice(1)) {
      now = traverse(g, next, now)
      assert.equal(p.room, next, g.seed)
    }
    assert.equal(p.past, goalPast, g.seed)
    const view = g.view(p.id, now)
    assert.equal(view.room.goal, true, g.seed)
    assert.equal(view.result, null)
    const phone = view.objects.find(o => o.kind === 'phone')
    assert.equal(phone?.ringing, true, g.seed)
    use(g, phone, 'answer', now)
    assert.equal(g.result, 'win', g.seed)
  }
})

test('the same final doorway in the wrong era sends the player to an ordinary room without a call', () => {
  for (const g of samples()) {
    const [p] = g.players
    const { route, goalPast } = g.world
    p.room = route.at(-2)
    p.past = !goalPast
    const now = traverse(g, route.at(-1), start)
    const view = g.view(p.id, now)
    assert.equal(p.past, !goalPast, g.seed)
    assert.equal(view.room.goal, false, g.seed)
    assert.equal(view.reached, 0, g.seed)
    assert.ok(!view.objects.some(o => o.kind === 'phone'), g.seed)
  }
})
