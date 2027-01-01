// Frame geometry is shared with the offline sheet packer. Each pair uses
// one floor point. Padding absorbs differences in the two illustrations.
const sizes = {
  chalk:[22,22,4], spray:[13,26,3], lamp:[33,49,5], fridge:[41,56,7],
  radio:[27,28,4], notebook:[22,22,6], board:[64,53,5], clock:[20,24,3],
  chair:[23,31,6], cabinet:[38,44,7], mobile:[14,26,3], phone:[34,33,5],
  cabinetOpen:[38,48,7], sprayEmpty:[11,17,3],
}
const names = [...Object.keys(sizes), 'lampOn', 'fridgeOn', 'radioOn', 'clockOn', 'phoneRing',
  'board1', 'board2', 'board3', 'board4', 'board5', 'board6']
const columns = 5, cell = 64
const frames = Object.fromEntries(names.map((name, i) => {
  const [width,height,below] = sizes[name.replace(/On$|Ring$|\d$/, '')]
  return [name, { x:i % columns * cell, y:Math.floor(i / columns) * cell, width, height, below }]
}))
export const propAtlas = { frames, width:columns * cell, bankHeight:Math.ceil(names.length / columns) * cell }

function sprite(item) {
  const { kind, entries } = item
  if (kind === 'cabinet' && item.open) return frames.cabinetOpen
  if (kind === 'spray' && item.remaining === 0) return frames.sprayEmpty
  if (kind === 'phone' && item.ringing) return frames.phoneRing
  if (kind === 'board' && Number.isInteger(entries) && entries >= 1 && entries <= 6)
    return frames['board' + entries]
  return (item.on && frames[kind + 'On']) || frames[kind]
}

export function propBounds(item) {
  const { width, height, below } = sprite(item)
  return { width, height, below }
}

// Keep the full illustration inside the guide, dialogue and inventory frames.
export function drawPropPortrait(ctx, image, item, past) {
  const { width, height, below } = sprite(item)
  const { width:w, height:h } = ctx.canvas
  const fit = Math.min((w-5)/width, (h-5)/height)
  const scale = fit >= 2 ? Math.floor(fit) : fit
  drawProp(ctx, image, item, past, w/2, h/2 + (height/2-below)*scale, scale)
}

export function drawProp(ctx, image, item, past, x, y, scale = 1) {
  const { x:sx, y:row, width, height, below } = sprite(item)
  const sy = row + (past ? propAtlas.bankHeight : 0)
  const left = Math.round(x - width * scale / 2), top = Math.round(y - (height - below) * scale)
  const dw = Math.round(width * scale)
  const smoothing = ctx.imageSmoothingEnabled
  ctx.imageSmoothingEnabled = false
  ctx.drawImage(image, sx, sy, width, height, left, top, dw, Math.round(height * scale))
  if (item.kind === 'cabinet' && item.open && item.content) {
    // The projecting drawer is left of centre. Seat the item behind its rim.
    const lip = past ? 18 : 16
    const bounds = propBounds(item.content)
    const size = Math.min(1, 17 / bounds.width, lip / bounds.height)
    const floor = top + (lip + 2 - bounds.below * size) * scale
    drawProp(ctx, image, item.content, past, x - 4 * scale, floor, scale * size)
    ctx.drawImage(image, sx, sy + lip, width, 3, left, top + Math.round(lip * scale), dw, Math.round(3 * scale))
  }
  ctx.imageSmoothingEnabled = smoothing
}
