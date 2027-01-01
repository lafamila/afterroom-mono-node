"""Bake the game's existing Blender meshes into the orthographic pixel atlas.

Run python3 modeling/pixel_props.py. The input is the same indexed triangle data
as WebGL. No image library, Blender installation or source scene write required.
"""
import colorsys
from collections import Counter
import json
from math import cos, radians, sin
from pathlib import Path
from struct import pack
import zlib

PUBLIC = Path(__file__).resolve().parents[1] / 'public'
# Width, height, horizontal turn, elevation. Props are deliberately sized for
# recognition at one logical pixel. One floor metre projects to 32 by 24 pixels.
VIEWS = {
    'chalk': (20, 19, -8, 34), 'spray': (12, 22, -6, 22),
    'lamp': (20, 44, 0, 23), 'fridge': (34, 47, -14, 24),
    'radio': (23, 17, -8, 19), 'notebook': (21, 15, -12, 56),
    'board': (58, 48, 0, 21), 'clock': (18, 19, -4, 13),
    'chair': (24, 28, -18, 29), 'cabinet': (32, 40, -8, 24),
    'mobile': (13, 22, -5, 14), 'phone': (32, 36, -7, 34),
    'cabinetOpen': (32, 40, -8, 24), 'sprayEmpty': (12, 15, -6, 22),
}

# Each material has six steps, from deep shadow to a sunlit edge. The same
# ink and palette are used in both periods, with no alpha blending or dither.
RAMPS = {
    '012345': '241c29 3b303c 545061 72727a a3a19a ded3b0',
    'abcdef': '43232b 663436 904633 b95f37 e18c48 fdb867',
    'ghijkl': '67342c 94522e c37b35 f0aa44 ffda73 fff4b8',
    'mnopqr': '624139 906049 bb8552 dbaf72 f1d69a fff5d2',
    'stuvwx': '29323c 424750 62646b 8c9389 bec7ac e7efd7',
    'ABCDEF': '11323a 145354 147972 33aa93 77d7ab bbf8bd',
    'GHIJKL': '632031 922431 cc3530 f35c35 ff9150 ffc374',
    'MNOPQR': '293538 425048 64756a 8e9d80 bcc29b e6e7bc',
}
COLORS = {'.': '000000'}
for ramp, values in RAMPS.items():
    COLORS.update(zip(ramp, values.split()))


def material(rgb):
    hue, sat, light = colorsys.rgb_to_hsv(*rgb)
    if light < .23:
        ramp = '012345'
    elif .36 < hue < .56 and sat > .36:
        ramp = 'ABCDEF'
    elif .15 < hue < .46 and sat > .09:
        ramp = 'MNOPQR'
    elif sat < .17 or .46 < hue < .77:
        ramp = 'stuvwx'
    elif hue < .036 or hue > .77:
        ramp = 'GHIJKL'
    elif sat < .43:
        ramp = 'mnopqr'
    elif hue > .085:
        ramp = 'ghijkl'
    else:
        ramp = 'abcdef'
    return ramp, light * 4.7 - 1


def triples(values):
    return zip(*[iter(values)] * 3, strict=True)


