const quiet = { intensity: 0, roll: 0, critical: false }

// Derive both signals from the server deadline. Entering a different room
// shouldn't restart the warning, even if it belongs to another time period.
export function deadlineEffects(game, now, reducedMotion = false) {
  if (!game?.deadline || game.tutorial || game.result) return quiet
  const seconds = (game.deadline - now) / 1000
  if (seconds >= 60) return quiet
  const t = Math.max(0, seconds)
  const rise = 1 - t / 60
  const final = Math.max(0, 1 - t / 15)
  const intensity = .6 * rise ** 1.2 + .4 * final * final * (3 - 2 * final)
  // An uneven, low-amplitude roll about the reticle leaves aiming and walking alone.
  const shake = Math.max(0, 1 - t / 10)
  const roll = reducedMotion || !shake ? 0 : shake * (
    .006 * Math.sin(22 * t) + .0035 * Math.sin(39 * t + 1) + .002 * Math.sin(58 * t)
  )
  return { intensity, roll, critical: seconds <= 10 }
}
