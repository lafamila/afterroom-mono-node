"""Field suit in metres. +Z is forward and the wearer's right is -X."""
from math import copysign, cos, sin, tau

import bmesh
from mathutils import Vector

from geometry import Model, ZERO
from grips import rest_arm


SHELL = 'd79b36'
SEAM = '985e22'
TAPE = 'dfd9ad'
RUBBER = '282e30'
WEBBING = '393936'
EDGE = '565951'
STEEL = 'a3a599'
BLACK = '171f21'
RED = 'cf512e'


def loft(m, color, sections, n=16, shape=.85, cloth=False):
    """Sweep horizontal sections (height, centre X/Z, radii X/Z) up the body."""
    def curve(t):
        return copysign(abs(t)**shape, t)

    bm = bmesh.new()
    last = None
    for y, x, z, rx, rz in sections:
        ring = []
        for i in range(n):
            a = i*tau/n
            r, h = 1, y
            if cloth:
                # Break up the silhouette with diagonal folds. The phase is continuous
                # along the length of a sleeve, including the close pairs of creases.
                r += .035*sin(5*a + 9*y) + .022*cos(3*a - 21*y + x)
                h += min(rx, rz)*(.082*sin(2*a + 14*y) + .054*cos(3*a - 6*y))
            ring.append(bm.verts.new((x + rx*r*curve(sin(a)), h, z + rz*r*curve(cos(a)))))
        if last is None:
            bm.faces.new(ring[::-1])
        else:
            for i in range(n):
                bm.faces.new((last[i-1], last[i], ring[i], ring[i-1]))
        last = ring
    bm.faces.new(last)
    m.add(bm, color, ZERO, ZERO, 'sides')


def boot(m, side):
    m.zone = 'boots'
    x = side*.132
    # Heel, sole, toe cap and instep. The toes turn slightly outwards.
    for z in (-.084, -.04, .037, .082, .127, .166):
        m.box(BLACK, x+side*z*.09, .009, z, .123, .018, .03, .004)
    toe = x+side*.012
    loft(m, BLACK, [(.012, x, .037, .069, .146), (.021, x, .037, .077, .151),
                    (.044, x, .037, .076, .149), (.049, x, .038, .072, .145)], shape=.57)
    loft(m, '403f38', [(.042, x, .036, .073, .146), (.071, toe, .041, .074, .141),
                       (.096, toe, .044, .071, .135), (.118, toe, .026, .068, .11),
                       (.155, x, -.005, .065, .082), (.179, x, -.011, .064, .075),
                       (.197, x, -.01, .071, .077), (.209, x, -.01, .067, .073),
                       (.25, x, -.011, .077, .083)], shape=.69)
    m.box('2a3030', toe, .076, .135, .142, .063, .106, .028,
          rot=(.09, .1*side, 0), steps=2)
    for y, z in ((.132, .098), (.153, .076), (.179, .061)):
        m.box(RUBBER, x, y, z, .105, .023, .021, .005, rot=(.49, 0, 0))
        m.box('6f7063', x+side*.043, y, z+.008, .02, .026, .018, .004, rot=(.49, 0, 0))
    m.cyl(BLACK, x, .235, -.01, .086, .042, .088, 16)


def reflective_band(m, x, y, z, rx, rz):
    """Follow the oval section of a padded sleeve or gaiter, including its edging."""
    m.zone = None
    loft(m, SEAM, [(y-.025, x, z, rx, rz), (y+.025, x, z, rx+.001, rz+.001)])
    m.zone = 'trim'
    loft(m, TAPE, [(y-.017, x, z, rx+.0015, rz+.0015), (y+.017, x, z, rx+.0025, rz+.0025)])


