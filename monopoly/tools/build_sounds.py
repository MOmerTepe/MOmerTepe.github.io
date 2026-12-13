"""Build assets/sounds/: the recorded sounds of the table and the room, cut from real recordings.

  python tools/build_sounds.py [--cache <dir>] [--only <group>]

Every sound in the game is a real recording from Freesound (freesound.org), released under Creative Commons 0:
dice on a wooden table, a piece hopping over a cardboard board, banknotes being counted, cards drawn and dealt,
a gavel, a hand bell, a cell door, keys, tea glasses and saucers, a sip of tea, gulls recorded in Istanbul, waves
on a concrete pier, wind, and a ferry horn. Nothing is synthesized. This script downloads each source's
high-quality preview (cached between runs), cuts the takes below out of it, cleans the edges, levels them, and
encodes MP3 for the browser. It writes:

- assets/sounds/<group>-<n>.mp3, one file per take;
- assets/sounds/sounds.json, the groups the game picks takes from, with each take's length and the moment of its
  main hit (so a die lands, or a gavel strikes, exactly on its frame);
- assets/sounds/CREDITS.md, which recording every take came from.

A take is (group, source, start, end, options), times in seconds into the source. Options:
  hp, lp      high-pass and low-pass filter, Hz (rumble, hum, or a sound heard through a window)
  fi, fo      fade in and fade out, s (defaults .004 and .03: no clicks at the cut)
  stereo      keep both channels (the background beds); otherwise mixed to mono
  rms         level by average loudness to this dBFS instead of by peak (the beds)
  peak        peak level, dBFS (default -1)
  echo        a far-off reflection, for the ferry horn heard across the water
  q           LAME VBR quality (default 4 for mono, 5 for stereo; higher is smaller)
Needs ffmpeg with libmp3lame on the PATH.
"""
import argparse
import array
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, '..', 'assets', 'sounds')
RATE = 44100

