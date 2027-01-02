// This order is part of the seed format. The journal draws the same plans
// at a representative size without receiving the current room or seed.
export const roomShapes = Object.freeze(['rect', 'cross', 'left', 'top'])

export function floor(w, d, shape) {
  const full = { x:0, z:0, w, d }
  // The horizontal span touches both side walls, the vertical one both ends.
  switch (shape) {
    case 'cross': return [{...full,d:5},{...full,w:5}]
    case 'left': return [{...full,d:6},{...full,x:1,w:w-2}]
    case 'top': return [{...full,z:1,d:d-2},{...full,w:5}]
    default: return [full]
  }
}
