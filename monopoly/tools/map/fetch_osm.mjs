// Fetch the OpenStreetMap data the board's map of Istanbul is drawn from into a cache folder. Nothing here runs
// in the game: tools/map/build_map.py turns the cache into assets/map/. Usage:
//   node tools/map/fetch_osm.mjs <cache-folder> [layer ...]
// With no layers named it fetches everything it does not have yet.
//
// Two sources, both OpenStreetMap data (© OpenStreetMap contributors, ODbL):
// - The light layers (coastline, water, parks and woods, landmarks) come from the Overpass API as JSON.
// - The heavy ones (buildings, streets, railways, ferry lines, land use, place names) come from OpenFreeMap's
//   vector tiles (OpenMapTiles schema, © OpenMapTiles) at zoom 14: about sixty tiles cover the frame.
// It asks one thing at a time and waits between requests; please keep it that way.
import { mkdir, writeFile, access } from 'node:fs/promises';
import { join } from 'node:path';

const AGENT = 'board-game-map-builder/1.0';
const OVERPASS = ['https://overpass-api.de/api/interpreter', 'https://maps.mail.ru/osm/tools/overpass/api/interpreter'];
const TILEJSON = 'https://tiles.openfreemap.org/planet';
// A generous box around the historic city (south, west, north, east), so coastlines crossing the frame are whole.
export const FETCH_BOX = [40.945, 28.885, 41.095, 29.115];
// The map's frame with a margin (build_map.py's frame is 28.931–29.076 E, 40.965–41.075 N).
export const FRAME_BOX = [40.958, 28.918, 41.082, 29.092];
const ZOOM = 14;

const LAYERS = {
  coast: `way["natural"="coastline"];`,
  water: `(way["natural"="water"];relation["natural"="water"];way["waterway"~"^(riverbank|dock)$"];way["landuse"~"^(reservoir|basin)$"];way["waterway"~"^(river|stream|canal)$"];);`,
  green: `(way["leisure"~"^(park|garden|nature_reserve|golf_course|pitch|stadium|playground|recreation_ground|track)$"];relation["leisure"~"^(park|garden|nature_reserve|golf_course|stadium|recreation_ground)$"];
           way["landuse"~"^(forest|grass|meadow|recreation_ground|cemetery|village_green|allotments|orchard|flowerbed)$"];relation["landuse"~"^(forest|grass|meadow|recreation_ground|cemetery)$"];
           way["natural"~"^(wood|scrub|grassland|heath|beach|sand|bare_rock)$"];relation["natural"~"^(wood|scrub|grassland|heath|beach)$"];way["amenity"="grave_yard"];relation["amenity"="grave_yard"];);`,
  pois: `(nwr["amenity"="place_of_worship"]["religion"="muslim"]["name"];nwr["tourism"~"^(attraction|museum|viewpoint)$"]["name"];nwr["historic"]["name"];
          nwr["man_made"~"^(tower|communications_tower|lighthouse|mast)$"];nwr["building"~"^(mosque|palace|train_station|church|cathedral|stadium)$"];nwr["railway"="station"]["name"];);`,
};
const OUT = { pois: 'out tags center;' };
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
const exists = path => access(path).then(() => true, () => false);

async function overpass(query, label) {
  for (let attempt = 0; attempt < 2 * OVERPASS.length; attempt++) {
    const endpoint = OVERPASS[attempt % OVERPASS.length], started = Date.now();
    let problem;
    try {
      const response = await fetch(endpoint, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': AGENT }, body: 'data=' + encodeURIComponent(query) });
      const text = await response.text();
      // A server in trouble can still answer 200: with an HTML error page, or with a remark in place of the data.
      let data = null;
      try { data = JSON.parse(text); } catch {}
      if (response.ok && Array.isArray(data?.elements) && !/error|timed out|out of memory/i.test(data.remark || '')) {
        console.log(`${label}: ${(text.length / 1e6).toFixed(1)} MB in ${((Date.now() - started) / 1000).toFixed(0)} s from ${new URL(endpoint).host}`);
        return text;
      }
      problem = response.ok ? (data?.remark || text.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 160)) : `HTTP ${response.status}`;
    } catch (error) { problem = error.message; }
    console.warn(`${label}: ${problem} (${new URL(endpoint).host})`);
    await pause(60000);
  }
  throw new Error(`${label}: no Overpass server could answer; try again later`);
}

// The zoom-14 tiles over the frame.
function tileRange([s, w, n, e]) {
  const count = 2 ** ZOOM, x = lon => Math.floor((lon + 180) / 360 * count);
  const y = lat => { const r = lat * Math.PI / 180; return Math.floor((1 - Math.asinh(Math.tan(r)) / Math.PI) / 2 * count); };
  const list = [];
  for (let ty = y(n); ty <= y(s); ty++) for (let tx = x(w); tx <= x(e); tx++) list.push([tx, ty]);
  return list;
}

async function main() {
  const [cache, ...wanted] = process.argv.slice(2);
  if (!cache) throw new Error('usage: node tools/map/fetch_osm.mjs <cache-folder> [layer ...]');
  await mkdir(join(cache, 'tiles'), { recursive: true });
  const want = name => !wanted.length || wanted.includes(name);
  for (const [name, body] of Object.entries(LAYERS)) {
    const file = join(cache, name + '.json');
    if (!want(name) || (!wanted.length && await exists(file))) continue;
    await writeFile(file, await overpass(`[out:json][timeout:180][bbox:${FETCH_BOX.join(',')}];${body}${OUT[name] || 'out geom;'}`, name));
    await pause(5000);
  }
  if (!want('tiles')) return;
  const meta = await (await fetch(TILEJSON, { headers: { 'User-Agent': AGENT } })).json();
  const template = meta.tiles[0];
  const list = tileRange(FRAME_BOX);
  let fetched = 0, bytes = 0;
  for (const [x, y] of list) {
    const file = join(cache, 'tiles', `${ZOOM}-${x}-${y}.pbf`);
    if (await exists(file)) continue;
    const response = await fetch(template.replace('{z}', ZOOM).replace('{x}', x).replace('{y}', y), { headers: { 'User-Agent': AGENT } });
    if (!response.ok) throw new Error(`tile ${ZOOM}/${x}/${y}: HTTP ${response.status}`);
    const data = Buffer.from(await response.arrayBuffer());
    await writeFile(file, data);
    fetched++; bytes += data.length;
    await pause(250);
  }
  console.log(`tiles: ${list.length} cover the frame; fetched ${fetched} (${(bytes / 1e6).toFixed(1)} MB) from ${new URL(template).host}`);
}
main().catch(error => { console.error(error.message); process.exit(1); });