# Freesound sources: id, author, title. All are Creative Commons 0.
SOURCES = {
    'andresix': (347807, 'andresix', 'Dice_Rolls_15cm.wav'),
    'flem_shake': (629983, 'Flem0527', 'Dice Shaking in Hand'),
    'flem_roll': (629982, 'Flem0527', 'Dice Rolling on Table'),
    'anika': (707911, 'AnikadeBeer_231312', 'Shaking and Throwing Plastic Dice on a Wooden Table SFX'),
    'zachrau': (556387, 'zachrau', 'Moving piece on a boardgame'),
    'simone': (366065, 'simone_ds', 'chess pieces.wav'),
    'bills': (538771, 'sounds-mp3', 'Manual banknote counting.mp3'),
    'snatch': (444416, 'MTJohnson', 'Aggressive Snatch.wav'),
    'money': (447458, 'florianreichelt', 'paper money sound'),
    'draw': (502659, 'eggdeng', 'draw_card.mp3'),
    'flip': (507214, 'hartleysaurus', 'ShuffleAndCardFlip1.wav'),
    'deal': (734631, 'Vrymaa', 'Playing cards - Shuffling deck & deal'),
    'slide': (464302, 'eyesonlegs', 'PaperSlide.wav'),
    'envelope': (444431, 'MTJohnson', 'Sliding Envelope.wav'),
    'stamp': (470710, 'I.fekry', 'traditional stamp.wav'),
    'gavel_taps': (675980, 'craigsmith', 'S09-12 Gavel tapping & hitting.wav'),
    'gavel': (798872, 'Stefan021', 'Wooden Gavel Hits'),
    'bell': (767307, 'Hano_van_Dalen', 'BELLHand_Ringing Small Hand Bell_HvD_OwSFX'),
    'cell': (613498, 'endritprenku', 'Prison Cell Door sound effect.mp3'),
    'keys': (119918, 'ftpalad', 'Keys Unlocking Door.aif'),
    'crumple': (272015, 'aldenroth2', 'Crumpling Paper'),
    'applause': (484513, 'neilraouf', 'small group applauding (48/24)'),
    'handshake': (275216, 'csaszi', 'HANDSHAKE_FocusFox_.mp3'),
    'glass': (565723, 'ralph.whitehead', 'Glass Knock Ding Cutlery Fork Dinner Pack.wav'),
    'sips': (641192, 'RyanKingArt', 'Drinking Tea (5 Versions).mp3'),
    'saucer': (568758, 'bowlingballout', 'Cup and Saucer 2.wav'),
    'saucers': (391497, 'megashroom', 'Teacup on Saucer 170504_1507.wav'),
    'pour': (439587, 'WilliamJMeyer', 'FOLEY_Pouring tea into glass.wav'),
    'stir': (657552, 'Tom_Kaszuba', 'Water stirred in glass with metal spoon'),
    'pier': (838025, 'bruno.auzet', 'bubble lapping  wave on concrete pier'),
    'wind': (172666, 'UnderlinedDesigns', 'Ambient Wind *Real Wind*'),
    'istanbul_gulls': (167374, 'felix.blume', 'Seagulls screaming in Istanbul (Turkey)'),
    'harbor_night': (648656, 'Elenalostale', 'HARBOR AT NIGHT AMBIENCE'),
    'gull': (353416, 'squashy555', 'Seagull on beach'),
    'gulls': (462462, 'Soojay', 'Seagulls / gaviotas clean wildtrack.WAV'),
    'horn': (398415, 'bone666138', 'Ferry Horn'),
}
# The preview's path needs the author's numeric id as well; these are Freesound's.
USER_IDS = {
    347807: 2999169, 629983: 12715066, 629982: 12715066, 707911: 14714075, 556387: 676927, 366065: 6040409,
    538771: 12003363, 444416: 8522109, 447458: 6253486, 502659: 3341863, 507214: 9080606, 734631: 13973196,
    464302: 775844, 444431: 8522109, 470710: 9906084, 675980: 2524442, 798872: 3821443, 767307: 15758192,
    613498: 13597948, 119918: 1990698, 272015: 5165013, 484513: 2639035, 275216: 1147184, 565723: 1971023,
    641192: 11069322, 568758: 485650, 391497: 1830834, 439587: 8769399, 657552: 11673893, 838025: 11519060,
    172666: 2213158, 167374: 1661766, 648656: 10933546, 353416: 1149179, 462462: 2752236, 398415: 285997,
}

