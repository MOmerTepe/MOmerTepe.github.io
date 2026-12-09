// Original Istanbul-inspired names, laid out on a familiar forty-space circuit.
export const GROUPS = Object.freeze({
  oldtown: { name: 'Old Town', color: '#965f46', spaces: [1, 3] },
  goldenhorn: { name: 'Golden Horn', color: '#7fc9dc', spaces: [6, 8, 9] },
  pera: { name: 'Pera', color: '#c269b5', spaces: [11, 13, 14] },
  neighbourhoods: { name: 'Neighbourhoods', color: '#e29b4e', spaces: [16, 18, 19] },
  asiancoast: { name: 'Asian Coast', color: '#d85d62', spaces: [21, 23, 24] },
  bosphorus: { name: 'Bosphorus', color: '#d8c761', spaces: [26, 27, 29] },
  northernshore: { name: 'Northern Shore', color: '#67ad86', spaces: [31, 32, 34] },
  landmarks: { name: 'Landmarks', color: '#698ad3', spaces: [37, 39] },
});

const street = (name, group, price, rents, buildCost) => ({name,type:'property',group,color:GROUPS[group].color,price,rents,buildCost});
const station = name => ({name,type:'railroad',price:200,rents:[25,50,100,200],color:'#71808f'});
const utility = name => ({name,type:'utility',price:150,color:'#a5adb5'});
const square = (name,type,extra={}) => ({name,type,...extra});
export const BOARD = Object.freeze([
  square('START','go'),
  street('Balat','oldtown',60,[2,10,30,90,160,250],50),
  square('City Fund','community'),
  street('Fener','oldtown',60,[4,20,60,180,320,450],50),
  square('City Tax','tax',{amount:200}),
  station('Sirkeci Station'),
  street('Karaköy','goldenhorn',100,[6,30,90,270,400,550],50),
  square('Opportunity','chance'),
  street('Tophane','goldenhorn',100,[6,30,90,270,400,550],50),
  street('Galata','goldenhorn',120,[8,40,100,300,450,600],50),
  square('Just Visiting / Detour','jail'),
  street('Cihangir','pera',140,[10,50,150,450,625,750],100),
  utility('City Electricity'),
  street('Çukurcuma','pera',140,[10,50,150,450,625,750],100),
  street('Pera','pera',160,[12,60,180,500,700,900],100),
  station('Haydarpaşa Station'),
  street('Beşiktaş','neighbourhoods',180,[14,70,200,550,750,950],100),
  square('City Fund','community'),
  street('Nişantaşı','neighbourhoods',180,[14,70,200,550,750,950],100),
  street('Teşvikiye','neighbourhoods',200,[16,80,220,600,800,1000],100),
  square('Tea Break','parking'),
  street('Kadıköy','asiancoast',220,[18,90,250,700,875,1050],150),
  square('Opportunity','chance'),
  street('Moda','asiancoast',220,[18,90,250,700,875,1050],150),
  street('Fenerbahçe','asiancoast',240,[20,100,300,750,925,1100],150),
  station('Marmaray Station'),
  street('Üsküdar','bosphorus',260,[22,110,330,800,975,1150],150),
  street('Kuzguncuk','bosphorus',260,[22,110,330,800,975,1150],150),
  utility('City Water'),
  street('Beylerbeyi','bosphorus',280,[24,120,360,850,1025,1200],150),
  square('Take a Detour','goToJail'),
  street('Arnavutköy','northernshore',300,[26,130,390,900,1100,1275],200),
  street('Bebek','northernshore',300,[26,130,390,900,1100,1275],200),
  square('City Fund','community'),
  street('Emirgan','northernshore',320,[28,150,450,1000,1200,1400],200),
  station('Bosphorus Ferry'),
  square('Opportunity','chance'),
  street('Galata Tower','landmarks',350,[35,175,500,1100,1300,1500],200),
  square('Restoration Levy','tax',{amount:100}),
  street('Bosphorus Palace','landmarks',400,[50,200,600,1400,1700,2000],200),
].map((space,index) => Object.freeze({...space,index})));

