// Walk via the public movement endpoint, without any server-side test hooks.
// Navigation helpers keep the tests independent of frame pacing under SwiftShader.
export const state = (page) => page.evaluate(() => fetch('/api/state').then((r) => r.json()))

// Exercise the launch UI in this test page without changing the public build.
export function previewPixelMenu(page) {
  return page.addInitScript(() => {
    document.addEventListener('readystatechange', () => {
      document.getElementById('shell').dataset.pixelMenu = 'true'
    }, { once:true })
  })
}

// A delayed browser response while holding a key can carry the camera past
// the target. Release it before checking the position acknowledged by the game.
export async function moveUntil(page, key, until) {
  let me
  for (let i = 0; i < 40; i++) {
    await page.keyboard.press(key, { delay: 120 })
    const snapshot = await page.waitForResponse('**/api/state')
    me = (await snapshot.json()).game.me
    if (until(me)) return
  }
  throw new Error('Blocked moving ' + key + ' at ' + [me.x, me.z, me.yaw].join(', '))
}

export async function approachSpray(page) {
  await moveUntil(page, 'w', (me) => me.z <= 2.25)
  await moveUntil(page, 'd', (me) => me.x >= 2.15)
  await page.waitForFunction(() => document.getElementById('hint').textContent.includes('들기'))
}

export async function act(page, type, fields = {}) {
  const response = await page.request.post(new URL('/api/action', page.url()).href, {
    data: { type, ...fields },
    headers: { origin: new URL(page.url()).origin },
  })
  const next = await response.json()
  if (!response.ok()) throw new Error(type + ' ' + next.error)
  return next
}
export async function walkTo(page, x, z) {
  let { game } = await state(page)
  for (let i = 0; i < 16; i++) {
    const dx = x - game.me.x,
      dz = z - game.me.z
    const dist = Math.hypot(dx, dz)
    if (dist < 0.02) return game
    const scale = Math.min(1, 1.8 / dist)
    await page.waitForTimeout(345)
    game = (await act(page, 'move', { dx: dx * scale, dz: dz * scale, yaw: Math.atan2(dx, -dz), run: true }))
      .game
  }
  throw new Error('Blocked in room ' + game.room.id + ' heading to ' + x + ',' + z)
}
export async function reloadGame(page) {
  await page.reload()
  await page.waitForFunction(() => document.getElementById('view').width !== 300)
}
