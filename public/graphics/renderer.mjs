import { createScene } from '../scene.mjs'

// Scene resources belong to one WebGL generation. Gameplay state, controls and
// the current camera outlive it, even when a failed canvas must be replaced.
export function createRenderer(initial, { replace, status }) {
  let canvas = initial
  let compact = navigator.maxTouchPoints > 0 || matchMedia('(pointer:coarse), (max-width:760px)').matches
  let active = false, lost = false, loading, current, timer
  let retryUsed = false

  function listen() {
    canvas.addEventListener('webglcontextlost', contextLost)
    canvas.addEventListener('webglcontextrestored', contextRestored)
  }
  listen()

  function discard() {
    clearTimeout(timer)
    loading?.abort()
    loading = null
    if (!lost) current?.dispose()
    current = null
  }

  function contextLost(event) {
    event.preventDefault()
    lost = compact = true
    discard()
    if (!active) return
    status('recovering')
    // Give WebKit time to restore in place before trying a fresh surface.
    retryAfter(4000)
  }

  function contextRestored() {
    if (!lost) return
    lost = false
    clearTimeout(timer)
    if (active) void load()
  }

  function retryAfter(ms) {
    if (retryUsed) return status('failed')
    timer = setTimeout(restart, ms)
  }

  function restart() {
    if (!active) return
    retryUsed = true
    compact = true
    discard()
    canvas.removeEventListener('webglcontextlost', contextLost)
    canvas.removeEventListener('webglcontextrestored', contextRestored)
    const next = canvas.cloneNode(false)
    next.width = 300
    next.height = 150
    canvas.replaceWith(next)
    canvas = next
    lost = false
    listen()
    replace(canvas)
    status('recovering')
    void load()
  }

  function failed(error) {
    if (!active || lost) return
    console.warn('Afterroom renderer:', error.message)
    discard()
    status('recovering')
    retryAfter(400)
  }

  async function load() {
    if (!active || current || loading || lost) return
    const task = new AbortController()
    loading = task
    canvas.dataset.graphics = compact ? 'compact' : 'standard'
    // The driver may be back while a model request is still stalled.
    timer = setTimeout(() => {
      if (loading === task) failed(new Error('게임 화면 준비 시간이 초과됐습니다.'))
    }, 30000)
    try {
      const scene = await createScene(canvas, { compact, signal: task.signal })
      if (loading !== task) return
      clearTimeout(timer)
      current = scene
      loading = null
      status('ready')
    } catch (error) {
      if (loading !== task) return
      failed(error)
    }
  }

  return {
    get scene() { return current },
    start() {
      active = true
      retryUsed = false
      if (lost) restart()
      else if (current) status('ready')
      else void load()
    },
    restart,
    failed,
    stop(keepScene = false) {
      active = false
      // A room switch can reuse the uploaded meshes. We still abort partial
      // loads and release the drawing buffer. Context loss invalidates both.
      if (!keepScene || !current) discard()
      canvas.width = 300
      canvas.height = 150
      status('idle')
    },
  }
}
