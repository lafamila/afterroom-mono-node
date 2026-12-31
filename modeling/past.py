"""Earlier fixtures for Afterroom. Bottom-centred metres, +Y up, +Z towards the player."""
from math import cos, sin, tau
from geometry import Model, FRONT

TEAL = '11716c'
MINT = '51afa1'
DEEP = '0a403f'
IVORY = 'ffe2a4'
CREAM = 'fff2cc'
BRASS = 'd6a150'
GOLD = 'ffcf69'
WOOD = '582e21'
OAK = '935033'
INK = '232928'
COPPER = 'b96937'
RED = 'be3425'
SIDES = (-1, 1)


def lamp():
    """Three-legged pedestal, fluted brass column and a stepped opal shade."""
    m = Model('lamp')
    m.cyl(DEEP, 0, .018, 0, .213, .036, .207, 16)
    m.cyl(BRASS, 0, .049, 0, .208, .026, .178, 16)
    m.cyl(TEAL, 0, .094, 0, .17, .072, .077, 16)
    m.cyl(BRASS, 0, .676, 0, .034, 1.142, .027)
    for i in range(3):
        c, s = cos(tau*i/3), sin(tau*i/3)
        m.rod(TEAL, (.13*c, .085, .13*s), (.034*c, .58, .034*s), .016, .01)
    for y, r in ((.162, .07), (.562, .062), (.632, .045), (1.11, .05), (1.234, .072)):
        m.cyl(BRASS, 0, y, 0, r, .037, r*.82)
    m.ball(TEAL, 0, 1.176, 0, .127, .109, .127)
    m.cyl(DEEP, 0, 1.29, 0, .043, .096, .116, 16)
    for y, h, r, top, color in (
        (1.34, .038, .133, .179, BRASS), (1.396, .078, .18, .221, CREAM),
        (1.446, .026, .259, .266, TEAL), (1.472, .027, .266, .253, GOLD),
        (1.543, .117, .252, .185, IVORY), (1.615, .029, .192, .177, TEAL),
        (1.662, .067, .169, .092, CREAM), (1.702, .025, .098, .053, BRASS),
    ):
        m.cyl(color, 0, y, 0, r, h, top, 24)
    m.ball(TEAL, 0, 1.722, 0, .039, .042, .039)
    m.rod(BRASS, (.065, 1.326, 0), (.15, 1.326, 0), .008)
    m.cyl(GOLD, .15, 1.18, 0, .005, .299, n=6)
    m.ball(TEAL, .15, 1.026, 0, .042, .083, .042)
    return m.finish()


def fridge():
    """Rounded enamel icebox with a single tall door, bar latch and kick grille."""
    m = Model('fridge')
    for x in (-.317, .317):
        for z in (-.287, .238):
            m.cyl(INK, x, .075, z, .055, .15, .043, 8)
    m.box(DEEP, 0, .185, -.033, .811, .184, .723, .044)
    for i in range(4):
        m.box(BRASS, 0, .127+.032*i, .329, .62, .012, .014)
    m.box(TEAL, 0, 1.095, -.053, .846, 1.73, .704, .126, steps=3)
    m.box('113431', 0, 1.079, .267, .803, 1.625, .082, .037)
    m.box(MINT, 0, 1.083, .31, .817, 1.636, .136, .067, steps=3)
    for y in (.363, 1.533, 1.572):
        m.box(IVORY, 0, y, .38, .715, .019, .007, .003)
    for s in SIDES:
        m.box(DEEP, .417*s, 1.077, -.025, .015, 1.445, .484, .006)
        m.box(TEAL, .427*s, 1.077, -.025, .004, 1.406, .446)
        for y in (1.5, 1.55):
            m.box(BRASS, .429*s, y, -.014, .006, .014, .471)
    for y in (.52, 1.46):
        m.box(BRASS, .37, y, .365, .085, .095, .062, .014)
        m.cyl(IVORY, .406, y, .352, .024, .138, n=10)
    for y in (.849, 1.236):
        m.disc(BRASS, -.275, y, .385, .054, .025)
        m.disc(WOOD, -.275, y, .413, .03, .045)
    m.cyl(CREAM, -.275, 1.044, .425, .028, .423)
    for y in (.901, 1.19):
        m.cyl(BRASS, -.275, y, .425, .03, .021)
    m.disc(BRASS, -.086, 1.704, .385, .083, .012, 20)
    m.disc(TEAL, -.086, 1.704, .394, .064, .009, 20)
    for i in range(3):
        m.box(IVORY, -.184, 1.67+i*.035, .402, .202+i*.033, .015, .006)
    m.box(DEEP, .222, 1.69, .384, .154, .063, .012, .005)
    m.box(RED, .222, 1.69, .39, .05, .02, .002)
    m.box(INK, 0, .758, -.408, .61, .56, .012)
    for i in range(10):
        m.box(TEAL, 0, .52+i*.051, -.416, .596, .019, .01)
    return m.finish()


