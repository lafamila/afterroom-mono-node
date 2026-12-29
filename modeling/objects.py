"""Afterroom prop collection. All measurements in meters. Local +Z faces the player."""
from math import cos, sin, tau
from geometry import Model

INK = '252829'
RUBBER = '383938'
STEEL = '898983'
NICKEL = 'c3bfac'
WHITE = 'efe5c4'
BRASS = 'b48b50'
OAK = '986343'
WOOD = '624635'
RED = 'bd3e27'
RUST = '813d2a'
HONEY = 'f9bc57'
GREEN = '406456'


def lamp():
    m = Model('lamp')
    m.cyl(RUBBER, 0, .014, 0, .209, .028, n=24)
    m.cyl(BRASS, 0, .045, 0, .21, .044, .159, 24)
    m.cyl(WOOD, 0, .08, 0, .152, .04, .07, 20)
    m.cyl(BRASS, 0, .118, 0, .064, .048, .045)
    m.cyl('805937', 0, .698, 0, .032, 1.16, .023)
    for y in (.145, .225, 1.085, 1.185):
        m.cyl(BRASS, 0, y, 0, .038, .028)
    m.cyl(BRASS, 0, 1.248, 0, .024, .12, .062)
    m.cyl(WOOD, 0, 1.32, 0, .061, .06, .05)
    m.ball(WHITE, 0, 1.394, 0, .116, .142, .116)
    # A tapered pleated shade. Dark braid separates the linen panels.
    m.cyl('f5d18d', 0, 1.52, 0, .26, .38, .17, 20)
    for i in range(20):
        a = tau * i / 20
        m.rod('d4ab6c', (.26*cos(a), 1.33, .26*sin(a)), (.17*cos(a), 1.71, .17*sin(a)), .003, n=5)
    for y, r in ((1.33, .266), (1.706, .176)):
        m.cyl('ab633e', 0, y, 0, r, .024, n=20)
        m.cyl('e0ba73', 0, y, 0, r+.001, .007, n=20)
    m.ball(BRASS, 0, 1.721, 0, .04, .044, .04)
    m.rod(BRASS, (.05, 1.33, .026), (.106, 1.33, .026), .005)
    m.cyl('dfbb79', .106, 1.216, .026, .004, .226, n=6)
    m.ball('9d4931', .106, 1.088, .026, .029, .05, .029)
    return m.finish()


def fridge():
    m = Model('fridge')
    body, enamel = '95a991', 'c6c9ac'
    m.box(RUBBER, 0, .061, -.034, .753, .122, .65, .025)
    m.box(body, 0, 1.017, -.039, .85, 1.886, .682, .058, steps=3)
    m.box('52695d', 0, 1.01, .307, .807, 1.836, .032, .014)
    m.box(enamel, 0, .733, .337, .832, 1.262, .083, .039, steps=3)
    m.box('d0d5b9', 0, 1.66, .337, .832, .555, .083, .039, steps=3)
    for y, h in ((1.039, .402), (1.578, .203)):
        for s in (-1, 1):
            m.box('797665', -.295, y+s*h*.45, .398, .065, .058, .055, .012)
        m.box(NICKEL, -.295, y, .430, .048, h+.034, .043, .016, steps=2)
        m.box('ffedbd', -.309, y, .452, .006, h-.038, .002)
    for y in (.195, 1.257, 1.482, 1.836):
        m.box(STEEL, .41, y, .307, .041, .132, .063, .009)
    m.box('40534d', .222, 1.69, .381, .156, .072, .008, .003)
    m.box('9f5835', .222, 1.69, .386, .046, .017, .004)
    for x in (.164, .28):
        m.disc(NICKEL, x, 1.69, .386, .006, .003, n=8)
    # Utility inspection card and a red enamel magnet.
    m.box('eee2ad', .128, 1.074, .382, .204, .243, .006, rot=(0, 0, -.082))
    m.box('9f4934', .137, 1.132, .386, .136, .013, .003, rot=(0, 0, -.082))
    for i, w in enumerate((.13, .093, .117, .071)):
        m.box('857f65', .051+w/2, 1.093-.026*i, .386, w, .005, .003, rot=(0, 0, -.082))
    m.disc(RED, .154, 1.189, .388, .027, .018)
    m.box('3f4a40', 0, .13, .382, .51, .056, .009)
    for i in range(3):
        m.box('84917c', 0, .113+i*.017, .388, .51, .006, .004)
    # Rear kick plate and compressor grille.
    m.box(STEEL, 0, .915, -.382, .617, 1.343, .025, .01)
    for i in range(14):
        m.box('4a524d', 0, .307+i*.09, -.401, .592, .023, .018)
    return m.finish()


