"""Build assets/music/: the background music, from public-domain and freely licensed recordings.

  python tools/build_music.py [--cache <dir>] [--only <id>]

Each track below is a recording that is public domain, CC0, or under a Creative Commons licence that only asks for
credit (CC BY, CC BY-SA). This script downloads each source once (cached between runs), trims it where a file holds
more than the one piece, cleans up the old 78 rpm records (rumble, hiss and crackle), levels every track to the same
loudness, and encodes MP3 for the browser. It writes:

- assets/music/<id>.mp3, one file per track;
- assets/music/music.json, the playlist the game shuffles, with each track's title, performer, licence, category and
  length;
- assets/music/CREDITS.md, where every recording came from and under which licence.

Every track has a category (classical, ragtime, marches or songs): the player, or the host of a room, chooses which
play.

A track's options:
  trim      [start, end], seconds into the source: keep only this part (fades out over the last two seconds)
  old       a 78 rpm record: high-pass the rumble, low-pass the hiss, remove clicks and reduce the noise floor;
            mixed to mono, since the record is mono anyway
  credit    the licence asks for credit: the game names the performer in Settings
Needs ffmpeg with libmp3lame on the PATH.
"""
import argparse
import json
import os
import shutil
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, '..', 'assets', 'music')
# Every track is levelled to this loudness (EBU R128), so none jumps out of the playlist.
LOUDNESS = '-18'
UA = {'User-Agent': 'istanbul-exchange-build/1.0 (background music, public-domain recordings)'}

COMMONS = 'https://upload.wikimedia.org/wikipedia/commons/'
ARCHIVE = 'https://archive.org/download/'
PD, CC0, USGOV = 'Public domain', 'CC0', 'Public domain (U.S. Government work)'
PD_OLD = 'Public domain (recorded before 1926)'

