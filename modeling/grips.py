"""Forearm replacements. Pose coordinates are in the player's Y-up frame."""
from math import copysign, cos, sin, tau

import bmesh
from mathutils import Vector

from geometry import Model

SUIT, SEAM = 'd79b36', '9a6124'
GLOVE, PAD, TREAD = '292e30', '42474a', '202426'
CENTER = Vector((-.3, 1.105, .345))


def loft(m, color, sections, sides=10, power=1, cloth=False):
    """Join elliptical cross-sections along a smoothly turning arm or finger."""
    bm = bmesh.new()
    points = [Vector(s[0]) for s in sections]
    previous = None
    for i, (center, rx, ry) in enumerate(sections):
        tangent = (points[min(i+1, len(points)-1)] - points[max(0, i-1)]).normalized()
        if previous is None:
            axis = Vector((1, 0, 0)) if abs(tangent.x) < .95 else Vector((0, 1, 0))
            u = (axis - tangent * tangent.dot(axis)).normalized()
        else:
            u = old_tangent.rotation_difference(tangent) @ u
        v = tangent.cross(u)
        ring = []
        for j in range(sides):
            a = tau*j/sides
            x = copysign(abs(cos(a))**power, cos(a))
            y = copysign(abs(sin(a))**power, sin(a))
            r, shift = 1, 0
            if cloth:
                # Keep the folded cuff and tape smooth while breaking up the elbow silhouette.
                weight = min(1, abs(i-6)*.55)
                r += weight * (.027*sin(5*a+i*.41) + .022*cos(3*a-i*.68))
                shift = weight * (.005*sin(2*a+i*.59) + .002*cos(3*a-i*.24))
            ring.append(bm.verts.new(points[i] + u*(rx*x*r) + v*(ry*y*r) + tangent*shift))
        if previous is None:
            bm.faces.new(ring[::-1])
        else:
            for j in range(sides):
                bm.faces.new((previous[j-1], previous[j], ring[j], ring[j-1]))
        previous = ring
        old_tangent = tangent
    bm.faces.new(previous)
    m.add(bm, color, (0, 0, 0), (0, 0, 0), smooth=True)


def finger(m, base, path, radius):
    """A padded finger with a tapered, round tip, attached inside the palm."""
    points = [Vector(base) + Vector(offset) for offset in path]
    last = (points[-1] - points[-2]).normalized()
    profile = []
    for i, p in enumerate(points):
        r = radius * (1.08 - .16*i/(len(points)-1))
        profile.append((p, r, r))
    for distance, scale in ((.55, .78), (.87, .37)):
        profile.append((points[-1]+last*radius*distance, radius*scale, radius*scale))
    loft(m, GLOVE, profile, sides=8)


def sleeve(m, side, wrist):
    """The same gathered sleeve and sealed glove cuff, hanging or bent forward."""
    elbow = Vector((side*.255, 1.1, 0))
    wrist = Vector(wrist)
    m.limb = 'leftArm' if side > 0 else 'rightArm'
    m.zone = 'suit'
    sections = [(-.19, .044), (-.095, .066), (.025, .076), (.157, .075),
                (.237, .069), (.302, .075), (.445, .067), (.535, .064),
                (.605, .066), (.655, .062), (.71, .066), (.782, .059),
                (.808, .058), (.865, .05)]
    loft(m, SUIT, [(elbow.lerp(wrist, t), r, r*.97) for t, r in sections], 12, cloth=True)
    for zone, color, start, end, r1, r2 in (
        ('suit', SEAM, .43, .54, .071, .069),
        ('trim', 'e1d9a6', .447, .522, .0715, .07),
        ('gloves', TREAD, .819, .953, .065, .053),
        ('gloves', PAD, .843, .885, .063, .06),
        ('gloves', GLOVE, .931, 1.021, .054, .047),
    ):
        m.zone = zone
        m.rod(color, elbow.lerp(wrist, start), elbow.lerp(wrist, end), r1, r2, 12)


def rest_arm(m, side=-1):
    """Append the resting right arm last so one indexed draw can omit it."""
    if side == -1:
        m.rest_arm_start = len(m.points)
    x = side*.296
    sleeve(m, side, (x, .86, .054))
    # The hand hangs with a slight natural curl and the thumb toward the front.
    loft(m, PAD, [((x, y, z), w, d) for y, z, w, d in (
        (.882, .052, .036, .037), (.841, .062, .04, .05),
        (.806, .074, .038, .053), (.784, .076, .028, .046))], power=.76)
    for i in range(4):
        z = .114 - i*.025
        y = (.726, .714, .721, .736)[i]
        finger(m, (x, 0, z), [(0, .806, 0), (.009*side, .774, 0),
                               (0, y+.017, .002), (-.014*side, y, .004)], .013)
    finger(m, (x, .825, .098), [(-.019*side, 0, 0), (-.038*side, -.026, .032),
                                (-.039*side, -.053, .029), (-.032*side, -.062, .02)], .017)


