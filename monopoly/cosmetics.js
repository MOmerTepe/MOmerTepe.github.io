export const TOKEN_OPTIONS = Object.freeze([
  { id: 'ferry', label: 'Ferry', labelTr: 'Vapur' },
  { id: 'cat', label: 'Cat', labelTr: 'Kedi' },
  { id: 'tower', label: 'Tower', labelTr: 'Kule' },
  { id: 'tulip', label: 'Tulip', labelTr: 'Lale' },
  { id: 'tea', label: 'Tea', labelTr: 'Çay' },
  { id: 'tram', label: 'Tram', labelTr: 'Tramvay' },
  { id: 'simit', label: 'Simit', labelTr: 'Simit' },
  { id: 'gull', label: 'Gull', labelTr: 'Martı' },
  { id: 'cezve', label: 'Coffee pot', labelTr: 'Cezve' },
  { id: 'lantern', label: 'Lantern', labelTr: 'Fener' },
].map(Object.freeze));

export const PLAYER_COLORS = Object.freeze([
  '#a75542', '#447b76', '#7d6aa0', '#947a31',
  '#576f9d', '#9b5980', '#42534b', '#a56c32',
]);

// What a piece is cast in: three metals, or painted in the player's colour. (The first four materials below,
// kept as the short list for pickers that show only these.)
export const FINISHES = Object.freeze(['pewter', 'gold', 'bronze', 'enamel']);
// Every material a piece can be made of. A piece has three parts that each take one: its body (finish), its
// small details (trim: windows, petals, funnel bands) and the base it stands on. 'enamel' is painted in the
// player's colour. swatch is a colour for a picker to show.
export const PIECE_MATERIALS = Object.freeze([
  { id: 'pewter', label: 'Pewter', labelTr: 'Kalay', swatch: '#c3c4c0' },
  { id: 'silver', label: 'Silver', labelTr: 'Gümüş', swatch: '#e2e4e7' },
  { id: 'gold', label: 'Gold', labelTr: 'Altın', swatch: '#dcb65e' },
  { id: 'rosegold', label: 'Rose gold', labelTr: 'Pembe altın', swatch: '#dfa38a' },
  { id: 'brass', label: 'Brass', labelTr: 'Pirinç', swatch: '#c9a24a' },
  { id: 'bronze', label: 'Bronze', labelTr: 'Bronz', swatch: '#b57a4b' },
  { id: 'copper', label: 'Copper', labelTr: 'Bakır', swatch: '#c46f45' },
  { id: 'gunmetal', label: 'Gunmetal', labelTr: 'Füme', swatch: '#5c6066' },
  { id: 'enamel', label: 'Painted', labelTr: 'Boyalı', swatch: null },
  { id: 'porcelain', label: 'Porcelain', labelTr: 'Porselen', swatch: '#f4f1ea' },
  { id: 'ebony', label: 'Ebony', labelTr: 'Abanoz', swatch: '#26201c' },
  { id: 'walnut', label: 'Walnut', labelTr: 'Ceviz', swatch: '#6b4630' },
  { id: 'jade', label: 'Jade', labelTr: 'Yeşim', swatch: '#4f8f6d' },
].map(Object.freeze));
// Details and base may also follow the body ('auto'): darker and lighter tones of the body's material for the
// details, and under a metal body an enamelled base in the player's colour (an ivory one under a painted body).
export const PIECE_PART_CHOICES = Object.freeze(['auto', ...PIECE_MATERIALS.map(m => m.id)]);
const MATERIAL_IDS = PIECE_MATERIALS.map(m => m.id);
// Every player is a clay blob from the Blob Character Framework (assets/blob-kit.glb): one of its body
// colours and one piece per accessory slot. The bow tie takes the player's own colour.
export const BLOB_COLORS = Object.freeze(['#bf8fe6', '#f5cc5c', '#8fd1b3', '#eb6157', '#9ecceb', '#f28f38', '#f0b8c2', '#2ea3ad', '#3d4552', '#e0c7a3', '#298542']);
export const HATS = Object.freeze(['none', 'chef', 'deerstalker', 'tricorn', 'aviator', 'wizard', 'crown', 'beanie', 'headphones', 'cowboy', 'top']);
export const GLASSES = Object.freeze(['none', 'round', 'eyepatch', 'visor', 'monocle']);
export const NECKWEAR = Object.freeze(['none', 'bowtie', 'neckerchief', 'capelet', 'bandana', 'aviator-scarf', 'wizard-cape', 'royal-cape', 'scarf', 'cyber-collar', 'cowboy-bandana', 'ascot']);
export const BADGES = Object.freeze(['none', 'sheriff', 'medallion', 'core']);
// The framework's eleven outfits, in its own order.
export const BLOB_PRESETS = Object.freeze([
  ['lavender', 0, 'none', 'none', 'bowtie', 'none'], ['chef', 1, 'chef', 'none', 'neckerchief', 'none'],
  ['detective', 2, 'deerstalker', 'round', 'capelet', 'none'], ['pirate', 3, 'tricorn', 'eyepatch', 'bandana', 'none'],
  ['aviator', 4, 'aviator', 'none', 'aviator-scarf', 'none'], ['wizard', 5, 'wizard', 'none', 'wizard-cape', 'none'],
  ['royal', 6, 'crown', 'none', 'royal-cape', 'none'], ['winter', 7, 'beanie', 'none', 'scarf', 'none'],
  ['dj', 8, 'headphones', 'visor', 'cyber-collar', 'none'], ['cowboy', 9, 'cowboy', 'none', 'cowboy-bandana', 'sheriff'],
  ['aristocrat', 10, 'top', 'monocle', 'ascot', 'none'],
].map(([id, body, hat, glasses, neck, badge]) => Object.freeze({ id, body: BLOB_COLORS[body], hat, glasses, neck, badge })));
// What a player drinks at the table: a glass of tea, or a Turkish coffee. Everyone in the room sees it, and it
// can change during a game.
export const DRINKS = Object.freeze(['tea', 'coffee']);
const pick = (list, value, base) => list.includes(value) ? value : list.includes(base) ? base : list[0];