TRACKS = [
    dict(id='gymnopedie-1', category='classical', title='Gymnopédie No. 1', composer='Erik Satie', by='Robin Alciatore', licence=PD,
         url=COMMONS + '9/90/Erik_Satie_-_gymnopedies_-_la_1_ere._lent_et_douloureux.ogg',
         page='https://commons.wikimedia.org/wiki/File:Erik_Satie_-_gymnopedies_-_la_1_ere._lent_et_douloureux.ogg'),
    dict(id='gnossienne-1', category='classical', title='Gnossienne No. 1', composer='Erik Satie', by='Luis Kolodin', licence='CC BY-SA 4.0',
         url='https://ks15.imslp.org/files/imglnks/usimg/9/96/IMSLP849067-PMLP7506-luis-kolodin-plays-satie-s-gnossienne-no.1.mp3',
         page='https://imslp.org/wiki/Gnossiennes_(Satie,_Erik)', credit=True),
    dict(id='nocturne-op9-2', category='classical', title='Nocturne Op. 9 No. 2', composer='Frédéric Chopin', by='Frank Lévy (Musopen)', licence=PD,
         url=COMMONS + '8/89/Chopin_-_Nocturne_No._2_in_E-flat_major%2C_Op._9_No._2_%28Frank_Levy%29.flac',
         page='https://commons.wikimedia.org/wiki/File:Chopin_-_Nocturne_No._2_in_E-flat_major,_Op._9_No._2_(Frank_Levy).flac'),
    dict(id='nocturne-op15-2', category='classical', title='Nocturne Op. 15 No. 2', composer='Frédéric Chopin', by='Musopen', licence=CC0,
         url=COMMONS + '2/29/Chopin_-_Nocturne_Op._15_no._2_in_F_sharp_major.ogg',
         page='https://commons.wikimedia.org/wiki/File:Chopin_-_Nocturne_Op._15_no._2_in_F_sharp_major.ogg'),
    dict(id='anitras-dance', category='classical', title="Anitra's Dance", composer='Edvard Grieg', by='Musopen Symphony Orchestra', licence=PD,
         url=COMMONS + '4/4a/Grieg_-_Peer_Gynt_Suite_No._1%2C_Op._46_-_III._Anitra%27s_Dance_%28Musopen_Symphony%29.flac',
         page="https://commons.wikimedia.org/wiki/File:Grieg_-_Peer_Gynt_Suite_No._1,_Op._46_-_III._Anitra's_Dance_(Musopen_Symphony).flac"),
    dict(id='clair-de-lune', category='classical', title='Clair de lune', composer='Claude Debussy', by='Laurens Goedhart', licence='CC BY 3.0',
         url=COMMONS + 'b/be/Clair_de_lune_%28Claude_Debussy%29_Suite_bergamasque.ogg',
         page='https://commons.wikimedia.org/wiki/File:Clair_de_lune_(Claude_Debussy)_Suite_bergamasque.ogg', credit=True),
    dict(id='maple-leaf-rag', category='ragtime', title='Maple Leaf Rag', composer='Scott Joplin', by='Scott Joplin (piano roll, 1916)', licence=PD,
         url=COMMONS + 'e/e9/Maple_Leaf_Rag_-_played_by_Scott_Joplin_1916_sample.ogg',
         page='https://commons.wikimedia.org/wiki/File:Maple_Leaf_Rag_-_played_by_Scott_Joplin_1916_sample.ogg'),
    dict(id='the-entertainer', category='ragtime', title='The Entertainer', composer='Scott Joplin', by='James Brigham', licence=CC0,
         url=COMMONS + 'b/bd/%22The_Entertainer%22_%281902%29%2C_by_Scott_Joplin.mp3',
         page='https://commons.wikimedia.org/wiki/File:%22The_Entertainer%22_(1902),_by_Scott_Joplin.mp3'),
    dict(id='sunflower-slow-drag', category='ragtime', title='Sunflower Slow Drag', composer='Scott Joplin', by='U.S. Marine Band', licence=USGOV,
         url=COMMONS + '6/69/%22Sunflower_Slow_Drag%22_performed_by_the_United_States_Marine_Band_in_May_1994.mp3',
         page='https://commons.wikimedia.org/wiki/File:%22Sunflower_Slow_Drag%22_performed_by_the_United_States_Marine_Band_in_May_1994.mp3'),
    dict(id='hamidiye-marsi', category='marches', title='Hamidiye Marşı', composer='Necip Paşa', by='Odeon Saz Heyeti (1908–1912)', licence=PD_OLD, old=True,
         url=COMMONS + 'd/df/Hamidiye_March_by_Nedjib_Pasha.ogg',
         page='https://commons.wikimedia.org/wiki/File:Hamidiye_March_by_Nedjib_Pasha.ogg'),
    dict(id='resadiye-marsi', category='marches', title='Reşadiye Marşı', composer='Italo Selvelli', by='Odeon Orchestra (1910)', licence=PD_OLD, old=True,
         url=COMMONS + '2/2a/Marche_de_sa_Majest%C3%A9_Imp%C3%A9riale_Le_Sultan_Mohammed_V._par_Italo_Selvelli.ogg',
         page='https://commons.wikimedia.org/wiki/File:Marche_de_sa_Majest%C3%A9_Imp%C3%A9riale_Le_Sultan_Mohammed_V._par_Italo_Selvelli.ogg'),
    dict(id='mebusan-marsi', category='marches', title='Mebusan Marşı', composer='Mehmed Zâti', by='Mızıka-yı Hümâyun (1909)', licence=PD_OLD, old=True,
         url=COMMONS + 'd/d3/Marche_des_D%C3%A9put%C3%A9s_par_Mehmed_Zati.ogg',
         page='https://commons.wikimedia.org/wiki/File:Marche_des_D%C3%A9put%C3%A9s_par_Mehmed_Zati.ogg'),
    dict(id='plevne-marsi', category='marches', title='Plevne Marşı', composer='Traditional', by='Hafız Yaşar Bey (1910)', licence=PD_OLD, old=True,
         url=COMMONS + '9/9f/Plevna_March.ogg',
         page='https://commons.wikimedia.org/wiki/File:Plevna_March.ogg'),
    dict(id='sivastopol', category='songs', title='Sivastopol Önünde Yatar Gemiler', composer='Traditional', by='Hafız Yaşar Bey (1910)', licence=PD_OLD, old=True,
         url=COMMONS + '6/60/Sivastopol_%C3%96n%C3%BCnde_Yatar_Gemiler.ogg',
         page='https://commons.wikimedia.org/wiki/File:Sivastopol_%C3%96n%C3%BCnde_Yatar_Gemiler.ogg'),
    dict(id='uskudara-gider-iken', category='songs', title="Üsküdar'a Gider İken", composer='Traditional', by='Turku: Nomads of the Silk Road', licence='CC BY 4.0',
         url=COMMONS + '4/41/Turku_Nomads_of_the_Silk_Road_-_01_-_-Uskudara_Gideriken.ogg',
         page='https://commons.wikimedia.org/wiki/File:Turku_Nomads_of_the_Silk_Road_-_01_-_-Uskudara_Gideriken.ogg', credit=True),
]
LICENCE_URL = {
    'CC0': 'https://creativecommons.org/publicdomain/zero/1.0/',
    'CC BY 3.0': 'https://creativecommons.org/licenses/by/3.0/',
    'CC BY 4.0': 'https://creativecommons.org/licenses/by/4.0/',
    'CC BY-SA 4.0': 'https://creativecommons.org/licenses/by-sa/4.0/',
}