def rasterize(data, width, height, turn, elevation):
    """Resolve subpixels by visible material, never by averaging their colours."""
    ca, sa = cos(radians(turn)), sin(radians(turn))
    cb, sb = cos(radians(elevation)), sin(radians(elevation))

    def project(x, y, z):
        z1 = ca*z - sa*x
        return ca*x + sa*z, sb*z1 - cb*y, cb*z1 + sb*y

    points = [project(*v) for v in triples(data['positions'])]
    normals = [project(*v) for v in triples(data['normals'])]
    xs, ys, _ = zip(*points)
    n = 4
    x0, y0 = min(xs), min(ys)
    sx, sy = (width-2)*n/(max(xs)-x0), (height-2)*n/(max(ys)-y0)
    verts = [(n+(x-x0)*sx, n+(y-y0)*sy, z*sx/n) for x, y, z in points]
    tones = [material(rgb) for rgb in triples(data['colors'])]
    samples = [None] * (width*height*n*n)
    depth = [-1e6] * len(samples)
    for a, b, c in triples(data['indices']):
        x, y, z = verts[a]
        bx, by, bz = verts[b]
        cx, cy, cz = verts[c]
        dx, dy, ex, ey = bx-x, by-y, cx-x, cy-y
        det = dx*ey - dy*ex
        if abs(det) < 1e-8:
            continue
        ramp, tone = tones[a]
        # Broad upper left key, dark side and underside, restrained edge light.
        nx, ny, nz = (sum(v)/3 for v in zip(normals[a], normals[b], normals[c]))
        light = -.60*nx - .91*ny + .53*nz
        color = ramp[max(0, min(5, round(tone + 1.85*light)))]
        for j in range(int(min(y, by, cy)), int(max(y, by, cy))+1):
            for i in range(int(min(x, bx, cx)), int(max(x, bx, cx))+1):
                u = ((i+.5-x)*ey - (j+.5-y)*ex) / det
                v = ((j+.5-y)*dx - (i+.5-x)*dy) / det
                if u < 0 or v < 0 or u+v > 1:
                    continue
                d = z + (bz-z)*u + (cz-z)*v
                index = j*width*n+i
                if d > depth[index]:
                    depth[index], samples[index] = d, color

    pixels = [['.'] * width for _ in range(height)]
    for y in range(1, height-1):
        for x in range(1, width-1):
            start = (y*width*n+x)*n
            votes = Counter(samples[start+j*width*n+i] for i in range(n) for j in range(n))
            if votes.pop(None, 0) <= n*n-3:
                pixels[y][x] = votes.most_common(1)[0][0]
    return pixels


def outline(pixels):
    for y, row in enumerate(pixels):
        for x, color in enumerate(row):
            if color in '.0':
                continue
            for i, j in ((x-1,y), (x+1,y), (x,y-1), (x,y+1)):
                if pixels[j][i] == '.':
                    pixels[j][i] = '0'


def stamp(pixels, x, y, *rows):
    """Pixel clusters replace details smaller than the projection's sample grid."""
    for j, row in enumerate(rows, y):
        for i, color in enumerate(row, x):
            if color != ' ':
                pixels[j][i] = color