def leg(m, side):
    m.limb = 'leftLeg' if side > 0 else 'rightLeg'
    boot(m, side)
    m.zone = 'pants'
    # Gather the trousers at the gaiter and let them fall over the knee.
    sections = [
        (.229, .132, -.01, .072, .072), (.261, .132, -.01, .091, .094),
        (.277, .13, -.008, .094, .092), (.289, .13, -.005, .084, .084),
        (.315, .13, -.005, .087, .086), (.36, .128, -.002, .091, .092),
        (.409, .121, .001, .092, .094), (.436, .119, .007, .086, .087),
        (.449, .117, .01, .094, .092), (.46, .117, .014, .085, .09),
        (.508, .113, .021, .088, .095), (.543, .114, .02, .089, .091),
        (.579, .114, .011, .097, .096), (.598, .112, .009, .091, .091),
        (.621, .112, .008, .102, .106), (.64, .111, .006, .095, .099),
        (.66, .11, .002, .103, .109), (.677, .11, .002, .098, .103),
        (.718, .109, .001, .099, .112), (.765, .108, -.003, .103, .114),
        (.793, .107, -.004, .107, .12), (.811, .105, -.002, .103, .113),
        (.847, .099, -.007, .111, .129), (.88, .095, -.008, .113, .127),
        (.9, .092, -.008, .118, .137), (.941, .088, -.009, .117, .139),
        (.976, .086, -.011, .111, .134), (.994, .085, -.01, .095, .114),
    ]
    loft(m, 'cc902e', [(y, x*side, z, w, d) for y, x, z, w, d in sections], cloth=True)
    reflective_band(m, side*.13, .322, -.005, .095, .096)
    m.zone = 'straps'
    x = .114*side
    for y, z, r in ((.466, .012, .097), (.571, .013, .103)):
        m.cyl(WEBBING, x, y, z, r, .028, r+.002, 16)
    m.box('454842', x, .519, .09, .145, .175, .069, .033, steps=2)
    m.box('2a3133', x, .519, .124, .119, .145, .041, .019, steps=2)
    for y in (.482, .514, .546):
        m.box('4a4b45', x, y, .144, .09, .013, .007, .002)
    # One pleated pocket on each outer thigh, with a folded storm flap.
    m.zone = 'pants'
    x = side*.208
    m.box('ae742a', x, .75, -.002, .042, .18, .157, .015)
    m.box(SHELL, x+side*.016, .753, -.002, .027, .164, .147, .01)
    m.box('e0a844', x+side*.027, .812, .003, .023, .06, .154, .009)
    m.cable(SEAM, [(x+side*.029, .683, -.004), (x+side*.031, .768, -.004),
                   (x+side*.032, .783, -.004)], .003)
    m.zone = 'straps'
    m.box(WEBBING, x+side*.039, .786, .003, .009, .042, .026, .004)
    m.limb = None


def shoulder_strap(m, side):
    # The webbing follows the chest over the clavicle to the pack.
    path = [Vector((x*side, y, z)) for x, y, z in (
        (.132, .993, .106), (.125, 1.086, .12), (.113, 1.197, .132),
        (.106, 1.305, .143), (.115, 1.397, .132), (.131, 1.447, .109),
        (.134, 1.471, .069), (.139, 1.482, .004), (.139, 1.47, -.064),
        (.138, 1.444, -.11), (.128, 1.401, -.154), (.119, 1.281, -.163),
        (.119, 1.09, -.144), (.13, 1, -.126)
    )]
    m.zone = 'straps'
    m.ball('4b4b40', side*.145, 1.45, -.002, .083, .05, .187, power=.66, n=12)
    bm, last = bmesh.new(), None
    welt = []
    for i, center in enumerate(path):
        tangent = path[min(i+1, len(path)-1)] - path[max(i-1, 0)]
        outward = Vector((0, -tangent.z, tangent.y)).normalized()
        width = .03 if 3 <= i <= 10 else .024
        ring = [bm.verts.new(center+Vector((sx*width, 0, 0))+outward*sz*.009)
                for sx, sz in ((-1, 1), (1, 1), (1, -1), (-1, -1))]
        welt.append(center+Vector((side*(width-.005), 0, 0))+outward*.009)
        if last is None:
            bm.faces.new(ring[::-1])
        else:
            for j in range(4):
                bm.faces.new((last[j-1], last[j], ring[j], ring[j-1]))
        last = ring
    bm.faces.new(last)
    m.add(bm, WEBBING, ZERO, ZERO)
    m.cable('777462', welt, .0018, 5)
    m.zone = 'metal'
    x = side*.114
    m.box(STEEL, x, 1.196, .142, .066, .051, .015, .005, rot=(.06, 0, side*.08))
    m.zone = 'straps'
    m.box(RUBBER, x, 1.197, .15, .05, .038, .012, .004, rot=(.06, 0, side*.08))
    m.box(EDGE, x, 1.194, .157, .049, .01, .006, .002)
    m.box('46463d', side*.122, 1.14, .138, .036, .092, .014, .003, rot=(.133, 0, side*.082))