def chair():
    """Bentwood dining chair. Preserve the top rail the hooked fingers clasp."""
    m = Model('chair')
    for s in SIDES:
        for t in SIDES:
            x, z = .231*s, .235*t
            m.cyl(BRASS, x, .019, z, .019, .038, n=8)
            m.rod(WOOD, (x, .036, z), (.163*s, .418, .146*t), .018, .03)
        m.rod(OAK, (.206*s, .169, -.195), (.206*s, .169, .195), .013)
        m.rod(WOOD, (.19*s, .393, -.156), (.202*s, .793, -.242), .022, .026)
    m.cyl(WOOD, 0, .411, 0, .263, .056, .261, 24)
    m.cyl(BRASS, 0, .442, 0, .256, .009, n=24)
    m.cyl(TEAL, 0, .469, 0, .248, .049, .226, 24)
    m.cyl(MINT, 0, .496, 0, .226, .009, .216, 24)
    for i in range(-2, 3):
        x = i*.061
        m.rod(BRASS if not i else OAK, (x, .469, -.189), (x, .783, -.239), .011, .016)
    m.box(WOOD, 0, .782, -.233, .481, .068, .061, .022, steps=2)
    m.box(OAK, 0, .85, -.245, .517, .081, .077, .022, steps=2)
    for s in SIDES:
        m.disc(BRASS, s*.2, .85, -.205, .014, .006, 8)
    return m.finish()


def cabinet(opened=False):
    """Walnut card index. Lower rows have paired drawers, the top is full width."""
    m = Model('cabinetOpen' if opened else 'cabinet')
    m.box(WOOD, 0, .053, -.012, .867, .106, .55, .013)
    m.box(BRASS, 0, .116, -.013, .851, .019, .542, .006)
    m.box(WOOD, 0, .58, -.022, .835, .921, .503)
    m.box(INK, 0, 1.177, -.267, .837, .351, .035)
    m.box(OAK, 0, 1.371, -.015, .876, .058, .545, .011)
    for s in SIDES:
        m.box(WOOD, .415*s, .733, -.022, .037, 1.255, .532, .008)
        m.box(BRASS, .415*s, .733, .248, .016, 1.212, .008)
        m.box(OAK, .43*s, .72, -.033, .012, 1.059, .414)
        m.box(WOOD, .437*s, .72, -.033, .003, 1.018, .367)
    if opened:
        m.box(OAK, 0, 1.066, .454, .735, .022, .49)
        m.box(WOOD, 0, 1.152, .218, .736, .192, .018)
        for s in SIDES:
            m.box(OAK, s*.369, 1.152, .454, .024, .192, .49)
            m.box(BRASS, s*.369, 1.245, .454, .027, .013, .49)
    for i in range(4):
        y = .276+i*.304
        z = .259 + (.46 if opened and i == 3 else 0)
        for x in ((0,) if i == 3 else (-.197, .197)):
            width = .777 if i == 3 else .38
            m.box(OAK, x, y, z, width, .282, .042, .008)
            m.box(TEAL if i == 3 else WOOD, x, y, z+.022, width-.054, .229, .005)
            m.box(BRASS, x, y+.046, z+.027, .207, .084, .014)
            m.box(IVORY, x, y+.046, z+.035, .176, .054, .004)
            m.box(INK, x, y-.048, z+.033, .156, .045, .018)
            m.box(BRASS, x, y-.028, z+.049, .179, .032, .036, .009)
    m.disc(GOLD, .281, 1.199, .299+(.46 if opened else 0), .037, .02)
    return m.finish()