def pocket(p, kind, past, active):
    if kind == 'mobile':
        if past:
            stamp(p, 1, 4, '0kllllllli0', 'krrkhhhkrqj', 'jCDg000hCBi')
        else:
            stamp(p, 1, 4, '34443333220', '32200000210', '32333333210')
        stamp(p, 2, 7, '000000000', '0FFFEFEB0', '0FBEFEEE0', '0BBDEEEE0', '0BBBBBBB0')
        stamp(p, 2, 12, 'DDsjjstII' if past else 'DD03430JJ')
        for y in (14, 16, 18):
            stamp(p, 2, y, 'qrAqrAqrA' if past else 'vw0vw0vw0',
                  'iBAiBAiBA' if past else '210210210')
    elif kind == 'spray':
        stamp(p, 4, 1, 'krqi' if past else 'LKKH', 'j0pi' if past else 'J0IH')
        if past:
            stamp(p, 1, 5, 'EDCCCCCBAA', 'lkkkjjjjii', 'EDCCCCCBAA', 'lkkkjjjjii',
                  'EDCCCCCBAA', 'rrqJqJqJpo', 'rrJqJqJppo', 'rJqJqJqppo',
                  'rrqqqqqppo', 'EDCCCCCBAA', 'EDCCCCCBAA', 'EDCCCCCBAA',
                  'DCCCCCCBAA', 'DCCCCCCBAA', 'kjjjjjjiii', 'BBBAAAAAA0')
        else:
            stamp(p, 1, 4, 'xxwwwvvvut', 'wwwwvvvuut', 'vuuttsttts', 'KJJIIIIHHG',
                  'LJIIIIIIHG', 'KJIIrIIIHG', 'KJIrrrIIHG', 'KJrIrIrIHG',
                  'KJIIrIIIHG', 'KJIIrIIIHG', 'KJIIIIIIHG', 'rrqqqqqppo',
                  'rpmmmpqppo', 'KJIIIIIIHG', 'JJIIIIHHHG', 'wwvvvvvuut')
    elif kind == 'chalk':
        if past:
            stamp(p, 3, 3, '  rxvKLovxxr', ' rxwvKLpvxxw', 'rxwvjJLovxxw', 'xwwveJLovxxw',
                  'xwwvdJLovxxw', 'wwwvdJLovxxw')
            stamp(p, 2, 10, 'jeeeeeeeeeeeh', 'bqrqrqrqrqppb',
                  'bqrBqBqBqpppb', 'bqBqBqBqppppb', 'baaaaaaaaaaab')
        else:
            stamp(p, 4, 3, '   xxv   xwv', 'rxvxwv  vxwv', 'xwuxwvrxvxwv',
                  'xwuxwuxwvxwu', 'xwuxwuxwuxwu', 'wwuwwuwwuwwu', 'vvuvvuvvuvvu')
            stamp(p, 3, 10, 'kjjjjjjjjjjjh', 'jBBBBBBBBBBBh',
                  'jBBxBBxBBxBBh', 'jBxBBxBBxBBBh', 'jAAAAAAAAAAAh')
        stamp(p, 3, 15, 'rxxxxxxxx', 'wwwvvvvvvwwww')
    elif kind == 'notebook':
        if past:
            stamp(p, 8, 4, '  k  ', ' klk ', 'klBll', ' lkk ', '  k  ')
            stamp(p, 15, 6, ' bbb', 'bkjcb', 'bccc', ' aaa')
            for y in (3, 7, 10):
                stamp(p, 1 if y > 3 else 2, y, 'lkki', ' hhh')
        else:
            stamp(p, 7, 4, 'rrrqqqqq', 'rccccccq', 'rrrrqqqq', '    pppp')
            stamp(p, 15, 3, ' 1', ' 1', ' 1', ' 1', ' 1', ' 1', '1', '1', '1', '1')
        stamp(p, 3, 11, 'rrqq', '   rqqqI', '       Iqqpp')
    elif kind == 'clock':
        if not past:
            stamp(p, 2, 1, 'LKKJ00jj00LKKJ', 'KJIIH0iih0KJII', 'JIIH0ggggi0JII')
        stamp(p, 5, 6, ' rr0rrr', 'rrrrrrqr', 'r0rrrrr0', 'rr0rr00q',
              'qrr0Grrq', 'qrrrqrrq', 'qqrrrqrr', 'qqqrqrqq', ' qqq0qq')
        stamp(p, 3, 10, '0q', 'qq')
        stamp(p, 13, 10, 'q0', 'qq')
        if active:
            stamp(p, 7, 3, 'DFFD', 'BBBB')
    elif kind == 'radio':
        if past:
            stamp(p, 2, 7, 'jrrrrrrrrrrrrrrrrh')
            for x in (2, 5, 8):
                stamp(p, x, 8, *(['DCA']*6))
            stamp(p, 11, 8, 'BjjjIjjiB', 'BAAAAAAAB', 'rrrrrrrrq',
                  'rCArqrCAq', 'DB0rprDB0', 'BAqrprBAq')
        else:
            stamp(p, 2, 7, ' a00000a', 'akjjjjji', '00000000', 'kijjjjji',
                  '00000000', 'akjjjjji', ' a00000a')
            stamp(p, 11, 7, 'aa000000a', 'aqppIpqpa', 'ahhhihhha', 'aaaaaaaaa',
                  'a4jaaa4ja', 'h300a1300', 'a0aaaa00a')
        if active:
            stamp(p, 12, 8, 'EFDFJFE', 'BCBCCCB')


