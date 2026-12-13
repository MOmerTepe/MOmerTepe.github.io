"""Build assets/models/pieces.glb: the ten player pieces, the house, the hotel and the die.

  blender --background --factory-startup --python tools/build_pieces.py -- [--qa <dir>] [--shots <dir>]

Every piece stands on the origin, faces +z and is in board units (a piece's base is about 0.43 across).
Materials the game recolours: TokenBody (the casting, or the player's enamel), TokenDark and TokenPale
(the darker and brighter details), TokenBase (the pedestal) and TokenGlass (the lantern's panes).
"""
import os
import random
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from modelkit import *  # noqa: E402,F403

start()
M = dict(
    body=material('TokenBody', '#bfc0bd', metallic=1, roughness=.32),
    dark=material('TokenDark', '#45464a', metallic=1, roughness=.45),
    pale=material('TokenPale', '#e2e0d8', metallic=1, roughness=.16),
    base=material('TokenBase', '#a75542', roughness=.25, coat=1, coat_roughness=.1),
    glass=material('TokenGlass', '#ffd98a', roughness=.2, emission='#ffb347', strength=.7),
    house=material('House', '#2e7a48', roughness=.32, coat=.6, coat_roughness=.25),
    hotel=material('Hotel', '#b3352b', roughness=.32, coat=.6, coat_roughness=.25),
    die=material('Die', '#f4efe2', roughness=.3, coat=.55, coat_roughness=.12),
    pip=material('DiePip', '#1d1b19', roughness=.45),
)
BASE_TOP = .105


def ell(centre, radii, seg=24, rings=12, rot=None):
    return transform(sphere(1, seg, rings), at=centre, rot=rot or (0, 0, 0), scale=radii)


def along(points):
    """A function through (x, y) points, smooth between them."""
    samples = spline(points, 10)
    def value(x):
        for (x0, y0), (x1, y1) in zip(samples, samples[1:]):
            if x0 <= x <= x1:
                return y0 + (y1 - y0) * (x - x0) / ((x1 - x0) or 1)
        return samples[0][1] if x < samples[0][0] else samples[-1][1]
    return value


def token(kind, build, ao=.55):
    asset = Asset('Token_' + kind)
    pedestal = fillet([(0, 0), (.203, 0), (.216, .014), (.216, .048), (.2, .066), (.172, .08), (.162, .088), (.153, BASE_TOP), (0, BASE_TOP)], .006, 2)
    asset.add(lathe(pedestal, 48), M['base'])

    def put(part, mat, at=None, rot=None, scale=None, soft=False):
        if at or rot or scale:
            transform(part, at or (0, 0, 0), rot or (0, 0, 0), scale or 1)
        transform(part, at=(0, BASE_TOP, 0))
        asset.add(part, M[mat], soft=soft)

    build(put)
    return asset.finish(angle=36, ao=ao, ao_reach=.1)


def windows(solid, places, size, inner, put, mat='pale'):
    """Cut window recesses into a cabin and stand a dark block behind them. places are box centres."""
    cutters = join(*[transform(box(*size), at=place) for place in places])
    put(cut(solid, cutters), mat)
    put(inner, 'dark')


# ------------------------------------------------------------------ the ten pieces