def harness(m):
    m.zone = 'suit'
    for s in (-1, 1):
        m.cable(SEAM, [(s*.015, .992, .13), (s*.015, 1.061, .145), (s*.015, 1.113, .14),
                       (s*.015, 1.29, .153), (s*.015, 1.39, .141), (s*.015, 1.475, .118)], .004)
    m.cable('574f3c', [(0, 1.02, .136), (0, 1.06, .146), (0, 1.13, .144),
                       (0, 1.292, .155), (0, 1.393, .148), (0, 1.465, .124)], .004)
    for s in (-1, 1):
        shoulder_strap(m, s)
    # A chest release, personal instrument and indicator window on opposite straps.
    m.zone = 'straps'
    m.box('454639', 0, 1.287, .151, .246, .032, .016, .004)
    m.box(BLACK, -.014, 1.287, .164, .076, .048, .021, .005)
    m.box(EDGE, -.023, 1.287, .176, .038, .031, .007, .003)
    for x in (-.007, .006):
        m.box('6a6c5a', x, 1.287, .176, .004, .023, .006)
    m.box('252c2d', .115, 1.345, .157, .071, .098, .035, .009, rot=(-.08, .065, .085))
    m.zone = None
    m.box('84917a', .116, 1.358, .175, .048, .028, .004, .002, rot=(-.08, .065, .085))
    m.disc(RED, .104, 1.322, .179, .007, .005, 8)
    m.disc(STEEL, .128, 1.323, .178, .005, .005, 8)
    m.zone = 'trim'
    for y in (1.341, 1.359):
        m.box(TAPE, -.111, y, .152, .043, .01, .012, .002, rot=(-.12, 0, -.11))
    # Wide tapered belt and asymmetric utility pouches.
    m.zone = 'straps'
    loft(m, WEBBING, [(.957, 0, -.006, .209, .151), (.964, 0, -.006, .212, .155),
                      (1.02, 0, -.006, .203, .151), (1.027, 0, -.006, .198, .145)], n=24)
    m.zone = 'metal'
    m.box('939383', 0, .992, .151, .105, .061, .028, .007)
    m.zone = 'straps'
    m.box(RUBBER, 0, .992, .166, .075, .04, .015, .005)
    m.box(EDGE, 0, .992, .176, .038, .03, .008, .003)
    for s in (-1, 1):
        x = s*.136
        angle = s*.39
        h = .151 if s > 0 else .115
        m.box('49483c', x, 1.042-h/2, .132, .12, h, .085, .015, rot=(0, angle, 0), steps=2)
        m.box('64614a', x+s*.014, 1.015, .163, .116, .06, .032, .009, rot=(0, angle, 0))
        m.box('303431', x+s*.021, .987, .178, .027, .053, .011, .004, rot=(0, angle, 0))
        m.disc('a39670', x+s*.021, .983, .185, .008, .008, 8)