def radio():
    m = Model('radio')
    leather, trim = '864329', 'd68d51'
    for x in (-.196, .196):
        m.box(INK, x, .016, 0, .072, .032, .124, .008)
    m.box(leather, 0, .159, -.012, .58, .27, .188, .027, steps=2)
    m.box(trim, 0, .16, .078, .555, .248, .032, .014, steps=2)
    m.box('443d34', 0, .16, .095, .524, .221, .009)
    # Wide speaker with horizontal louvers and scalloped metal corners.
    m.disc('aa7648', -.138, .159, .102, .103, .01, 24)
    m.disc('171c1d', -.138, .159, .108, .095, .009, 24)
    for i in range(-6, 7):
        m.box('a38e6b', -.138, .159+i*.014, .115, 2*(.094**2-(i*.014)**2)**.5, .006, .005)
    # Amber analog dial and a thin red tuning needle.
    m.box('bbad8e', .11, .217, .102, .246, .062, .012, .004)
    m.box('dbc676', .11, .217, .109, .234, .05, .004)
    for i in range(19):
        m.box('433829', .008+.0113*i, .227, .112, .0024, .021 if i % 3 == 0 else .01, .002)
    m.box('584732', .11, .209, .112, .216, .002, .002)
    m.box(RED, .083, .215, .114, .005, .044, .003)
    for x in (.03, .19):
        m.disc(BRASS, x, .116, .109, .046, .017)
        m.disc(INK, x, .116, .119, .038, .018)
        m.disc(NICKEL, x, .116, .129, .026, .004)
        m.box(RUBBER, x-.006, .132, .132, .003, .019, .002, rot=(0, 0, .34))
    for i in range(3):
        m.box(WHITE if i else RED, .088+i*.021, .094, .11, .016, .021, .024, .002)
    for x in (-.206, .206):
        m.box(BRASS, x, .3, -.014, .047, .024, .047, .006)
        m.box(INK, x, .341, -.014, .028, .095, .033, .004)
        m.disc(BRASS, x, .348, .003, .009, .004, 8)
    m.box(INK, 0, .387, -.014, .44, .031, .037, .009)
    m.box('674633', 0, .386, .005, .322, .015, .003)
    m.rod(NICKEL, (-.223, .294, -.074), (.255, .344, -.076), .007, end=.0045)
    m.ball(INK, .255, .344, -.076, .018, .018, .018)
    for i in range(5):
        m.box('402c22', 0, .094+i*.022, -.107, .377, .008, .004)
    return m.finish()


def notebook():
    m = Model('notebook')
    cover = '88513a'
    m.box(cover, 0, .004, 0, .376, .008, .275, .003)
    m.box('d1b883', 0, .021, 0, .359, .03, .265, .005)
    for y in (.014, .021, .028):
        m.box('b09867', 0, y, 0, .361, .002, .266)
    m.box('f0e1ad', 0, .037, 0, .361, .005, .265)
    m.box('9b4e2b', 0, .042, 0, .376, .006, .275, .002)
    m.box(WOOD, -.166, .024, 0, .044, .048, .277, .005)
    m.box('d8b565', -.143, .045, 0, .004, .003, .273)
    m.box('f0daa6', .006, .046, -.041, .184, .003, .103)
    m.box('b73d2b', .006, .048, -.066, .145, .002, .012)
    for z in (-.038, -.017):
        m.box('9b8462', .006, .048, z, .14, .002, .005)
    m.box('282d33', .128, .046, 0, .017, .005, .278)
    m.box(RED, .057, .018, .141, .024, .003, .045, rot=(0, -.08, 0))
    for i in (-1, 1):
        m.box(BRASS, .176, .046, i*.12, .024, .003, .036)
    return m.finish()


def board():
    m = Model('board')
    m.box('34483d', 0, 1.30, 0, 1.77, 1.13, .074, .008)
    m.box('294238', 0, 1.30, .036, 1.7, 1.055, .004)
    for s in (-1, 1):
        x = s*.876
        m.box(OAK, x, 1.038, 0, .084, 1.821, .109, .009)
        m.box('bd895c', x, 1.294, .056, .042, 1.19, .006)
        m.box(WOOD, x, .11, 0, .097, .084, .6, .012)
        m.box('7a5038', 0, 1.30+s*.576, 0, 1.725, .094, .113, .01)
        m.box('b68356', 0, 1.30+s*.551, .058, 1.683, .016, .006)
        for t in (-1, 1):
            m.rod(OAK, (x, .139, t*.244), (x, .532, 0), .018)
            m.disc(INK, x, .049, t*.228, .049, .047, n=10)
            m.disc(STEEL, x, .049, t*.228, .023, .052, n=10)
            m.disc(BRASS, x, 1.30+t*.492, .068, .018, .016)
    m.box(WOOD, 0, .294, -.006, 1.749, .052, .042, .005)
    m.box('795037', 0, .717, .12, 1.681, .038, .163, .006)
    m.box('c58c55', 0, .739, .191, 1.681, .029, .017, .005)
    for i, color in enumerate((WHITE, 'e2c97a', 'b1cddd')):
        m.rod(color, (-.512+i*.134, .746, .122), (-.412+i*.134, .746, .127+i*.013), .009)
    m.box('494845', .527, .753, .115, .21, .036, .093, .006)
    m.box('ba8351', .527, .788, .115, .206, .043, .086, .012)
    return m.finish()