def ferry(put):
    """A Bosphorus ferry: sheered hull, two decks of cabins, a wheelhouse and a raked funnel."""
    stations = spline([(-.30, .05), (-.285, .088), (-.25, .116), (-.18, .133), (-.06, .139), (.06, .137), (.16, .122), (.24, .092), (.30, .05), (.335, .008)], 3)
    deck = lambda z: .098 + .035 * ((z - .02) / .32) ** 2
    keel = lambda z: -.004 + .06 * max(0, (z - .2) / .135) ** 2 + .03 * max(0, (-.2 - z) / .1) ** 2
    rings = []
    for z, b in stations:
        ring = []
        for k in range(12):
            phi = pi * k / 11
            ring.append((-b * (1 if cos(phi) > 0 else -1) * abs(cos(phi)) ** .55, deck(z) - (deck(z) - keel(z)) * sin(phi) ** .5, z))
        rings.append(ring)
    put(loft(rings), 'body')
    strake = [(-b - .001, deck(z) - .008, z) for z, b in stations] + [(b + .001, deck(z) - .008, z) for z, b in reversed(stations)]
    put(tube(strake, .0065, 6, closed=True), 'pale')
    # Lower saloon with a row of windows down each side.
    saloon = transform(box(.205, .078, .40, .018, 3), at=(0, .132, -.02))
    places = [(side * .1025, .14, -.185 + i * .055) for side in (-1, 1) for i in range(7)] + [(x, .14, z) for z in (-.22, .18) for x in (-.055, 0, .055)]
    sizes = join(*[transform(box(.04, .034, .036) if abs(p[0]) > .09 else box(.036, .034, .04), at=p) for p in places])
    put(cut(saloon, sizes), 'pale')
    put(transform(box(.187, .05, .382), at=(0, .138, -.02)), 'dark')
    put(transform(box(.228, .012, .455, .005, 2), at=(0, .176, -.02)), 'body')
    # The upper deck: a rail, a second cabin, the wheelhouse.
    corner = lambda cx, cz, a0: [(cx + .018 * cos(a0 + pi / 2 * k / 4), .215, cz + .018 * sin(a0 + pi / 2 * k / 4)) for k in range(5)]
    loop = corner(.088, .178, 0) + corner(-.088, .178, pi / 2) + corner(-.088, -.218, pi) + corner(.088, -.218, 1.5 * pi)
    put(tube(loop, .004, 5, closed=True), 'pale')
    for x, z in [(.106, z) for z in (-.2, -.12, -.04, .04, .12)] + [(-.106, z) for z in (-.2, -.12, -.04, .04, .12)] + [(x, -.236) for x in (-.06, 0, .06)] + [(x, .196) for x in (-.06, 0, .06)]:
        put(transform(cylinder(.0035, .0035, .037, 6), at=(x, .198, z)), 'pale')
    cabin = transform(box(.13, .056, .2, .012, 2), at=(0, .209, -.075))
    places = [(side * .065, .214, -.15 + i * .05) for side in (-1, 1) for i in range(4)]
    put(cut(cabin, join(*[transform(box(.03, .026, .032), at=p) for p in places])), 'pale')
    put(transform(box(.116, .034, .186), at=(0, .214, -.075)), 'dark')
    put(transform(box(.146, .008, .218, .003, 1), at=(0, .24, -.075)), 'body')
    house = transform(box(.112, .064, .088, .012, 2), at=(0, .213, .105))
    places = [(x, .222, .149) for x in (-.034, 0, .034)] + [(side * .056, .222, .105) for side in (-1, 1)]
    put(cut(house, join(*[transform(box(.026, .026, .03) if abs(p[0]) < .05 else box(.03, .026, .05), at=p) for p in places])), 'pale')
    put(transform(box(.098, .034, .074), at=(0, .222, .105)), 'dark')
    put(transform(box(.126, .008, .102, .003, 1), at=(0, .248, .105)), 'body')
    # Funnel, raked aft, with a dark cap and a bright band.
    funnel = lambda part: transform(part, at=(0, .242, -.1), rot=(-.11, 0, 0), scale=(.84, 1, 1))
    put(funnel(lathe(fillet([(0, 0), (.043, 0), (.039, .15), (0, .15)], .004, 2), 28)), 'body')
    put(funnel(transform(cylinder(.0405, .0412, .028, 28, .003), at=(0, .139, 0))), 'dark')
    put(funnel(transform(cylinder(.0425, .0425, .007, 28), at=(0, .118, 0))), 'pale')
    put(transform(cylinder(.0035, .005, .115, 8), at=(0, .3085, .118)), 'body')
    put(transform(box(.07, .005, .005), at=(0, .335, .118)), 'body')
    put(transform(sphere(.007, 10, 6), at=(0, .368, .118)), 'pale')