BED = dict(stereo=True, fi=1.5, fo=1.5, rms=-30, q=6)
TAKES = [
    # Dice. The shake in the hands; then the single knocks the table's physics plays as the dice land, bounce and
    # tumble (hard: the first strike on landing; tap: a die tipping over an edge, or one die nudging the other);
    # then whole throws for when the table is not drawn.
    ('dice-shake', 'flem_shake', 0.0, 1.11, dict(fo=.12)),
    ('dice-shake', 'anika', 0.55, 1.98, dict(fo=.12)),
    *[('dice-hit', 'andresix', a - .004, b, dict(hp=60, fo=.02)) for a, b in [(0.570, 0.695), (0.700, 0.805), (3.155, 3.315), (3.320, 3.385), (5.385, 5.480), (7.645, 7.785), (13.995, 14.110), (14.115, 14.40), (16.530, 16.72), (18.915, 19.025)]],
    *[('dice-tap', 'andresix', a - .004, b, dict(hp=60, fo=.02)) for a, b in [(0.880, 1.10), (3.390, 3.53), (5.485, 5.570), (5.575, 5.640), (7.790, 8.00), (9.675, 9.735), (9.790, 9.845), (9.910, 10.10), (11.655, 11.74), (11.860, 12.05), (22.960, 23.20)]],
    *[('dice-throw', 'andresix', a, b, dict(hp=60, fo=.1)) for a, b in [(3.10, 3.95), (7.60, 8.45), (13.95, 14.75), (16.48, 17.25)]],
    ('dice-throw', 'flem_roll', 0.05, 1.11, dict(fo=.1)),
    # A piece hopping square to square over a cardboard board, and its firmer last step onto the square it stops on.
    *[('token-hop', 'zachrau', a - .004, a + .25, dict(hp=80, fo=.08)) for a in [0.055, 0.355, 0.660, 0.995, 2.915, 3.275, 3.670, 4.085, 6.120, 6.570, 7.030]],
    *[('token-land', 'zachrau', a, b, dict(hp=80, fo=.1)) for a, b in [(1.296, 1.75), (4.516, 4.98), (7.541, 7.98)]],
    # A house or hotel set down on its square.
    *[('piece-place', 'simone', a - .004, a + .3, dict(hp=80, fo=.08)) for a in [1.150, 2.580, 8.140, 12.230, 14.510]],
    # Banknotes: one or two notes taken off the pile, a short count, a long count.
    ('notes-one', 'snatch', 0.0, 0.30, dict(fo=.05)),
    ('notes-one', 'money', 3.17, 3.45, dict(hp=150, fo=.06)),
    *[('notes-few', 'bills', a, b, dict(hp=120, fo=.1)) for a, b in [(0.07, 0.62), (1.25, 1.88), (5.38, 5.97)]],
    *[('notes-many', 'bills', a, b, dict(hp=120, fo=.15)) for a, b in [(2.26, 3.55), (5.38, 6.65), (0.07, 1.25)]],
    # Cards: pulled off the deck, turned over, slid back under it; a deed dealt onto the table.
    ('card-draw', 'draw', 0.45, 1.04, dict(fo=.1)),
    *[('card-flip', 'flip', a, b, dict(fo=.05)) for a, b in [(2.95, 3.30), (4.10, 4.45), (5.52, 5.74)]],
    ('card-return', 'slide', 0.0, 1.64, dict(fo=.3)),
    ('card-return', 'envelope', 0.0, 1.20, dict(fo=.25)),
    *[('deed', 'deal', a, b, dict(fo=.06)) for a, b in [(3.70, 3.95), (6.03, 6.30), (25.17, 25.45), (33.125, 33.40)]],
    # The bank's stamp on a mortgaged deed.
    ('stamp', 'stamp', 0.45, 1.40, dict(fo=.15)),
    # The auction: the hand bell opens it, a light tap of the gavel takes each bid, a full strike sells.
    ('bell', 'bell', 4.50, 5.95, dict(fo=.3)),
    ('bell', 'bell', 2.32, 3.95, dict(fo=.3)),
    *[('gavel-tap', 'gavel_taps', a - .004, b, dict(fo=.03)) for a, b in [(4.055, 4.235), (4.240, 4.405), (4.410, 4.590), (4.595, 4.785)]],
    *[('gavel', 'gavel', a - .004, b, dict(fo=.15)) for a, b in [(1.210, 1.80), (5.235, 5.85), (10.405, 11.0), (16.155, 16.75)]],
    # Jail: the cell door swings shut; leaving it, a key turns in the lock.
    ('jail', 'cell', 1.45, 4.74, dict(fi=.05, fo=.5)),
    ('release', 'keys', 0.70, 3.30, dict(fo=.4)),
    # Bankrupt: the deeds crumpled up. The winner: the table applauds. A trade: a handshake.
    ('crumple', 'crumple', 0.05, 2.95, dict(fo=.3)),
    ('applause', 'applause', 0.20, 7.60, dict(stereo=True, fo=1.5, peak=-4)),
    ('handshake', 'handshake', 0.55, 1.35, dict(fo=.2)),
    # Tea: a spoon tapped on a glass (your turn: twice; a chat line: once), a sip, the glass set down on its saucer,
    # tea poured into a glass, the spoon stirring it.
    ('glass-ting', 'glass', 0.35, 1.05, dict(fo=.15)),
    ('glass-ting', 'glass', 5.80, 6.28, dict(fo=.1)),
    *[('glass-tink', 'glass', a, a + .33, dict(fo=.12)) for a in [13.07, 15.29, 17.44]],
    *[('sip', 'sips', a, b, dict(fo=.3)) for a, b in [(0.07, 2.40), (3.43, 5.60), (6.36, 8.40), (9.20, 11.50), (12.28, 13.75)]],
    ('glass-down', 'saucer', 0.10, 0.70, dict(fo=.1)),
    *[('glass-down', 'saucers', a, b, dict(fo=.1)) for a, b in [(1.05, 1.40), (11.42, 11.80), (20.57, 20.90)]],
    ('pour', 'pour', 0.0, 2.2, dict(fi=.05, fo=.4)),
    ('stir', 'stir', 0.20, 1.95, dict(fo=.3)),
    ('stir', 'stir', 3.05, 4.35, dict(fo=.3)),
    # The room's background, through the windows: waves on the quay below, the wind, Istanbul's gulls by day and a
    # quiet harbour with crickets by night; single gull calls now and then, and a ferry's horn across the water.
    ('sea', 'pier', 28.0, 88.0, dict(BED, hp=50, lp=6000)),
    ('wind', 'wind', 36.0, 75.0, dict(BED, hp=120)),
    ('gulls', 'istanbul_gulls', 0.0, 70.0, dict(BED, hp=200)),
    ('night', 'harbor_night', 28.0, 88.0, dict(BED, hp=80)),
    *[('gull', 'gull', a, b, dict(hp=300, fi=.05, fo=.4)) for a, b in [(19.4, 20.5), (21.0, 23.0), (23.5, 27.8), (8.4, 17.0)]],
    *[('gull', 'gulls', a, b, dict(hp=300, fi=.05, fo=.4)) for a, b in [(0.0, 5.1), (7.8, 10.3), (35.9, 39.9)]],
    ('horn', 'horn', 0.1, 5.6, dict(lp=1500, echo=True, fo=1.5)),
]


