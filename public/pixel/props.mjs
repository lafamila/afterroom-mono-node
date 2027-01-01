// The atlas has two banks of 25 cells. Each sprite starts at its cell's
// top left. The last number is the distance from its floor point to its base.
const sprites = {
  chalk:       [0, 20, 19, 4],
  spray:       [1, 12, 22, 3],
  lamp:        [2, 20, 44, 5],
  fridge:      [3, 34, 47, 7],
  radio:       [4, 23, 17, 4],
  notebook:    [5, 21, 15, 6],
  board:       [6, 58, 48, 5],
  clock:       [7, 18, 19, 3],
  chair:       [8, 24, 28, 6],
  cabinet:     [9, 32, 40, 7],
  mobile:      [10, 13, 22, 3],
  phone:       [11, 32, 36, 6],
  cabinetOpen: [12, 32, 40, 7],
  sprayEmpty:  [13, 12, 15, 3],
}
const powered = { lamp:14, fridge:15, radio:16, clock:17 }

function sprite(item) {
  if (item.kind === 'cabinet' && item.open) return sprites.cabinetOpen
  if (item.kind === 'spray' && item.remaining === 0) return sprites.sprayEmpty
  return sprites[item.kind]
}

export function propBounds(item) {
  const [, width, height, below] = sprite(item)
  return { width, height, below }
}

export function drawProp(ctx, image, item, past, x, y, scale = 1) {
  const [base, width, height, below] = sprite(item)
  let index = item.on && powered[item.kind] || base
  if (item.kind === 'phone' && item.ringing) index = 18
  if (item.kind === 'board' && Number.isInteger(item.entries) && item.entries > 0 && item.entries <= 6)
    index = 18 + item.entries
  const sx = index % 5 * 64, sy = (Math.floor(index / 5) + (past ? 5 : 0)) * 52
  const left = Math.round(x - width * scale / 2), top = Math.round(y - (height - below) * scale)
  const smoothing = ctx.imageSmoothingEnabled
  ctx.imageSmoothingEnabled = false
  ctx.drawImage(image, sx, sy, width, height, left, top, Math.round(width * scale), Math.round(height * scale))
  if (item.kind === 'cabinet' && item.open && item.content) {
    // Seat the object behind the front lip, keeping the top of the drawer visible.
    const bounds = propBounds(item.content)
    const size = Math.min(1, 21 / bounds.width, 16 / bounds.height)
    const floor = top + (16 - bounds.below * size) * scale
    drawProp(ctx, image, item.content, past, x, floor, scale * size)
    ctx.drawImage(image, sx, sy + 14, width, 3, left, top + Math.round(14 * scale),
      Math.round(width * scale), Math.round(3 * scale))
  }
  ctx.imageSmoothingEnabled = smoothing
}
