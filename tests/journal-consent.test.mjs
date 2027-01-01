import test from 'node:test'
import assert from 'node:assert/strict'
import { createSharing } from '../public/journal-sharing.mjs'

function tab(t) {
  const nodes = new Map(), posts = []
  const $ = id => {
    if (!nodes.has(id)) nodes.set(id, Object.assign(new EventTarget(), {
      querySelector: () => ({}),
      append(child) { child.parentElement = this },
    }))
    return nodes.get(id)
  }
  globalThis.window = new EventTarget()
  const session = 'match-1', peer = { id:'peer', name:'서윤' }
  let open = false, hold
  const sharing = createSharing({
    $, journal:{ show() { open = true; return { cursor:null, receive() {} } }, data:{ rooms:[] } },
    active:() => !open && !$('dialog').open, showOverlay: fn => fn(), close() { open = false },
    toast() {}, audio:{ play() {} },
    request(path, body) {
      assert.equal(path, '/api/journal')
      posts.push(body)
      const response = hold?.promise
      hold = null
      return response ?? Promise.resolve({ session, revision:0, cursor:null })
    },
  })
  t.after(() => {
    sharing.stop()
    delete globalThis.window
  })
  const update = phase => sharing.update({ started:50, sharing:phase ? { session, phase, peer } : null }, 'me')
  update(null)
  return {
    $, posts, update, invite:() => sharing.interact(peer), cancel:() => $('request-close').onclick(),
    accept:() => $('request-accept').onclick(), open:() => open,
    delay() {
      const gate = hold = Promise.withResolvers()
      return () => gate.resolve({ session })
    },
  }
}

test('a second tab observing a live session cannot publish its own notes', t => {
  const { update, posts, open } = tab(t)
  update('sent')
  update('live')
  assert.equal(open(), false)
  assert.deepEqual(posts, [])
})

test('an explorer with the personal notebook open can still receive and accept a request', async t => {
  const { $, update, accept, open, posts } = tab(t)
  $('dialog').open = true
  $('journal').classList = { contains:() => false }
  update('received')
  assert.equal($('journal-request').parentElement, $('dialog'))
  assert.deepEqual(posts, [])
  await accept()
  update('live')
  assert.equal(open(), true)
  assert.deepEqual(posts.map(p => p.type), ['accept','sync'])
})

test('cancelling consent prevents a simultaneous acceptance from starting sync', async t => {
  const { invite, update, delay, cancel, posts, open } = tab(t)
  await invite()
  update('sent')
  const release = delay()
  const closing = cancel()
  update('live')
  release()
  await closing
  assert.equal(open(), false)
  assert.deepEqual(posts.map(p => p.type), ['invite','close'])
})

test('an invitation response arriving after cancellation cannot restore consent', async t => {
  const { invite, delay, update, cancel, posts } = tab(t)
  const release = delay()
  const inviting = invite()
  update('sent')
  await cancel()
  release()
  await inviting
  update('live')
  assert.ok(!posts.some(p => p.type === 'sync'))
})

test('a page restored from the back-forward cache cannot reuse a shared view or pending consent', async t => {
  const { update, accept, open, posts, delay } = tab(t)
  update('received')
  const release = delay()
  const approving = accept()
  window.dispatchEvent(new Event('pagehide'))
  release()
  await approving
  update('live')
  assert.equal(open(), false)
  assert.ok(!posts.some(p => p.type === 'sync'))
})

test('navigating away closes the shared page and stops cursor updates', async t => {
  const { update, accept, open, posts } = tab(t)
  update('received')
  await accept()
  update('live')
  assert.equal(open(), true)
  window.dispatchEvent(new Event('pagehide'))
  update('live')
  assert.equal(open(), false)
  assert.deepEqual(posts.map(p => p.type), ['accept','sync','close'])
})