def board():
    """A revolving slate in a brass pivot frame with a cast-iron stretcher."""
    m = Model('board')
    m.box(WOOD, 0, 1.3, -.007, 1.734, 1.141, .076, .012)
    m.box('223939', 0, 1.3, .033, 1.659, 1.041, .01)
    for s in SIDES:
        x = s*.885
        m.box(DEEP, x, .973, 0, .067, 1.849, .072, .012)
        m.ball(BRASS, x, 1.903, 0, .085, .092, .085)
        m.box(TEAL, x, .055, 0, .088, .085, .59, .018)
        for z in (-.235,.235):
            m.cyl(INK, x, .02, z, .045, .04, n=10)
            m.rod(BRASS, (x, .096, z), (x, .616, 0), .016)
        m.rod(BRASS, (s*.883, 1.302, 0), (s*.932, 1.302, 0), .059)
        m.disc(GOLD, x, 1.302, .041, .044, .028)
        m.box(BRASS, 0, 1.3+s*.534, .039, 1.692, .021, .02)
        m.box(TEAL, 0, 1.3+s*.574, 0, 1.691, .054, .09, .009)
        m.rod(TEAL, (0, .244, 0), (s*.876, .68, 0), .024)
        m.rod(TEAL, (0, .59, 0), (s*.876, .198, 0), .024)
        m.box(BRASS, .845*s, 1.3, .047, .025, 1.084, .028)
    m.box(DEEP, 0, .246, 0, 1.77, .055, .049)
    m.rod(BRASS, (0,.245,0), (0,.59,0), .019)
    m.disc(BRASS, 0, .42, .018, .079, .037, 20)
    m.disc(DEEP, 0, .42, .042, .052, .015)
    m.box(OAK, 0, .711, .107, 1.38, .043, .172, .011)
    m.rod(CREAM, (-.365, .744, .101), (-.146, .744, .119), .012)
    m.box(TEAL, .4, .75, .102, .264, .043, .098, .009)
    return m.finish()


def radio():
    """Deco vertical grille, large tuning wheel and a leather carrying bail."""
    m = Model('radio')
    for x in (-.192, .192):
        m.cyl(INK, x, .017, 0, .037, .034)
    m.box(WOOD, 0, .155, -.008, .58, .264, .202, .048, steps=3)
    m.box(IVORY, 0, .165, .087, .546, .226, .025, .012)
    m.box(DEEP, -.14, .16, .098, .237, .201, .014, .006)
    for i in range(-3,4):
        m.box(BRASS if i == 0 else MINT, -.14 + i*.031, .16, .109,
              .017, .19 - .012*abs(i), .015, .004)
    for y in (.049,.276):
        m.box(BRASS, 0, y, -.009, .572, .013, .203, .006)
    m.box(BRASS, .11, .217, .101, .256, .077, .016, .006)
    m.box(TEAL, .11, .217, .11, .232, .052, .006)
    for i in range(9):
        m.box(CREAM, .016+.023*i, .227, .114, .004, .019 if i%2 == 0 else .011, .002)
    m.box(RED, .084, .217, .115, .005, .049, .003)
    for x, r in ((.044,.038),(.177,.052)):
        m.disc(WOOD, x, .121, .103, r, .014)
        m.disc(BRASS, x, .121, .112, r*.88, .011)
        m.disc(TEAL, x, .121, .124, r*.74, .016)
        m.box(IVORY, x, .129, .133, .006, r*.78, .003, rot=(0,0,-.3))
    for s in SIDES:
        m.box(GOLD, s*.213, .29, -.014, .062, .022, .062, .006)
        m.rod(OAK, (s*.213,.292,-.014), (s*.185,.383,-.014), .017)
        m.disc(GOLD, s*.201, .337, .002, .008, .005, 8)
    m.box(WOOD, 0, .387, -.014, .402, .031, .037, .009)
    for s in SIDES:
        m.box(BRASS, s*.16, .387, -.014, .022, .034, .04, .004)
    for i in range(6):
        m.box(INK, 0, .085 + i*.028, -.108, .327, .011, .007)
    return m.finish()


def notebook():
    """Embossed sea-green field book with metal corners, clasp and a raised sunburst."""
    m = Model('notebook')
    m.box(DEEP, 0, .004, 0, .376, .008, .277, .003)
    m.box('d3b478', 0, .022, 0, .365, .029, .268, .006)
    for y in (.016, .025):
        m.box(IVORY, 0, y, 0, .367, .004, .271)
    m.box(TEAL, 0, .04, 0, .376, .009, .277, .004)
    m.box(DEEP, -.168, .024, 0, .041, .048, .278, .013)
    for z in (-.104, -.075, .075, .104):
        m.box(BRASS, -.168, .025, z, .043, .05, .015, .004)
    for s in SIDES:
        m.box(GOLD, .018, .046, s*.113, .292, .002, .004)
        m.box(GOLD, .018+s*.146, .046, 0, .004, .002, .229)
        m.box(BRASS, .165, .046, s*.12, .046, .004, .037)
        m.box(BRASS, 0, .046, .022*s, .09, .003, .09, rot=(0,tau/8,0))
    m.cyl(DEEP, 0, .048, 0, .056, .003, n=24)
    for i in range(8):
        a = tau*i/8
        m.box(IVORY, .032*sin(a), .051, .032*cos(a), .008, .002, .035, rot=(0,a,0))
    m.cyl(GOLD, 0, .051, 0, .017, .003)
    m.box(WOOD, .149, .047, 0, .081, .008, .048, .003)
    m.cyl(BRASS, .13, .053, 0, .012, .004)
    m.box(RED, -.08, .018, .146, .026, .003, .037, rot=(0,.11,0))
    return m.finish()


