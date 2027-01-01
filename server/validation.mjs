import { isDeepStrictEqual } from 'node:util'
import { createMap, doorLimit, objectLimit, roomLimit } from '../public/journal-map.mjs'

export function requireRule(ok, message, status = 400) {
  if (!ok) throw Object.assign(new Error(message), { status })
}

// The local loader can repair damaged saves. Never silently publish a repaired
// copy, or allow a peer to send an unbounded number of paths to the renderer.
export function journalSnapshot(input) {
  const invalid = '탐사일지 형식을 확인하세요.'
  requireRule(Array.isArray(input?.rooms) && Array.isArray(input.links), invalid)
  requireRule(input.links.length <= roomLimit * (objectLimit + doorLimit), '공유할 연결이 너무 많습니다.')
  const { data } = createMap(input)
  requireRule(isDeepStrictEqual(input, data) &&
    data.rooms.every(r => Math.abs(r.x) <= 1e6 && Math.abs(r.y) <= 1e6), invalid)
  return data
}