def run(args, data=None):
    result = subprocess.run(args, input=data, capture_output=True)
    if result.returncode: sys.exit(f'ffmpeg failed: {" ".join(args)}\n{result.stderr.decode(errors="replace")}')
    return result


def fetch(cache, key):
    sid, _, _ = SOURCES[key]
    path = os.path.join(cache, f'{sid}.ogg')
    if not os.path.exists(path):
        url = f'https://cdn.freesound.org/previews/{sid // 1000}/{sid}_{USER_IDS[sid]}-hq.ogg'
        print('  downloading', url)
        data = urllib.request.urlopen(urllib.request.Request(url, headers={'User-Agent': 'build_sounds.py'}), timeout=120).read()
        with open(path + '.part', 'wb') as f: f.write(data)
        os.replace(path + '.part', path)
    return path


def levels(path, filters):
    out = run(['ffmpeg', '-hide_banner', '-nostats', '-i', path, '-af', f'{filters},volumedetect', '-f', 'null', '-']).stderr.decode()
    return float(re.search(r'max_volume: (-?[\d.]+) dB', out)[1]), float(re.search(r'mean_volume: (-?[\d.]+) dB', out)[1])


def hit_time(path):
    """Seconds from the start of the file to its loudest moment (the strike), from 5 ms windows."""
    raw = run(['ffmpeg', '-v', 'error', '-i', path, '-ac', '1', '-ar', '8000', '-f', 'f32le', '-']).stdout
    samples = array.array('f'); samples.frombytes(raw)
    best, at = 0, 0
    for i in range(0, len(samples), 40):
        window = sum(s * s for s in samples[i:i + 40])
        if window > best: best, at = window, i
    return round(at / 8000, 3)