def clock():
    """Octagonal surround with a broad single gong and twin feet."""
    m = Model('clock')
    m.box(TEAL, 0, .157, -.009, .309, .263, .118, .036, steps=3)
    m.cyl(BRASS, 0, .16, .054, .146, .023, n=8, rot=FRONT)
    m.disc(DEEP, 0, .16, .064, .132, .009, 24)
    m.disc(CREAM, 0, .16, .069, .121, .006, 24)
    for i in range(12):
        a = i*tau/12
        m.box(WOOD, .105*sin(a), .16+.105*cos(a), .073,
              .011 if not i%3 else .005, .018, .002, rot=(0,0,-a))
    for a, length, width, z, color in ((-1.18,.079,.014,.075,DEEP),(.85,.095,.008,.077,INK),(2.8,.092,.004,.079,RED)):
        m.box(color, length*.5*sin(a), .16+length*.5*cos(a), z, width, length, .003, rot=(0,0,-a))
    m.disc(BRASS, 0, .16, .08, .014, .005)
    m.box(WOOD, 0, .235, .077, .061, .022, .007, .002)
    for s in SIDES:
        m.cyl(INK, s*.107, .005, .01, .017, .01, n=8)
        m.rod(BRASS, (s*.107,.007,.01), (s*.092,.064,.009), .012)
        m.rod(BRASS, (s*.082,.276,0), (s*.068,.315,0), .009)
    m.cyl(WOOD, 0, .304, 0, .097, .012, n=20)
    m.cyl(BRASS, 0, .321, 0, .096, .03, .064, 20)
    m.cyl(DEEP, 0, .343, 0, .029, .018)
    m.disc(BRASS, 0, .16, -.073, .026, .029)
    return m.finish()