def telephone(p, past, ringing):
    if past:
        stamp(p, 5, 1, '  lrrrrrrrrrrrrrrrrq', ' rrqqqqqqqqqqqqqqqqp',
              'rrqqpppoooooooooqqqpp', 'qqppp00000000000ppppo', 'ppoo0CCCBBBBBBBA0oooo',
              '0000CCCCCCCCCCCBA0000')
    else:
        stamp(p, 5, 1, '  KLLLLLKKKKKKKKKKJ', ' LKKJJJJJJJJJJJJJJJI',
              'KJIIIIHHHHHHHHHHIIIIH', 'JIHHH00000000000HHIIH',
              'IHHG0JJJJJJJJJJI0GHHG', '0000JJJJJJJJJJJII0000')
        stamp(p, 7, 11, 'KJJJJJJJJJJJJJJII', 'JIIIIIIIIIIIIIIIH', 'HHHHHHHHHHHHHHHHG')
    # Rotary dial, coiled cord, indicator and a pair of ringing rays.
    stamp(p, 10, 5, '   000000   ', '  0r0r0r00  ', ' 0rrqqqqrr0 ',
          ' 0q0axxa0q0 ', ' 0prqqqqrp0 ', '  0p0p0p00  ', '   000000')
    stamp(p, 1, 9, '00', '10', '01', '10', '01', '10', '01', '10', '01', '10', '01', '10', '01')
    stamp(p, 12, 15, '0000000', ' c000c ', '  aaa')
    if ringing:
        stamp(p, 14, 16, 'klk')
        stamp(p, 0, 1, ' k ', '  l', 'k  ', ' ll')
        stamp(p, 29, 1, ' k ', 'l  ', '  k', 'll ')


def journal(p, count):
    # A neutral field sketch and ticks reveal only how many journals are present.
    stamp(p, 9, 7, ' qqqqqqq', ' q     w', ' w     q', ' q     qxxxxx',
          ' q     w    w', ' qqqqqqq    x', '    q       x  xxxxxx', '    w       xxxw    x',
          '    x          x    w', '  qqqqq        xxxxxx', '  q   w', '  xqqqq')
    stamp(p, 36, 7, ' xxxxxxxx', ' w      x', ' q xxxx x', ' x      w',
          ' x xxx  x', ' x      x', ' xxxxxxxx')
    for i in range(count):
        stamp(p, 35+i*2, 16, ' x', ' x', 'w', 'x')


