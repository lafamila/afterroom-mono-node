// Offline only. Decode the source sheets with the same FFmpeg used for room tiles.
import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { crc32, deflateSync } from 'node:zlib'

export function readPng(file) {
  const png = readFileSync(file)
  const width = png.readUInt32BE(16), height = png.readUInt32BE(20)
  const data = execFileSync('ffmpeg', [
    '-v', 'error', '-nostdin', '-i', file instanceof URL ? fileURLToPath(file) : file,
    '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'rgba', '-',
  ], { maxBuffer: width * height * 4 + 1024 })
  if (data.length !== width * height * 4) throw new Error('Invalid sprite source: ' + file)
  return { width, height, data }
}

function chunk(name, bytes) {
  const out = Buffer.alloc(12 + bytes.length)
  out.writeUInt32BE(bytes.length)
  out.write(name, 4)
  bytes.copy(out, 8)
  out.writeUInt32BE(crc32(out.subarray(4, -4)), out.length - 4)
  return out
}

// A zero pixel is transparent. The other pixels are 0xRRGGBB or palette indices.
export function writePng(file, width, height, pixels, palette = null) {
  if (pixels.length !== width * height) throw new RangeError('Invalid pixel count')
  const header = Buffer.alloc(13)
  header.writeUInt32BE(width)
  header.writeUInt32BE(height, 4)
  header[8] = 8
  header[9] = palette ? 3 : 6
  const parts = [Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', header)]
  if (palette) {
    if (!palette.length || palette.length > 256) throw new RangeError('Invalid palette size')
    const colors = Buffer.alloc(palette.length * 3)
    palette.forEach((rgb, i) => colors.writeUIntBE(rgb, i * 3, 3))
    parts.push(chunk('PLTE', colors), chunk('tRNS', Buffer.of(0)))
  }
  const data = Buffer.alloc((1 + width * (palette ? 1 : 4)) * height)
  let p = 0
  for (let y = 0; y < height; y++) {
    p++ // PNG filter 0
    for (let x = 0; x < width; x++) {
      const color = pixels[y * width + x]
      if (palette) {
        if (color >= palette.length) throw new RangeError('Unknown palette index')
        data[p++] = color
      } else {
        data[p++] = color >> 16
        data[p++] = color >> 8
        data[p++] = color
        data[p++] = color ? 255 : 0
      }
    }
  }
  parts.push(chunk('IDAT', deflateSync(data, { level: 9 })), chunk('IEND', Buffer.alloc(0)))
  writeFileSync(file, Buffer.concat(parts))
}
