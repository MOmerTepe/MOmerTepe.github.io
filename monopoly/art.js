// Pictures and short descriptions for the pop-ups that show a board space or a drawn card.
// A picture is a file in assets/art/ named after its key (space-11.webp, deck-chance.png, card-o-start.jpg…);
// assets/art/PROMPTS.md lists every key with the picture it wants. Until a file exists, the pop-up shows a
// small drawn skyline in the space's colour instead.
const FORMATS = ['webp', 'png', 'jpg'], BASE = new URL('./assets/art/', import.meta.url).href;
// What is known about each key since the page loaded: the address that loaded, or '' once every format has failed.
// Nothing is kept longer than that, so a picture added to the folder shows up on the next reload.
const found = new Map();

export const spaceArt = square => square.type === 'chance' ? 'deck-chance' : square.type === 'community' ? 'deck-community' : 'space-' + String(square.index).padStart(2, '0');
export const cardArt = id => 'card-' + id;

// A skyline of houses, domes, minarets and cypresses over water, different for every seed.
function postcard(seed, tint) {
  let state = seed * 7919 + 13;
  const random = () => (state = (state * 9301 + 49297) % 233280) / 233280;
  let shapes = '', x = -12;
  while (x < 412) {
    const w = 18 + random() * 26, h = 28 + random() * 72, kind = random();
    if (kind < .15) { shapes += `<path d="M${x} 190v-${h * .45}a${w * .6} ${w * .6} 0 0 1 ${w * 1.2} 0v${h * .45}z"/><rect x="${x + w * 1.3}" y="${160 - h}" width="3" height="${h + 30}"/><path d="M${x + w * 1.3 - 2} ${160 - h}l3.5-13 3.5 13z"/>`; x += w * 1.5 + 6; }
    else if (kind < .3) { shapes += `<ellipse cx="${x + 5}" cy="${190 - h * .42}" rx="5" ry="${h * .42}"/>`; x += 14; }
    else { shapes += `<rect x="${x}" y="${190 - h}" width="${w}" height="${h}"/><path d="M${x - 2} ${190 - h}l${w / 2 + 2}-${7 + random() * 8} ${w / 2 + 2} 7z"/>`; x += w + 3; }
  }
  const waves = Array.from({ length: 5 }, (_, i) => `<path d="M${20 + random() * 200} ${204 + i * 9}h${40 + random() * 120}"/>`).join('');
  return `<svg viewBox="0 0 400 250" preserveAspectRatio="xMidYMid slice" aria-hidden="true"><rect width="400" height="250" fill="${tint}" opacity=".24"/><circle cx="${90 + (seed % 5) * 55}" cy="64" r="24" fill="${tint}" opacity=".5"/><g fill="currentColor" opacity=".8">${shapes}</g><rect y="190" width="400" height="60" fill="${tint}" opacity=".5"/><g stroke="currentColor" stroke-width="2" stroke-linecap="round" opacity=".28">${waves}</g></svg>`;
}

// The picture for a key, over its drawn stand-in. The picture stays clear paper until it has loaded and decoded,
// then fades in (game.css); the stand-in shows only where there is no picture, so switching from one space to
// the next never flashes a drawing (or anything else) before the new picture.
export function artFigure(key, { tint = '#8a8f98', seed = 1 } = {}) {
  const known = found.get(key);
  const picture = known === '' ? '' : `<img src="${known || `${BASE}${key}.${FORMATS[0]}`}" data-art="${key}" data-try="${known ? FORMATS.length : 0}" alt="" decoding="async">`;
  return `<figure class="art" style="--tint:${tint}">${postcard(seed, tint)}${picture}</figure>`;
}
// load and error do not bubble, so they are caught on the way down.
document.addEventListener('load', event => {
  const image = event.target;
  if (!image?.dataset?.art) return;
  found.set(image.dataset.art, image.src);
  (image.decode ? image.decode().catch(() => {}) : Promise.resolve()).then(() => image.classList.add('ready'));
}, true);
document.addEventListener('error', event => {
  const image = event.target;
  if (!image?.dataset?.art) return;
  const next = Number(image.dataset.try) + 1;
  if (next < FORMATS.length) { image.dataset.try = next; image.src = `${BASE}${image.dataset.art}.${FORMATS[next]}`; }
  else { found.set(image.dataset.art, ''); image.remove(); }
}, true);