def furniture(p, kind, past, active):
    if kind == 'lamp':
        if active:
            for y in range(2, 11 if past else 14):
                for x, ink in enumerate(p[y]):
                    if ink not in '.0ABCD':
                        p[y][x] = 'l' if 4 <= x < 13 else 'k'
            stamp(p, 8, 13, 'kkkl')
        if not past:
            for x in (5, 9, 13):
                stamp(p, x, 5, *(['k' if active else 'p']*7))
            stamp(p, 5, 2, 'bjiiiiiib', 'apppppppa')
            stamp(p, 9, 20, *(['i']*14))
    elif kind == 'fridge':
        stamp(p, 3, 5, 'E'*8 if past else 'R'*8)
        stamp(p, 2, 6, 'E'*17 if past else 'R'*17)
        stamp(p, 1, 9, *(['E' if past else 'Q']*25))
        stamp(p, 2, 9, 'F' if past else 'R', 'E' if past else 'Q')
        stamp(p, 26, 10, *(['CB' if past else 'ON']*30))
        stamp(p, 18, 12, '000000', '0GIIH0', '000000')
        if active:
            stamp(p, 19, 13, 'EFFE', 'BCCD')
        if past:
            stamp(p, 3, 11, '   lkkkj', 'klkkj0jk', '   iijji')
            stamp(p, 3, 20, 'jjig', 'krjg', *([' rqg']*6), 'krjg', 'jjig')
            stamp(p, 2, 38, 'C'*17, 'B'*22)
            stamp(p, 6, 40, 'AgAgAgAgAgAgAgAgAg')
            for y in (17, 35):
                stamp(p, 25, y, 'lkph', 'ijjg', 'ggiB')
        else:
            stamp(p, 1, 18, 'N'*13+'O'*13, 'Q'*13+'N'*13, 'QQ'+' '*11+'Q'*12)
            stamp(p, 1, 40, 'OOO', 'OOOOOOOOO', 'N'*16+'O'*10)
            for y, length in ((11, 4), (21, 7)):
                stamp(p, 3, y, 'uts', *(['xvs']*length), 'vut', 'ONN')
            stamp(p, 14, 22, '  JI   ', 'rqqIqqqO', 'rrqqqqqO', 'rooooqpO',
                  'rqqqqqpO', 'roooqppO', 'rqqqqpoO', 'OOOOOOOO')
    elif kind in ('cabinet', 'cabinetOpen'):
        opened = kind == 'cabinetOpen'
        stamp(p, 3, 5, 'f'*12 if past else 'Q'*12)
        stamp(p, 2, 6, 'f'*18 if past else 'Q'*18)
        stamp(p, 1, 8, *(['i' if past else 'P']*27))
        stamp(p, 27, 8, *(['ab' if past else 'NM']*27))
        for i in range(4):
            y = 8 + 7*i
            if i == 0 and opened:
                stamp(p, 2, 8, 'a'+'0'*24+'a', *(['j'+'1'*24+'h']*3),
                      'i'+'a'*24+'h', 'g'+'b'*24+'g')
                y = 14
            if i == 1 and opened:
                continue
            for x in ((3, 15) if i and past else (3,)):
                w = 12 if i and past else 24
                color = ('b' if i else 'B') if past else 'O'
                edge = ('e' if i else 'D') if past else 'Q'
                shade = ('a' if i else 'A') if past else 'N'
                stamp(p, x, y, edge*(w-1)+shade, *([color*(w-2)+shade+'0']*4), shade*(w-1)+'0', '0'*w)
                stamp(p, x+w//2-4, y+1, 'aqqqqqna', 'anppppna', ' baaaab ',
                      ' ikkkjh ' if past else ' wxwwvu ', ' 000000 ')
            if opened and not i:
                stamp(p, 1, 14, 'e' if past else 'Q', *(['a' if past else 'N']*5))
        stamp(p, 23, 16 if opened else 10, 'lk' if past else 'xs', 'ig' if past else 'ts')
    elif kind == 'chair':
        if past:
            stamp(p, 5, 11, 'FFFFFFF', 'EEEEE')
        else:
            stamp(p, 6, 4, 'gbbbbbbb', '  cccccbbbbbbba')
            stamp(p, 6, 11, 'fffeeeeeeeee', 'ff')
    elif kind == 'phone':
        telephone(p, past, active)
    elif kind == 'board':
        tone, shade = ('A', '0') if past else ('B', 'A')
        stamp(p, 4, 4, shade*50, *([shade + tone*49]*23))
        for x, y, size in ((5,5,16), (5,6,6), (37,26,16), (47,25,6), (10,23,4)):
            stamp(p, x, y, shade*size)
        stamp(p, 4, 1, 'E'*15 if past else 'e'*15)
        stamp(p, 15, 28, 'xxx  qqqq', 'ttt  nnnn')
        if active:
            journal(p, active)


def chunk(name, body):
    return pack('>I', len(body)) + name + body + pack('>I', zlib.crc32(name + body))


def bake():
    width, height = 5*64, 10*52
    atlas = [bytearray(width+1) for _ in range(height)]
    inks = {key: i for i, key in enumerate(COLORS)}
    for past in (False, True):
        source = PUBLIC / 'models' / ('past' if past else '')
        bases = {}
        for name, view in VIEWS.items():
            pixels = rasterize(json.loads((source / (name + '.json')).read_text()), *view)
            outline(pixels)
            bases[name] = pixels
        states = [(name, 0) for name in VIEWS]
        states.extend((name, 1) for name in ('lamp', 'fridge', 'radio', 'clock', 'phone'))
        states.extend(('board', count) for count in range(1, 7))
        for i, (name, active) in enumerate(states):
            frame = [row.copy() for row in bases[name]]
            pocket(frame, name, past, active)
            furniture(frame, name, past, active)
            left, top = i%5*64, (i//5 + 5*past)*52
            for dy, row in enumerate(frame):
                atlas[top+dy][1+left:1+left+len(row)] = bytes(inks[c] for c in row)
    png = b'\x89PNG\r\n\x1a\n'
    png += chunk(b'IHDR', pack('>IIBBBBB', width, height, 8, 3, 0, 0, 0))
    png += chunk(b'PLTE', bytes.fromhex(''.join(COLORS.values())))
    png += chunk(b'tRNS', b'\0')
    png += chunk(b'IDAT', zlib.compress(b''.join(atlas), 9))
    png += chunk(b'IEND', b'')
    (PUBLIC / 'pixel/props.png').write_bytes(png)


if __name__ == '__main__':
    bake()