def cat(put):
    """A street cat sitting upright with its tail curled round its feet, cast in one piece."""
    parts = [
        ell((0, .115, -.025), (.128, .125, .15)), ell((0, .235, .015), (.098, .125, .1)), ell((0, .33, .04), (.072, .06, .07)),
        ell((0, .415, .05), (.115, .098, .104)), ell((0, .385, .128), (.052, .036, .04)),
        ell((-.058, .392, .1), (.045, .04, .045)), ell((.058, .392, .1), (.045, .04, .045)),
    ]
    for side in (-1, 1):
        parts.append(transform(cylinder(.014, .06, .115, 20), at=(side * .072, .498, .035), rot=(.12, 0, -side * .32), scale=(1, 1, .62)))
        parts.append(transform(capsule(.034, .16, 16), at=(side * .05, .1, .1), rot=(-.07, 0, 0)))
        parts.append(ell((side * .05, .022, .132), (.041, .028, .058)))
        parts.append(ell((side * .104, .09, -.005), (.07, .09, .112)))
        parts.append(ell((side * .112, .02, .09), (.036, .024, .052)))
    tail = spline([(-.01, .035, -.165), (.09, .03, -.16), (.165, .03, -.085), (.185, .032, .02), (.155, .03, .1), (.115, .028, .135)], 6)
    parts.append(tube(tail, lambda t: .03 - .012 * t, 12))
    parts.append(ell(tail[-1], (.018, .018, .018), 12, 8))
    put(fuse(*parts, voxel=.0055, smooth=5, tris=7500), 'body', soft=True)
    for side in (-1, 1):
        put(ell((side * .047, .432, .134), (.019, .0135, .012), 14, 8, rot=(0, side * .35, side * .2)), 'dark', soft=True)
    put(ell((0, .397, .166), (.013, .009, .008), 12, 6), 'dark', soft=True)
    put(transform(torus(.079, .011, 36, 10), at=(0, .322, .042), rot=(pi / 2 - .22, 0, 0)), 'pale', soft=True)
    put(transform(sphere(.021, 16, 10), at=(0, .298, .118)), 'pale', soft=True)


def tower(put):
    """A round stone tower in the Galata manner: arched windows, a corbelled gallery and a conical cap."""
    shaft = fillet([(0, 0), (.146, 0), (.146, .024), (.13, .04), (.122, .046), (.118, .15), (.124, .153), (.124, .163), (.116, .166), (.112, .262),
                    (.118, .265), (.118, .275), (.11, .278), (.106, .335), (.122, .352), (.15, .362), (.15, .374), (0, .374)], .004, 2, keep=(1,))
    arch = lambda w, h: [(-w / 2, 0), (w / 2, 0), (w / 2, h - w / 2)] + [(w / 2 * cos(pi * k / 8), h - w / 2 + w / 2 * sin(pi * k / 8)) for k in range(1, 8)] + [(-w / 2, h - w / 2)]
    slots = radial(lambda i, a: transform(prism(arch(.032, .062), .08), at=(0, .188, .07)), 8)
    put(cut(lathe(shaft, 48), slots), 'body')
    put(transform(cylinder(.093, .095, .1, 32), at=(0, .215, 0)), 'dark')
    put(radial(lambda i, a: transform(box(.014, .026, .03, .003, 1), at=(0, .346, .128), rot=(.5, 0, 0)), 16, TAU / 32), 'body')
    # The gallery rail.
    put(transform(torus(.143, .0055, 48, 6), at=(0, .41, 0), rot=(pi / 2, 0, 0)), 'body')
    put(radial(lambda i, a: transform(cylinder(.0042, .0042, .04, 6), at=(0, .392, .143)), 24), 'body')
    drum = fillet([(0, .37), (.113, .37), (.111, .455), (.122, .462), (.134, .47), (.134, .482), (0, .482)], .003, 2)
    slots = radial(lambda i, a: transform(prism(arch(.042, .06), .08), at=(0, .384, .06)), 8, TAU / 16)
    put(cut(lathe(drum, 48), slots), 'body')
    put(transform(cylinder(.092, .092, .09, 32), at=(0, .42, 0)), 'dark')
    cap = [(0, .478), (.138, .478), (.143, .486), (.118, .52), (.07, .61), (.03, .69), (.01, .725), (0, .73)]
    put(lathe(cap, 48), 'pale')
    put(radial(lambda i, a: tube([(0, .487, .141), (0, .521, .117), (0, .611, .0695), (0, .691, .0295), (0, .724, .011)], .0035, 5), 12), 'pale')
    put(transform(sphere(.017, 16, 10), at=(0, .738, 0)), 'body')
    put(transform(cylinder(.002, .005, .06, 8), at=(0, .775, 0)), 'body')