def clock():
    m = Model('clock')
    m.disc('8f352b', 0, .16, -.01, .146, .11, 32)
    m.disc(RED, 0, .16, .044, .143, .032, 32)
    m.disc(BRASS, 0, .16, .06, .136, .015, 32)
    m.disc('ead9a4', 0, .16, .068, .123, .007, 32)
    for i in range(12):
        a = i*tau/12
        m.box(INK, .104*sin(a), .16+.104*cos(a), .072,
              .009 if i%3==0 else .005, .021 if i%3==0 else .014, .002, rot=(0, 0, -a))
    for angle, length, width, z, color in ((-.92, .071, .012, .074, INK),
                                           (1.2, .099, .008, .076, INK),
                                           (3.61, .108, .004, .078, RED)):
        m.box(color, length*.5*sin(angle), .16+length*.5*cos(angle), z,
              width, length, .003, rot=(0, 0, -angle))
    m.disc('8a3f24', 0, .16, .08, .012, .005)
    for s in (-1, 1):
        m.rod(BRASS, (s*.107, .007, .01), (s*.071, .06, .008), .012)
        m.cyl(RUBBER, s*.107, .005, .01, .017, .01, n=8)
        m.rod(BRASS, (s*.063, .27, 0), (s*.105, .332, 0), .009)
        m.ball(RED, s*.096, .304, 0, .134, .067, .133, rot=(0, 0, -s*.52), n=12)
        m.ball(BRASS, s*.114, .335, 0, .018, .022, .018, rot=(0, 0, -s*.52))
    m.cyl(STEEL, 0, .309, 0, .005, .06)
    m.box(BRASS, 0, .337, 0, .065, .018, .022, .006)
    m.disc(BRASS, 0, .16, -.073, .022, .018)
    m.box(NICKEL, 0, .16, -.083, .064, .016, .009)
    return m.finish()


def chair():
    m = Model('chair')
    vinyl = '9d5035'
    for s in (-1, 1):
        for t in (-1, 1):
            m.rod(STEEL, (.231*s, .035, .235*t), (.194*s, .434, .165*t), .017)
            m.cyl(RUBBER, .231*s, .02, .235*t, .019, .04, n=8)
        m.rod(STEEL, (.18*s, .385, -.172), (.18*s, .829, -.249), .018)
        m.rod('736862', (.194*s, .366, -.173), (.194*s, .366, .173), .01)
        m.disc(BRASS, .18*s, .751, -.266, .014, .018)
    m.box('4b392f', 0, .405, 0, .493, .031, .461, .013)
    m.box(vinyl, 0, .461, 0, .533, .092, .489, .044, steps=3)
    m.box('b96847', 0, .448, .243, .446, .009, .005, .002)
    m.box(vinyl, 0, .756, -.227, .518, .272, .083, .038, rot=(-.17, 0, 0), steps=3)
    for y in (.682, .756, .83):
        m.box('82432f', 0, y, -.182-(y-.756)*.17, .416, .005, .004)
    return m.finish()


def cabinet(opened=False):
    m = Model('cabinetOpen' if opened else 'cabinet')
    m.box('4c5651', 0, .045, 0, .818, .09, .504, .011)
    if opened:
        # The case and top drawer are separate open shells. Leave the cavity empty for game props.
        m.box('6a766b', 0, .555, -.024, .876, .954, .531, .016, steps=2)
        m.box('35453f', 0, .579, .24, .807, .932, .024)
        m.box('6a766b', 0, 1.367, -.024, .876, .066, .531, .016, steps=2)
        m.box('35453f', 0, 1.183, -.276, .838, .313, .023)
        for s in (-1, 1):
            m.box('6a766b', s*.419, 1.185, -.024, .038, .333, .531, .009)
            m.box('687565', s*.369, 1.152, .454, .024, .192, .49, .004)
            m.box('a4a694', s*.382, 1.104, .458, .008, .021, .479)
        m.box('626c5b', 0, 1.066, .454, .735, .022, .49, .004)
        m.box('4a564b', 0, 1.152, .218, .736, .192, .018, .004)
    else:
        m.box('6a766b', 0, .739, -.024, .876, 1.322, .531, .016, steps=2)
        m.box('35453f', 0, .733, .24, .807, 1.239, .024)
    for i in range(4):
        y = .276+i*.304
        offset = .46 if opened and i == 3 else 0
        m.box('8b9885' if i != 2 else '87927d', 0, y, .259+offset, .785, .288, .042, .009)
        m.box('5a6357', 0, y+.044, .284+offset, .215, .08, .011, .004)
        m.box('ded1a7', 0, y+.044, .291+offset, .18, .055, .004)
        m.box('867758', -.018, y+.045, .294+offset, .096+i*.008, .009, .002)
        m.box('333d38', 0, y-.055, .284+offset, .231, .056, .008, .003)
        m.box('a7ab95', 0, y-.038, .302+offset, .252, .031, .042, .005)
        for s in (-1, 1):
            m.disc('6c7266', s*.103, y-.04, .324+offset, .005, .002, 8)
    m.disc(NICKEL, .316, 1.243, .29+offset, .028, .023)
    m.box(INK, .316, 1.243, .302+offset, .006, .027, .003)
    return m.finish()


