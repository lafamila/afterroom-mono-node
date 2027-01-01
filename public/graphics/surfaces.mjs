import { allocated } from './resources.mjs'
import { emotes } from '../emotes.mjs'

// All repeatable materials are made locally. Multiplying a neutral base by the
// room palette lets a seed change temperature without duplicating texture sets.
export const Tiles = { paper: 0, carpet: 1, ceiling: 2, wood: 3, metal: 4, glass: 5, stripe: 6, vinyl: 7 }
// Six explorers including the local player. Only remote names need a texture.
export const nameCount = 5
export const TextLayer = { board: 10, names: 11, emotes: 11 + nameCount }

export function randomFrom(seed) {
  let x = (seed | 0) || 109
  return () => {
    x ^= x << 13
    x ^= x >>> 17
    x ^= x << 5
    return (x >>> 0) / 4294967296
  }
}

function noise(ctx, random, amplitude) {
  const n = ctx.canvas.width
  const image = ctx.getImageData(0, 0, n, n)
  const data = image.data
  for (let i = 0; i < data.length; i += 4) {
    const value = (random() - .5) * amplitude
    for (let channel = i; channel < i + 3; channel++) data[channel] += value
  }
  ctx.putImageData(image, 0, 0)
}

function mottling(ctx, random, amount) {
  for (let i = 0; i < amount; i++) {
    const x = random() * 512, y = random() * 512
    const radius = random() * 45 + 3
    const g = ctx.createRadialGradient(x, y, 0, x, y, radius)
    g.addColorStop(0, 'rgba(61,36,8,.085)')
    g.addColorStop(1, 'rgba(61,36,8,0)')
    ctx.fillStyle = g
    ctx.fillRect(x - radius, y - radius, radius * 2, radius * 2)
  }
}

function tile(ctx, type) {
  const random = randomFrom(7318045 + type * 11)
  const fill = (color, x, y, w, h) => {
    ctx.fillStyle = color
    ctx.fillRect(x, y, w, h)
  }
  fill('#eeeeee', 0, 0, 512, 512)
  if (type === Tiles.paper) {
    // Faded leaf-and-chevron stamp in a repeating 1970s wallpaper pattern.
    ctx.lineWidth = 2.4
    for (let row = -1; row <= 8; row++) {
      for (let column = -1; column <= 8; column++) {
        ctx.save()
        ctx.translate(column * 64 + (row % 2) * 32, row * 64)
        ctx.strokeStyle = '#d0ccc2'
        ctx.beginPath()
        ctx.moveTo(-32, 31)
        ctx.bezierCurveTo(-30, 10, -6, -4, 0, -33)
        ctx.bezierCurveTo(6, -4, 30, 10, 32, 31)
        ctx.stroke()
        for (const direction of [-1, 1]) {
          ctx.scale(direction, 1)
          ctx.fillStyle = '#d8d3ce'
          for (let y = -6; y <= 24; y += 13) {
            ctx.beginPath()
            ctx.moveTo(2, y + 19)
            ctx.bezierCurveTo(1, y + 10, 8, y + 3, 11, y)
            ctx.quadraticCurveTo(12, y + 12, 2, y + 19)
            ctx.fill()
          }
        }
        ctx.restore()
      }
    }
    for (let x = 0; x < 512; x += 128) {
      fill('rgba(70,45,5,.18)', x, 0, 1, 512)
      fill('rgba(255,255,255,.32)', x + 1, 0, 1, 512)
    }
    mottling(ctx, random, 170)
    noise(ctx, random, 19)
  } else if (type === Tiles.carpet) {
    for (let i = 0; i < 76000; i++) {
      const x = random() * 512, y = random() * 512
      const horizontal = (Math.floor(x / 128) + Math.floor(y / 128)) % 2
      fill(random() < .5 ? 'rgba(75,47,12,.19)' : 'rgba(255,255,255,.45)', x, y, horizontal ? 5 : 1, horizontal ? 1 : 5)
    }
    mottling(ctx, random, 290)
    noise(ctx, random, 75)
  } else if (type === Tiles.ceiling) {
    for (let i = 0; i < 10050; i++) {
      fill('rgba(26,26,25,.24)', random() * 512, random() * 512, 1.6, random() * 4.3)
    }
    const trim = [
      { offset: 0, value: '#68685d', width: 10 },
      { offset: 1, value: '#c9c9bf', width: 7 },
      { offset: 2, value: '#f8f8eb', width: 5 },
    ]
    for (const edge of [0, 256]) {
      for (const { offset, value, width } of trim) {
        fill(value, edge + offset, 0, width, 512)
        fill(value, 0, edge + offset, 512, width)
      }
    }
    mottling(ctx, random, 88)
    noise(ctx, random, 13)
  } else if (type === Tiles.wood) {
    for (let i = 0; i < 720; i++) {
      const x = random() * 512, y = random() * 1024 - 512
      ctx.strokeStyle = 'rgba(50,21,1,' + random() * .19 + ')'
      ctx.lineWidth = .3 + random() * 2.1
      ctx.beginPath()
      ctx.moveTo(x, y)
      ctx.bezierCurveTo(x - random() * 14, y + 232, x + random() * 11, y + 300, x, y + 569)
      ctx.stroke()
    }
    noise(ctx, random, 22)
  } else if (type === Tiles.metal) {
    mottling(ctx, random, 210)
    for (let i = 0; i < 750; i++) {
      fill('rgba(99,77,23,.1)', random() * 512, random() * 512, 1, random() * 24)
    }
    noise(ctx, random, 20)
  } else if (type === Tiles.glass) {
    const gradient = ctx.createLinearGradient(0, 0, 512, 400)
    for (const [offset, value] of [[0, '#687879'], [.5, '#fff'], [.58, '#d6e5df'], [1, '#879490']]) {
      gradient.addColorStop(offset, value)
    }
    ctx.fillStyle = gradient
    ctx.fillRect(0, 0, 512, 512)
    for (let x = -512; x < 1024; x += 48) {
      ctx.strokeStyle = '#676b62'
      ctx.lineWidth = 1.8
      ctx.beginPath()
      ctx.moveTo(x, 0)
      ctx.lineTo(x + 512, 512)
      ctx.moveTo(x, 0)
      ctx.lineTo(x - 512, 512)
      ctx.stroke()
    }
    noise(ctx, random, 18)
  } else if (type === Tiles.stripe) {
    for (let x = 0; x < 512; x += 32) {
      fill('#dbdbd8', x, 0, 20, 512)
      fill('#c8c6bd', x + 2, 0, 2, 512)
      fill('#c8c6bd', x + 16, 0, 2, 512)
    }
    mottling(ctx, random, 180)
    noise(ctx, random, 17)
  } else if (type === Tiles.vinyl) {
    for (let x = 0; x < 512; x += 128) {
      for (let y = 0; y < 512; y += 128) {
        fill((x + y) % 256 ? '#dddcd0' : '#f4f4e8', x, y, 128, 128)
        fill('#a09d94', x, y, 2, 128)
        fill('#a09d94', x, y, 128, 2)
      }
    }
    mottling(ctx, random, 135)
    noise(ctx, random, 27)
  }
}