def point(m):
    """Left glove in its hanging bind pose. Palm faces the thigh, thumb toward +Z."""
    x = .296
    sleeve(m, 1, (x, .86, .054))
    loft(m, PAD, [((x, y, z), w, d) for y, z, w, d in (
        (.882, .052, .036, .037), (.843, .062, .04, .05),
        (.808, .074, .039, .054), (.786, .076, .032, .05))], power=.76)
    # Keep the distal phalanges in line with -Y even when the elbow is bent.
    finger(m, (x, 0, .114), [(.009, .813, 0), (.01, .781, .002),
                              (.009, .747, .003), (.008, .72, .003), (.008, .697, .003)], .014)
    # Successively shorter fingers curve around the palm, toward -X then back up.
    for i, z in enumerate((.088, .062, .036)):
        low = (.752, .756, .764)[i]
        finger(m, (x, 0, z), [(.016, .807, 0), (.021, .784, 0),
                              (.015, low+.011, 0), (.002, low, 0),
                              (-.017, low-.001, .001), (-.031, low+.01, .002),
                              (-.035, low+.028, .002), (-.029, low+.044, .003)], .0135-i*.0007)
    # Thumb comes from the radial side of the wrist and rests on the middle finger.
    finger(m, (x, 0, 0), [(-.019, .834, .095), (-.036, .815, .12),
                           (-.048, .794, .127), (-.054, .777, .112),
                           (-.054, .77, .089)], .017)


def grasp(m, mobile):
    """Fingers fold around the left side and oppose the thumb on the right."""
    sleeve(m, -1, (-.3, 1.104, .248))
    front = -.034 if mobile else -.051
    loft(m, PAD, [(CENTER+Vector((x, 0, z)), w, h) for x, z, w, h in (
        (0, -.123, .039, .04), (0, -.093, .055, .055),
        (-.006, front-.014, .059, .059), (-.011, front, .042, .046))], power=.72)
    for i in range(4):
        y = .040-i*.026
        if mobile:
            path = [(-.042, -.057), (-.058, -.033), (-.063, -.01), (-.063, .013),
                    (-.056, .033), (-.044, .04), (-.024-.003*i, .041)]
        else:
            path = [(.064*sin(a), .064*cos(a)) for a in
                    (-2.4, -2.0, -1.62, -1.24, -.86, -.48, -.12-.08*i)]
        finger(m, CENTER, [(x, y, z) for x, z in path], .013)
    thumb = ([(.024, .026, -.061), (.054, .036, -.046), (.066, .04, -.018),
              (.066, .033, .012), (.057, .025, .032), (.039, .018, .043)] if mobile else
             [(.016, .027, -.068), (.044, .046, -.052), (.063, .049, -.022),
              (.066, .042, .01), (.056, .031, .036), (.037, .021, .054)])
    finger(m, CENTER, thumb, .016)


def palm(m):
    """An upturned hand with a flat grip pad under the two alarm-clock feet."""
    sleeve(m, -1, (-.3, 1.073, .253))
    loft(m, PAD, [((-.3, y, z), w, h) for z, y, w, h in (
        (.232, 1.073, .042, .04), (.271, 1.083, .055, .034), (.306, 1.096, .068, .029),
        (.343, 1.101, .073, .026), (.369, 1.105, .063, .021))], power=.6)
    m.box(GLOVE, -.3, 1.127, .345, .143, .016, .062, .007, steps=2)
    for i in range(4):
        x = -.044 + i*.029
        z = (.44, .45, .445, .431)[i]
        finger(m, (-.3+x, 0, 0), [(0, 1.109, .347), (0, 1.115, .374),
                                    (x*.08, 1.121, .401), (x*.12, 1.122, z)], .014)
    finger(m, CENTER, [(-.037, -.014, -.058), (-.067, -.005, -.032),
                       (-.086, .009, .002), (-.084, .014, .034)], .017)


def hook(m, chair):
    """Hook the four fingers over a narrow radio bar or the broad top of a chair."""
    # Reach outside the right knee so the chair clears it at a sprint.
    center = CENTER + Vector((-.10, 0, 0)) if chair else CENTER
    sleeve(m, -1, (center.x, 1.138, .253))
    top = .025 if chair else .037
    loft(m, PAD, [(center+Vector((0, y, z)), w, h) for z, y, w, h in (
        (-.116, .033, .043, .042), (-.067, .038, .055, .031),
        (-.03, top+.004, .061, .026), (.004, top, .053, .022))], power=.67)
    for i in range(4):
        x = -.041 + i*.027
        path = ([(-.015, .025), (.009, .019), (.028, .007), (.038, -.012), (.044, -.04)]
                if chair else [(-.017, .034), (.009, .028), (.025, .014), (.029, -.006),
                               (.021, -.02), (.004, -.026), (-.015, -.025)])
        finger(m, center, [(x, y, z) for z, y in path], .013)
    finger(m, center, [(.034, .033, -.069), (.056, .016, -.054),
                       (.064, -.008, -.043), (.061, -.03, -.042 if chair else -.023)], .016)


def variants():
    for name, pose in [('gripCan', lambda m: grasp(m, False)),
                       ('gripMobile', lambda m: grasp(m, True)),
                       ('gripPalm', palm),
                       ('gripHandle', lambda m: hook(m, False)),
                       ('gripChair', lambda m: hook(m, True)),
                       ('pointHand', point)]:
        m = Model(name)
        pose(m)
        obj = m.finish()
        obj.hide_render = obj.hide_viewport = True
        yield obj
