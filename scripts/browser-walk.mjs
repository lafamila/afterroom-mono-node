// Walk via the public movement endpoint, without any server-side test hooks.
// Navigation helpers keep the tests independent of frame pacing under SwiftShader.
export const state = (page) => page.evaluate(() => fetch('/api/state').then((r) => r.json()))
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