def tulip(put):
    """A tulip in bloom: six petals in two rings, on a stem with two folded leaves."""
    put(lathe(fillet([(0, 0), (.07, 0), (.066, .012), (.034, .026), (.024, .04), (0, .04)], .005, 2), 32), 'body')
    stem = spline([(0, .02, 0), (.004, .14, .002), (-.003, .26, -.002), (0, .372, 0)], 6)
    put(tube(stem, lambda t: .021 - .005 * t, 12), 'body', soft=True)
    width = along([(0, .012), (.12, .034), (.4, .052), (.7, .04), (.92, .014), (1, .004)])
    for side in (-1, 1):
        rows = []
        for i in range(15):
            u = i / 14
            cx, cy = side * (.014 + .15 * u ** 1.7), .025 + .37 * u - .09 * u ** 3
            tx, ty = side * .15 * 1.7 * u ** .7, .37 - .27 * u * u
            length = math.hypot(tx, ty)
            nx, ny = -ty / length * side, tx / length * side
            fold = .032 * (1 - u * .6)
            rows.append([(cx + nx * fold * v * v, cy + ny * fold * v * v, v * width(u)) for v in (-1, -.6, -.2, .2, .6, 1)])
        put(grid(rows, .011), 'body', soft=True)
    cup = along([(0, .022), (.16, .078), (.42, .112), (.68, .108), (.88, .086), (1, .062)])
    def petal(turn, out, spread):
        rows = []
        for i in range(13):
            u = i / 12
            phi = spread * max(.05, (1 - u ** 2.6) ** .55)
            row = []
            for j in range(9):
                v = -1 + j / 4
                r = cup(u) * (1 + .06 * (1 - v * v)) + out + .012 * v * v * u
                row.append((r * sin(turn + v * phi), .365 + .27 * u * (1 - .05 * v * v), r * cos(turn + v * phi)))
            rows.append(row)
        return grid(rows, .009)
    for k in range(3):
        put(petal(k * TAU / 3, 0, 1.02), 'pale', soft=True)
        put(petal(k * TAU / 3 + pi / 3, .017, .95), 'body', soft=True)
    put(transform(sphere(.03, 16, 10), at=(0, .375, 0)), 'body', soft=True)