// A fixed journal emblem, never a preview of the explorers' actual notes or route.
const chalkDigits = [
  '',
  'M3 10 14 1 12 36 M3 37 22 36',
  'M1 9 Q7 -3 17 2 Q27 8 15 20 L1 36 23 35',
  'M2 3 Q13 1 21 2 L10 16 C30 14 25 41 4 35 L1 33',
  'M13 1 1 23 24 22 M18 9 17 37',
  'M22 2 5 3 3 17 C25 8 30 34 13 36 Q5 38 1 33',
  'M19 1 C5 6 -2 24 5 33 C13 42 26 34 22 23 Q18 13 4 20',
]

function chalkJournal(ctx, count) {
  const random = randomFrom(95158)
  ctx.save()
  // Compensate for the wide writing surface sharing a square atlas with names.
  ctx.scale(1, 1.58 / .95)
  ctx.lineJoin = ctx.lineCap = 'round'
  ctx.strokeStyle = '#fffcec'
  function line(path, width = 2.6) {
    const mark = new Path2D(path)
    ctx.lineWidth = width
    ctx.globalAlpha = .89
    ctx.stroke(mark)
    ctx.save()
    ctx.translate(random()*2.8 - 1.4, random()*2.8 - 1.4)
    ctx.globalAlpha = .44
    ctx.stroke(mark)
    ctx.restore()
  }

  // A bent spine and dog-eared page, with connected rooms and pencil marks.
  line('M9 22 Q39 10 79 21 Q108 7 147 16 L151 121 Q110 116 83 130 Q45 119 12 131 Z M79 21 83 130', 3)
  line('M5 31 8 137 Q45 126 82 136 Q117 123 156 127 L153 22', 1.8)
  line('M23 36 51 32 52 54 22 56 Z M40 85 67 84 66 105 41 107 Z M36 56 37 71 54 70 54 85')
  line('M52 44 64 43 65 64 95 63 M95 38 125 34 136 45 136 72 95 76 Z M125 34 124 46 136 45', 2.2)
  line('M103 53 126 51 M104 61 118 60 M96 91 136 87 M97 101 128 97 M98 110 115 108', 2)
  line('M22 98 28 91 M23 105 32 95 M28 109 33 104', 1.6)

  // A small bust and a handwritten numeral count the people who left a copy.
  line('M226 36 C193 15 157 54 168 87 C179 122 235 117 246 78 C251 55 236 35 212 31', 2)
  line('M191 55 C183 55 180 71 190 72 C201 74 202 55 191 55 Z M176 90 Q179 75 192 77 Q201 76 205 88 Z', 2.8)
  ctx.translate(213, 51)
  line(chalkDigits[count], 3.8)
  ctx.restore()
}