def player():
    """Field technician with a sealed hood, black visor and an old filtration pack."""
    m = Model('player')
    shell, seam, cuff = 'dca334', 'a76e24', '584838'
    mask, glass = '212b2a', '263b3e'
    for s in (-1, 1):
        x = s*.104
        # Molded rubber boot with separate tread, reinforced toe and ankle cuff.
        m.box('202425', x, .028, .035, .176, .056, .298, .024)
        m.box('3b3730', x, .093, .033, .163, .101, .281, .043, steps=2)
        m.box('49443a', x, .158, -.012, .139, .14, .17, .041)
        m.box(INK, x, .216, -.009, .157, .041, .186, .017)
        m.ball(shell, x, .374, -.008, .179, .331, .201, power=.68)
        m.cyl('dfce86', x, .31, -.008, .108, .045, n=12)
        m.ball(shell, x, .653, 0, .201, .424, .229, power=.65)
        m.box(cuff, x, .491, .095, .133, .158, .044, .019)
        m.box('665747', x, .496, .12, .097, .106, .019, .009)
        for y in (.458, .49, .522):
            m.box(RUBBER, x, y, .13, .077, .008, .004)
        # Sleeves project outward from the shoulders and return at the gloves.
        m.ball(shell, s*.238, 1.207, -.015, .174, .36, .208, (0, 0, s*.148), power=.73)
        m.ball('cc902f', s*.264, .969, .026, .155, .313, .167, (-.28, 0, 0), power=.66)
        m.cyl('f1dc90', s*.251, 1.138, -.015, .109, .052, n=12, rot=(0, 0, s*.148))
        m.cyl(INK, s*.254, .863, .062, .081, .088, n=10, rot=(-.29, 0, 0))
        m.ball(RUBBER, s*.251, .765, .096, .137, .178, .134, (-.28, 0, 0), power=.65)
        m.ball(INK, s*.195, .768, .136, .063, .104, .077, (0, 0, s*.32))
    m.ball(shell, 0, .83, 0, .403, .256, .257, power=.71, n=12)
    m.ball(shell, 0, 1.129, -.008, .446, .541, .316, power=.63, n=16)
    m.box(seam, 0, 1.144, .151, .032, .391, .012)
    m.box(BRASS, 0, 1.163, .16, .01, .304, .007)
    m.box(RUBBER, 0, .914, .001, .438, .089, .325, .042, steps=2)
    m.box(STEEL, 0, .914, .168, .124, .067, .024, .009)
    m.box(INK, 0, .914, .182, .065, .033, .006)
    for s in (-1, 1):
        m.box('504937', s*.132, 1.157, .143, .049, .435, .03, .012, (0, 0, -s*.113))
        m.box(NICKEL, s*.135, 1.153, .163, .056, .052, .015, .005)
        m.box('434035', s*.135, 1.153, .172, .036, .027, .005)
        m.box('70552d', s*.142, .92, .169, .122, .133, .072, .011)
        m.box('947442', s*.142, .949, .211, .118, .055, .017, .006)
        m.disc(BRASS, s*.142, .94, .222, .009, .005, 8)
    # A rear oxygen pack with pressure tanks and stripes visible in the dark.
    m.box('424239', 0, 1.145, -.193, .313, .459, .155, .043, steps=2)
    m.box('85806b', 0, 1.163, -.272, .197, .321, .033, .014)
    m.box('d5ca7e', 0, 1.237, -.291, .176, .057, .009)
    for i in range(4):
        m.box('343d38', 0, 1.049+i*.027, -.292, .143, .013, .008)
    for s in (-1, 1):
        m.ball('bec3a1', s*.147, 1.159, -.218, .102, .39, .109, power=.71)
        for y in (1.061, 1.254):
            m.cyl('41443b', s*.147, y, -.218, .056, .046, n=10)
    # Sealed hood. Ink trim and a sliver of turquoise reflection keep the visor legible.
    m.cyl(cuff, 0, 1.374, -.002, .183, .086, .16)
    m.ball('e4b448', 0, 1.592, 0, .433, .44, .421, power=.8, n=16)
    m.ball(mask, 0, 1.596, .125, .39, .32, .232, power=.68, n=16)
    m.ball(glass, 0, 1.631, .165, .349, .198, .183, power=.58, n=16)
    m.box('477275', -.027, 1.675, .253, .181, .015, .003, rot=(0, 0, .025))
    m.box('749698', .094, 1.676, .25, .039, .012, .003)
    m.box('1f2827', 0, 1.486, .208, .209, .121, .078, .036, steps=2)
    m.disc('8a8170', 0, 1.483, .252, .061, .024)
    m.disc(INK, 0, 1.483, .266, .046, .011)
    for i in (-1, 0, 1):
        m.box('504e42', 0, 1.483+i*.021, .274, .064, .007, .006)
    for s in (-1, 1):
        m.rod('3b423b', (s*.087, 1.479, .167), (s*.141, 1.47, .218), .057, end=.048, n=10)
        m.disc('b87838', s*.144, 1.467, .222, .045, .037, 10)
        m.disc('292f2e', s*.144, 1.467, .244, .037, .01, 10)
    return m.finish()