def tea(put):
    """A tulip glass of tea on its saucer, with a spoon and two sugar cubes."""
    saucer = fillet([(0, 0), (.1, 0), (.105, .008), (.165, .012), (.212, .034), (.214, .042), (.205, .046), (.16, .028), (.104, .022), (0, .022)], .004, 2)
    put(lathe(saucer, 48), 'pale')
    wall = fillet([(0, .018), (.078, .018), (.1, .05), (.106, .095), (.098, .15), (.07, .22), (.068, .25), (.084, .32), (.118, .4), (.121, .408), (.114, .41),
                   (.106, .398), (.073, .32), (.057, .25), (.059, .22), (.086, .15), (.094, .095), (.088, .058), (.06, .04), (0, .04)], .006, 1)
    put(lathe(wall, 48), 'body')
    put(lathe([(0, .3), (.071, .3), (.0955, .368), (.06, .371), (0, .372)], 40), 'dark')
    put(transform(box(.018, .25, .007, .003, 1), at=(.056, .415, .02), rot=(0, 0, -.36)), 'pale')
    put(ell((.1, .532, .02), (.013, .02, .006), 12, 8, rot=(0, 0, -.36)), 'pale')
    for x, z, turn in ((-.15, .06, .4), (-.135, -.075, 1.1)):
        put(transform(box(.046, .042, .046, .006, 1), at=(x, .04, z), rot=(0, turn, 0)), 'pale')


def tram(put):
    """The old red tram of the high street: a truck on four wheels, a windowed saloon, a clerestory roof and its pole."""
    put(transform(box(.19, .05, .466, .01, 1), at=(0, .068, 0)), 'dark')
    for side in (-1, 1):
        for z in (-.125, .125):
            put(transform(cylinder(.05, .05, .034, 24, .006), at=(side * .104, .05, z), rot=(0, 0, pi / 2)), 'dark')
            put(transform(cylinder(.022, .022, .008, 16, .002), at=(side * .124, .05, z), rot=(0, 0, pi / 2)), 'pale')
        put(transform(box(.012, .014, .19, .003, 1), at=(side * .112, .05, 0)), 'pale')
        put(transform(box(.21, .022, .024, .008, 2), at=(0, .078, side * .24)), 'pale')
    put(transform(box(.262, .11, .474, .028, 3), at=(0, .148, 0)), 'body')
    put(transform(box(.27, .012, .482, .005, 1), at=(0, .204, 0)), 'pale')
    saloon = transform(box(.25, .1, .46, .024, 3), at=(0, .252, 0))
    places = [(side * .125, .256, -.168 + i * .084) for side in (-1, 1) for i in range(5)] + [(x, .256, side * .23) for side in (-1, 1) for x in (-.07, 0, .07)]
    put(cut(saloon, join(*[transform(box(.04, .064, .066) if abs(p[0]) > .1 else box(.056, .064, .04), at=p) for p in places])), 'body')
    put(transform(box(.232, .074, .442), at=(0, .256, 0)), 'dark')
    put(transform(box(.274, .034, .486, .016, 3), at=(0, .314, 0)), 'pale')
    put(transform(box(.15, .03, .37, .012, 2), at=(0, .342, 0)), 'pale')
    put(join(*[transform(box(.008, .012, .04), at=(side * .076, .345, -.14 + i * .07)) for side in (-1, 1) for i in range(5)]), 'dark')
    for side in (-1, 1):
        put(transform(cylinder(.02, .024, .014, 16, .003), at=(0, .13, side * .24), rot=(pi / 2, 0, 0)), 'pale')
        put(transform(box(.12, .024, .008, .003, 1), at=(0, .298, side * .234)), 'dark')
    put(transform(cylinder(.016, .02, .016, 12), at=(0, .364, .02)), 'dark')
    put(tube([(0, .366, .02), (0, .46, -.13), (0, .5, -.2)], .0055, 6), 'dark')
    put(transform(cylinder(.012, .012, .01, 12), at=(0, .503, -.205), rot=(0, 0, pi / 2)), 'pale')