// One line about each place on the board: English, then Turkish.
export const ABOUT = {
  1: ['Steep cobbled lanes and painted wooden houses above the Golden Horn.', 'Haliç’in üstünde dik arnavut kaldırımı sokaklar ve boyalı ahşap evler.'],
  3: ['The old Greek quarter, crowned by the red-brick school on the hill.', 'Tepedeki kırmızı tuğlalı okulun taçlandırdığı eski Rum mahallesi.'],
  5: ['The terminus where the Orient Express ended its journey.', 'Şark Ekspresi’nin yolculuğunu bitirdiği gar.'],
  6: ['Ferry piers, fish sandwiches and workshops turned into cafés.', 'Vapur iskeleleri, balık ekmek ve kafeye dönüşmüş atölyeler.'],
  8: ['The old cannon foundry quarter, down by the water.', 'Su kıyısındaki eski top dökümhanesi semti.'],
  9: ['Narrow streets that climb to the Genoese tower.', 'Ceneviz kulesine tırmanan dar sokaklar.'],
  11: ['Cats, cafés and glimpses of the sea between the apartment houses.', 'Kediler, kafeler ve apartmanların arasından görünen deniz.'],
  12: ['Power for the trams and for the lights along the shore.', 'Tramvaylara ve kıyı boyunca yanan ışıklara elektrik.'],
  13: ['Antique shops in a tangle of sloping streets.', 'Yokuşlu sokakların arasında antikacılar.'],
  14: ['Grand hotels and arcades along the great avenue.', 'Büyük cadde boyunca görkemli oteller ve pasajlar.'],
  15: ['The stone station at the water’s edge on the Asian shore.', 'Anadolu yakasında, suyun kıyısındaki taş gar.'],
  16: ['Market streets, a ferry pier and a football crowd.', 'Çarşı sokakları, vapur iskelesi ve maç kalabalığı.'],
  18: ['Art nouveau façades and the smartest shop windows in town.', 'Art nouveau cepheler ve şehrin en şık vitrinleri.'],
  19: ['A quiet mosque garden among elegant apartment houses.', 'Zarif apartmanların arasında sakin bir cami bahçesi.'],
  21: ['The market and the ferry pier at the heart of the Asian side.', 'Anadolu yakasının kalbindeki çarşı ve vapur iskelesi.'],
  23: ['Tea gardens on the headland and ice cream by the old pier.', 'Burundaki çay bahçeleri ve eski iskelenin yanında dondurma.'],
  24: ['The lighthouse park, the marina and the stadium nearby.', 'Fener parkı, marina ve hemen yakındaki stadyum.'],
  25: ['The railway that runs in a tunnel under the Bosphorus.', 'Boğaz’ın altından tünelle geçen demiryolu.'],
  26: ['Mosques on the quay and the Maiden’s Tower just offshore.', 'Rıhtımda camiler ve hemen açıkta Kız Kulesi.'],
  27: ['Wooden houses and plane trees along a village street.', 'Bir köy sokağı boyunca ahşap evler ve çınarlar.'],
  28: ['Aqueducts, cisterns and fountains keep the city supplied.', 'Su kemerleri, sarnıçlar ve çeşmeler şehre su taşır.'],
  29: ['A summer palace beneath the first Bosphorus bridge.', 'İlk Boğaz köprüsünün altında bir yazlık saray.'],
  31: ['Tall wooden mansions in a row along the water.', 'Su boyunca sıralanmış yüksek ahşap yalılar.'],
  32: ['A bay of boats, a seaside walk and long breakfasts.', 'Teknelerle dolu bir koy, sahil yürüyüşü ve uzun kahvaltılar.'],
  34: ['The hillside park, famous for its tulips every April.', 'Her nisan laleleriyle ünlü yamaç parkı.'],
  35: ['The ferry line that zigzags between the two shores.', 'İki yaka arasında zikzak çizen vapur hattı.'],
  37: ['The medieval watchtower with the whole city at its feet.', 'Bütün şehri ayaklarının altına alan Orta Çağ kulesi.'],
  39: ['Marble quays and gilded halls right on the water.', 'Suyun hemen kıyısında mermer rıhtımlar ve yaldızlı salonlar.'],
};