def suit(m):
    # The hip overlaps both thigh tops. Waist and chest are shaped under the harness.
    m.zone = 'pants'
    loft(m, 'b37a28', [(.844, 0, -.003, .036, .03), (.872, 0, -.008, .109, .065),
                       (.918, 0, -.009, .162, .091), (.954, 0, -.009, .18, .108),
                       (.992, 0, -.008, .182, .123)], n=20, cloth=True)
    m.zone = 'suit'
    loft(m, SHELL, [
        (.952, 0, -.006, .185, .13), (1.01, 0, -.006, .184, .13),
        (1.039, 0, -.005, .198, .142), (1.057, 0, -.005, .193, .138),
        (1.074, 0, -.004, .176, .125), (1.092, 0, -.003, .189, .137),
        (1.112, 0, -.003, .181, .132), (1.19, 0, 0, .188, .143),
        (1.266, 0, -.003, .202, .147), (1.345, 0, -.007, .219, .154),
        (1.388, 0, -.013, .23, .149), (1.424, 0, -.012, .239, .132),
        (1.455, 0, -.005, .214, .121), (1.49, 0, .003, .141, .102),
        (1.528, 0, .01, .101, .09)
    ], n=24, shape=.83, cloth=True)
    for s in (-1, 1):
        m.limb = 'leftArm' if s > 0 else 'rightArm'
        m.zone = 'suit'
        loft(m, SHELL, [(y, s*x, z, rx, rz) for y, x, z, rx, rz in (
            (1.056, .255, .003, .064, .061), (1.094, .255, 0, .079, .079),
            (1.124, .254, 0, .082, .083), (1.136, .254, 0, .073, .074),
            (1.153, .251, -.002, .082, .085), (1.176, .25, -.005, .076, .081),
            (1.221, .248, -.008, .077, .086), (1.3, .243, -.009, .083, .097),
            (1.345, .235, -.008, .089, .103), (1.366, .237, -.01, .084, .102),
            (1.413, .219, -.01, .091, .102), (1.445, .212, -.002, .081, .084),
            (1.476, .197, .005, .052, .042), (1.483, .187, .005, .02, .02)
        )], cloth=True)
        reflective_band(m, s*.248, 1.219, -.008, .088, .099)
        m.zone = 'straps'
        m.box(WEBBING, s*.322, 1.313, -.01, .017, .094, .115, .008, rot=(0, 0, s*.09))
        m.box('626354', s*.331, 1.313, -.01, .006, .078, .098, .003, rot=(0, 0, s*.09))
        m.zone = 'trim'
        for dz in (-.019, .019):
            m.box(TAPE, s*.335, 1.312, -.01+dz, .004, .047, .012, .001, rot=(.4, 0, s*.09))
    m.limb = None


def faceplate(m, color, rings):
    """Curved mask front, with a raised nose bridge and a rolled perimeter."""
    bm, last = bmesh.new(), None
    for rx, ry, depth in rings:
        ring = []
        for i in range(32):
            a = tau*i/32
            x = rx*copysign(abs(cos(a))**.75, cos(a))
            nose = max(0, -sin(a))**12
            y = 1.67 + ry*(copysign(abs(sin(a))**.75, sin(a)) + .21*nose)
            z = depth - .052*(x/.13)**2 - .009*((y-1.67)/.08)**2
            ring.append(bm.verts.new((x, y, z)))
        if last is not None:
            for i in range(32):
                bm.faces.new((last[i-1], last[i], ring[i], ring[i-1]))
        last = ring
    if m.zone == 'visor':
        center = bm.verts.new((0, 1.67, rings[-1][2]+.001))
        for i in range(32):
            bm.faces.new((last[i-1], last[i], center))
    m.add(bm, color, ZERO, ZERO, True)