def simit(put):
    """A sesame ring of two twisted strands, standing in a little cradle."""
    ring, strand, reach, twists = .163, .05, .03, 7
    strands = []
    for k in range(2):
        path = []
        for i in range(160):
            a = TAU * i / 160
            turn = twists * a + k * pi
            radius = ring + reach * cos(turn)
            path.append((radius * cos(a), .262 + radius * sin(a), reach * sin(turn)))
        strands.append(tube(path, strand, 14, closed=True))
    bread = fuse(*strands, voxel=.005, smooth=4, tris=6000)
    rng = random.Random(5)
    bread.faces.ensure_lookup_table()
    seeds, spots = [], []
    for _ in range(4000):
        face = bread.faces[rng.randrange(len(bread.faces))]
        centre, normal = face.calc_center_median(), face.normal
        if len(seeds) >= 90:
            break
        if centre.y < .1 or any((centre - spot).length < .034 for spot in spots):
            continue
        spots.append(centre.copy())
        seed = sphere(.0125, 6, 4, scale=(.62, .34, 1.25))
        transform(seed, rot=(0, rng.uniform(0, TAU), 0))
        turn = Vector((0, 1, 0)).rotation_difference(normal).to_matrix().to_4x4()
        bmesh.ops.transform(seed, matrix=Matrix.Translation(centre + normal * .0015) @ turn, verts=seed.verts)
        seeds.append(seed)
    put(bread, 'body', soft=True)
    put(join(*seeds), 'pale', soft=True)
    cradle = transform(box(.2, .06, .13, .016, 2), at=(0, .03, 0))
    put(cut(cradle, transform(torus(ring, .09, 40, 12), at=(0, .262, 0))), 'dark')


def gull(put):
    """A seagull resting on a mooring post."""
    post = fillet([(0, 0), (.104, 0), (.104, .02), (.088, .034), (.082, .128), (.097, .142), (.097, .158), (.07, .176), (0, .18)], .005, 2)
    put(lathe(post, 40), 'dark')
    for y in (.062, .084):
        put(transform(torus(.088, .0115, 32, 6), at=(0, y, 0), rot=(pi / 2, 0, 0)), 'pale', soft=True)
    parts = [ell((0, .3, -.02), (.092, .082, .158), rot=(-.12, 0, 0)), ell((0, .305, .075), (.074, .074, .08)), ell((0, .37, .115), (.052, .06, .052)),
             ell((0, .432, .132), (.062, .058, .066)), ell((0, .312, -.205), (.05, .02, .085), rot=(-.25, 0, 0))]
    put(fuse(*parts, voxel=.005, smooth=5, tris=4800), 'body', soft=True)
    for side in (-1, 1):
        wing = [ell((side * .083, .322, -.035), (.03, .066, .15), rot=(-.14, side * .05, 0)), ell((side * .088, .302, -.075), (.024, .05, .15), rot=(-.1, side * .09, 0)),
                ell((side * .05, .312, -.215), (.018, .02, .1), rot=(-.16, -side * .2, 0))]
        put(fuse(*wing, voxel=.005, smooth=3, tris=1200), 'pale', soft=True)
        put(transform(sphere(.0115, 12, 8), at=(side * .046, .446, .168)), 'dark', soft=True)
        put(transform(cylinder(.009, .009, .07, 8), at=(side * .034, .205, .0)), 'dark')
        put(ell((side * .034, .181, .018), (.02, .007, .032), 12, 6), 'dark', soft=True)
    put(tube([(0, .428, .178), (0, .424, .23), (0, .414, .262), (0, .398, .272)], [.024, .017, .011, .004], 10), 'pale', soft=True)