def run(args):
    result = subprocess.run(args, capture_output=True)
    if result.returncode: sys.exit(f'ffmpeg failed: {" ".join(args)}\n{result.stderr.decode(errors="replace")}')
    return result


def fetch(cache, track):
    """The source file, downloaded once. Wikimedia asks scripts to go slowly: wait when it says so."""
    ext = track['url'].split('?')[0].rsplit('.', 1)[-1].lower()
    path = os.path.join(cache, f'{track["id"]}.{ext}')
    if os.path.exists(path) and os.path.getsize(path): return path
    for attempt in range(5):
        try:
            with urllib.request.urlopen(urllib.request.Request(track['url'], headers=UA), timeout=300) as r, open(path + '.part', 'wb') as f:
                shutil.copyfileobj(r, f)
            os.replace(path + '.part', path)
            time.sleep(5)
            return path
        except urllib.error.HTTPError as e:
            wait = int(e.headers.get('Retry-After') or 0) or 60 * (attempt + 1)
            print(f'  {track["id"]}: HTTP {e.code}, waiting {wait}s', flush=True)
            time.sleep(wait)
    sys.exit(f'could not download {track["url"]}')


def length(path):
    return float(run(['ffprobe', '-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', path]).stdout.decode().strip())


def build(source, track, path):
    filters = []
    if track.get('old'): filters += ['highpass=f=70', 'lowpass=f=7000', 'adeclick', 'afftdn=nr=14:nf=-32:tn=1']
    filters.append(f'loudnorm=I={LOUDNESS}:TP=-1.5:LRA=11')
    cut = []
    if track.get('trim'):
        start, end = track['trim']
        cut = ['-ss', str(start), '-t', str(end - start)]
        filters.append(f'afade=t=out:st={end - start - 2}:d=2')
    channels = ['-ac', '1'] if track.get('old') else ['-ac', '2']
    # VBR: about 115 kbit/s for the stereo tracks, about 60 for the mono records.
    run(['ffmpeg', '-v', 'error', '-y', '-i', source, *cut, '-vn', '-af', ','.join(filters), *channels, '-ar', '44100',
         '-c:a', 'libmp3lame', '-q:a', '6', '-map_metadata', '-1', path])


def credits():
    lines = ['# Music credits', '',
             'The background music in Istanbul Exchange. Every recording is public domain, CC0, or under a Creative Commons',
             'licence that asks only for credit; those performers are also named in the game, under Settings.',
             '`tools/build_music.py` downloads, cleans and levels the tracks.', '',
             '| Track | Composer | Performer | Licence | Source |', '| --- | --- | --- | --- | --- |']
    for t in TRACKS:
        licence = f'[{t["licence"]}]({LICENCE_URL[t["licence"]]})' if t['licence'] in LICENCE_URL else t['licence']
        lines.append(f'| {t["title"]} | {t["composer"]} | {t["by"]} | {licence} | [source]({t["page"]}) |')
    lines += ['', 'The 1904–1912 Ottoman records are early 78 rpm discs: their rumble, hiss and crackle were reduced, and',
              'nothing else changed. The Gnossienne, Clair de lune and Üsküdar recordings were levelled and re-encoded;',
              'they are otherwise as their performers released them.', '']
    return '\n'.join(lines)


def main():
    parser = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    parser.add_argument('--cache', default=os.path.join(tempfile.gettempdir(), 'istanbul-exchange-music'))
    parser.add_argument('--only', help='build just this track id')
    args = parser.parse_args()
    if not shutil.which('ffmpeg'): sys.exit('ffmpeg is needed on the PATH')
    os.makedirs(args.cache, exist_ok=True); os.makedirs(OUT, exist_ok=True)
    playlist = []
    for track in TRACKS:
        path = os.path.join(OUT, f'{track["id"]}.mp3')
        if not args.only or args.only == track['id']:
            build(fetch(args.cache, track), track, path)
            print(f'{track["id"]:22} {os.path.getsize(path) // 1024:6} KB', flush=True)
        if os.path.exists(path):
            entry = {k: track[k] for k in ('id', 'title', 'composer', 'by', 'licence', 'category')}
            entry['seconds'] = round(length(path))
            if track.get('credit'): entry.update(credit=True, page=track['page'], licenceUrl=LICENCE_URL[track['licence']])
            playlist.append(entry)
    with open(os.path.join(OUT, 'music.json'), 'w', encoding='utf-8') as f: json.dump(playlist, f, ensure_ascii=False, indent=1)
    with open(os.path.join(OUT, 'CREDITS.md'), 'w', encoding='utf-8') as f: f.write(credits())


if __name__ == '__main__':
    main()