def spray():
    """Enamel paint can with a wraparound scarlet band and exposed push nozzle."""
    m = Model('spray')
    scarlet, vermilion, enamel = 'cb2d23', 'f05231', 'f3e4bd'
    # Rolled steel seams and a raised band wrapping the cream label.
    m.cyl('76756c', 0, .004, 0, .078, .008, n=24)
    m.cyl('d4cdb8', 0, .011, 0, .08, .009, n=24)
    m.cyl(enamel, 0, .174, 0, .076, .32, n=24)
    m.cyl(scarlet, 0, .053, 0, .0766, .073, n=24)
    for y, color in ((.101, vermilion), (.296, INK), (.311, scarlet)):
        m.cyl(color, 0, y, 0, .0766, .009, n=24)
    m.cyl(scarlet, 0, .217, 0, .0766, .132, n=24)
    # A cream location-arrow badge, with a dark outline and two sienna label rules.
    m.disc('76251e', 0, .218, .07, .046, .012, 20)
    m.disc(enamel, 0, .218, .075, .041, .004, 20)
    for s in (-1, 1):
        m.box(scarlet, .012*s, .224, .078, .013, .047, .002, rot=(0, 0, s*.57))
    m.box(scarlet, 0, .207, .078, .012, .03, .002)
    for y, width in ((.133, .069), (.122, .046)):
        m.box('80553c', 0, y, .076, width, .005, .002)
    # A crimped shoulder, dark valve stem and ribbed plastic nozzle.
    m.cyl('918d84', 0, .332, 0, .08, .01, n=24)
    m.cyl('c7c4ae', 0, .343, 0, .078, .014, .074, n=24)
    m.cyl('b7b7a6', 0, .362, 0, .074, .024, .048, n=24)
    m.cyl('ddd9c5', 0, .377, 0, .048, .01, n=20)
    m.cyl('746b5c', 0, .385, 0, .032, .01, n=16)
    m.cyl(INK, 0, .39, 0, .017, .014)
    m.cyl(scarlet, 0, .411, 0, .025, .036, n=16)
    m.cyl(vermilion, 0, .428, 0, .025, .004, n=16)
    m.disc(WHITE, 0, .411, .025, .012, .009)
    m.disc(INK, 0, .411, .03, .006, .003)
    for i in (-1, 0, 1):
        m.box('f46b4b', 0, .429, i*.009-.005, .032, .002, .003)
    return m.finish()