def cezve(put):
    """A long-handled Turkish coffee pot, full to the neck."""
    wall = fillet([(0, 0), (.148, 0), (.168, .028), (.164, .15), (.126, .29), (.116, .328), (.124, .36), (.146, .398), (.146, .406), (.138, .408),
                   (.115, .366), (.106, .33), (.115, .29), (.152, .15), (.154, .04), (.13, .016), (0, .016)], .008, 2)
    pot = lathe(wall, 56)
    for vert in pot.verts:
        # Draw the rim out into a pouring lip at the front.
        lift = max(0, (vert.co.y - .33) / .08)
        if lift > 0 and vert.co.z > 0:
            pull = lift * max(0, vert.co.z / max(1e-6, math.hypot(vert.co.x, vert.co.z))) ** 10
            vert.co.z += .05 * pull
            vert.co.y -= .012 * pull
    put(pot, 'body')
    for y, r in ((.092, .168), (.108, .167)):
        put(transform(torus(r, .0038, 56, 6), at=(0, y, 0), rot=(pi / 2, 0, 0)), 'pale')
    put(lathe([(0, .318), (.09, .318), (.1085, .333), (.07, .339), (0, .34)], 40), 'dark')
    # The handle: a flat bar riveted to the pot, ending in a ring to hang it by.
    sections = []
    for t, w, h in ((0, .04, .028), (.25, .034, .024), (.6, .03, .022), (1, .036, .024)):
        y, z = .3 + .16 * t, -.108 - .37 * t
        sections.append([(x * w / 2, y + c * h / 2, z + s * h / 2) for x, c, s in ((-1, 1, .4), (1, 1, .4), (1, -1, -.4), (-1, -1, -.4))])
    put(bevel(loft(sections), .006, 2), 'dark')
    put(transform(box(.06, .07, .012, .005, 1), at=(0, .3, -.126), rot=(.3, 0, 0)), 'pale')
    for x in (-.018, .018):
        put(transform(sphere(.007, 10, 6), at=(x, .312, -.136)), 'dark')
    put(transform(torus(.021, .0075, 20, 8), at=(0, .468, -.497), rot=(pi / 2 - .4, 0, 0)), 'pale', soft=True)


def lantern(put):
    """A six-sided street lantern from the old town, with a warm glass."""
    put(lathe([(0, 0), (.118, 0), (.136, .014), (.136, .03), (.104, .046), (.092, .05), (0, .05)], 6), 'dark')
    put(lathe([(0, .046), (.097, .046), (.097, .062), (0, .062)], 6), 'body')
    put(lathe([(0, .058), (.082, .058), (.115, .3), (0, .3)], 6), 'glass')
    for i in range(6):
        a = TAU * i / 6
        post = tube([(.09 * sin(a), .056, .09 * cos(a)), (.123 * sin(a), .304, .123 * cos(a))], .0095, 6)
        put(post, 'body')
        mid = TAU * (i + .5) / 6
        r0, r1 = .086 * cos(pi / 6), .1 * cos(pi / 6)
        put(transform(box(.05, .006, .006), at=(r0 * sin(mid) * 1.02, .13, r0 * cos(mid) * 1.02), rot=(0, mid, 0), scale=(1.4, 1, 1)), 'body')
    put(lathe([(0, .298), (.132, .298), (.132, .314), (0, .314)], 6), 'body')
    roof = [(0, .31), (.152, .31), (.156, .318), (.12, .345), (.07, .385), (.046, .398), (.046, .424), (0, .424)]
    put(lathe(roof, 6), 'body')
    put(lathe(fillet([(0, .42), (.052, .42), (.05, .434), (.03, .452), (.012, .46), (0, .46)], .004, 2), 24), 'dark')
    put(transform(sphere(.019, 16, 10), at=(0, .47, 0)), 'body')
    put(transform(torus(.026, .0075, 24, 8), at=(0, .507, 0)), 'body', soft=True)
    put(transform(sphere(.03, 14, 8, scale=(1, 1.5, 1)), at=(0, .12, 0)), 'pale', soft=True)


for kind, build in (('ferry', ferry), ('cat', cat), ('tower', tower), ('tulip', tulip), ('tea', tea), ('tram', tram), ('simit', simit),
                    ('gull', gull), ('cezve', cezve), ('lantern', lantern)):
    if not option('--only') or option('--only') in 'Token_' + kind:
        token(kind, build)


# ------------------------------------------------------------------ houses, hotels, dice