const object = value => value && typeof value === 'object' && !Array.isArray(value) ? value : {};
// The longest name a player may take, in characters (an emoji counts as one): long enough for a first and last
// name, short enough to fit on the name plate, the player card and the owner's stamp on the board.
export const NAME_MAX = 16;
export const clipName = value => [...String(value || '').replace(/[\u0000-\u001f\u007f]/g, '').replace(/\s+/g, ' ').trim()].slice(0, NAME_MAX).join('').trim();
const cleanName = value => typeof value === 'string' ? clipName(value) : '';
const validToken = value => TOKEN_OPTIONS.some(token => token.id === value);
const validColor = value => typeof value === 'string' && PLAYER_COLORS.includes(value.toLowerCase());

// Return only cosmetic metadata: caller-supplied ids, balances, connection state,
// reconnect credentials, and arbitrary CSS are never copied into a player.
export function sanitizeProfile(profile = {}, fallback = {}) {
  const value = object(profile), base = object(fallback);
  return {
    name: cleanName(value.name) || cleanName(base.name) || 'Player',
    token: validToken(value.token) ? value.token : validToken(base.token) ? base.token : TOKEN_OPTIONS[0].id,
    color: validColor(value.color) ? value.color.toLowerCase() : validColor(base.color) ? base.color.toLowerCase() : PLAYER_COLORS[0],
    finish: pick(MATERIAL_IDS, value.finish, base.finish), trim: pick(PIECE_PART_CHOICES, value.trim, base.trim), base: pick(PIECE_PART_CHOICES, value.base, base.base),
    body: pick(BLOB_COLORS, value.body, base.body),
    hat: pick(HATS, value.hat, base.hat), glasses: pick(GLASSES, value.glasses, base.glasses), neck: pick(NECKWEAR, value.neck, base.neck ?? 'bowtie'),
    badge: pick(BADGES, value.badge, base.badge),
    drink: pick(DRINKS, value.drink, base.drink),
  };
}
