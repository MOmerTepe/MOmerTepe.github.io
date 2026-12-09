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

// What a piece is cast in: three metals, or painted in the player's colour.
export const FINISHES = Object.freeze(['pewter', 'gold', 'bronze', 'enamel']);
// Every player sits at the table as a soft clay blob in one of these colours. Accessories take the player's colour.
export const BLOB_COLORS = Object.freeze(['#b4a3e3', '#8fc9b5', '#f1b49c', '#9cc0ea', '#efd384', '#e9a2bf', '#a8c487', '#ef9876', '#e7e0d1', '#7a7487']);
export const HATS = Object.freeze(['none', 'fez', 'top', 'bowler', 'beanie', 'cap', 'beret', 'party', 'crown']);
export const GLASSES = Object.freeze(['none', 'round', 'square', 'sun', 'monocle', 'thick']);
export const NECKWEAR = Object.freeze(['none', 'bowtie', 'formal', 'tie', 'scarf']);
const pick = (list, value, base) => list.includes(value) ? value : list.includes(base) ? base : list[0];

const object = value => value && typeof value === 'object' && !Array.isArray(value) ? value : {};
const cleanName = value => typeof value === 'string' ? value.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 24) : '';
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
    finish: pick(FINISHES, value.finish, base.finish), body: pick(BLOB_COLORS, value.body, base.body),
    hat: pick(HATS, value.hat, base.hat), glasses: pick(GLASSES, value.glasses, base.glasses), neck: pick(NECKWEAR, value.neck, base.neck),
  };
}
