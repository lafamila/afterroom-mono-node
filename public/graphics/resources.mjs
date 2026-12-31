// WebGL returns null on allocation failure, including while a context is lost.
// Most subsequent calls require a live object and would throw a WebIDL TypeError.
export function allocated(resource) {
  if (!resource) throw new Error('그래픽 자원을 준비하지 못했습니다.')
  return resource
}