def respirator(m):
    m.zone = 'hood'
    hood = [
        (1.445, 0, .004, .119, .124), (1.477, 0, .011, .134, .137),
        (1.498, 0, .016, .117, .124), (1.513, 0, .018, .134, .127),
        (1.535, 0, .019, .116, .117), (1.563, 0, .021, .12, .124),
        (1.595, 0, .025, .136, .136), (1.651, 0, .024, .14, .145),
        (1.699, 0, .023, .139, .146), (1.731, 0, .021, .132, .141),
        (1.767, 0, .022, .114, .124), (1.794, 0, .023, .079, .087),
        (1.807, 0, .024, .043, .051), (1.812, 0, .024, .013, .016)
    ]
    loft(m, 'e2ac45', hood, n=24, shape=.91)
    for s in (-1, 1):
        # Follow the same columns of vertices as the hood so the seam stays flush.
        line = [(s*.532*rx, y, z-.877*rz) for y, _, z, rx, rz in hood[5:-1]]
        line.append((s*.02, 1.812, .024))
        line.extend((s*.532*rx, y, z+.877*rz) for y, _, z, rx, rz in hood[-2:7:-1])
        m.cable('af7a2c', line, .003, 6)
    m.zone = 'mask'
    loft(m, RUBBER, [(1.503, 0, .015, .115, .124), (1.513, 0, .018, .136, .13),
                     (1.526, 0, .019, .133, .125), (1.534, 0, .019, .117, .119)], n=20)
    # Rubber skirt, retaining rim, gasket and tinted lens have distinct profiles.
    m.ball(RUBBER, 0, 1.659, .099, .269, .185, .159, power=.68, n=20)
    m.ball('323e40', 0, 1.578, .135, .192, .146, .139, power=.77, n=16)
    faceplate(m, BLACK, [(.131, .085, .13), (.135, .087, .161), (.132, .085, .188),
                         (.123, .077, .196), (.115, .07, .195)])
    faceplate(m, '4b5758', [(.124, .078, .196), (.122, .076, .198), (.12, .074, .196)])
    faceplate(m, '172729', [(.119, .073, .196), (.116, .071, .198), (.114, .069, .195)])
    m.zone = 'visor'
    faceplate(m, '234047', [(.115, .07, .195), (.107, .064, .198), (.075, .043, .201),
                            (.039, .021, .204)])
    for s in (-1, 1):
        m.zone = 'mask'
        m.box('2d3537', s*.131, 1.661, .08, .03, .065, .092, .012, steps=2)
        m.box('555c58', s*.146, 1.661, .083, .013, .041, .049, .005)
        m.box(BLACK, s*.153, 1.661, .082, .006, .02, .033, .003)
        # The cartridges angle out so the centre valve remains visible in profile.
        axis = Vector((s*.55, -.18, .815))
        mount = Vector((s*.071, 1.568, .134))
        def ring(color, lo, hi, r, end=None):
            m.rod(color, mount+lo*axis, mount+hi*axis, r, end=end, n=20)
        ring(BLACK, 0, .031, .033, .046)
        ring('465053', .029, .051, .046)
        ring(BLACK, .05, .073, .048)
        m.zone = None
        ring('bc6030', .053, .063, .049)
        m.zone = 'mask'
        ring('66716c', .072, .078, .047, .043)
        ring(BLACK, .077, .082, .039)
        ring('374044', .081, .083, .033)
        for i in range(5):
            a = i*tau/5
            r = Vector((.83*cos(a)*s, sin(a), -.56*cos(a)+.22*sin(a)))
            m.rod(BLACK, mount+axis*.084+r*.012, mount+axis*.084+r*.029, .004, n=6)
    m.zone = 'mask'
    m.disc(BLACK, 0, 1.567, .2, .043, .036, 24)
    m.disc('616664', 0, 1.567, .22, .036, .008, 24)
    m.disc('172124', 0, 1.567, .226, .03, .005, 20)
    for i in range(-2, 3):
        m.box('565e5a', 0, 1.567+i*.01, .229, .051-.004*i*i, .004, .005, .001)