def phone():
    """A direct-line rotary phone on its original walnut switchboard stand."""
    m = Model('phone')
    walnut, maple, lacquer = '673820', 'af7345', '894727'
    cherry, red, wine = 'fb392c', 'd11f1a', '7c1414'
    # Turned feet, lower shelf and the narrow telephone table.
    for s in (-1, 1):
        for t in (-1, 1):
            x, z = s*.285, t*.208
            m.cyl(BRASS, x, .018, z, .034, .036, .032, n=10)
            m.cyl(walnut, x, .361, z, .032, .656, .045, n=10)
            for y in (.113, .65, .713):
                m.cyl(lacquer, x, y, z, .048, .027, n=10)
            m.ball(lacquer, x, .683, z, .115, .073, .115)
    m.box(walnut, 0, .139, 0, .626, .038, .46, .012)
    m.box(maple, 0, .159, 0, .625, .011, .454, .004)
    m.box(walnut, 0, .792, 0, .64, .154, .496, .009)
    m.box(lacquer, 0, .794, .251, .582, .119, .019, .006)
    m.box(maple, 0, .744, .262, .562, .008, .004)
    for s in (-1, 1):
        m.disc(BRASS, .248*s, .792, .262, .012, .008, 10)
        for i in (-1, 0, 1):
            m.box(walnut, .097*s, .79+.02*i, .262, .092, .008, .005)
    m.disc('493925', 0, .822, .267, .029, .014)
    m.disc(BRASS, 0, .822, .274, .023, .009)
    m.disc('b9471f', 0, .822, .279, .014, .006)
    m.box('42291e', 0, .867, 0, .696, .025, .551, .008)
    m.box(lacquer, 0, .888, 0, .72, .044, .58, .013, steps=2)
    m.box('d2904d', 0, .888, .29, .689, .007, .002)
    # The rotary face pitches toward the caller. Layer the ivory finger holes over a dark annulus.
    m.box(INK, 0, .921, 0, .419, .021, .409, .01)
    m.box(red, 0, .957, 0, .446, .077, .424, .032, steps=3)
    m.box('bc1815', 0, 1.016, -.092, .381, .144, .213, .044, steps=3)
    angle = .465
    origin = (0, 1.023, .047)
    m.box(red, *origin, .409, .091, .319, .04, (angle, 0, 0), steps=3)
    m.box(cherry, 0, 1.096, -.129, .414, .071, .126, .028, steps=2)

    def dial(color, x, height, z, radius, thickness, segments):
        m.cyl(color, x, origin[1]+height*cos(angle)-z*sin(angle),
              origin[2]+height*sin(angle)+z*cos(angle), radius, thickness, n=segments, rot=(angle, 0, 0))

    dial(wine, 0, .047, 0, .132, .014, 32)
    dial('b99760', 0, .056, 0, .124, .012, 32)
    dial('34271f', 0, .064, 0, .116, .012, 32)
    for i in range(10):
        a = i*tau / 11 + .15
        x, z = .09*sin(a), -.09*cos(a)
        dial(WHITE, x, .072, z, .018, .006, 10)
        dial('382e26', x, .076, z, .0115, .004, 10)
    dial(BRASS, 0, .071, 0, .057, .009, 24)
    dial('f0dcb4', 0, .077, 0, .045, .006, 24)
    dial('cb271a', 0, .081, 0, .017, .004, 12)
    for s in (-1, 1):
        m.box('a01614', s*.122, 1.123, -.118, .049, .07, .104, .018, steps=2)
        m.cyl(INK, s*.122, 1.151, -.118, .019, .029, n=10)
    # A single swept tube forms the cord, hanging over the front of the table.
    points = [(-.268, 1.121, -.118), (-.315, 1.09, -.103), (-.327, 1.01, -.037),
              (-.335, .933, .128), (-.335, .926, .25), (-.332, .913, .309)]
    for i in range(89):
        a = i*tau/8
        points.append((-.315-.017*cos(a), .89-.39*i/88, .328+.017*sin(a)))
    points.extend([(-.329, .46, .316), (-.31, .437, .311), (-.278, .43, .31),
                   (-.251, .444, .307), (-.242, .473, .307), (-.244, .86, .314),
                   (-.241, .908, .303), (-.238, .927, .279), (-.226, .944, .16),
                   (-.196, .95, .145)])
    m.cable('2b2221', points, .0065)
    # The handset occupies the final, contiguous range of the game vertex buffer.
    handset_start = len(m.points)
    m.box(cherry, 0, 1.194, -.118, .398, .072, .089, .034, steps=3)
    for s in (-1, 1):
        m.ball(red, s*.195, 1.17, -.118, .155, .102, .115, (0, 0, -s*.39), power=.75, n=12)
        rot = (0, 0, -s*.24)
        m.cyl(cherry, s*.225, 1.141, -.118, .078, .077, .055, 20, rot)
        m.cyl(wine, s*.215, 1.104, -.118, .082, .016, n=20, rot=rot)
        m.cyl(red, s*.212, 1.09, -.118, .083, .018, n=20, rot=rot)
        m.cyl('6f1a17', s*.208, 1.08, -.118, .053, .009, n=20, rot=rot)
    obj = m.finish()
    obj['handsetStart'] = handset_start
    return obj


def spray_empty():
    """A discarded tin with an accordion dent, torn paint wrap and a snapped actuator."""
    import bmesh

    m = Model('sprayEmpty')
    m.cyl('565953', 0, .004, 0, .078, .008, n=24)
    m.cyl('aaa99c', 0, .011, 0, .08, .009, n=24)
    # Each fold moves the axis and flattens the front or side of the can independently.
    # The original bright label survives only as a few fragments around the bottom seam.
    profile = [
        (.014, 0, .076, .076, 0),
        (.036, 0, .076, .076, 0),
        (.065, 0, .075, .075, .002),
        (.084, -.006, .081, .062, .005),
        (.101, .004, .069, .041, .008),
        (.126, .023, .047, .064, .009),
        (.139, .027, .034, .072, .011),
        (.155, .019, .048, .062, .009),
        (.178, .004, .079, .046, .007),
        (.194, -.008, .085, .059, .005),
        (.214, -.013, .076, .072, .003),
        (.239, -.013, .076, .076, 0),
    ]
    for j, (low, high) in enumerate(zip(profile, profile[1:])):
        bm = bmesh.new()
        rings = []
        for y, offset, rx, rz, wrinkle in (low, high):
            ring = []
            for i in range(24):
                a = tau*i/24
                r = 1 + 5*wrinkle*sin(5*a+24*y)
                ring.append(bm.verts.new((offset + rx*sin(a)*r, y + wrinkle*cos(a+.5), rz*cos(a)*r)))
            rings.append(ring)
        for i in range(24):
            bm.faces.new((rings[0][i-1], rings[0][i], rings[1][i], rings[1][i-1]))
        color = ('894439', 'ab9784', '9a9e98', '868b89', '9d9e95', '696f70',
                 '777976', 'adae9f', '888e8e', 'a7a89f', '858b89')[j]
        m.add(bm, color, (0, 0, 0), (0, 0, 0))
    m.cyl('646961', -.013, .24, 0, .08, .01, n=24)
    m.cyl('b1b3a8', -.013, .249, 0, .078, .014, .074, n=24)
    m.cyl('828880', -.013, .268, 0, .074, .024, .048, n=24)
    m.cyl('bfc0b4', -.013, .282, 0, .048, .008, n=20)
    m.cyl('5d5d54', -.013, .29, 0, .029, .012, n=16)
    m.rod('333531', (-.013, .292, 0), (.01, .31, 0), .013)
    m.cyl('953d30', .021, .313, 0, .024, .033, n=16, rot=(0, 0, -1.05))
    m.cyl('b8624c', .036, .321, 0, .024, .004, n=16, rot=(0, 0, -1.05))
    m.disc('ada693', .021, .313, .024, .011, .008, 12)
    m.disc(INK, .021, .313, .029, .005, .003, 10)
    return m.finish()