def build_take(source, start, end, options, path):
    length = end - start
    # Trim inside the filter graph and restart the clock, so the fades below count from the start of the take.
    chain = [f'atrim=start={start:.3f}:end={end:.3f}', 'asetpts=PTS-STARTPTS']
    if options.get('hp'): chain.append(f'highpass=f={options["hp"]}')
    if options.get('lp'): chain.append(f'lowpass=f={options["lp"]}')
    if options.get('echo'):
        chain += ['apad=pad_dur=3', 'aecho=0.8:0.6:380|870|1500:0.22|0.12|0.06']
        length += 3
    fade_in, fade_out = options.get('fi', .004), options.get('fo', .03)
    chain += [f'afade=t=in:d={fade_in}', f'afade=t=out:st={max(0, length - fade_out):.3f}:d={fade_out}']
    filters = ','.join(chain)
    channels = '2' if options.get('stereo') else '1'
    with tempfile.TemporaryDirectory() as tmp:
        cut = os.path.join(tmp, 'cut.wav')
        run(['ffmpeg', '-v', 'error', '-y', '-i', source, '-ac', channels, '-ar', str(RATE), '-af', filters, cut])
        peak, mean = levels(cut, 'anull')
        gain = (options['rms'] - mean) if 'rms' in options else (options.get('peak', -1) - peak)
        gain = min(gain, -1 - peak)  # never clip
        bitrate = ['-q:a', str(options.get('q', 5 if channels == '2' else 4))]
        run(['ffmpeg', '-v', 'error', '-y', '-i', cut, '-af', f'volume={gain:.2f}dB', '-c:a', 'libmp3lame', *bitrate, path])
        return round(length, 3), hit_time(cut) if length < 9 else 0


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--cache', default=os.path.join(tempfile.gettempdir(), 'istanbul-exchange-sounds'))
    parser.add_argument('--only', help='rebuild one group')
    args = parser.parse_args()
    if not shutil.which('ffmpeg'): sys.exit('ffmpeg is needed on the PATH')
    os.makedirs(args.cache, exist_ok=True); os.makedirs(OUT, exist_ok=True)
    manifest_path = os.path.join(OUT, 'sounds.json')
    manifest = json.load(open(manifest_path)) if args.only and os.path.exists(manifest_path) else {}
    used = {}
    counts = {}
    for group, key, start, end, options in TAKES:
        counts[group] = counts.get(group, 0) + 1
        used.setdefault(key, []).append(group)
        if args.only and group != args.only: continue
        if counts[group] == 1: manifest[group] = []
        name = f'{group}-{counts[group]}.mp3'
        print(name)
        length, hit = build_take(fetch(args.cache, key), start, end, options, os.path.join(OUT, name))
        manifest[group].append([name, length, hit])
    with open(manifest_path, 'w') as f: json.dump(manifest, f, separators=(',', ':'))
    lines = ['# Sound credits', '',
             'Every sound in Istanbul Exchange is cut from a real recording on [Freesound](https://freesound.org), released under',
             '[Creative Commons 0](https://creativecommons.org/publicdomain/zero/1.0/) (no rights reserved). No attribution is',
             'required; the recordists are thanked here all the same. `tools/build_sounds.py` cuts and levels the takes.', '',
             '| Sound | Recording | By |', '| --- | --- | --- |']
    for key, groups in used.items():
        sid, author, title = SOURCES[key]
        lines.append(f'| {", ".join(dict.fromkeys(groups))} | [{title}](https://freesound.org/s/{sid}/) | {author} |')
    with open(os.path.join(OUT, 'CREDITS.md'), 'w', encoding='utf-8') as f: f.write('\n'.join(lines) + '\n')
    total = sum(os.path.getsize(os.path.join(OUT, n)) for n in os.listdir(OUT) if n.endswith('.mp3'))
    print(f'{sum(len(v) for v in manifest.values())} takes in {len(manifest)} groups, {total / 1e6:.1f} MB')


main()