def air_pack(m):
    """Back plate, pressure bottle, regulator and the hose over the right shoulder."""
    m.zone = 'pack'
    m.box('363f3d', 0, 1.238, -.156, .325, .474, .088, .036, steps=2)
    m.box('59625e', 0, 1.238, -.202, .271, .413, .037, .017, steps=2)
    for s in (-1, 1):
        x = s*.141
        m.box(RUBBER, x, 1.236, -.209, .042, .375, .059, .016)
        for y in (1.084, 1.388):
            m.box('747871', x, y, -.24, .038, .049, .016, .005)
            m.disc('242f31', x, y, -.249, .008, .006, 8)
    # The rounded shoulders taper to the neck of the bottle, below the valve.
    x, z = -.025, -.258
    loft(m, 'adb1a1', [(y, x, z, r, r) for y, r in (
        (1.016, .028), (1.024, .056), (1.042, .071), (1.071, .079),
        (1.386, .079), (1.415, .073), (1.439, .057), (1.45, .03)
    )], n=20, shape=1)
    m.zone = 'metal'
    m.cyl('454c47', x, 1.459, z, .032, .032, n=16)
    m.box('716d54', x, 1.483, z, .091, .035, .041, .007)
    m.zone = None
    m.rod(RED, (x+.046, 1.484, z), (x+.061, 1.484, z), .03, n=12)
    m.zone = 'pack'
    m.cyl('525852', x, 1.057, z, .081, .041, n=20)
    m.cyl('43504b', x, 1.39, z, .08, .024, n=20)
    for y in (1.144, 1.336):
        m.cyl('2b3533', x, y, z, .082, .047, n=20)
        m.box('686e63', x+.011, y, z-.083, .061, .044, .015, .004)
        m.box('363f3d', x+.011, y, z-.092, .043, .028, .006, .002)
    m.zone = 'trim'
    m.cyl('d5b360', x, 1.283, z, .08, .017, n=20)
    m.cyl(TAPE, x, 1.246, z, .08, .046, n=20)
    m.zone = 'pack'
    m.box('363f40', .099, 1.19, -.255, .093, .253, .119, .021, steps=2)
    m.box('60675d', .099, 1.204, -.315, .071, .189, .015, .006)
    # Keep the pressure reading and warning markings legible under every pack dye.
    m.zone = None
    m.disc(BLACK, .099, 1.259, -.325, .027, .012)
    m.disc('e1dfce', .099, 1.259, -.332, .021, .005)
    for i in range(-3, 4):
        a = i*.63
        m.box(BLACK, .099-.017*sin(a), 1.259+.017*cos(a), -.335, .0015, .004, .001, rot=(0, 0, a))
    m.box(RED, .099, 1.259, -.336, .003, .033, .003, rot=(0, 0, .67))
    m.disc(BLACK, .099, 1.259, -.338, .003, .002, 8)
    for i in range(5):
        m.box(BLACK, .099, 1.143+i*.014, -.323, .052, .007, .004)
    # A flexible line with a pair of compression fittings follows the harness.
    m.zone = 'mask'
    m.cable(RUBBER, [(-.068, 1.482, -.258), (-.113, 1.487, -.248),
                     (-.149, 1.504, -.19), (-.158, 1.518, -.101),
                     (-.154, 1.52, .014), (-.142, 1.495, .121),
                     (-.115, 1.472, .16), (-.079, 1.458, .174),
                     (-.046, 1.464, .181), (-.019, 1.488, .183), (0, 1.528, .17)], .014, 10)
    m.zone = 'metal'
    m.rod(STEEL, (-.015, 1.493, .182), (0, 1.525, .171), .019, n=12)
    m.rod('a8a493', (-.092, 1.484, -.252), (-.064, 1.482, -.258), .018, n=10)


def player():
    m = Model('player')
    for side in (-1, 1):
        leg(m, side)
    suit(m)
    harness(m)
    respirator(m)
    air_pack(m)
    # Keep the idle right forearm last so the renderer can substitute a gripping hand.
    for side in (1, -1):
        m.limb = 'leftArm' if side == 1 else 'rightArm'
        rest_arm(m, side)
    obj = m.finish()
    sockets = {
        'crown': [0.0, 1.812, .024], 'face': [0.0, 1.67, .205],
        'chest': [0.0, 1.351, .16], 'belt': [0.0, .992, .181],
        'back': [0.0, 1.237, -.351]
    }
    for name, s in (('left', 1), ('right', -1)):
        sockets[name+'Shoulder'] = [s*.209, 1.418, -.006]
        sockets[name+'Elbow'] = [s*.255, 1.10, 0.0]
        sockets[name+'Hip'] = [s*.10, .92, 0.0]
        sockets[name+'Knee'] = [s*.113, .525, .023]
        sockets[name+'ShoulderPatch'] = [s*.338, 1.313, -.01]
    obj['sockets'] = sockets
    return obj
