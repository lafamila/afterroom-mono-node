// All repeatable materials are made locally. Multiplying a neutral base by the
// room palette lets a seed change temperature without duplicating texture sets.
export const Tiles = { paper: 0, carpet: 1, ceiling: 2, wood: 3, metal: 4, glass: 5, stripe: 6, vinyl: 7 }
export const Signs = { A: 10, B: 11, C: 12, R: 13, room: 14, notice: 15, board: 16, names: 17 }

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

function plaque(ctx, label, room) {
  const light = '#f7f3d8'
  const dark = room.goal ? '#184d46' : '#23302d'
  ctx.fillStyle = dark
  ctx.fillRect(0, 0, 256, 256)
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.strokeStyle = light
  ctx.fillStyle = light
  ctx.lineWidth = 2
  ctx.strokeRect(10, 10, 236, 236)
  if (label === 'room') {
    ctx.font = 'bold 22px monospace'
    ctx.fillText('AFTERROOM', 128, 46)
    ctx.fillRect(30, 69, 196, 2)
    ctx.font = 'bold 102px monospace'
    ctx.fillText(String(room.id + 1).padStart(2, '0'), 128, 153, 190)
    ctx.font = 'bold 16px monospace'
    ctx.fillText(room.goal ? 'ASSEMBLY' : 'SECTION', 128, 218)
  } else if (label === 'notice') {
    // The tall poster is printed on the same canvas and stretched in-world.
    ctx.fillStyle = '#e8dfbf'
    ctx.fillRect(0, 0, 256, 256)
    ctx.fillStyle = '#a43724'
    ctx.fillRect(11, 10, 234, 34)
    ctx.font = 'bold 25px sans-serif'
    ctx.fillStyle = light
    ctx.fillText('NOTICE', 128, 28)
    ctx.fillStyle = '#3d3731'
    ctx.font = 'bold 22px sans-serif'
    ctx.fillText('STAY TOGETHER', 128, 65, 215)
    ctx.fillRect(20, 82, 216, 2)
    for (const x of [76, 128, 180]) {
      ctx.beginPath()
      ctx.arc(x, 108, 12, 0, Math.PI * 2)
      ctx.fill()
      ctx.fillRect(x - 13, 123, 26, 31)
      for (const side of [-1, 1]) {
        ctx.fillRect(x + side * 8 - 5, 153, 10, 23)
        ctx.fillRect(x + side * 19 - 4, 123, 8, 27)
      }
    }
    ctx.fillRect(20, 191, 216, 2)
    ctx.font = 'bold 17px monospace'
    ctx.fillText('CHECK EVERY DOOR', 128, 213)
    ctx.font = '12px monospace'
    ctx.fillText('FACILITIES  /  04', 128, 235)
  } else {
    ctx.font = 'bold 24px monospace'
    ctx.fillText(label === 'R' ? 'RETURN' : 'DOOR', 128, 48)
    ctx.font = 'bold 165px sans-serif'
    ctx.fillText(label, 128, 150)
  }
}

function sheet(size) {
  const element = document.createElement('canvas')
  element.width = element.height = size
  return element.getContext('2d', { willReadFrequently: true })
}

export function createSurfaces(gl) {
  const target = gl.TEXTURE_2D_ARRAY
  function array(unit, size, count) {
    const texture = gl.createTexture()
    gl.activeTexture(gl.TEXTURE0 + unit)
    gl.bindTexture(target, texture)
    gl.texStorage3D(target, 1 + Math.log2(size), gl.RGBA8, size, size, count)
    gl.texParameteri(target, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR)
    gl.texParameteri(target, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
    return texture
  }
  function put(ctx, index) {
    const n = ctx.canvas.width
    gl.texSubImage3D(target, 0, 0, 0, index, n, n, 1, gl.RGBA, gl.UNSIGNED_BYTE, ctx.canvas)
  }
  const tiles = array(0, 512, Object.keys(Tiles).length)
  const material = sheet(512)
  for (const index of Object.values(Tiles)) {
    tile(material, index)
    put(material, index)
  }
  gl.generateMipmap(target)
  const signs = array(1, 256, 23)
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
    gl.bindTexture(target, signs)
    put(print, layer - 10)
    dirty = true
  }
  return {
    room(room) {
      for (const name of ['A', 'B', 'C', 'R', 'room', 'notice']) {
        update(Signs[name], room.id + '/' + room.goal, () => plaque(print, name, room))
      }
    },
    board(text) {
      update(Signs.board, text, () => {
        print.fillStyle = '#faf3d5'
        print.font = 'bold 20px sans-serif'
        print.textAlign = 'left'
        print.textBaseline = 'top'
        print.setTransform(1, 0, 0, 1.6, 0, 0)
        let line = '', row = 0
        for (const ch of text) {
          if (ch === '\n' || print.measureText(line + ch).width > 245) {
            print.fillText(line, 4, 6 + row++ * 25)
            line = ''
          }
          if (ch !== '\n') line += ch
          if (row >= 6) break
        }
        print.fillText(line, 4, 6 + row * 25)
        print.resetTransform()
      })
    },
    name(index, name) {
      if (index >= 16) return
      update(Signs.names + index, name, () => {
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
      gl.bindTexture(target, signs)
      gl.generateMipmap(target)
      dirty = false
    },
    dispose() {
      gl.deleteTexture(tiles)
      gl.deleteTexture(signs)
    },
  }
}