def chalk():
    """Solid block chalk in a hinged school tin with a stepped ivory label."""
    m = Model('chalk')
    m.box(COPPER, 0, .009, -.014, .256, .018, .125, .006)
    for s in SIDES:
        m.box(WOOD, 0, .073, -.014+s*.061, .25, .134, .009, .004)
        m.box(OAK, s*.12, .073, -.014, .012, .134, .129, .004)
        m.disc(GOLD, s*.106, .107, .053, .008, .006, 8)
    for y in (.023, .133):
        m.box(BRASS, 0, y, -.014, .254, .012, .134, .003)
    m.box(TEAL, 0, .184, -.086, .247, .102, .011, .004, rot=(-.19,0,0))
    m.rod(BRASS, (-.135,.134,-.077), (.135,.134,-.077), .008)
    m.box(IVORY, 0, .077, .054, .158, .073, .006)
    for s in SIDES:
        m.box(COPPER, s*.058, .077, .058, .006, .063, .003)
    for i in (-1,0,1):
        m.box(TEAL, .026*i, .077, .06, .013, .045, .003, rot=(0,0,-.32))
    heights = [.214,.25,.261,.275,.239,.218,.28,.23,.192,.26]
    for i, height in enumerate(heights):
        x = .042*(i%5-2)
        color = ('fffdf5', 'fffbeb', 'f3b486', 'a6d8ba', 'fffdf5')[i%5]
        m.box(color, x, (.017+height)/2, -.04+(i//5)*.05, .035, height-.017, .036, .003)
    m.box('fffdf5', -.008, .017, .085, .227, .034, .034, .004, rot=(0,-.03,0))
    return m.finish()


def spray(empty=False):
    """Lacquer can with a ribbed shoulder and a square valve. Crushed state keeps the same livery."""
    m = Model('sprayEmpty' if empty else 'spray')
    m.cyl(DEEP, 0, .005, 0, .078, .01, n=20)
    m.cyl(BRASS, 0, .013, 0, .08, .009, n=20)
    if empty:
        # Flatten each pleat in a different direction to leave an irregular waist.
        import bmesh
        profile = [(.017,0,.076,.076),(.061,0,.076,.073),(.094,-.008,.085,.05),
                   (.123,.019,.047,.064),(.143,.023,.032,.071),(.165,.01,.065,.047),
                   (.192,-.008,.083,.048),(.222,-.013,.072,.076),(.246,-.013,.076,.076)]
        for j, (a,b) in enumerate(zip(profile,profile[1:])):
            bm = bmesh.new()
            rings = []
            for y, offset, rx, rz in (a,b):
                dent = 0 if y < .08 or y > .2 else .006
                rings.append([bm.verts.new((offset+rx*sin(t), y+dent*sin(3*t+14*y), rz*cos(t)))
                              for t in (i*tau/16 for i in range(16))])
            for i in range(16):
                bm.faces.new((rings[0][i-1], rings[0][i], rings[1][i], rings[1][i-1]))
            m.add(bm, (TEAL, BRASS, DEEP, COPPER, TEAL, MINT, DEEP, IVORY)[j], (0,0,0), (0,0,0))
        m.cyl(BRASS, -.013, .249, 0, .078, .01, n=20)
        m.cyl(TEAL, -.013, .266, 0, .072, .026, .034, 20)
        m.rod(INK, (-.013,.278,0), (.015,.31,0), .012)
        m.box(IVORY, .025, .318, 0, .045, .037, .037, .007, rot=(0,0,-.56))
        m.disc(RED, .025, .318, .02, .011, .008)
    else:
        m.cyl(TEAL, 0, .175, 0, .0765, .319, n=24)
        for y in (.033,.056,.271,.292,.315):
            m.cyl(GOLD, 0, y, 0, .077, .009, n=24)
        m.cyl(IVORY, 0, .212, 0, .077, .083, n=24)
        for i in range(4):
            m.box(RED, (i-1.5)*.021, .212, .077, .01, .055, .003, rot=(0,0,-.39))
        m.cyl(BRASS, 0, .334, 0, .08, .014, n=24)
        m.cyl(DEEP, 0, .35, 0, .069, .02, n=20)
        m.cyl(GOLD, 0, .369, 0, .066, .02, .039, 20)
        m.cyl(TEAL, 0, .382, 0, .038, .014)
        m.cyl(INK, 0, .395, 0, .016, .016)
        m.box(IVORY, 0, .413, 0, .052, .034, .049, .006)
        m.disc(RED, 0, .411, .026, .012, .006)
        m.disc(INK, 0, .411, .03, .005, .003)
    return m.finish()


def mobile():
    """Ivory field handset with an exposed aerial, rotary grille and round keys."""
    m = Model('mobile')
    m.box(IVORY, 0, .154, -.007, .16, .308, .071, .021, steps=2)
    m.box(TEAL, 0, .166, -.011, .164, .276, .045, .019, steps=2)
    m.box(DEEP, 0, .155, .025, .148, .289, .024, .012)
    for y in (.065, .098, .131):
        for x in (-.043,0,.043):
            m.disc(IVORY, x, y, .04, .013, .011, 10)
            m.disc(WOOD, x, y, .046, .004, .002, 8)
    m.disc(IVORY, 0, .032, .04, .013, .011)
    for s in SIDES:
        m.box(GOLD, .043*s, .032, .04, .027, .009, .009)
        m.box(BRASS, .075*s, .265, -.001, .013, .063, .043, .005)
    m.box(RED, .036, .163, .04, .058, .02, .011, .005)
    m.box(MINT, -.036, .163, .04, .058, .02, .011, .005)
    m.box(BRASS, 0, .222, .037, .13, .081, .008)
    m.box('5efbd7', 0, .222, .042, .111, .064, .002)
    for i in range(4):
        m.box(DEEP, -.045+.008*i, .235+i*.002, .044, .004, .004+i*.004, .002)
    for x in (.019,.031,.043):
        m.box(DEEP, x, .24, .044, .008, .009, .002)
    m.box(DEEP, 0, .209, .044, .085, .004, .002)
    m.disc(BRASS, 0, .283, .035, .025, .011)
    m.disc(INK, 0, .283, .042, .02, .005)
    for y in (.275,.283,.291):
        m.box(GOLD, 0, y, .045, .029, .003, .002)
    m.cyl(WOOD, -.048, .316, 0, .02, .028)
    m.cyl(BRASS, -.048, .35, 0, .012, .054, .009)
    m.cyl(DEEP, -.048, .375, 0, .014, .01)
    m.box(TEAL, 0, .124, -.039, .126, .201, .016, .006)
    for i in range(4):
        m.box(IVORY, 0, .061+i*.014, -.046, .094, .005, .005)
    return m.finish()


def phone():
    """Dark Bakelite telephone and an octagonal, turned-pedestal switchboard stand."""
    m = Model('phone')
    for s in SIDES:
        for t in SIDES:
            x, z = s*.285, t*.208
            m.cyl(BRASS, x, .024, z, .041, .048)
            m.rod(WOOD, (x,.057,z), (.025*s,.221,.019*t), .041, .063)
    for y,h,r,top,color in [
        (.2,.13,.123,.104,OAK),(.28,.032,.119,.125,BRASS),(.402,.22,.101,.057,WOOD),
        (.537,.067,.074,.078,BRASS),(.596,.05,.114,.082,OAK),(.661,.096,.083,.168,WOOD)
    ]:
        m.cyl(color,0,y,0,r,h,top,16)
    m.box(WOOD, 0, .715, 0, .566, .047, .481, .022)
    m.box(TEAL, 0, .798, 0, .635, .141, .53, .031, steps=2)
    m.box(BRASS, 0, .879, 0, .702, .036, .552, .015)
    m.box(WOOD, 0, .898, 0, .72, .024, .58, .011)
    for s in SIDES:
        for i in range(5):
            m.box(DEEP, s*(.091+.037*i), .798, .265, .016, .073, .005)
    m.disc(BRASS, 0, .822, .271, .035, .016)
    m.disc(RED, 0, .822, .279, .014, .006)
    m.box(INK, 0, .938, 0, .485, .056, .421, .022)
    m.box(DEEP, 0, .977, 0, .463, .067, .396, .032, steps=3)
    m.box(BRASS, 0, .972, 0, .464, .01, .397, .005)
    m.box(TEAL, 0, 1.034, -.102, .323, .14, .186, .045, steps=2)
    angle = .56
    def dial(color, x, lift, z, radius, thickness, sides=24):
        m.cyl(color, x, 1.038+lift*cos(angle)-z*sin(angle), .051+lift*sin(angle)+z*cos(angle),
              radius, thickness, n=sides, rot=(angle,0,0))
    dial(DEEP,0,0,0,.157,.09,32)
    dial(BRASS,0,.046,0,.139,.021,32)
    dial(CREAM,0,.059,0,.128,.012,32)
    for i in range(10):
        a = i*tau/11 + .28
        dial(WOOD,.097*sin(a),.066,-.097*cos(a),.019,.004,10)
    dial(TEAL,0,.068,0,.059,.009)
    dial(GOLD,0,.074,0,.036,.008)
    for s in SIDES:
        m.rod(BRASS,(s*.105,1.064,-.111),(s*.12,1.175,-.118),.014)
        m.rod(INK,(s*.12,1.169,-.155),(s*.12,1.169,-.075),.012)
    # The coil ends at the earpiece but must not be included in the moving buffer.
    points = [(-.232,1.141,-.118),(-.304,1.077,-.075),(-.312,.983,.096),(-.319,.92,.273)]
    for i in range(57):
        a = i*tau/7
        points.append((-.304-.014*cos(a),.881-.351*i/56,.322+.014*sin(a)))
    points.extend([(-.312,.491,.321),(-.285,.46,.316),(-.239,.456,.314),
                   (-.213,.505,.312),(-.213,.87,.31),(-.203,.933,.287),(-.188,.971,.155)])
    m.cable(INK,points,.006)
    handset_start = len(m.points)
    m.box(IVORY,0,1.199,-.118,.419,.062,.076,.028,steps=2)
    for s in SIDES:
        m.ball(IVORY,s*.185,1.176,-.118,.131,.089,.125,power=.8,n=12)
        m.cyl(IVORY,s*.216,1.139,-.118,.079,.087,.055,16)
        m.cyl(BRASS,s*.216,1.107,-.118,.081,.018,n=16)
        m.cyl(DEEP,s*.216,1.082,-.118,.078,.033,.081,16)
    obj = m.finish()
    obj['handsetStart'] = handset_start
    return obj


def variants():
    return [factory() for factory in (
        lamp, fridge, chair, cabinet, lambda: cabinet(True), board, radio,
        notebook, clock, chalk, spray, lambda: spray(True), mobile, phone
    )]