function sheet(size) {
  const element = document.createElement('canvas')
  element.width = element.height = size
  return allocated(element.getContext('2d', { willReadFrequently: true }))
}

export function createSurfaces(gl, compact = false) {
  const tiles = allocated(gl.createTexture())
  let textAtlas
  try {
    textAtlas = allocated(gl.createTexture())
    return paintSurfaces(gl, compact, tiles, textAtlas)
  } catch (error) {
    gl.deleteTexture(tiles)
    if (textAtlas) gl.deleteTexture(textAtlas)
    throw error
  }
}

function paintSurfaces(gl, compact, tiles, textAtlas) {
  const target = gl.TEXTURE_2D_ARRAY
  function array(texture, unit, size, count) {
    gl.activeTexture(gl.TEXTURE0 + unit)
    gl.bindTexture(target, texture)
    gl.texStorage3D(target, 1 + Math.log2(size), gl.RGBA8, size, size, count)
    gl.texParameteri(target, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR)
    gl.texParameteri(target, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
  }
  function put(ctx, index) {
    const n = ctx.canvas.width
    gl.texSubImage3D(target, 0, 0, 0, index, n, n, 1, gl.RGBA, gl.UNSIGNED_BYTE, ctx.canvas)
  }
  const tileSize = compact ? 256 : 512
  array(tiles, 0, tileSize, Object.keys(Tiles).length)
  const material = sheet(tileSize)
  material.scale(tileSize / 512, tileSize / 512)
  for (const index of Object.values(Tiles)) {
    tile(material, index)
    put(material, index)
  }
  gl.generateMipmap(target)
  // Free the temporary canvas backing store, especially on mobile WebKit.
  material.canvas.width = material.canvas.height = 1
  array(textAtlas, 1, 256, TextLayer.emotes - TextLayer.board + emotes.length)
  gl.texParameteri(target, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
  gl.texParameteri(target, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
  const print = sheet(256)
  let dirty = false
  const labels = new Map()
  function update(layer, text, paint) {
    if (labels.get(layer) === text) return
    labels.set(layer, text)
    print.clearRect(0, 0, 256, 256)
    paint()
    gl.activeTexture(gl.TEXTURE1)
    gl.bindTexture(target, textAtlas)
    put(print, layer - TextLayer.board)
    dirty = true
  }
  // One immutable layer per signal. All explorers can share the same glyphs.
  for (const [i, emote] of emotes.entries()) {
    update(TextLayer.emotes + i, emote.kind, () => {
      print.save()
      print.textAlign = 'left'
      print.textBaseline = 'middle'
      const long = emote.label.length > 6
      print.font = '800 ' + (long ? 22 : 29) + 'px Pretendard, sans-serif'
      const width = Math.min(181, print.measureText(emote.label).width)
      const x = (256 - width - 70) / 2
      print.beginPath()
      print.roundRect(x, 88, width + 70, 62, 15)
      print.fillStyle = '#100f0cef'
      print.fill()
      print.strokeStyle = emote.color
      print.lineWidth = 3
      print.stroke()
      print.fillStyle = emote.color
      print.beginPath()
      print.moveTo(116, 149)
      print.lineTo(140, 149)
      print.lineTo(128, 161)
      print.fill()
      print.fillStyle = '#fffaf0'
      print.fillText(emote.label, x + 54, 121, width)
      print.translate(x + 10, 101)
      print.scale(1.13, 1.13)
      print.lineWidth = 2.6
      print.lineCap = print.lineJoin = 'round'
      print.stroke(new Path2D(emote.path))
      print.restore()
    })
  }
  return {
    board(entries) {
      update(TextLayer.board, entries, () => chalkJournal(print, entries))
    },
    name(index, name) {
      if (index >= nameCount) return
      update(TextLayer.names + index, name, () => {
        print.fillStyle = '#15211cdc'
        print.fillRect(0, 0, 256, 256)
        print.fillStyle = '#fffbd9'
        print.textAlign = 'center'
        print.textBaseline = 'middle'
        print.font = 'bold 32px sans-serif'
        print.fillText(name, 128, 129, 240)
        print.resetTransform()
      })
    },
    flush() {
      if (!dirty) return
      gl.activeTexture(gl.TEXTURE1)
      gl.bindTexture(target, textAtlas)
      gl.generateMipmap(target)
      dirty = false
    },
    dispose() {
      print.canvas.width = print.canvas.height = 1
      gl.deleteTexture(tiles)
      gl.deleteTexture(textAtlas)
    },
  }
}