def house():
    """A small painted house: gabled roof with eaves, a chimney, a door and windows in relief."""
    asset = Asset('House')
    m = M['house']
    asset.add(transform(box(.156, .112, .184, .007, 1), at=(0, .056, 0)), m)
    asset.add(transform(prism([(-.096, .094), (.096, .094), (0, .2)], .212, .006, 1), at=(0, 0, -.106)), m)
    asset.add(transform(box(.03, .07, .03, .004, 1), at=(.046, .165, -.045)), m)
    asset.add(transform(box(.034, .054, .008), at=(0, .027, .091)), m)
    for side in (-1, 1):
        for z in (-.045, .045):
            asset.add(transform(box(.008, .032, .036), at=(side * .077, .062, z)), m)
    return asset.finish(angle=30, weighted=True)


def hotel():
    """A hotel: a long block under a shallow roof, with a porch, two chimneys and rows of windows."""
    asset = Asset('Hotel')
    m = M['hotel']
    asset.add(transform(box(.4, .162, .2, .008, 1), at=(0, .081, 0)), m)
    asset.add(transform(prism([(-.212, .146), (.212, .146), (0, .27)], .234, .007, 1), at=(0, 0, -.117)), m)
    for x in (-.13, .13):
        asset.add(transform(box(.036, .07, .036, .005, 1), at=(x, .225, -.04)), m)
    asset.add(transform(box(.1, .078, .03, .006, 1), at=(0, .039, .105)), m)
    asset.add(transform(prism([(-.062, .074), (.062, .074), (0, .108)], .04, .004, 1), at=(0, 0, .085)), m)
    for z in (-1, 1):
        for x in (-.15, -.09, .09, .15):
            for y in (.05, .112):
                asset.add(transform(box(.034, .032, .008), at=(x, y, z * .099)), m)
    for side in (-1, 1):
        for y in (.05, .112):
            asset.add(transform(box(.008, .032, .05), at=(side * .199, y, 0)), m)
    return asset.finish(angle=30, weighted=True)


def die():
    """An ivory die with drilled pips. Faces as the game's throw expects: +x 3, -x 4, +y 1, -y 6, +z 2, -z 5."""
    size, depth, r, gap = .42, .02, .043, .104
    spots = {1: [(0, 0)], 2: [(-1, 1), (1, -1)], 3: [(-1, 1), (0, 0), (1, -1)], 4: [(-1, -1), (-1, 1), (1, -1), (1, 1)],
             5: [(-1, -1), (-1, 1), (0, 0), (1, -1), (1, 1)], 6: [(-1, -1), (-1, 0), (-1, 1), (1, -1), (1, 0), (1, 1)]}
    # For each face: its outward axis, and the two axes its pips are laid out on.
    faces = {3: ((1, 0, 0), (0, 0, -1), (0, 1, 0)), 4: ((-1, 0, 0), (0, 0, 1), (0, 1, 0)), 1: ((0, 1, 0), (1, 0, 0), (0, 0, -1)),
             6: ((0, -1, 0), (1, 0, 0), (0, 0, 1)), 2: ((0, 0, 1), (1, 0, 0), (0, 1, 0)), 5: ((0, 0, -1), (-1, 0, 0), (0, 1, 0))}
    cutters = []
    for value, (normal, right, up) in faces.items():
        n, a, b = Vector(normal), Vector(right), Vector(up)
        for u, v in spots[value]:
            cutters.append(transform(sphere(r, 20, 10), at=n * (size / 2 + r - depth) + a * (u * gap) + b * (v * gap)))
    body = box(size, size, size, .055, 4)
    for face in body.faces:
        face.material_index = 0
    asset = Asset('Die')
    asset.add_slots(cut(body, join(*cutters), slot=1), [M['die'], M['pip']])
    return asset.finish(angle=50)


if not option('--only') or option('--only') in ('House', 'Hotel', 'Die'):
    house()
    hotel()
    die()

failures = review()
if failures:
    print('QA FAILED:', ', '.join(failures))
if not option('--only'):
    export('pieces.glb')