// One glyph and one short name per space, shared by the 2D board and the 3D tiles.
export const SPACE_ICONS = Object.freeze({go:'↗',jail:'Ⅱ',parking:'☕\uFE0E',goToJail:'→',chance:'?',community:'◇',tax:'−',railroad:'↔',utility:'⌁'});
export const spaceLabel = square => square.type === 'jail' ? 'Detour' : square.name;

export const OWNABLE_TYPES = ['property','railroad','utility'];

// Two shuffled 16-card decks. Effects mirror the classic decks; the wording is our own.
// {salary} is replaced with the table's START award.
const card = (id, en, tr, effect) => Object.freeze({ id, en, tr, effect: Object.freeze(effect) });
export const CARDS = Object.freeze({
  chance: Object.freeze([
    card('o-start', 'Opening day downtown. Advance to START and collect {salary}.', 'Şehirde açılış günü. Başlangıç’a ilerle ve {salary} al.', { kind: 'moveTo', to: 0 }),
    card('o-fenerbahce', 'Match day at the stadium. Advance to Fenerbahçe. Collect your salary if you pass START.', 'Maç günü. Fenerbahçe’ye ilerle. Başlangıç’tan geçersen gelirini al.', { kind: 'moveTo', to: 24 }),
    card('o-cihangir', 'A gallery opens in Cihangir. Advance there. Collect your salary if you pass START.', 'Cihangir’de sergi açılışı. Oraya ilerle. Başlangıç’tan geçersen gelirini al.', { kind: 'moveTo', to: 11 }),
    card('o-utility', 'The power flickers. Advance to the nearest utility. If it is owned, pay the owner ten times the dice.', 'Elektrik gidip geliyor. En yakın hizmete ilerle. Sahibi varsa zar toplamının on katını öde.', { kind: 'nearest', target: 'utility' }),
    card('o-station-a', 'Catch the next departure. Advance to the nearest station. If it is owned, pay double rent.', 'Sıradaki sefere yetiş. En yakın istasyona ilerle. Sahibi varsa iki kat kira öde.', { kind: 'nearest', target: 'railroad' }),
    card('o-station-b', 'Your ferry is boarding. Advance to the nearest station. If it is owned, pay double rent.', 'Vapurun kalkıyor. En yakın istasyona ilerle. Sahibi varsa iki kat kira öde.', { kind: 'nearest', target: 'railroad' }),
    card('o-dividend', 'Your café shares pay a dividend. Collect ₺50.', 'Kafe hissen kâr payı verdi. ₺50 al.', { kind: 'money', amount: 50 }),
    card('o-pass', 'A friend knows a shortcut. Keep this card to leave Detour for free, or trade it.', 'Bir arkadaşın kestirme yolu biliyor. Sapak’tan ücretsiz çıkmak için bu kartı sakla veya takas et.', { kind: 'pass' }),
    card('o-back', 'Wrong ferry! Go back three spaces.', 'Yanlış vapur! Üç kare geri git.', { kind: 'back', steps: 3 }),
    card('o-detour', 'Road works ahead. Take a Detour at once. Do not pass START.', 'İleride yol çalışması. Hemen Sapak’a git. Başlangıç’tan geçme.', { kind: 'jail' }),
    card('o-repairs', 'Restore your façades: pay ₺25 per house and ₺100 per hotel.', 'Cepheleri yenile: ev başına ₺25, otel başına ₺100 öde.', { kind: 'repairs', house: 25, hotel: 100 }),
    card('o-fine', 'You parked on the tram line. Pay a ₺15 fine.', 'Tramvay yoluna park ettin. ₺15 ceza öde.', { kind: 'money', amount: -15 }),
    card('o-sirkeci', 'Take a train from Sirkeci Station. Collect your salary if you pass START.', 'Sirkeci İstasyonu’ndan trene bin. Başlangıç’tan geçersen gelirini al.', { kind: 'moveTo', to: 5 }),
    card('o-palace', 'An invitation arrives. Advance to Bosphorus Palace.', 'Davetiye geldi. Boğaz Sarayı’na ilerle.', { kind: 'moveTo', to: 39 }),
    card('o-council', 'You chair the neighbourhood council. Pay each player ₺50.', 'Mahalle meclisinin başkanısın. Her oyuncuya ₺50 öde.', { kind: 'payEach', amount: 50 }),
    card('o-loan', 'Your building loan matures. Collect ₺150.', 'Yapı kredin vadesini doldurdu. ₺150 al.', { kind: 'money', amount: 150 }),
  ]),
  community: Object.freeze([
    card('c-start', 'Advance to START and collect {salary}.', 'Başlangıç’a ilerle ve {salary} al.', { kind: 'moveTo', to: 0 }),
    card('c-error', 'A bank clerk’s error in your favour. Collect ₺200.', 'Banka memuru senin lehine hata yaptı. ₺200 al.', { kind: 'money', amount: 200 }),
    card('c-doctor', 'Seasick on the ferry. Pay the doctor ₺50.', 'Vapurda deniz tuttu. Doktora ₺50 öde.', { kind: 'money', amount: -50 }),
    card('c-stock', 'You sold some shares. Collect ₺50.', 'Biraz hisse sattın. ₺50 al.', { kind: 'money', amount: 50 }),
    card('c-pass', 'Your neighbour vouches for you. Keep this card to leave Detour for free, or trade it.', 'Komşun sana kefil oldu. Sapak’tan ücretsiz çıkmak için bu kartı sakla veya takas et.', { kind: 'pass' }),
    card('c-detour', 'A parade blocks your street. Take a Detour at once. Do not pass START.', 'Bir geçit töreni sokağını kapattı. Hemen Sapak’a git. Başlangıç’tan geçme.', { kind: 'jail' }),
    card('c-holiday', 'Your holiday savings mature. Collect ₺100.', 'Tatil birikimin vadesini doldurdu. ₺100 al.', { kind: 'money', amount: 100 }),
    card('c-refund', 'A small tax refund. Collect ₺20.', 'Küçük bir vergi iadesi. ₺20 al.', { kind: 'money', amount: 20 }),
    card('c-nameday', 'It is your name day. Collect ₺10 from every player.', 'İsim günün kutlu olsun. Her oyuncudan ₺10 al.', { kind: 'collectEach', amount: 10 }),
    card('c-insurance', 'Your insurance policy matures. Collect ₺100.', 'Sigorta poliçen vadesini doldurdu. ₺100 al.', { kind: 'money', amount: 100 }),
    card('c-hospital', 'A hospital bill arrives. Pay ₺100.', 'Hastane faturası geldi. ₺100 öde.', { kind: 'money', amount: -100 }),
    card('c-course', 'Language course fees. Pay ₺50.', 'Dil kursu ücreti. ₺50 öde.', { kind: 'money', amount: -50 }),
    card('c-consult', 'You advised a local shop. Collect a ₺25 fee.', 'Mahalle esnafına danışmanlık yaptın. ₺25 ücret al.', { kind: 'money', amount: 25 }),
    card('c-street', 'Street repairs: pay ₺40 per house and ₺115 per hotel.', 'Sokak onarımı: ev başına ₺40, otel başına ₺115 öde.', { kind: 'repairs', house: 40, hotel: 115 }),
    card('c-contest', 'Second prize in the simit-baking contest. Collect ₺10.', 'Simit yarışmasında ikincilik. ₺10 al.', { kind: 'money', amount: 10 }),
    card('c-inherit', 'A great-aunt in İzmir leaves you ₺100.', 'İzmir’deki büyük teyzen sana ₺100 bıraktı.', { kind: 'money', amount: 100 }),
  ]),
});
export const CARD_BY_ID = Object.freeze(Object.fromEntries([...CARDS.chance, ...CARDS.community].map(item => [item.id, item])));
export const cardText = (id, lang, award) => (CARD_BY_ID[id]?.[lang === 'tr' ? 'tr' : 'en'] || '').trim().replace('{salary}', '₺' + Number(award).toLocaleString('en-US'));