def chalk():
    """A folded green carton of blackboard chalk with an extra loose stick."""
    m = Model('chalk')
    teal, blue, ivory, ochre = '16756b', '124c49', 'fff9e6', 'ffb236'
    m.box(blue, 0, .006, -.014, .222, .012, .132, .002)
    m.box(teal, 0, .074, -.076, .22, .14, .008, .002)
    m.box(teal, 0, .07, .048, .22, .134, .008, .002)
    for s in (-1, 1):
        m.box(teal, .107*s, .074, -.013, .008, .141, .121, .002)
        m.box(ochre, .121*s, .154, -.013, .036, .005, .113, .001, rot=(0, 0, .62*s))
        m.box('c98326', .11*s, .038, -.013, .004, .019, .126)
    m.box('e5aa4b', 0, .174, -.087, .217, .066, .006, .002, rot=(-.33, 0, 0))
    # High-contrast illustration on the original paper label.
    m.box(ochre, 0, .087, .053, .215, .081, .002)
    m.box(blue, 0, .087, .055, .181, .064, .003, .001)
    for x in (-.044, 0, .044):
        m.box(ivory, x, .087, .058, .015, .05, .003, rot=(0, 0, -.5))
    m.box('d3cc93', 0, .031, .054, .19, .006, .002)
    # Stagger the sticks to make the opening legible both on the floor and in a drawer.
    for row, heights in enumerate(((.217, .244, .19, .28, .225), (.186, .205, .233, .191, .203))):
        for column, top in enumerate(heights):
            x = (column-2)*.04
            z = -.04+row*.055
            color = ('faf5dc', 'eeeade', 'fffdf7', 'fffffa', 'f5f1e2')[(column+row)%5]
            m.cyl(color, x, (.012+top)/2, z, .0185, top-.012, .0175, n=12)
            m.cyl('fffef8', x, top-.002, z, .0178, .004, .016, n=12)
    m.rod('fffdf5', (-.107, .017, .083), (.105, .017, .089), .017, n=12)
    return m.finish()


def mobile():
    """Chunky pocket handset with a stub antenna, raised dial pad and a backlit LCD."""
    m = Model('mobile')
    graphite, inset, trim, screen = '283137', '141c22', '69797c', '5efbd7'
    # Two shells, a rubber gasket and a removable rear battery.
    m.box(graphite, 0, .159, -.008, .16, .318, .056, .024, steps=3)
    m.box('11171c', 0, .159, .007, .16, .315, .016, .007, steps=2)
    m.box('414e56', 0, .159, .018, .156, .313, .034, .016, steps=3)
    m.box(inset, 0, .122, -.034, .123, .209, .015, .007)
    m.box('384449', 0, .123, -.04, .116, .199, .009, .004)
    m.box(trim, 0, .214, -.045, .037, .009, .004, .001)
    for i in range(4):
        m.box(graphite, 0, .042+i*.01, -.045, .078, .003, .002)
    for s in (-1, 1):
        m.box(graphite, s*.077, .233, -.004, .011, .055, .019, .005)
        m.disc('0d161c', .05*s, .266, -.036, .006, .004, 8)
    m.cyl('13191b', -.052, .319, -.008, .018, .018, n=12)
    m.cyl('34393b', -.052, .35, -.008, .014, .05, .012, n=12)
    m.cyl(inset, -.052, .375, -.008, .012, .01, .009, n=12)
    for i in range(3):
        m.cyl(inset, -.052, .333+.006*i, -.008, .0142, .002, n=12)
    # Earpiece vents and the faceplate surrounding the turquoise glass.
    m.box(graphite, 0, .245, .033, .138, .129, .01, .005, steps=2)
    for i in range(3):
        m.box('0c1114', 0, .277+.008*i, .039, .064-.008*abs(1-i), .004, .003, .001)
    m.box(trim, 0, .222, .038, .124, .078, .005, .002)
    m.box(inset, 0, .222, .04, .119, .073, .004, .001)
    m.box(screen, 0, .222, .042, .111, .064, .002)
    # Signal bars and a low-resolution battery icon. No actual player data is baked in.
    pixel = '16534e'
    for i in range(4):
        m.box(pixel, -.045+.007*i, .237+i*.002, .0435, .004, .004+i*.004, .001)
    m.box(pixel, .034, .242, .0435, .026, .014, .001)
    m.box(pixel, .049, .242, .0435, .004, .008, .001)
    m.box(screen, .034, .242, .0445, .021, .009, .001)
    for x in (.028, .035):
        m.box(pixel, x, .242, .0455, .005, .008, .001)
    for i, length in enumerate((.062, .038)):
        m.box(pixel, -.044+length/2, .219-.01*i, .0435, length, .004, .001)
    # Call, navigation and hang-up keys each sit proud of the casing.
    for s, color in ((-1, '31bf72'), (1, 'dc4039')):
        m.box(inset, .044*s, .162, .035, .044, .024, .009, .004)
        m.box(color, .044*s, .162, .04, .039, .02, .008, .003, steps=2)
        m.box('e5ecdb', .044*s, .163, .0445, .019, .003, .001, rot=(0, 0, s*.27))
    m.disc(inset, 0, .162, .035, .018, .012)
    m.disc('a2a99f', 0, .162, .041, .014, .006)
    m.disc('455457', 0, .162, .045, .0085, .003)
    # Seven-segment digits stay readable when the player holds the phone up.
    keys = ('bc', 'abdeg', 'abcdg', 'bcfg', 'acdfg', 'acdefg', 'abc', 'abcdefg', 'abcdfg', '*', 'abcdef', '#')
    for i, segments in enumerate(keys):
        x, y = (i%3-1)*.043, .126-(i//3)*.028
        m.box('192225', x, y, .035, .039, .024, .009, .004)
        m.box('a7aeaa', x, y, .04, .035, .021, .008, .003)
        if segments == '*':
            for angle in (0, tau/6, -tau/6):
                m.box(inset, x, y, .0445, .002, .013, .001, rot=(0, 0, angle))
        elif segments == '#':
            for s in (-1, 1):
                m.box(inset, x+.003*s, y, .0445, .002, .014, .001)
                m.box(inset, x, y+.003*s, .0445, .013, .002, .001)
        else:
            for segment, dx, dy in (('a', 0, 2), ('b', 1, 1), ('c', 1, -1), ('d', 0, -2),
                                    ('e', -1, -1), ('f', -1, 1), ('g', 0, 0)):
                if segment in segments:
                    m.box(inset, x+.004*dx, y+.003*dy, .0445,
                          .002 if dx else .009, .006 if dx else .002, .001)
    for i in (-1, 0, 1):
        m.disc(inset, .009*i, .018, .035, .0025, .003, 8)
    obj = m.finish()
    glass = obj.data.materials[screen].node_tree.nodes['Principled BSDF']
    glass.inputs['Emission Color'].default_value = glass.inputs['Base Color'].default_value
    glass.inputs['Emission Strength'].default_value = 1.1
    return obj


def lever():
    """Brass return lever. The lock spindle is the local Z axis."""
    import bmesh

    m = Model('lever')
    # A stepped rose seats directly against the stationary lock plate.
    m.disc('966230', 0, 0, -.063, .025, .006)
    m.disc('edc37b', 0, 0, -.058, .023, .005)
    m.disc('a8773d', 0, 0, -.033, .016, .05)
    m.disc('e4ac54', 0, 0, -.008, .021, .009)
    # Chamfered sections follow the grip around the return at its left end.
    bm = bmesh.new()
    last = None
    for x, h, back, front in (
        (-.2, .013, -.039, .009), (-.195, .018, -.043, .018),
        (-.185, .021, -.043, .022), (-.172, .021, -.038, .022),
        (-.166, .02, -.019, .022), (-.154, .02, -.015, .022),
        (-.06, .018, -.014, .02), (-.032, .016, -.012, .019), (0, .016, -.012, .019),
    ):
        ring = [bm.verts.new((x, y, z)) for y, z in (
            (-h, back+.005), (-h+.005, back), (h-.005, back), (h, back+.005),
            (h, front-.006), (h-.006, front), (-h+.006, front), (-h, front-.006))]
        if last is None:
            bm.faces.new(ring[::-1])
        else:
            for i in range(8):
                bm.faces.new((last[i-1], last[i], ring[i], ring[i-1]))
        last = ring
    bm.faces.new(last)
    m.add(bm, 'f0bd65', (0, 0, 0), (0, 0, 0))
    m.disc('cc8e39', 0, 0, .006, .023, .029)
    m.disc('ffda8c', 0, 0, .0215, .0185, .003)
    m.disc('b87b35', 0, 0, .023, .009, .002, 12)
    m.box('694428', 0, 0, .0245, .012, .0025, .001, rot=(0, 0, .35))
    return m.finish()


def push_bar():
    """Brushed steel panic bar with a rubber pressure pad and recessed end fasteners."""
    m = Model('pushBar')
    m.box('c1c6c1', 0, 0, -.005, .96, .082, .055, .009, steps=2)
    m.box('293336', 0, 0, .025, .756, .054, .013, .006)
    m.box('e6e6dc', 0, .031, .023, .913, .003, .002)
    m.box('899395', 0, -.031, .023, .913, .003, .002)
    for side in (-1, 1):
        m.box('737d7d', side*.396, 0, .023, .004, .061, .002)
        m.disc('667071', side*.44, 0, .023, .011, .003, 10)
        m.disc('d9dbd5', side*.44, 0, .025, .0075, .002, 10)
        m.box('495356', side*.44, 0, .0265, .011, .002, .001)
        for i in range(3):
            m.box('4d5959', side*(.324+.016*i), 0, .032, .004, .036, .001)
    return m.finish()
