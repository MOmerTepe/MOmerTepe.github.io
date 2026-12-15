import { BOARD, GROUPS, spaceLabel, cardText } from './board.js?v=20261213-24';
import { STATE_VERSION, createGame, applyAction, calculateRent, netWorth, tradeWait, minimumBid } from './engine.js?v=20261213-24';
import { RoomSession } from './network.js?v=20261213-24';
import { DEFAULT_RULES, RULE_PRESETS, RULE_CHOICES, normalizeRules } from './rules.js?v=20261213-24';
import { chooseAction } from './ai.js?v=20261213-24';
import { TOKEN_OPTIONS, PLAYER_COLORS, FINISHES, BLOB_PRESETS, sanitizeProfile, NAME_MAX, clipName } from './cosmetics.js?v=20261213-24';
import { pawnIcon, TableSounds, eventTimeline } from './graphics.js?v=20261213-24';
import { MusicPlayer, MusicDJ, CATEGORIES, loadTracks } from './music.js?v=20261213-24';
import { ABOUT, artFigure, spaceArt, cardArt } from './art.js?v=20261213-24';
// The interface's motion: it watches the HUD and animates what changes (motion.js).
import './motion.js?v=20261213-24';

const $ = (id) => document.getElementById(id);
const esc = (value) => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const read = (key, fallback) => { try { return localStorage.getItem(key) || fallback; } catch { return fallback; } };
const save = (key, value) => { try { localStorage.setItem(key, value); } catch {} };
const LOCAL_SAVE = 'omt-monopoly-local';
const forget = key => { try { localStorage.removeItem(key); } catch {} };
let lang = read('omt-lang', navigator.language.startsWith('tr') ? 'tr' : 'en');
// The time of day: the browser's theme ('system', the default), day ('light'), night ('dark'), or 'istanbul', which
// follows the sun over Istanbul. The first three are the site's own theme choice. Istanbul is the game's alone, so it
// is kept under a key of its own and the rest of the site goes on following the browser.
const THEMES = ['system', 'light', 'dark', 'istanbul'];
let theme = read('omt-game-theme', '') === 'istanbul' ? 'istanbul' : read('omt-theme', 'system');
if (!THEMES.includes(theme)) theme = 'system';
// latest is the authoritative game; state is what the panels show, which trails latest while a move replays.
let state = null, latest = null, session = null, local = false, selected = 1, busy = false, screen = 'home', noticeTimer, displayedTradeId = null;
// What the HUD has open: the deed card, a side drawer ('log', 'deeds', 'board'), the menu and the chat history.
let inspecting = false, drawer = null, drawerPlayer = null, chatOpen = false;
// The menu stays open beside the table on a wide window; on a narrow one it is a pop-up that starts closed.
const narrow = matchMedia('(max-width:1100px)');
let menuOpen = !narrow.matches && read('omt-menu', 'open') === 'open';
let statusText = '', feed = [], botReadyAt = 0, rollPending = false, debtShown = false;
let draftName = clipName(read('omt-player-name','')), draftCode = new URLSearchParams(location.hash.slice(1)).get('room') || '', localCount = 2;
let localNames = ['', '', '', '', '', ''], localBots = [false, false, false, false, false, false];
let replayTimers = [], botTimer = null, sceneBackend = '', chatLog = [], cashFlash = {}, lookLocked = false;
// Tea or Turkish coffee at each place: a pass-and-play game keeps its own list (player id to drink); shownDrinks is
// what the table showed last, so a switch is announced once.
let localDrinks = {}, shownDrinks = {};
const colors = PLAYER_COLORS;
let profile=sanitizeProfile({token:read('omt-pawn','ferry'),color:read('omt-pawn-color',colors[0]),finish:read('omt-finish',''),body:read('omt-body',''),hat:read('omt-hat','none'),glasses:read('omt-glasses','none'),neck:read('omt-neck','bowtie'),badge:read('omt-badge','none'),drink:read('omt-drink','tea')});
let localProfiles=TOKEN_OPTIONS.map((p,i)=>({token:p.id,color:colors[i%colors.length],finish:FINISHES[i%FINISHES.length],...(({id,...look})=>look)(BLOB_PRESETS[i%BLOB_PRESETS.length])}));
// The turn card folded down to its top row, to see more of the table; the keys still work while it is folded.
let dockMin=read('omt-dock-min','off')==='on';
let pendingRules={...DEFAULT_RULES},palette=read('omt-board-palette','auto'),cameraMode=read('omt-camera','board'),scenery=read('omt-scenery','table');
let speed=read('omt-game-speed','normal')==='fast'?'fast':'normal',lively=read('omt-game-lively','on')==='on';
// For slower devices: the map's hills (off lays it flat) and the 3D view from the room's windows (off leaves the sky and the sea).
let relief=read('omt-relief','on')==='on',windowView=read('omt-window-view','on')==='on';
// How much of the 3D city stands on the map: phones and tablets start with the lighter balanced city.
const CITY_DETAILS=['full','balanced','landmarks','off'];
let cityDetail=CITY_DETAILS.includes(read('omt-city-detail',''))?read('omt-city-detail',''):(matchMedia('(pointer: coarse)').matches?'balanced':'full');
if(!['auto','stone','bosphorus','terracotta'].includes(palette))palette='auto';
// Where the game is set, and the camera views each setting has: a table has places to sit at, a blank floor does not.
const SCENERY={table:{name:['Table in a room','Odada masa'],views:['board','table','seat']},blank:{name:['Blank','Boş'],views:['board']}};
if(!SCENERY[scenery])scenery='table';
if(!SCENERY[scenery].views.includes(cameraMode))cameraMode='board';
// How high the sun stands over Istanbul (41.01° N, 28.98° E) at a moment, in degrees, from the usual low-precision
// solar formulas: good to a minute or two of sunrise and sunset.
function sunAltitude(date=new Date()){
  const rad=Math.PI/180,d=date.getTime()/864e5-10957.5,g=(357.529+.98560028*d)*rad;
  const lon=(280.459+.98564736*d+1.915*Math.sin(g)+.02*Math.sin(2*g))*rad,tilt=(23.439-3.6e-7*d)*rad;
  const dec=Math.asin(Math.sin(tilt)*Math.sin(lon)),ra=Math.atan2(Math.cos(tilt)*Math.sin(lon),Math.cos(lon));
  const hour=((18.697374558+24.06570982441908*d)*15+28.98)*rad-ra,lat=41.01*rad;
  return Math.asin(Math.sin(lat)*Math.sin(dec)+Math.cos(lat)*Math.cos(dec)*Math.cos(hour))/rad;
}
// Night in Istanbul runs from sunset to sunrise, while the top of the sun is below the horizon.
const sunDown=(date=new Date())=>sunAltitude(date)<-.833;
// The next sunrise or sunset over Istanbul, to the minute.
function nextSunTurn(date=new Date()){const down=sunDown(date);for(let m=1;m<=1500;m++){const at=new Date(date.getTime()+m*6e4);if(sunDown(at)!==down)return at;}return null;}
const night=()=>theme==='istanbul'?sunDown():theme==='system'?systemTheme.matches:theme==='dark';
const timeOfDay=()=>night()?'dark':'light';
let shownNight=false;
// What a time-of-day choice means right now, for the line under it in Settings.
function timeNote(choice){
  if(choice==='light')return t('Always day.','Hep gündüz.');
  if(choice==='dark')return t('Always night.','Hep gece.');
  if(choice==='system')return systemTheme.matches?t('Follows your browser’s theme: night right now.','Tarayıcının temasını izler: şu an gece.'):t('Follows your browser’s theme: day right now.','Tarayıcının temasını izler: şu an gündüz.');
  const clock=new Intl.DateTimeFormat(lang==='tr'?'tr-TR':'en-GB',{timeZone:'Europe/Istanbul',hour:'2-digit',minute:'2-digit'}),now=clock.format(new Date()),turn=nextSunTurn(),at=turn?clock.format(turn):'';
  return sunDown()?t(`It is ${now} in Istanbul: night until sunrise at ${at}.`,`İstanbul’da saat ${now}: gün doğumuna (${at}) kadar gece.`):t(`It is ${now} in Istanbul: day until sunset at ${at}.`,`İstanbul’da saat ${now}: gün batımına (${at}) kadar gündüz.`);
}
function saveTheme(){if(theme==='istanbul'){save('omt-game-theme','istanbul');return;}forget('omt-game-theme');if(theme==='system')forget('omt-theme');else save('omt-theme',theme);}
if(!['board','table','seat'].includes(cameraMode))cameraMode='board';
let sound=read('omt-game-sound','off')==='on',reduceMotion=read('omt-game-motion','system')==='reduced';
let ttsChat=read('omt-tts-chat','on')==='on',ttsPlay=read('omt-tts-play','off')==='on';
// Volume, 0 to 100 each. 80 is the level the sounds were mixed at, so every slider has room to go louder.
// Background is the wind, the sea and the gulls; music is the playlist (music.js), and 0 switches it off; voice is
// the read-aloud chat and narrator.
const VOLUMES={master:['Master','Genel'],fx:['Effects','Efektler'],ambience:['Background','Arka plan'],music:['Music','Müzik'],voice:['Voice','Konuşma']};
const percent=value=>{const n=Number(value);return Number.isFinite(n)?Math.max(0,Math.min(100,Math.round(n))):80;};
const volume=Object.fromEntries(Object.keys(VOLUMES).map(key=>[key,percent(read('omt-vol-'+key,key==='voice'?'100':key==='ambience'&&read('omt-game-ambience','on')==='off'?'0':'80'))]));
let scene=null,scenePromise=null,sceneFailed=false,animationBusy=false,motionTimer=null,profileTarget=null;
const systemMotion=matchMedia('(prefers-reduced-motion: reduce)'),systemTheme=matchMedia('(prefers-color-scheme: dark)');
const motionOff=()=>reduceMotion||systemMotion.matches;
const sounds=new TableSounds({sound,ambience:volume.ambience>0,night:night(),volume});
// Music (music.js). The playlist (which kinds of music, which track and since when, the votes) is kept by `dj` on this
// device, and that is the room's too when this device hosts one; a guest follows the host's instead. `music` plays
// whichever applies. A vote counts only from a player whose sound is on and whose music slider is above 0.
const music=new MusicPlayer(sounds);sounds.music=music;
// The music player's pause button is remembered for next time; musicLevel is where its mute button puts the volume back.
music.paused=read('omt-music-paused','off')==='on';
let musicLevel=volume.music||60;
const dj=new MusicDJ({categories:read('omt-music-cats','')});
let musicVote=null,musicSent='',musicShown=null;
const musicSeen=new Set();
const inRoom=()=>Boolean(session&&!local);
const musicGuest=()=>inRoom()&&!session.isHost;
const roomMusic=()=>musicGuest()?session.music:dj.snapshot();
const composer=track=>track.composer==='Traditional'?t('Traditional','Geleneksel'):track.composer;
const nowPlaying=track=>track?`${track.title} · ${composer(track)} · ${track.by}`:t('Not playing','Çalmıyor');
dj.onchange=snapshot=>{if(session?.isHost)session.shareMusic();if(!musicGuest())musicHeard(snapshot);};
music.onsync=()=>reportMusic();
loadTracks().then(list=>{music.setTracks(list);dj.setTracks(list);renderMusicUi();});
// Expressions a player can pull from the chat panel: icon, label, and the face their character makes.
const EMOTES={wave:['wave','Hello','Merhaba','wave'],gg:['thumb','Well played','İyi oyundu','happy'],laugh:['laugh','Ha ha','Ha ha','laugh'],wow:['wow','Wow','Vay','surprised'],lucky:['dice','Lucky','Şanslı','happy'],think:['hmm','Hmm','Hmm','think'],sad:['sad','Oh no','Eyvah','sad'],angry:['angry','Grr','Hıh','angry']};
// When, within each event's playing time, its caption appears and the panels catch up (0 = start, 1 = end).
const REVEAL={roll:.95,card:.3,move:1,pay:.65,buy:.85};
// A drawn card is shown in the middle of the screen from the moment it has turned over until it starts back to its deck.
// The card pop-up opens as the draw starts and plays the draw itself (the table shows no card); it closes before the card goes back.
// With the 3D table running, the table opens it (onCard) on the frame its draw starts, so it never opens before the
// piece has landed; cardOpened is the last card it opened. Otherwise these shares of the card's step time it.
let cardOpened=null;
const CARD_SHOWN=[0,.84],DECK_TINT={chance:'#c9672a',community:'#2f659f'};
const activeRules=()=>state?.settings || pendingRules;
const t = (en,tr) => lang === 'tr' ? tr : en;
const cash = (value) => '₺' + Number(value || 0).toLocaleString('en-US');
const game = () => state && state.kind !== 'lobby';
const current = () => game() ? state.players[state.turn] : null;
const actor = () => local ? (state?.debt?.playerId || state?.auction?.bidderId || current()?.id) : session?.playerId;
const me = () => state?.players.find(p => p.id === actor());
const player = id => state?.players.find(p => p.id === id);
const name = id => player(id)?.name || t('Bank','Banka');
const isBot = id => !!player(id)?.bot;
const canTurn = () => game() && actor() === current()?.id && !current()?.bankrupt && !isBot(actor());
const award = () => (activeRules().salary || 0) * (activeRules().doubleSalaryOnGo ? 2 : 1);
const deckName = deck => deck === 'chance' ? t('Opportunity','Fırsat') : t('City Fund','Şehir Fonu');
const activeId = () => state?.debt?.playerId || state?.auction?.bidderId || current()?.id;
const button = (label, action, cls='', disabled=false, extra='') => `<button type="button" class="button ${cls}" data-action="${action}" ${disabled || ((busy||animationBusy)&&/^[A-Z_]+$/.test(action)) ? 'disabled' : ''} ${extra}>${label}</button>`;
const panel = (title, body, extra='') => `<section class="panel"><div class="panel-title"><h2>${title}</h2>${extra}</div>${body}</section>`;
const rules = () => {
  const r=activeRules();
  return `<p>${t('Buy your way around Istanbul. Collect districts, build on complete color sets, and be the last player who has not gone bankrupt.','İstanbul sokaklarında mülk al. Aynı renkteki semtleri topla, binalar inşa et ve iflas etmeden kalan son oyuncu ol.')}</p><p class="small-muted">${t(`This table uses ${ruleName()} rules. The amounts below match this table.`,`Bu masada ${ruleName()} kuralları geçerli. Aşağıdaki tutarlar bu masaya aittir.`)}</p><ol class="rules-list">
<li>${t(`Everyone starts with ${cash(r.startingCash)}. Roll two dice; collect ${cash(r.salary)} when passing START.`,`Herkes ${cash(r.startingCash)} ile başlar. İki zar at; Başlangıç’tan geçerken ${cash(r.salary)} al.`)} ${r.doubleSalaryOnGo?t(`Landing exactly on START pays ${cash(r.salary*2)} instead, including START cards.`,`Tam Başlangıç’a gelince ${cash(r.salary*2)} alırsın; Başlangıç’a götüren kartlar da buna dahildir.`):t('Landing exactly on START pays the same salary, including START cards.','Tam Başlangıç’a gelince aynı geliri alırsın; Başlangıç’a götüren kartlar da buna dahildir.')} ${t('Doubles give another roll. Three doubles in one turn send you to Detour.','Çift zar tekrar oynatır. Bir turda üç çift zar seni Sapak’a gönderir.')}</li>
<li>${r.auctions?t('Buy an unowned property or send it to auction. Everyone can bid, including the player who declined it. Once you pass, you leave that auction.','Sahipsiz mülkü satın al veya açık artırmaya çıkar. Almayı reddeden oyuncu dahil herkes teklif verebilir. Pas geçen oyuncu o artırmaya geri dönemez.'):r.blindAuction?t('Buy an unowned property or refuse it.','Sahipsiz mülkü satın al veya reddet.'):t('Buy an unowned property or skip the purchase. Auctions are off, so a declined property stays with the bank.','Sahipsiz mülkü satın al veya satın almadan geç. Açık artırma kapalı; reddedilen mülk bankada kalır.')} ${r.blindAuction?t('Refuse it and you are out: every other player seals one bid at the same time, without seeing the others. The highest bid wins and is paid in full; a tie goes to the first of them in turn order after you, and with no bids it stays with the bank.','Reddedersen artırmanın dışındasın: diğer her oyuncu, ötekilerin teklifini görmeden aynı anda tek bir kapalı teklif verir. En yüksek teklif kazanır ve tamamı ödenir; eşitlikte senden sonra sırada önce gelen alır, teklif yoksa mülk bankada kalır.'):''}</li>${r.openingAuction?`<li>${t('Before the first roll comes the opening auction: one random deed per player goes under the hammer, one at a time, with bids from half its printed price. Each player can win one opening lot.','İlk zardan önce açılış artırması yapılır: oyuncu başına rastgele bir tapu, teker teker, basılı fiyatının yarısından başlayan tekliflerle satılır. Her oyuncu bir açılış lotu kazanabilir.')}</li>`:''}
<li>${t(`Pay rent to the owner when you land on their property. This table applies ${r.rentMultiplier}× rent to districts, stations, and utilities, rounded up to a whole lira.`,`Başkasının mülküne gelirsen kira ödersin. Bu masada semt, istasyon ve hizmet kiralarına ${r.rentMultiplier}× çarpan uygulanır; sonuç tam liraya yukarı yuvarlanır.`)} ${t('A complete color set doubles undeveloped rent before rounding and allows building: four houses, then a hotel.','Tam renk grubu, binasız kirayı yuvarlamadan önce ikiye katlar ve inşaata izin verir: dört ev, ardından otel.')} ${r.evenBuilding?t('Build and sell evenly across the color set.','Renk grubunda binaları eşit şekilde inşa et ve sat.'):t('You may build and sell in any order across the color set.','Renk grubundaki binaları istediğin sırayla inşa edebilir ve satabilirsin.')}</li>
<li>${t('Select a deed to build, sell buildings, mortgage, or lift a mortgage on your turn. Own a complete unmortgaged color set before building. Sell all its buildings before mortgaging a deed. Mortgaged properties earn no rent.','Sıra sendeyken tapuyu seçerek bina yap, bina sat, ipotek koy veya kaldır. İnşaat için renk grubunun tamamına sahip ol ve tüm ipotekleri kaldır. Bir tapuyu ipotek etmeden önce grubun tüm binalarını sat. İpotekli mülk kira kazandırmaz.')}</li>
<li>${t('Opportunity and City Fund are shuffled 16-card decks. A used card goes back under its deck; a Detour pass stays with you until you use it or trade it.','Fırsat ve Şehir Fonu karıştırılmış 16 kartlık destelerdir. Kullanılan kart destenin altına döner; Sapak kartı kullanana veya takas edene kadar sende kalır.')} ${r.incomeTax==='choice'?t(`On City Tax choose: pay ${cash(200)} or 10% of your net worth (cash, deed prices and buildings).`,`Şehir Vergisi’nde seç: ${cash(200)} öde veya net değerinin %10’unu (para, tapu fiyatları ve binalar).`):t(`City Tax is a flat ${cash(200)}.`,`Şehir Vergisi sabit ${cash(200)}.`)}</li>
<li>${t('Trade cash, properties and Detour passes with another player on your turn. They must accept the exact offer. Properties in a developed color set cannot be traded. A mortgaged deed keeps its mortgage, and its new owner pays the bank 10% interest straight away.','Sıra sendeyken diğer oyuncularla para, mülk ve Sapak kartı takası yap. Karşı taraf aynı teklifi kabul etmelidir. Binalı renk grubundaki mülkler takas edilemez. İpotekli tapu ipoteğiyle el değiştirir; yeni sahibi bankaya hemen %10 faiz öder.')} ${r.tradeCooldown?t(`Trading is the only way to hand money to another player, so trades cool down: after one goes through, both players wait ${r.tradeCooldown} round${r.tradeCooldown===1?'':'s'} before trading again, with anyone.`,`Başka bir oyuncuya para vermenin tek yolu takastır, bu yüzden takaslar soğur: bir takas gerçekleşince iki oyuncu da herhangi biriyle yeniden takas yapmak için ${r.tradeCooldown} tur bekler.`):''}</li>
<li>${r.bail===0?t('In Detour, leave for free before rolling or try for doubles. Your third failed attempt releases you for free and you move by that roll.','Sapak’tayken zar atmadan ücretsiz çık veya çift zar dene. Üçüncü başarısız denemede ücretsiz çıkar, attığın zar kadar ilerlersin.'):t(`In Detour, pay ${cash(r.bail)} before rolling, use a release card, or try for doubles. On the third failed attempt, pay ${cash(r.bail)} before moving by that roll.`,`Sapak’tayken zar atmadan ${cash(r.bail)} öde, çıkış kartı kullan veya çift zar dene. Üçüncü başarısız denemede ${cash(r.bail)} ödeyip attığın zar kadar ilerlersin.`)} ${r.jailRent?t('Owners on a Detour still collect rent.','Sapak’taki mülk sahipleri kira almaya devam eder.'):t('Owners on a Detour collect no rent.','Sapak’taki mülk sahipleri kira alamaz.')} ${t('If you owe more than you have, sell buildings, mortgage properties, or negotiate a trade to settle the debt; you can also declare bankruptcy.','Borcunu ödeyemiyorsan bina sat, mülk ipotek et veya takas yap; iflas da edebilirsin.')}</li>
${r.dealProperties||r.roundLimit?`<li>${r.dealProperties?t(`Short game: everyone is dealt ${r.dealProperties} random deeds at the start and pays the bank for them.`,`Kısa oyun: herkese başta rastgele ${r.dealProperties} tapu dağıtılır ve bedeli bankaya ödenir.`):''} ${r.roundLimit?t(`After ${r.roundLimit} rounds the player with the highest net worth wins.`,`${r.roundLimit} turdan sonra net değeri en yüksek oyuncu kazanır.`):''}</li>`:''}
</ol><p>${r.freeParkingPot?t('Paid board taxes feed the Tea Break pot. Landing on Tea Break collects and clears it. Card fees, repairs, and bail do not enter the pot; an unpaid tax enters only when paid.','Ödenen tahta vergileri Çay Molası kasasına gider. Çay Molası’na gelen kasayı alır ve kasa sıfırlanır. Kart ücretleri, onarım ve kefalet kasaya girmez; borç kalan vergi yalnızca ödendiğinde eklenir.'):t('Tea Break has no fee and pays nothing.','Çay Molası’nda ücret veya ödeme yoktur.')}</p><p class="small-muted">${t('The building supply is always limited to 32 houses and 12 hotels. If no houses are available to downgrade a hotel, you can still sell all buildings in its color group. All money is fictional.','Bina sayısı her zaman 32 ev ve 12 otelle sınırlıdır. Bir oteli evlere dönüştürmek için bankada yeterli ev yoksa renk grubundaki tüm binaları yine de satabilirsin. Para hayalidir.')}</p><p class="small-muted">${t('Online: 2–6 players. Share your room link only with friends. The host keeps the game open; refreshing or closing their tab ends the room. Guests can rejoin from the same browser tab. Connections use PeerJS’s shared signaling and relay services; some networks may block them. No account is needed.','Çevrimiçi: 2–6 oyuncu. Oda bağlantısını arkadaşlarınla paylaş. Oda sahibi sekmeyi açık tutmalı; yeniler veya kapatırsa oda sona erer. Misafirler aynı tarayıcı sekmesinden tekrar katılabilir. Bağlantılar PeerJS sinyalleşme ve aktarım hizmetlerini kullanır; bazı ağlar bunları engelleyebilir. Hesap gerekmez.')}</p>`;
};

function applyPreferences() {
  document.documentElement.lang = lang;
  document.title = `Istanbul Exchange · ${t('Games','Oyunlar')} · Ömer Tepe`;
  // The controls take the table's time of day: paper by day, lacquer by night (game.css).
  shownNight = night();
  document.documentElement.style.colorScheme = shownNight ? 'dark' : 'light';
  document.body.dataset.time = shownNight ? 'night' : 'day';
  document.querySelectorAll('meta[name="theme-color"]').forEach(meta => meta.setAttribute('content', shownNight ? '#0a121c' : '#e6dec6'));
  document.body.dataset.screen = game() ? 'game' : state?.kind === 'lobby' ? 'lobby' : screen;
  document.body.classList.toggle('reduce-motion', motionOff());
}
// Line icons for the menu, the dock and the chat.
const ICONS={play:'<path d="M8 5.5v13l10.5-6.5z" fill="currentColor"/>',pause:'<path d="M7.5 5.5h3v13h-3zM13.5 5.5h3v13h-3z" fill="currentColor"/>',skip:'<path d="M6 6v12l9-6z" fill="currentColor"/><path d="M16.5 6h1.8v12h-1.8z" fill="currentColor"/>',list:'<path d="M4 6h11M4 11h11M4 16h7M18 8v9.5M18 8l3 1.2"/><circle cx="16.3" cy="17.5" r="1.8"/>',music:'<path d="M9 18V6l10-2v12M9 18a3 3 0 1 1-6 0 3 3 0 0 1 6 0zM19 16a3 3 0 1 1-6 0 3 3 0 0 1 6 0z"/>',log:'<path d="M5 4h14v16H5zM9 9h6M9 13h6M9 17h3"/>',deeds:'<path d="M4 8h11v12H4zM8 4h12v12h-2M7 12h5M7 16h5"/>',board:'<path d="M4 4h16v16H4zM4 8h16M4 16h16M8 4v16M16 4v16"/>',trade:'<path d="M4 8h14l-3-3M20 16H6l3 3"/>',tea:'<path d="M8.5 4c0 3 1.5 3.6 1.5 5.6S8.5 12.4 8.5 14.5a3.5 3.5 0 0 0 7 0c0-2.1-1.5-2.9-1.5-4.9S15.5 7 15.5 4zM9.3 12.5h5.4M5.5 20.5h13"/>',coffee:'<path d="M5 9.5h11v3a5.5 5.5 0 0 1-11 0zM16 10.5h1.3a2.3 2.3 0 0 1 0 4.6h-1.9M3.5 20.5h16M8.5 3.5c-.8 1 .8 1.8 0 3.2M12.5 3.5c-.8 1 .8 1.8 0 3.2"/>',sound:'<path d="M4 10v4h4l5 4V6L8 10zM16 9a4 4 0 010 6M18.5 6.5a8 8 0 010 11"/>',mute:'<path d="M4 10v4h4l5 4V6L8 10zM17 9.5l5 5M22 9.5l-5 5"/>',settings:'<circle cx="12" cy="12" r="3"/><path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M18.4 5.6l-2.1 2.1M7.7 16.3l-2.1 2.1"/>',full:'<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>',leave:'<path d="M10 4H5v16h5M14 8l4 4-4 4M18 12H9"/>',copy:'<path d="M8 8h11v12H8zM5 16V4h11"/>',rules:'<path d="M6 3h9l4 4v14H6zM14 3v5h5M9 12h7M9 16h7"/>',house:'<path d="M4 11l8-7 8 7M6 10v10h12V10M10 20v-6h4v6"/>',view:'<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',chat:'<path d="M4 5h16v11H9l-5 4z"/>',send:'<path d="M4 12h15M13 6l6 6-6 6"/>',close:'<path d="M6 6l12 12M18 6L6 18"/>',chevron:'<path d="M6 15l6-6 6 6"/>',left:'<path d="M9 14L4 9l5-5M4 9h9a6 6 0 010 12h-2"/>',right:'<path d="M15 14l5-5-5-5M20 9h-9a6 6 0 000 12h2"/>',plus:'<path d="M12 5v14M5 12h14"/>',minus:'<path d="M5 12h14"/>',target:'<circle cx="12" cy="12" r="7"/><path d="M12 2v5M12 17v5M2 12h5M17 12h5"/>',dice:'<rect x="4" y="4" width="16" height="16" rx="3.5"/><circle cx="9" cy="9" r="1.1" fill="currentColor"/><circle cx="15" cy="15" r="1.1" fill="currentColor"/><circle cx="12" cy="12" r="1.1" fill="currentColor"/>',bot:'<rect x="5" y="8" width="14" height="11" rx="3"/><path d="M12 8V4M9 13v2M15 13v2"/>',smile:'<circle cx="12" cy="12" r="9"/><path d="M8 14s1.5 2.5 4 2.5 4-2.5 4-2.5M9 9.5v.5M15 9.5v.5"/>',home:'<path d="M15 6l-6 6 6 6"/>',next:'<path d="M9 6l6 6-6 6"/>',menu:'<path d="M4 7h16M4 12h16M4 17h16"/>',wave:'<path d="M18 11V6a2 2 0 00-4 0M14 10V4a2 2 0 00-4 0v2M10 10.5V6a2 2 0 00-4 0v8M18 8a2 2 0 014 0v6a8 8 0 01-8 8h-2c-2.8 0-4.5-.9-6-2.3l-3.6-3.6a2 2 0 012.8-2.8L7 15"/>',thumb:'<path d="M7 10v11M7 10l4-8a3 3 0 013 3.9L13 10h6a2 2 0 012 2.6l-2.3 7A2 2 0 0116.8 21H3V10z"/>',laugh:'<circle cx="12" cy="12" r="9"/><path d="M7.5 13h9a4.5 4.5 0 01-9 0zM9 9v.5M15 9v.5"/>',wow:'<circle cx="12" cy="12" r="9"/><circle cx="12" cy="15" r="2"/><path d="M9 9v.5M15 9v.5"/>',hmm:'<circle cx="12" cy="12" r="9"/><path d="M9 15h6M9 9.5v.5M15 9.5v.5M13.5 6.5l3 .8"/>',sad:'<circle cx="12" cy="12" r="9"/><path d="M16 16s-1.5-2-4-2-4 2-4 2M9 9v.5M15 9v.5"/>',angry:'<circle cx="12" cy="12" r="9"/><path d="M16 16s-1.5-2-4-2-4 2-4 2M7.5 8l3 1.5M16.5 8l-3 1.5M9 11v.5M15 11v.5"/>'};
const icon=name=>`<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name]||''}</svg>`;
const avatar=(p,cls='')=>`<span class="avatar ${cls}" style="--c:${esc(p.color)}">${pawnIcon(p.token)}</span>`;
function statusHtml(){return `${sceneBackend?`<b title="${esc(sceneBackend)}"></b> `:''}${esc(statusText||(local?t('Local table, saved on this device','Yerel oyun, bu cihazda kayıtlı'):t('2–6 players · online or local','2–6 oyuncu · çevrimiçi veya yerel')))}`;}
function setStatus(text){statusText=text;const el=document.querySelector('.menu-status');if(el)el.innerHTML=statusHtml();}
function notice(message) { clearTimeout(noticeTimer); $('notice').textContent = message; $('notice').hidden = false; noticeTimer = setTimeout(() => $('notice').hidden = true,6500); }
function openModal(title,content) { displayedTradeId=null; $('modal-title').textContent=title; $('modal-content').innerHTML=content; if (!$('modal').open) { $('modal').showModal(); $('modal-content').scrollTop=0; } }
function propertyState(index) { return state?.properties?.[index] || {owner:null,houses:0,mortgaged:false}; }
// The start card sits over the live table: home, joining, a local table, or an online lobby.
function renderStart(){
  const el=$('start');
  if(game()){el.hidden=true;el.innerHTML='';return;}
  const choice=(label,hint,action)=>`<li><button type="button" data-action="${action}"><span><strong>${label}</strong><small>${hint}</small></span>${icon('next')}</button></li>`;
  let html;
  if(state?.kind==='lobby'){
    const r=state.settings||pendingRules,host=session.isHost,ready=state.players.filter(p=>p.connected).length;
    html=`<p class="kicker">${t(`Your room, ${state.players.length} of 6 seats taken`,`Odan, 6 koltuktan ${state.players.length} tanesi dolu`)}</p><button type="button" class="room-code" data-action="copy" title="${t('Copy invite link','Davet bağlantısını kopyala')}">${esc(session.roomCode)}${icon('copy')}</button><p class="start-tag">${t('Send the link to your friends. They pick a name and a piece, and join.','Bağlantıyı arkadaşlarına gönder. İsim ve taş seçip katılırlar.')}</p><ul class="lobby-list">${state.players.map(p=>`<li>${avatar(p)}<span>${esc(p.name)}${p.id===session.playerId?`<em>${t('you','sen')}</em>`:''}${p.bot?`<em>${t('computer','bilgisayar')}</em>`:''}</span><span class="drink" role="img" title="${p.drink==='coffee'?t('Turkish coffee','Türk kahvesi'):t('Tea','Çay')}" aria-label="${p.drink==='coffee'?t('Drinks Turkish coffee','Türk kahvesi içiyor'):t('Drinks tea','Çay içiyor')}">${icon(p.drink==='coffee'?'coffee':'tea')}</span><span class="state ${p.connected?'':'off'}">${p.connected?t('Ready','Hazır'):t('Offline','Çevrimdışı')}</span>${host&&p.id!==session.playerId&&(p.bot||!p.connected)?button(icon('close'),'kick','tool',false,`data-player="${esc(p.id)}" aria-label="${t('Remove','Çıkar')} ${esc(p.name)}"`):''}</li>`).join('')}${state.players.length<2?`<li class="empty">${t('Waiting for a friend to join…','Bir arkadaşın katılması bekleniyor…')}</li>`:''}</ul>${host&&state.players.length<6?button(`${icon('bot')} ${t('Add a computer player','Bilgisayar oyuncusu ekle')}`,'add-bot','ghost wide'):''}<div class="lobby-rules"><button type="button" class="button link" data-action="house-rules">${esc(ruleName())}, ${cash(r.startingCash)}, ${host?t('edit rules','kuralları düzenle'):t('view rules','kuralları gör')}</button></div><div class="row">${button(t('Change your piece','Taşını değiştir'),'customize')}${button(myDrink()==='coffee'?`${icon('tea')} ${t('Tea instead','Çay olsun')}`:`${icon('coffee')} ${t('Turkish coffee instead','Türk kahvesi olsun')}`,'drink')}${button(t('Copy link','Bağlantıyı kopyala'),'copy')}</div>${host?button(t('Start game','Oyunu başlat'),'start','primary wide big',ready<2):`<p class="dock-wait"><span class="spinner"></span>${t('Waiting for the host to start','Oda sahibinin başlatması bekleniyor')}</p>`}<p class="fine">${host?t('Keep this tab open, your browser runs the room.','Bu sekmeyi açık tut, odayı tarayıcın yönetir.'):t('Connected to the host’s table.','Oda sahibinin masasına bağlısın.')} ${button(t('Leave','Ayrıl'),'leave-confirm','link')}</p>`;
  } else if(screen==='local'){
    html=`<p class="kicker">${t('On one device','Tek cihazda')}</p><h2 class="start-h">${t('Who is playing','Kimler oynuyor')}</h2><p class="start-tag">${t('Take turns on this device, or fill seats with computer players.','Bu cihazda sırayla oynayın ya da koltukları bilgisayar oyuncularıyla doldurun.')}</p><form id="local-form" class="stack"><label class="field">${t('Players','Oyuncular')}<select id="local-count">${[2,3,4,5,6].map(n=>`<option ${n===localCount?'selected':''}>${n}</option>`).join('')}</select></label><div class="seat-list">${Array.from({length:localCount},(_,i)=>`<div class="seat-row"><button type="button" class="seat-avatar" data-action="customize" data-profile-index="${i}" aria-label="${t(`Customize player ${i+1}`,`Oyuncu ${i+1} özelleştir`)}">${avatar(localProfiles[i])}</button><input data-local-name="${i}" maxlength="${NAME_MAX}" value="${esc(localNames[i])}" placeholder="${localBots[i]?t('Computer','Bilgisayar'):t('Player','Oyuncu')} ${i+1}" aria-label="${t('Name of player','Oyuncu adı')} ${i+1}"><label class="bot-toggle"><input type="checkbox" data-local-bot="${i}" ${localBots[i]?'checked':''}>${icon('bot')}<span>${t('Computer','Bilgisayar')}</span></label></div>`).join('')}</div><button type="button" class="button link" data-action="house-rules">${esc(ruleName())}, ${t('edit rules','kuralları düzenle')}</button><div class="row">${button(t('Back','Geri'),'home')}<button class="button primary" type="submit">${t('Start game','Oyuna başla')}</button></div></form>`;
  } else {
    const saved=read(LOCAL_SAVE,'');
    html=`<p class="kicker">${t('A board game for 2–6 players','2–6 oyuncu için bir kutu oyunu')}</p><h1 class="start-title">Istanbul Exchange</h1><p class="start-tag">${t('Own a little of Istanbul. Buy districts, build along the Bosphorus, and be the last one standing.','İstanbul’dan bir parça senin olsun. Semt al, Boğaz boyunca inşa et, ayakta kalan son oyuncu ol.')}</p><form id="online-form" class="stack"><label class="field">${t('Your name','Adın')}<input id="player-name" autocomplete="nickname" maxlength="${NAME_MAX}" placeholder="${t('Name','İsim')}" value="${esc(draftName)}" required></label><button type="button" class="piece-pick" data-action="customize">${avatar(profile)}<span><strong>${tokenLabel(profile.token)}</strong><small>${t('Your piece','Taşın')}</small></span><em>${t('Change','Değiştir')}</em></button>${screen==='join'?`<label class="field">${t('Room code','Oda kodu')}<input id="room-code" maxlength="12" autocapitalize="characters" autocomplete="off" spellcheck="false" placeholder="XXXX-XXXX" value="${esc(draftCode)}" required></label><div class="row">${button(t('Back','Geri'),'home')}<button class="button primary" type="submit" ${busy?'disabled':''}>${busy?t('Connecting…','Bağlanıyor…'):t('Join room','Odaya katıl')}</button></div>`:`<button class="button primary wide big" type="submit" ${busy?'disabled':''}>${busy?t('Creating room…','Oda açılıyor…'):t('Create a room','Oda oluştur')}</button>`}</form>${busy?button(t('Cancel connection','Bağlantıyı iptal et'),'cancel-connect','link'):screen==='join'?'':`<ul class="start-menu">${choice(t('Join with a code','Kod ile katıl'),t('A friend sent you an invite','Bir arkadaşın davet gönderdi'),'join')}${choice(t('Play on this device','Bu cihazda oyna'),t('Pass it around, or add computer players','Elden ele verin ya da bilgisayar ekleyin'),'local')}${choice(t('Quick game','Hızlı oyun'),t('You against three computer players','Üç bilgisayar oyuncusuna karşı'),'quick')}${saved?choice(t('Resume saved game','Kayıtlı oyuna devam et'),t('Pick up where you left off','Kaldığın yerden devam et'),'resume'):''}</ul>`}<p class="fine">${t('No accounts, no ads, play money only','Hesap yok, reklam yok, para hayalidir')}</p>`;
  }
  const link=(glyph,label,action)=>`<button type="button" data-action="${action}">${icon(glyph)}${label}</button>`;
  el.hidden=false;el.innerHTML=`<div class="start-card">${html}<div class="start-links">${link('rules',t('How to play','Nasıl oynanır'),'how-to')}${link('settings',t('Settings','Ayarlar'),'appearance')}${link('music',t('Music','Müzik'),'music')}${link('full',t('Fullscreen','Tam ekran'),'fullscreen')}<a href="/games/">${icon('home')}omertepe.com</a></div></div>`;
}
const PIPS={1:[5],2:[1,9],3:[1,5,9],4:[1,3,7,9],5:[1,3,5,7,9],6:[1,3,4,6,7,9]};
// The dice in the dock. Before a roll they wait blank and faint in their place, so nothing moves when they land.
function diceHtml() {
  const rolled=state.dice?.every(n=>n>0),idle=!rolled&&!rollPending;
  return `<div class="dice ${idle?'idle':''}" aria-label="${rolled?t('Dice','Zarlar')+': '+state.dice.join(', '):t('Ready to roll','Zar atmaya hazır')}">${(rolled?state.dice:idle?[0,0]:[1,1]).map(n=>`<div class="die" aria-hidden="true">${(PIPS[n]||[]).map(p=>`<span class="pip" style="grid-row:${Math.ceil(p/3)};grid-column:${(p-1)%3+1}"></span>`).join('')}</div>`).join('')}</div>`;
}
// The space the turn is about (where the player stands, or the deed for sale or under the hammer), as a slip in the
// dock beside the dice: its colour, its name, and a line on what it costs or who holds it. It opens the deed.
function squareChip(i){
  const s=BOARD[i];if(!s)return '';
  const prop=propertyState(i),owner=player(prop.owner),r=activeRules();
  const line=s.price?(owner?`<b style="--c:${esc(owner.color)}"></b>${esc(owner.name)}${prop.mortgaged?' · '+t('mortgaged','ipotekli'):prop.houses===5?' · '+t('hotel','otel'):prop.houses?' · '+t(`${prop.houses} house${prop.houses>1?'s':''}`,`${prop.houses} ev`):''}`:`${cash(s.price)}${s.rents?` · ${t('rent','kira')} ${cash(Math.ceil(s.rents[0]*r.rentMultiplier))}`:''}`)
    :s.type==='tax'?t(`Tax ${cash(s.amount)}`,`Vergi ${cash(s.amount)}`):['chance','community'].includes(s.type)?t('Draw a card','Kart çek'):s.type==='parking'?(r.freeParkingPot?t(`Pot ${cash(state.freeParkingPot||0)}`,`Kasa ${cash(state.freeParkingPot||0)}`):t('Free rest','Ücretsiz mola')):s.type==='go'?t(`Collect ${cash(r.salary)}`,`${cash(r.salary)} al`):t('Corner','Köşe');
  return `<button type="button" class="turn-square" data-inspect="${i}" style="--group:${esc(s.color||'var(--line2)')}" title="${t('Open this space','Bu kareyi aç')}"><i></i><span><strong>${esc(s.name)}</strong><small>${line}</small></span></button>`;
}
// The one person at this device: your own seat online, or the only human in a game against computers.
const isYou=p=>local?!p.bot&&state.players.filter(x=>!x.bot).length===1:p.id===session?.playerId;
// The trade cooldown counts in turns; turns() words it.
const turns=n=>t(`${n} turn${n===1?'':'s'}`,`${n} tur`);
const canTrade=()=>game()&&!state.trade&&!animationBusy&&!tradeWait(state,actor())&&((canTurn()&&['roll','end'].includes(state.phase))||(state.phase==='debt'&&state.debt.playerId===actor()&&!isBot(actor())));
// The turn card (top right) says what is happening; the dock (bottom centre) holds what you can do about it.
function renderPlay() {
  if(!game()){$('hud-turn').innerHTML='';$('dock').innerHTML='';return;}
  const p=current(),mine=canTurn(),who=player(activeId())||p;
  // keep: the controls already say what this player can do, even when it is not their move.
  let myAction=actor()===activeId()&&!isBot(activeId()),keep=false;
  let title=isYou(p)?t('Your turn','Sıra sende'):t(`${p.name}’s turn`,`Sıra: ${p.name}`),detail='',info='',controls='',phase='',wide=false;
  if(state.phase==='roll'){
    phase=t('Ready to roll','Zar bekleniyor');
    detail=p.inJail?t(`On a detour: roll doubles to leave, or pay ${cash(state.settings.bail)} first.`,`Sapak’tasın: çıkmak için çift at ya da önce ${cash(state.settings.bail)} öde.`):state.extraRoll?t('Doubles: roll again','Çift zar: bir daha at'):t('Roll the dice to move','İlerlemek için zar at');
    controls=button(`${icon('dice')} ${t('Roll dice','Zar at')}<kbd>Space</kbd>`,'ROLL','primary big',!mine,'data-primary');
    if(p.inJail)controls+=button(p.jailCards.length?t('Use Detour pass','Sapak kartını kullan'):t(`Pay ${cash(state.settings.bail)} to leave`,`${cash(state.settings.bail)} öde ve çık`),'PAY_BAIL','',!mine);
  } else if(state.phase==='purchase'){
    const square=BOARD[state.pending.property];phase=t('For sale','Satılık');
    // Auction opens bidding to everyone, the lander too; with blind auctions on, Refuse turns it down and the others seal bids.
    const {auctions,blindAuction}=state.settings;
    controls=button(`${t('Buy','Satın al')} ${cash(square.price)}<kbd>B</kbd>`,'BUY','primary big',!mine||p.cash<square.price,'data-primary')+(auctions||!blindAuction?button(auctions?t('Auction','Artırma'):t('Skip','Geç'),'AUCTION','',!mine,`title="${auctions?t('Everyone bids, you too (A)','Sen dahil herkes teklif verir (A)'):t('It stays with the bank','Bankada kalır')}"`):'')+(blindAuction?button(t('Refuse','Reddet'),'REFUSE','',!mine,`title="${t('Turn it down: the others each seal one bid (R)','Reddet: diğerleri birer kapalı teklif verir (R)')}"`):'');
    // The space, its price and its rent are in the dice row and on the Buy button; the note says only what the choices are.
    detail=auctions&&blindAuction?t('Buy it, auction it, or refuse it so the others bid blind.','Satın al, artırmaya çıkar ya da reddet: diğerleri kapalı teklif verir.'):auctions?t('Buy it, or auction it to the highest bidder.','Satın al ya da en yüksek teklife artırmaya çıkar.'):blindAuction?t('Buy it, or refuse it so the others bid blind.','Satın al ya da reddet: diğerleri kapalı teklif verir.'):t('Buy it, or leave it with the bank.','Satın al ya da bankada bırak.');
  } else if(state.phase==='auction'){
    const a=state.auction,lot=BOARD[a.property];wide=true;
    if(a.blind){
      // A blind auction: everyone but the player who refused seals one bid, at the same time. Only your own amount shows.
      const sealed=a.activeBidders.filter(id=>Object.hasOwn(a.bids,id)),waiting=a.activeBidders.filter(id=>!sealed.includes(id)),you=actor(),yours=a.bids[you];
      const canSeal=waiting.includes(you)&&!isBot(you),max=player(you)?.cash||0;
      phase=t('Blind auction','Kapalı artırma');myAction=canSeal;keep=true;
      detail=t(`${name(a.refusedBy)} refused ${lot.name}. The others each seal one bid: the highest pays and wins, a tie goes to turn order.`,`${name(a.refusedBy)} ${lot.name} tapusunu reddetti. Diğerleri birer kapalı teklif verir: en yüksek öder ve kazanır, eşitlikte sıra önceliği.`);
      if(local&&canSeal&&state.players.filter(x=>!x.bot&&!x.bankrupt).length>1)detail=t(`Pass the device to ${name(you)}; the others look away.`,`Cihazı ${name(you)} oyuncusuna ver; diğerleri bakmasın.`)+' '+detail;
      info=`<div class="bid-state"><small>${t('Sealed','Mühürlü')}</small><strong>${sealed.length}/${a.activeBidders.length}</strong><span class="seals">${a.activeBidders.map(id=>`<i class="${sealed.includes(id)?'on':''}" style="--c:${esc(player(id)?.color||'#888')}" title="${esc(name(id))}: ${sealed.includes(id)?t('sealed','mühürledi'):t('thinking','düşünüyor')}"></i>`).join('')}</span></div>`;
      const others=esc(waiting.filter(id=>id!==you).map(name).join(', '));
      if(canSeal)controls=`<form id="bid-form" class="bid-form">${max>=1?`<input id="bid-amount" type="number" inputmode="numeric" min="1" max="${max}" value="${Math.max(1,Math.min(Math.floor(lot.price/2),max))}" aria-label="${t('Your sealed bid','Kapalı teklifin')}" required><button class="button primary" data-primary ${busy||animationBusy?'disabled':''}>${t('Seal bid','Teklifi mühürle')}</button>`:`<span class="small-muted">${t(`You have ${cash(max)}: not enough to bid.`,`${cash(max)} paran var: teklif için yetmiyor.`)}</span>`}${button(t('No bid','Teklif yok'),'PASS',max>=1?'':'primary',false,max>=1?'':'data-primary')}</form><p class="bid-note">${t('No one sees your bid, or whether you made one, until every envelope is in.','Bütün zarflar gelene kadar kimse teklifini, hatta teklif verip vermediğini göremez.')}</p>`;
      else controls=`<div class="dock-wait"><span class="spinner"></span>${typeof yours==='number'?(yours?t(`Your bid of ${cash(yours)} is sealed.`,`${cash(yours)} teklifin mühürlendi.`):t('You sealed no bid.','Teklif vermedin.'))+' ':''}${others?t(`Waiting for ${others}…`,`${others} bekleniyor…`):t('Opening the envelopes…','Zarflar açılıyor…')}</div>`;
    } else {
      // An open auction, round the table. An opening lot has a reserve: half the printed price.
      const max=who?.cash||0,min=minimumBid(a),canBid=min<=max,reserve=!a.highestBid&&a.reserve;
      phase=a.opening?t('Opening auction','Açılış artırması'):t('Auction','Açık artırma');
      if(a.opening)title=t(`Opening lot ${a.opening.lot} of ${a.opening.lots}`,`Açılış lotu ${a.opening.lot}/${a.opening.lots}`);
      // The lot is in the dice row and its opening price beside the bids, so the note keeps to the rule and whose bid it is.
      detail=a.opening?t(`Each player can win one opening lot. ${name(a.bidderId)} to bid.`,`Her oyuncu bir açılış lotu kazanabilir. Teklif sırası: ${name(a.bidderId)}.`):t(`${lot.name} is up for auction. ${name(a.bidderId)} to bid.`,`${lot.name} açık artırmada. Teklif sırası: ${name(a.bidderId)}.`);
      info=`<div class="bid-state"><small>${reserve?t('Opens at','Açılış'):t('Highest','En yüksek')}</small><strong>${cash(reserve?a.reserve:a.highestBid)}</strong><span>${a.highestBidder?esc(name(a.highestBidder)):t('no bids yet','teklif yok')}</span></div>`;
      const quick=reserve?[0,10,50,100].map(n=>[a.reserve+n,cash(a.reserve+n)]):[1,10,50,100].map(n=>[a.highestBid+n,'+'+n]);
      if(myAction)controls=`<form id="bid-form" class="bid-form">${!canBid?'':quick.map(([amount,label])=>button(label,'bid-quick','chip',busy||animationBusy||amount>max,`data-amount="${amount}"`)).join('')}${canBid?`<input id="bid-amount" type="number" inputmode="numeric" min="${min}" max="${max}" value="${Math.max(min,Math.min(a.highestBid+10,max))}" aria-label="${t('Your bid','Teklifin')}" required><button class="button primary" data-primary ${busy||animationBusy?'disabled':''}>${t('Bid','Teklif ver')}</button>`:`<span class="small-muted">${t(`You have ${cash(max)}: not enough to bid.`,`${cash(max)} paran var: teklif için yetmiyor.`)}</span>`}${button(t('Pass','Pas'),'PASS',canBid?'':'primary',false,canBid?'':'data-primary')}</form>`;
    }
  } else if(state.phase==='tax'){
    const tax=state.pending;phase=BOARD[tax.tax].name;
    detail=t(`Pay a flat ${cash(tax.flat)}, or 10% of your net worth (${cash(tax.percent)}).`,`Sabit ${cash(tax.flat)} ya da net değerinin %10’unu (${cash(tax.percent)}) öde.`);
    controls=button(t(`Pay ${cash(tax.flat)} flat`,`Sabit ${cash(tax.flat)} öde`),'PAY_TAX',tax.flat<=tax.percent?'primary big':'',!mine,`data-choice="flat" ${tax.flat<=tax.percent?'data-primary':''}`)+button(t(`Pay 10% · ${cash(tax.percent)}`,`%10 öde · ${cash(tax.percent)}`),'PAY_TAX',tax.percent<tax.flat?'primary big':'',!mine,`data-choice="percent" ${tax.percent<tax.flat?'data-primary':''}`);
  } else if(state.phase==='debt'){
    const debtor=player(state.debt.playerId),short=Math.max(0,state.debt.amount-(debtor?.cash||0));phase=t('In debt','Borçlu');
    title=t(`${name(state.debt.playerId)} owes ${cash(state.debt.amount)}`,`${name(state.debt.playerId)}: ${cash(state.debt.amount)} borç`);
    detail=t(`${debtor?.name} has ${cash(debtor?.cash)} and must raise ${cash(short)} more by mortgaging, selling or trading. It clears the moment there is enough.`,`${debtor?.name} elinde ${cash(debtor?.cash)} var; ipotek, satış ya da takasla ${cash(short)} daha bulmalı. Yeterli para olunca borç hemen kapanır.`);
    controls=button(`${t('Raise','Bul')} ${cash(short)}`,'drawer','primary big',!myAction,'data-drawer="deeds" data-open data-primary')+button(t('Trade for cash','Para için takas'),'trade','',!myAction||!!state.trade)+button(t('Bankrupt','İflas et'),'bankrupt-confirm','danger',!myAction);
  } else if(state.phase==='finished'){
    phase=t('Game over','Oyun bitti');title=t(`${name(state.winner)} wins`,`${name(state.winner)} kazandı`);
    detail=state.standings?t(`The ${state.settings.roundLimit}-round limit is reached. The highest net worth wins.`,`${state.settings.roundLimit} tur sınırına ulaşıldı. Net değeri en yüksek oyuncu kazanır.`):t('Istanbul has a new landlord. Well played.','İstanbul’un yeni bir sahibi var. İyi oyundu.');
  } else {
    phase=t('Finishing up','Tur sonu');
    detail=t('Build, mortgage or trade, then end your turn','İnşa et, ipotek et ya da takas yap, sonra sırayı devret');
    controls=button(`${t('End turn','Sırayı devret')}<kbd>Space</kbd>`,'END_TURN','primary big',!mine,'data-primary');
  }
  // Someone else's move (a computer's, or a friend's online): the note says what they are doing, not what to press.
  if(!mine&&!state.trade){
    const n=who.name;
    if(state.phase==='roll')detail=p.inJail?t(`${n} is on a detour.`,`${n} Sapak’ta.`):state.extraRoll?t(`${n} rolled doubles and rolls again.`,`${n} çift attı, bir daha atıyor.`):t(`${n} is about to roll.`,`${n} zar atmak üzere.`);
    else if(state.phase==='purchase')detail=t(`${n} is deciding whether to buy ${BOARD[state.pending.property].name}.`,`${n}, ${BOARD[state.pending.property].name} tapusunu alıp almayacağına karar veriyor.`);
    else if(state.phase==='tax')detail=t(`${n} is choosing how to pay the tax.`,`${n} vergiyi nasıl ödeyeceğini seçiyor.`);
    else if(state.phase==='end')detail=t(`${n} is finishing the turn.`,`${n} sırasını bitiriyor.`);
  }
  if(state.trade){phase=t('Trade','Takas');detail=t(`${name(state.trade.fromId)} has made an offer to ${name(state.trade.toId)}. Resolve it before continuing.`,`${name(state.trade.fromId)}, ${name(state.trade.toId)} için teklif verdi. Devam etmek için sonuçlandırın.`);info='';controls=button(t('Review trade','Takası incele'),'review-trade','primary big',false,'data-primary');}
  // Someone else's move: the dock waits with them instead of showing buttons you cannot press.
  if(!keep&&!(['auction','debt'].includes(state.phase)?myAction:mine)&&!state.trade)controls='';
  if(local&&!state.players.some(x=>x.bot)&&state.phase==='roll'&&!state.extraRoll)detail+=' '+t('Pass the device to them.','Cihazı ona ver.');
  // Every part of the turn card keeps its place whatever the phase (the dice wait blank before a roll, the space is
  // always shown, the latest event keeps one slot), so the dock does not jump in size as the turn goes on.
  const rolled=state.dice?.every(n=>n>0),subject=state.phase==='auction'?state.auction.property:state.phase==='purchase'?state.pending.property:who.position;
  $('hud-turn').className=rollPending?'rolling':'';
  $('hud-dock').classList.toggle('min',dockMin);
  const fold=dockMin?t('Show the turn card (H)','Tur kartını aç (H)'):t('Minimize the turn card (H)','Tur kartını küçült (H)');
  $('hud-turn').innerHTML=`<div class="turn-head" style="--c:${esc(who.color)}"><i></i><strong>${esc(title)}</strong>${state.phase!=='finished'?`<span class="turn-phase">${esc(phase)}</span>`:''}<button type="button" class="dock-min" data-action="dock-min" title="${fold}" aria-label="${fold}" aria-expanded="${!dockMin}">${icon(dockMin?'chevron':'minus')}</button></div>${state.phase!=='finished'?`<div class="turn-dice">${diceHtml()}<span class="total">${rolled?`<small>${t('Total','Toplam')}</small> ${state.dice[0]+state.dice[1]}`:''}</span>${rolled&&state.dice[0]===state.dice[1]?`<span class="doubles">${t('Doubles','Çift')}</span>`:''}${squareChip(subject)}</div>`:''}<p class="turn-detail">${esc(detail)}</p>`;
  const list=$('narration');
  if(list&&!list.children.length){const last=state.log?.at(-1)?.text;list.innerHTML=`<li class="idle"><span class="cap"><span class="tag">${t('Table','Masa')}</span> <span class="cap-text">${esc(last||t('The game is under way.','Oyun başladı.'))}</span></span></li>`;}
  if(list)list.hidden=false;
  if(state.phase==='finished'){
    const ranks=state.standings||state.players.map(x=>({id:x.id,worth:x.bankrupt?0:netWorth(state,x.id)})).sort((a,b)=>b.worth-a.worth),top=Math.max(1,...ranks.map(x=>x.worth));
    $('dock').innerHTML=`<div class="dock-card result"><p class="kicker">${t('Game over','Oyun bitti')}</p><h2>${esc(title)}</h2><p class="small-muted">${esc(detail)}</p><ol class="standings">${ranks.map((x,i)=>{const q=player(x.id);return `<li style="--c:${esc(q?.color||'#888')};--w:${q?.bankrupt?0:Math.round(x.worth/top*100)}%"><span>${i+1}.</span><span>${esc(name(x.id))}</span><strong>${q?.bankrupt?t('bankrupt','iflas'):cash(x.worth)}</strong></li>`;}).join('')}</ol><div class="row">${local?button(t('Play again','Tekrar oyna'),'rematch','primary'):''}${button(t('Back to the menu','Menüye dön'),'leave',local?'':'primary')}</div></div>`;
    return;
  }
  const viewer=me(),count=viewer?BOARD.filter(s=>propertyState(s.index).owner===viewer.id).length:0,wait=viewer&&!viewer.bankrupt?tradeWait(state,viewer.id):0;
  if(!controls)controls=`<div class="dock-wait"><span class="spinner"></span>${esc(isBot(activeId())?t(`${who.name} is thinking…`,`${who.name} düşünüyor…`):t(`Waiting for ${who.name}…`,`${who.name} bekleniyor…`))}</div>`;
  $('dock').innerHTML=`<div class="dock-card ${(mine||myAction)&&!animationBusy?'mine':''} ${wide?'stack':''}">${info?`<div class="dock-info">${info}</div>`:''}<div class="dock-actions">${controls}</div></div><div class="dock-foot"><span class="dock-meta">${t('Round','Tur')} <b>${state.round}${state.settings.roundLimit?'/'+state.settings.roundLimit:''}</b>${state.settings.freeParkingPot?` · ${t('Pot','Kasa')} <b>${cash(state.freeParkingPot||0)}</b>`:''}${wait?` · <span title="${t(`You traded recently: you can trade again in ${turns(wait)}.`,`Yakın zamanda takas yaptın: ${turns(wait)} sonra yeniden takas yapabilirsin.`)}">${t(`Trade in <b>${turns(wait)}</b>`,`Takas <b>${turns(wait)}</b> sonra`)}</span>`:''}</span><div class="dock-tools">${button(`${icon('deeds')}${count?`<b>${count}</b>`:''}`,'drawer','tool',false,`data-drawer="deeds" title="${t('Your deeds (D)','Tapuların (D)')}" aria-label="${t('Your deeds','Tapuların')}"`)}${(()=>{const coffee=myDrink()==='coffee';return button(icon(coffee?'coffee':'tea'),'sip','tool',false,`title="${coffee?t('Sip your coffee (S)','Kahvenden bir yudum al (S)'):t('Sip your tea (S)','Çayından bir yudum al (S)')}" aria-label="${coffee?t('Sip your coffee','Kahvenden bir yudum al'):t('Sip your tea','Çayından bir yudum al')}"`)+button(icon(coffee?'tea':'coffee'),'drink','tool',false,`title="${coffee?t('Switch to tea (K)','Çaya geç (K)'):t('Switch to Turkish coffee (K)','Türk kahvesine geç (K)')}" aria-label="${coffee?t('Switch to tea','Çaya geç'):t('Switch to Turkish coffee','Türk kahvesine geç')}"`);})()}${button(icon('trade'),'trade','tool',!canTrade(),`title="${wait?t(`You can trade again in ${turns(wait)}`,`${turns(wait)} sonra yeniden takas yapabilirsin`):t('Propose a trade (T)','Takas öner (T)')}" aria-label="${t('Propose a trade','Takas öner')}"`)}</div></div>`;
}
function toggleDock(){dockMin=!dockMin;save('omt-dock-min',dockMin?'on':'off');renderPlay();$('hud-turn').querySelector('.dock-min')?.focus({preventScroll:true});}
// What the player at this device may do with one of their deeds right now.
function deedActions(i){
  const square=BOARD[i],prop=propertyState(i),r=activeRules();
  if(!game()||prop.owner!==actor()||state.phase==='finished')return null;
  const can=!state.trade&&!isBot(actor())&&((canTurn()&&['roll','end'].includes(state.phase))||(state.phase==='debt'&&state.debt.playerId===actor()));
  const group=GROUPS[square.group]?.spaces||[i],complete=group.every(x=>propertyState(x).owner===actor()),groupBuilt=group.some(x=>propertyState(x).houses>0);
  const buildable=Boolean(square.buildCost)&&complete&&state.phase!=='debt'&&prop.houses<5&&group.every(x=>!propertyState(x).mortgaged)&&(!r.evenBuilding||prop.houses===Math.min(...group.map(x=>propertyState(x).houses)))&&me()?.cash>=square.buildCost&&(prop.houses<4?state.bank.houses>0:state.bank.hotels>0);
  const sellable=prop.houses>0&&(!r.evenBuilding||prop.houses===Math.max(...group.map(x=>propertyState(x).houses)))&&(prop.houses!==5||state.bank.houses>=4);
  const value=Math.floor(square.price/2),lift=Math.ceil(value*11/10),mortgageable=!groupBuilt&&(!prop.mortgaged||(state.phase!=='debt'&&me()?.cash>=lift));
  return {can,complete,groupBuilt,buildable,sellable,value,lift,mortgageable};
}
// Why one of your deed's money moves cannot be made right now, in a few words ('' when it can).
function deedWhy(i,a){
  const square=BOARD[i],prop=propertyState(i),r=activeRules(),group=GROUPS[square.group]?.spaces||[i],cashNow=me()?.cash||0;
  const wait=a.can?'':state.trade?t('Settle the open trade first.','Önce açık takası sonuçlandır.'):!canTurn()&&!(state.phase==='debt'&&state.debt?.playerId===actor())?t('You can do this on your turn.','Bunu kendi sıranda yapabilirsin.'):t('Finish the move in the dock first.','Önce alttaki hamleyi bitir.');
  const build=wait||(!square.buildCost?'':!a.complete?t('Own the whole set to build.','İnşa etmek için tüm grubu topla.'):state.phase==='debt'?t('Clear your debt first.','Önce borcunu kapat.'):prop.houses>=5?t('A hotel is as high as it goes.','Otel en üst seviye.'):group.some(x=>propertyState(x).mortgaged)?t('Lift the mortgages in this set first.','Önce bu gruptaki ipotekleri kaldır.'):r.evenBuilding&&prop.houses!==Math.min(...group.map(x=>propertyState(x).houses))?t('Build evenly: the others in the set first.','Eşit inşa et: önce gruptaki diğerleri.'):cashNow<square.buildCost?t('Not enough cash.','Yeterli para yok.'):prop.houses<4&&state.bank.houses<1?t('The bank has no houses left.','Bankada ev kalmadı.'):prop.houses===4&&state.bank.hotels<1?t('The bank has no hotels left.','Bankada otel kalmadı.'):'');
  const sell=wait||(!prop.houses?t('Nothing built here.','Burada bina yok.'):r.evenBuilding&&prop.houses!==Math.max(...group.map(x=>propertyState(x).houses))?t('Sell evenly: the others in the set first.','Eşit sat: önce gruptaki diğerleri.'):prop.houses===5&&state.bank.houses<4?t('Breaking a hotel needs 4 houses from the bank.','Oteli bozmak için bankada 4 ev gerekir.'):'');
  const mortgage=wait||(prop.mortgaged?(state.phase==='debt'?t('Clear your debt first.','Önce borcunu kapat.'):cashNow<a.lift?t('Not enough cash.','Yeterli para yok.'):''):a.groupBuilt?t('Sell the buildings in this set first.','Önce bu gruptaki binaları sat.'):'');
  return {build,sell,mortgage};
}
// The colour sets, then the stations and the utilities, in board order.
const ledgerSets=()=>[...Object.values(GROUPS).map(g=>({...g,colour:true})),{name:t('Stations','İstasyonlar'),color:'#71808f',spaces:BOARD.filter(s=>s.type==='railroad').map(s=>s.index)},{name:t('Utilities','Hizmetler'),color:'#a5adb5',spaces:BOARD.filter(s=>s.type==='utility').map(s=>s.index)}];
// What a deed earns as things stand, and the words under the amount.
function deedRent(i){
  const square=BOARD[i],prop=propertyState(i),owner=prop.owner;
  if(prop.mortgaged)return ['—',t('mortgaged: no rent','ipotekli: kira yok')];
  if(square.type==='utility'){const both=BOARD.filter(s=>s.type==='utility'&&propertyState(s.index).owner===owner).length===2,k=(both?10:4)*activeRules().rentMultiplier;return [`${k}×`,t('the dice total','zar toplamı')];}
  const amount=cash(calculateRent(state,i));
  if(square.type==='railroad'){const n=BOARD.filter(s=>s.type==='railroad'&&propertyState(s.index).owner===owner).length;return [amount,t(`rent · ${n} of 4 stations`,`kira · 4 istasyondan ${n}`)];}
  const full=(GROUPS[square.group]?.spaces||[]).every(x=>propertyState(x).owner===owner);
  return [amount,prop.houses===5?t('rent · hotel','kira · otel'):prop.houses?t(`rent · ${prop.houses} house${prop.houses>1?'s':''}`,`kira · ${prop.houses} ev`):full?t('rent · full set, doubled','kira · tam grup, iki kat'):t('rent','kira')];
}
// One deed in the ledger. A deed of the player shown carries its rent; yours also carries a building stepper (sell on
// the left, build on the right, between them the four houses and the hotel) and the mortgage. A deed of the same set
// held by someone else, or still with the bank, is a short faded line.
function ledgerDeed(i,p,own,debt){
  const square=BOARD[i],prop=propertyState(i),owner=player(prop.owner);
  const name=`<button type="button" class="ldeed-name" data-inspect="${i}" title="${t('Open the deed','Tapuyu aç')}"><strong>${esc(square.name)}</strong><small>${cash(square.price)}${square.buildCost?` · ${t('building','bina')} ${cash(square.buildCost)}`:''}</small></button>`;
  if(prop.owner!==p.id)return `<li class="ldeed away">${name}<span class="ldeed-owner">${owner?`<b style="--c:${esc(owner.color)}"></b>${esc(isYou(owner)?t('You','Sen'):owner.name)}${prop.mortgaged?` · ${t('mortgaged','ipotekli')}`:''}`:`${t('Bank','Banka')}`}</span></li>`;
  const [rent,label]=deedRent(i),a=own?deedActions(i):null,why=a?deedWhy(i,a):null;
  const meter=square.buildCost?`<span class="hmeter" role="img" aria-label="${prop.houses===5?t('A hotel','Bir otel'):t(`${prop.houses} of 4 houses`,`4 evden ${prop.houses}`)}">${[1,2,3,4].map(n=>`<i class="${prop.houses>=n&&prop.houses<5?'on':''}"></i>`).join('')}<b class="${prop.houses===5?'on':''}"></b></span>`:'';
  let tools='';
  if(a){
    const sellLabel=prop.houses===5?t(`Sell the hotel: +${cash(square.buildCost/2)}`,`Oteli sat: +${cash(square.buildCost/2)}`):t(`Sell a house: +${cash(square.buildCost/2)}`,`Bir ev sat: +${cash(square.buildCost/2)}`),buildLabel=prop.houses===4?t(`Build a hotel: ${cash(square.buildCost)}`,`Otel yap: ${cash(square.buildCost)}`):t(`Build a house: ${cash(square.buildCost)}`,`Ev yap: ${cash(square.buildCost)}`);
    const step=square.buildCost?`<span class="hstep">${button(icon('minus'),'SELL_BUILDING','step',!a.can||!a.sellable,`data-property="${i}" title="${esc(why.sell||sellLabel)}" aria-label="${esc(sellLabel)}"`)}${meter}${button(icon('plus'),'BUILD','step',!a.can||!a.buildable||prop.houses>=5,`data-property="${i}" title="${esc(why.build||buildLabel)}" aria-label="${esc(buildLabel)}"`)}</span>`:'';
    const mortgageLabel=prop.mortgaged?t(`Lift −${cash(a.lift)}`,`Kaldır −${cash(a.lift)}`):t(`Mortgage +${cash(a.value)}`,`İpotek +${cash(a.value)}`);
    tools=`<div class="ldeed-tools">${step}${button(mortgageLabel,prop.mortgaged?'UNMORTGAGE':'MORTGAGE','tiny'+(debt&&!prop.mortgaged&&a.mortgageable&&a.can?' primary':''),!a.can||!a.mortgageable,`data-property="${i}" title="${esc(why.mortgage||(prop.mortgaged?t(`Pay the bank ${cash(a.lift)} to lift the mortgage`,`İpoteği kaldırmak için bankaya ${cash(a.lift)} öde`):t(`The bank lends you ${cash(a.value)}; no rent until you lift it`,`Banka sana ${cash(a.value)} verir; kaldırana kadar kira yok`)))}"`)}</div>`;
  } else if(meter)tools=`<div class="ldeed-tools">${meter}</div>`;
  return `<li class="ldeed mine${prop.mortgaged?' mortgaged':''}">${name}<span class="ldeed-rent"><strong>${rent}</strong><small>${label}</small></span>${tools}</li>`;
}
// The deeds: one player's holdings as a ledger in the middle of the screen. Along the top, everyone at the table; then
// the chosen player's figures; then every set they hold a deed in, each shown whole, so you can see what is missing and
// who holds it. A complete colour set of yours can take a house in one click on the least built deed.
function ledgerHtml(){
  const p=player(drawerPlayer)||me()||current(),own=p.id===actor()&&!isBot(p.id)&&!p.bankrupt;
  const debt=own&&state.phase==='debt'&&state.debt?.playerId===p.id,held=BOARD.filter(s=>propertyState(s.index).owner===p.id);
  const sets=ledgerSets().map(g=>({...g,held:g.spaces.filter(i=>propertyState(i).owner===p.id)})).filter(g=>g.held.length);
  const full=sets.filter(g=>g.colour&&g.held.length===g.spaces.length).length,mortgaged=held.filter(s=>propertyState(s.index).mortgaged).length;
  const houses=held.reduce((n,s)=>n+(propertyState(s.index).houses%5),0),hotels=held.filter(s=>propertyState(s.index).houses===5).length;
  const wait=!p.bankrupt?tradeWait(state,p.id):0,passes=p.jailCards?.length||0;
  const tabs=state.players.map(x=>`<button type="button" class="ltab ${x.id===p.id?'on':''} ${x.bankrupt?'out':''}" data-action="ledger-player" data-player="${esc(x.id)}" style="--c:${esc(x.color)}" aria-pressed="${x.id===p.id}">${avatar(x,'small')}<span><strong title="${esc(x.name)}">${esc(isYou(x)?t('You','Sen'):x.name)}</strong><small>${x.bankrupt?t('bankrupt','iflas'):cash(x.cash)}</small></span></button>`).join('');
  const stat=(label,value,extra='')=>`<div class="lstat"><small>${label}</small><strong>${value}${extra?`<span>${extra}</span>`:''}</strong></div>`;
  const stats=stat(t('Cash','Nakit'),cash(p.cash))+stat(t('Net worth','Net değer'),cash(p.bankrupt?0:netWorth(state,p.id)))+stat(t('Deeds','Tapular'),held.length,t('of 28','/ 28'))+stat(t('Full sets','Tam grup'),full)+stat(t('Houses','Evler'),houses)+(hotels?stat(t('Hotels','Oteller'),hotels):'')+stat(t('Mortgaged','İpotekli'),mortgaged);
  const notes=[passes?t(`${passes} Detour pass${passes>1?'es':''}`,`${passes} Sapak kartı`):'',wait?t(`trades again in ${turns(wait)}`,`${turns(wait)} sonra takas`):''].filter(Boolean).map(x=>`<span class="lnote">${x}</span>`).join('');
  const side=own?`<span class="lbank" title="${t('What the bank still has to sell','Bankanın satabileceği')}">${t('Bank','Banka')} <b>${state.bank.houses}</b> ${t('houses','ev')} · <b>${state.bank.hotels}</b> ${t('hotels','otel')}</span>`:!p.bankrupt&&p.id!==actor()?button(`${icon('trade')} ${t(`Trade with ${p.name}`,`${p.name} ile takas`)}`,'trade','small',!canTrade()||wait>0,`data-target="${esc(p.id)}" title="${esc(wait?t(`${p.name} can trade again in ${turns(wait)}`,`${p.name} ${turns(wait)} sonra takas yapabilir`):!canTrade()?t('You can propose a trade on your turn','Takası kendi sıranda önerebilirsin'):t('Propose a trade','Takas öner'))}"`):'';
  let banner='';
  if(debt){const short=Math.max(0,state.debt.amount-p.cash),share=Math.min(100,Math.round(p.cash/state.debt.amount*100));banner=`<div class="ldebt"><div><strong>${t(`You owe ${cash(state.debt.amount)}`,`${cash(state.debt.amount)} borcun var`)}</strong><span>${t(`You hold ${cash(p.cash)}: raise ${cash(short)} more by mortgaging deeds or selling buildings. The debt clears the moment you have enough.`,`Elinde ${cash(p.cash)} var: tapu ipotek ederek ya da bina satarak ${cash(short)} daha bul. Yeterli para olduğu anda borç kapanır.`)}</span></div><span class="ldebt-meter" role="img" aria-label="${share}%"><i style="width:${share}%"></i></span></div>`;}
  const cards=sets.map(g=>{
    const complete=g.held.length===g.spaces.length;let foot='';
    if(own&&g.colour&&complete){
      // One click for the next house of the set: it goes on the least built deed that can take one.
      const ready=g.spaces.filter(i=>deedActions(i)?.buildable&&propertyState(i).houses<5).sort((x,y)=>propertyState(x).houses-propertyState(y).houses||x-y),pick=ready[0],low=[...g.spaces].sort((x,y)=>propertyState(x).houses-propertyState(y).houses||x-y)[0],a=deedActions(low);
      const all=g.spaces.every(i=>propertyState(i).houses===5);
      if(!all){const target=pick??low,hotel=propertyState(target).houses===4;foot=`<footer>${button(`${icon('house')} ${hotel?t('Add a hotel','Otel ekle'):t('Add a house','Ev ekle')} · ${cash(BOARD[target].buildCost)}`,'BUILD','small',pick===undefined,`data-property="${target}" title="${esc(pick===undefined?(a?deedWhy(low,a).build:''):t(`Goes on ${BOARD[target].name}, the least built`,`En az yapılı ${BOARD[target].name} üzerine`))}"`)}<small>${pick===undefined?esc(a?deedWhy(low,a).build:''):t(`on ${esc(BOARD[target].name)}`,`${esc(BOARD[target].name)} üzerine`)}</small></footer>`;}
    }
    return `<section class="lset ${complete?'full':''}" style="--g:${esc(g.color)};--on:${inkOn(g.color)}"><header><strong>${esc(g.name)}</strong><span>${complete&&g.colour?`<em>${t('Full set','Tam grup')}</em>`:''}${g.held.length}/${g.spaces.length}</span></header><ul>${g.spaces.map(i=>ledgerDeed(i,p,own,debt)).join('')}</ul>${foot}</section>`;
  }).join('');
  const empty=`<div class="ledger-empty">${icon('deeds')}<p>${own?t('No deeds yet. Land on an unowned space to buy it, or win it at auction.','Henüz tapu yok. Sahipsiz bir kareye gelince satın al ya da artırmada kazan.'):t(`${esc(p.name)} holds no deeds yet.`,`${esc(p.name)} henüz tapu sahibi değil.`)}</p></div>`;
  return `<header class="ledger-head"><h2>${t('Deeds','Tapular')}</h2><nav class="ltabs" aria-label="${t('Players','Oyuncular')}">${tabs}</nav><button type="button" class="icon-btn" data-action="close-drawer" aria-label="${t('Close','Kapat')}" title="${t('Close (D or Esc)','Kapat (D veya Esc)')}">${icon('close')}</button></header><div class="ledger-sum">${stats}<div class="lside">${notes}${side}</div></div>${banner}<div class="ledger-body">${cards?`<div class="lsets">${cards}</div>`:empty}</div>`;
}
// Draw the ledger, keeping where it was scrolled to and which control had the keyboard, and leaving it alone when
// nothing in it has changed.
let ledgerShown='';
function renderLedger(){
  const el=$('ledger'),scrim=$('ledger-scrim'),open=drawer==='deeds'&&game();
  if(scrim)scrim.hidden=!open;
  if(!open){el.hidden=true;el.innerHTML='';ledgerShown='';return;}
  const html=ledgerHtml();el.hidden=false;
  if(html===ledgerShown)return;
  const body=el.querySelector('.ledger-body'),scroll=body?.scrollTop||0,kept=el.dataset.player===String(drawerPlayer||''),focus=document.activeElement?.closest?.('#ledger [data-action],#ledger [data-inspect]');
  const key=focus?[focus.dataset.action,focus.dataset.property,focus.dataset.player,focus.dataset.inspect]:null;
  el.innerHTML=html;ledgerShown=html;el.dataset.player=String(drawerPlayer||'');
  if(kept)el.querySelector('.ledger-body').scrollTop=scroll;
  if(key)[...el.querySelectorAll('[data-action],[data-inspect]')].find(x=>x.dataset.action===key[0]&&x.dataset.property===key[1]&&x.dataset.player===key[2]&&x.dataset.inspect===key[3])?.focus({preventScroll:true});
}
// Player cards: cash that rolls up and down, a mark for every deed, and who is to move.
// A balance that changes rolls like the wheels of a counter. Each digit is a wheel that turns from the old digit to the
// new one, as many places as that column really moves (from 1,398 to 1,402 the ones wheel turns four places, the tens
// and hundreds one each, the thousands not at all), all starting and stopping together. A wheel spinning fast is blurred
// along its travel. The bar is drawn again often, so a roll lives here and is put back on the new element each time;
// a new amount arriving mid-roll carries on from wherever the wheels have got to.
const shownCash={},cashRolls={},odoParts=new WeakMap();let cashFrame=0;
const ODO_BLUR=[.7,1.4,2.3,3.4];
const odoEase=k=>1-(1-k)**3,odoSpeed=k=>3*(1-k)**2;
const wheelsOf=value=>String(Math.max(0,Math.floor(value))).length;
function odoFilters(){
  if($('odo-blur'))return;
  const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');svg.id='odo-blur';svg.setAttribute('aria-hidden','true');
  svg.style.cssText='position:absolute;width:0;height:0;overflow:hidden;pointer-events:none';
  svg.innerHTML=ODO_BLUR.map((b,i)=>`<filter id="odo-b${i+1}" x="-10%" y="-60%" width="120%" height="220%" color-interpolation-filters="sRGB"><feGaussianBlur stdDeviation="0 ${b}"/></filter>`).join('');
  document.body.append(svg);
}
// Where each wheel stands (counted in places turned, not wrapped to 0–9) part way through a roll.
function odoAt(roll,now){
  const k=Math.min(1,Math.max(0,(now-roll.start)/roll.ms)),e=odoEase(k);
  return {k,offsets:roll.to.map((to,i)=>roll.from[i]+(to-roll.from[i])*e),speed:roll.to.map((to,i)=>Math.abs(to-roll.from[i])*odoSpeed(k)/roll.ms*1000)};
}
function startRoll(id,target,now){
  const old=cashRolls[id],n=Math.max(wheelsOf(target),wheelsOf(old?old.value:shownCash[id]??target),old?old.to.length:0);
  const at=old?odoAt(old,now).offsets:null,base=shownCash[id]??target;
  const from=[...Array(n)].map((_,i)=>at?.[i]??Math.floor(base/10**i)),to=[...Array(n)].map((_,i)=>Math.floor(target/10**i));
  const gap=Math.abs(target-base);
  cashRolls[id]={from,to,value:target,start:now,ms:Math.min(1400,Math.max(650,520+260*Math.log10(gap+1)))};
}
// The wheels inside one balance: the lira sign, then a wheel per digit with a comma before every third.
function odoBuild(el,roll){
  const n=roll.to.length,wheels=[],seps=[];
  let html='<span class="odo" aria-hidden="true">₺';
  for(let i=n-1;i>=0;i--){
    html+=`<span class="odo-w"><span class="odo-ph">0</span><span class="odo-s">${'0123456789'.split('').map(d=>`<span>${d}</span>`).join('')}<span>0</span></span></span>`;
    if(i%3===0&&i>0)html+='<span class="odo-sep">,</span>';
  }
  el.innerHTML=html+'</span>';
  const ws=[...el.querySelectorAll('.odo-w')],ss=[...el.querySelectorAll('.odo-sep')];
  ws.forEach((w,j)=>wheels.push({i:n-1-j,w,strip:w.lastElementChild,blur:-1,vis:-1}));
  ss.forEach((sep,j)=>seps.push({sep,i:3*(ss.length-j),vis:-1}));
  const parts={roll,wheels,seps};odoParts.set(el,parts);return parts;
}
function odoPaint(el,roll,now){
  let parts=odoParts.get(el);
  if(!parts||parts.roll!==roll||!el.querySelector('.odo'))parts=odoBuild(el,roll);
  const {offsets,speed}=odoAt(roll,now),vis=i=>i===0?1:Math.min(1,Math.max(0,offsets[i]));
  for(const wheel of parts.wheels){
    const o=offsets[wheel.i],place=((o%10)+10)%10,v=vis(wheel.i);
    wheel.strip.style.transform=`translateY(${(-place/11*100).toFixed(3)}%)`;
    const level=speed[wheel.i]<5?0:speed[wheel.i]<12?1:speed[wheel.i]<24?2:speed[wheel.i]<48?3:4;
    if(level!==wheel.blur){wheel.blur=level;wheel.strip.style.filter=level?`url(#odo-b${level})`:'';}
    if(v!==wheel.vis){wheel.vis=v;wheel.w.style.opacity=v<1?v.toFixed(3):'';wheel.w.style.width=v<1?`calc(${v.toFixed(3)} * 1ch)`:'';}
  }
  for(const sep of parts.seps){const v=vis(sep.i);if(v!==sep.vis){sep.vis=v;sep.sep.style.opacity=v<1?v.toFixed(3):'';sep.sep.style.width=v<1?`${(v*.28).toFixed(3)}em`:'';}}
}
function tweenCash(){
  cancelAnimationFrame(cashFrame);
  const now=performance.now(),els=[...document.querySelectorAll('.pcash[data-cash]')];
  for(const el of els){
    const id=el.dataset.cash,target=Number(el.dataset.value),roll=cashRolls[id];
    if(roll?roll.value!==target:shownCash[id]!==undefined&&shownCash[id]!==target){if(motionOff()){delete cashRolls[id];shownCash[id]=target;}else{odoFilters();startRoll(id,target,now);}}
    shownCash[id]??=target;
  }
  const step=()=>{
    const time=performance.now();let moving=false;
    for(const el of els){
      const id=el.dataset.cash,roll=cashRolls[id];if(!roll||!el.isConnected)continue;
      if(time-roll.start>=roll.ms){delete cashRolls[id];shownCash[id]=roll.value;odoParts.delete(el);el.textContent=cash(roll.value);continue;}
      odoPaint(el,roll,time);moving=true;
    }
    if(moving)cashFrame=requestAnimationFrame(step);
  };
  step();
}
function renderPlayers() {
  const el=$('hud-players');
  if(!game()){el.innerHTML='';return;}
  const roster=session?.players||[];
  el.innerHTML=state.players.map(p=>{
    const connected=local||p.bot||roster.find(r=>r.id===p.id)?.connected!==false,flash=cashFlash[p.id]&&Date.now()-cashFlash[p.id].at<1500?cashFlash[p.id]:null;
    const tag=p.bankrupt?t('Bankrupt','İflas'):!connected?t('Offline','Çevrimdışı'):p.inJail?t('Detour','Sapak'):isYou(p)?t('You','Sen'):p.bot&&!/^(Computer|Bilgisayar) \d$/.test(p.name)?t('Computer','Bilgisayar'):'';
    // Every deed a player holds shows as its colour strip, the same strip the printed deed carries.
    const deeds=BOARD.filter(s=>propertyState(s.index).owner===p.id).map(s=>`<i style="--g:${esc(s.color||'var(--muted)')}"${propertyState(s.index).mortgaged?' class="m"':''}></i>`).join('');
    return `<button type="button" class="ptile ${state.phase!=='finished'&&activeId()===p.id?'active':''} ${p.bankrupt?'out':''}" style="--c:${esc(p.color)}" data-action="player" data-player="${esc(p.id)}" aria-label="${esc(p.name)}: ${cash(p.cash)}"><span class="ptoken">${pawnIcon(p.token)}</span>${tag?`<small class="ptag">${tag}</small>`:''}<span class="pname"><i></i><span title="${esc(p.name)}">${esc(p.name)}</span></span><span class="pcash" data-cash="${esc(p.id)}" data-value="${p.cash}">${cash(cashRolls[p.id]?cashRolls[p.id].value:Math.round(shownCash[p.id]??p.cash))}</span><span class="pdeeds">${deeds}</span>${flash?`<span class="pdelta ${flash.kind}" style="animation-delay:-${Date.now()-flash.at}ms">${flash.kind==='gain'?'+':'−'}${cash(flash.amount)}</span>`:''}</button>`;
  }).join('');
  fitNames();
  tweenCash();
}
// When a name no longer fits its tile on one line, every tile gives its name two lines, so the tiles stay level.
function fitNames(){
  const el=$('hud-players');if(!el)return;
  el.classList.remove('wrap');
  el.classList.toggle('wrap',[...el.querySelectorAll('.pname span')].some(s=>s.scrollWidth>s.clientWidth+1));
}
// Black or white, whichever reads on a colour: for the name printed on a deed's colour band.
const inkOn=hex=>{const m=/^#([0-9a-f]{6})$/i.exec(hex||'');if(!m)return '#fff';const n=parseInt(m[1],16);return (.2126*(n>>16)+.7152*(n>>8&255)+.0722*(n&255))/255>.6?'#1f1b16':'#fff';};
// The deed card: opens when a space is picked on the board, in the dock, the deeds ledger or the board guide (whose
// list keeps every space reachable by keyboard).
function renderDeed() {
  const el=$('hud-deed'),square=BOARD[selected];
  $('hud-scrim').hidden=!(game()&&inspecting&&square);
  if(!game()||!inspecting||!square){el.hidden=true;el.innerHTML='';return;}
  const prop=propertyState(selected),r=activeRules(),owner=player(prop.owner);
  const kind=({property:GROUPS[square.group]?.name,railroad:t('Station','İstasyon'),utility:t('City utility','Şehir hizmeti'),chance:t('Card space','Kart karesi'),community:t('Card space','Kart karesi'),tax:t('Tax','Vergi')})[square.type]||t('Corner','Köşe');
  let content=ABOUT[selected]?`<p class="about">${t(...ABOUT[selected])}</p>`:'';
  if(square.price){
    content+=`<div class="data-row"><span>${t('Owner','Sahibi')}</span><strong>${owner?`<i class="dot" style="--c:${esc(owner.color)}"></i>${esc(owner.name)}`:t('Unowned','Sahipsiz')}${prop.mortgaged?' · '+t('mortgaged','ipotekli'):''}</strong></div>`;
    if(square.rents){
      const group=GROUPS[square.group]?.spaces||[],full=owner&&group.length&&group.every(i=>propertyState(i).owner===prop.owner);
      const stations=owner?BOARD.filter(s=>s.type==='railroad'&&propertyState(s.index).owner===prop.owner).length:0;
      // The row of the rent table that applies right now is marked.
      const now=!owner||prop.mortgaged?-1:square.type==='railroad'?stations-1:prop.houses?prop.houses:full?.5:0;
      const row=(label,amount,key)=>`<tr class="${key===now?'now':''}"><td>${label}</td><td>${cash(Math.ceil(amount*r.rentMultiplier))}</td></tr>`;
      content+=`<table class="rent-table" aria-label="${t('Rent schedule with this table’s rules','Bu masanın kurallarına göre kira tablosu')}"><tbody>${square.rents.map((amount,i)=>row(square.type==='railroad'?t(`${i+1} station${i?'s':''}`,`${i+1} istasyon`):i===0?t('Rent','Kira'):i===5?t('Hotel','Otel'):t(`${i} house${i>1?'s':''}`,`${i} ev`),amount,i)+(i===0&&square.type==='property'?row(t('Full color set','Tam renk grubu'),amount*2,.5):'')).join('')}</tbody></table>`;
    } else content+=`<p>${t(`One utility: ${4*r.rentMultiplier}× the dice total. Both utilities: ${10*r.rentMultiplier}× the dice total.`,`Bir hizmet: zar toplamının ${4*r.rentMultiplier} katı. İki hizmet: zar toplamının ${10*r.rentMultiplier} katı.`)}</p>`;
    if(square.buildCost)content+=`<div class="data-row"><span>${t('House or hotel','Ev veya otel')}</span><strong>${cash(square.buildCost)}</strong></div>`;
    content+=`<div class="data-row"><span>${prop.mortgaged?t('Lift mortgage','İpoteği kaldır'):t('Mortgage value','İpotek değeri')}</span><strong>${cash(prop.mortgaged?Math.ceil(square.price*55/100):Math.floor(square.price/2))}</strong></div>`;
    const a=deedActions(selected);
    if(a){
      content+=`<div class="button-row">${square.buildCost?button(t('Build','İnşa et'),'BUILD','small',!a.can||!a.buildable,`data-property="${selected}"`):''}${prop.houses?button(t('Sell building','Bina sat'),'SELL_BUILDING','small',!a.can||!a.sellable,`data-property="${selected}"`):''}${button(prop.mortgaged?t('Lift mortgage','İpoteği kaldır'):t('Mortgage','İpotek et'),prop.mortgaged?'UNMORTGAGE':'MORTGAGE','small',!a.can||!a.mortgageable,`data-property="${selected}"`)}</div>`;
      if(a.complete&&a.groupBuilt)content+=button(t('Sell all group buildings','Gruptaki tüm binaları sat'),'sell-group-confirm','small wide',!a.can,`data-property="${selected}"`);
      if(square.buildCost)content+=`<p class="small-muted">${!a.complete?t('Own the complete color set to build.','İnşa etmek için renk grubunu tamamla.'):r.evenBuilding?t('Build and sell evenly across this color set.','Bu renk grubunda binaları eşit şekilde inşa et ve sat.'):t('You can build and sell in any order across this color set.','Bu renk grubunda istediğin sırayla bina inşa edebilir ve satabilirsin.')} ${t(`Bank: ${state.bank.houses} houses · ${state.bank.hotels} hotels.`,`Banka: ${state.bank.houses} ev · ${state.bank.hotels} otel.`)}</p>`;
    }
  } else {
    const info={
      go:t(`Collect ${cash(r.salary)} when passing START. Landing exactly here pays ${cash(r.salary*(r.doubleSalaryOnGo?2:1))}, including START cards.`,`Başlangıç’tan geçerken ${cash(r.salary)} al. Tam buraya gelince ${cash(r.salary*(r.doubleSalaryOnGo?2:1))} alırsın; Başlangıç’a götüren kartlar da buna dahildir.`),
      jail:t('Just visiting? Nothing to pay.','Ziyaretçiysen ödeme yok.')+' '+(r.bail===0?t('On a detour, you may leave for free before rolling.','Sapak’taysan zar atmadan ücretsiz çıkabilirsin.'):t(`On a detour, roll doubles, use a release card, or pay ${cash(r.bail)} before rolling.`,`Sapak’taysan çift zar at, çıkış kartı kullan veya zar atmadan ${cash(r.bail)} öde.`)),
      parking:r.freeParkingPot?t(`Collect the Tea Break pot: ${cash(state?.freeParkingPot||0)}. Paid board taxes fill the pot; it resets after collection.`,`Çay Molası kasasını al: ${cash(state?.freeParkingPot||0)}. Ödenen tahta vergileri kasayı doldurur; alındığında kasa sıfırlanır.`):t('Take a breather. No fees, no jackpot.','Bir nefes al. Ücret veya ödül yok.'),
      goToJail:t('Go directly to Detour. This move pays no START salary.','Doğrudan Sapak’a git. Bu hamlede Başlangıç geliri alınmaz.'),
      chance:t('Draw a city event. Your fortune may turn.','Bir şehir olayı çek. Talihin değişebilir.'),
      community:t('A little news from the neighborhood.','Mahalleden küçük bir haber.'),
      tax:r.freeParkingPot?t(`Pay ${cash(square.amount)} into the Tea Break pot. If you owe a debt, the tax enters the pot only when paid.`,`Çay Molası kasasına ${cash(square.amount)} öde. Borç oluşursa vergi yalnızca ödendiğinde kasaya eklenir.`):t(`Pay ${cash(square.amount)} to the bank.`,`Bankaya ${cash(square.amount)} öde.`),
    };
    content+=`<p>${info[square.type]||''}</p>`;
  }
  el.hidden=false;
  const band=square.type==='property'&&square.color;
  el.innerHTML=`<div class="deed-art">${artFigure(spaceArt(square),{tint:band||DECK_TINT[square.type]||'#8a8f98',seed:selected+1})}<button type="button" class="icon-btn deed-close" data-action="close-deed" aria-label="${t('Close','Kapat')}">${icon('close')}</button></div><header class="deed-head ${band?'':'plain'}" ${band?`style="--group:${esc(band)};--on:${inkOn(band)}"`:''}><span><small>${esc(kind)}</small><h3>${esc(square.name)}</h3></span>${square.price?`<b>${cash(square.price)}</b>`:''}</header><div class="deed-body">${content}</div>`;
}
// The card pop-up: the card a player has just drawn, with its picture, in the middle of the screen.
let cardTimer=null;
// draw is the whole card event in ms: the first 30% of it is the draw (rising face down, turning over at the
// table's snap sound). Without it the card simply appears.
function showCard(e,ms=0,draw=0){
  const el=$('hud-card'),who=player(e.playerId);
  el.style.setProperty('--draw',`${Math.round(draw*.3)}ms`);el.style.animation='none';void el.offsetWidth;el.style.animation='';
  el.innerHTML=`<div class="card-back" aria-hidden="true"><span>${esc(deckName(e.deck))}</span></div><div class="card-art">${artFigure(cardArt(e.card),{tint:DECK_TINT[e.deck],seed:e.card.length*7+e.card.charCodeAt(2)})}</div><div class="card-paper"><h3>${esc(deckName(e.deck))}</h3><span class="card-rule" aria-hidden="true"><i></i></span><p class="card-text">${esc(cardText(e.card,lang,award()))}</p>${who?`<small>${esc(t(`Drawn by ${who.name}`,`Çeken: ${who.name}`))}</small>`:''}</div>`;
  el.style.setProperty('--tint',DECK_TINT[e.deck]);el.hidden=false;clearTimeout(cardTimer);
  if(ms)cardTimer=setTimeout(hideCard,ms);
}
function hideCard(){clearTimeout(cardTimer);const el=$('hud-card');if(el){el.hidden=true;el.innerHTML='';}}
// The side drawer: the play-by-play, a player's deeds, or the whole board as a list.
function renderDrawer(){
  const el=$('drawer');
  renderLedger();
  if(!drawer||drawer==='deeds'||!game()){el.hidden=true;el.innerHTML='';return;}
  const scroll=el.querySelector('.drawer-body')?.scrollTop||0,kept=el.dataset.kind===drawer+(drawerPlayer||'');
  let title,body;
  if(drawer==='log'){title=t('Log','Günlük');body=`<ol class="feed">${feed.length?[...feed].reverse().map(f=>`<li>${f.html}</li>`).join(''):[...state.log||[]].reverse().slice(0,40).map(e=>`<li>${esc(e.text)}</li>`).join('')}</ol>`;}
  else{title=t('Board','Tahta');body=`<ul class="space-list">${BOARD.map(s=>{const o=player(propertyState(s.index).owner);return `<li><button type="button" data-inspect="${s.index}"><i ${s.color?`style="--g:${esc(s.color)}"`:''}></i>${esc(s.name)}<small>${s.price?cash(s.price):''}${o?`<b style="--c:${esc(o.color)}" title="${esc(o.name)}"></b>`:''}</small></button></li>`;}).join('')}</ul>`;}
  el.hidden=false;el.dataset.kind=drawer+(drawerPlayer||'');
  el.innerHTML=`<header><h2>${title}</h2><button type="button" class="icon-btn" data-action="close-drawer" aria-label="${t('Close','Kapat')}">${icon('close')}</button></header><div class="drawer-body">${body}</div>`;
  if(kept)el.querySelector('.drawer-body').scrollTop=scroll;
}
// Table talk: typed lines and emotes. The form is built once so a redraw never eats what you are typing.
function renderChat(){
  const el=$('hud-chat');
  if(!state){el.innerHTML='';el.dataset.key='';return;}
  const key=lang+ttsChat+chatOpen;
  if(el.dataset.key!==key||!$('chat-form')){
    const typed=$('chat-input')?.value||'';
    el.dataset.key=key;
    el.innerHTML=`<div class="chat-box ${chatOpen?'open':''}"><ol class="chat-log" id="chat-log" aria-live="polite"></ol>${chatOpen?`<div class="emotes" aria-label="${t('Expressions','İfadeler')}">${Object.entries(EMOTES).map(([id,[symbol,en,tr]])=>`<button type="button" data-reaction="${id}" aria-label="${t(en,tr)}" title="${t(en,tr)}">${icon(symbol)}</button>`).join('')}</div><div class="chat-tools"><span>${t('Shown over your piece','Taşının üstünde görünür')}</span><button type="button" class="text-button" data-action="toggle-tts" aria-pressed="${ttsChat}">${ttsChat?t('Voice on','Ses açık'):t('Voice off','Ses kapalı')}</button></div>`:''}<form id="chat-form" class="chat-form">${icon('chat')}<input id="chat-input" maxlength="200" autocomplete="off" enterkeyhint="send" placeholder="${t('Message','Mesaj')}" aria-label="${t('Chat message','Sohbet mesajı')}"><button type="button" class="icon-btn" data-action="toggle-chat" aria-expanded="${chatOpen}" aria-label="${t('Chat history and expressions','Sohbet geçmişi ve ifadeler')}">${icon('smile')}</button><button class="icon-btn" type="submit" aria-label="${t('Send','Gönder')}">${icon('send')}</button></form></div>`;
    $('chat-input').value=typed;
  }
  const list=$('chat-log'),line=m=>`<b style="color:${esc(player(m.playerId)?.color||'inherit')}">${esc(name(m.playerId))}</b> ${esc(m.text)}`;
  // Closed, the box shows only the latest lines, which fade; open, it keeps the whole conversation.
  if(chatOpen)list.innerHTML=chatLog.slice(-40).map(m=>`<li${m.emote?' class="emote"':''}>${line(m)}</li>`).join('')||`<li class="hint">${t('Say hello to the table.','Masaya merhaba de.')}</li>`;
  else list.innerHTML=chatLog.slice(-3).filter(m=>Date.now()-m.at<12000).map(m=>`<li${m.emote?' class="emote"':''} style="animation-delay:-${Date.now()-m.at}ms">${line(m)}</li>`).join('');
  list.scrollTop=list.scrollHeight;
}
function tokenLabel(id){const option=TOKEN_OPTIONS.find(x=>x.id===id)||TOKEN_OPTIONS[0];return lang==='tr'?option.labelTr:option.label;}
function ruleName(){const r=activeRules(),key=Object.keys(RULE_PRESETS).find(k=>Object.keys(DEFAULT_RULES).every(x=>r[x]===RULE_PRESETS[k][x]));return({classic:t('Classic','Klasik'),quick:t('Fast fortunes','Hızlı servet'),generous:t('Generous city','Cömert şehir'),short:t('Short game','Kısa oyun')})[key]||t('Custom','Özel');}
const VIEWS={board:['Board','Tahta'],table:['Table','Masa'],seat:['Seat','Koltuk']};
let menuRows='';
// The menu (top left) and the camera buttons.
function renderMenu(){
  const inGame=game(),full=!!document.fullscreenElement;
  // Never rebuild the menu under a volume slider that is being dragged.
  if(document.querySelector('#hud-menu input[type=range]:active'))return;
  const item=(glyph,label,action,extra='',hint='')=>`<li><button type="button" data-action="${action}" ${extra}>${icon(glyph)}<span>${label}</span>${hint?`<small>${hint}</small>`:''}</button></li>`;
  const items=inGame?[
    !local?item('copy',esc(session.roomCode),'copy',`class="code" title="${t('Copy invite link','Davet bağlantısını kopyala')}"`,t('Copy link','Kopyala')):'',
    item('log',t('Table log','Masa günlüğü'),'drawer','data-drawer="log"','L'),
    item('deeds',t('Deeds','Tapular'),'drawer','data-drawer="deeds"','D'),
    item('board',t('Board guide','Tahta rehberi'),'drawer','data-drawer="board"'),
    item('trade',t('Trade','Takas'),'trade',canTrade()?'':'disabled','T'),
    '<li class="sep" role="separator"></li>',
    item('rules',t('How to play','Nasıl oynanır'),'how-to'),
    item('house',t('House rules','Ev kuralları'),'house-rules','',esc(ruleName())),
    SCENERY[scenery].views.length>1?item('view',t('Camera','Kamera'),'cycle-view','',t(...VIEWS[cameraMode])+' · V'):'',
    item('settings',t('Settings','Ayarlar'),'appearance'),
    item('music',t('Music','Müzik'),'music'),
    item('full',full?t('Exit fullscreen','Tam ekrandan çık'):t('Fullscreen','Tam ekran'),'fullscreen'),
    item('leave',local?t('Save and leave','Kaydet ve çık'):t('Leave','Ayrıl'),'leave-confirm'),
  ].join(''):'';
  const level=sound?volume.master:0,open=inGame&&menuOpen;
  // The menu: the name of the game, then everything that is not a move. Its last row is the volume. The menu itself
  // stays in the page and only opens and closes (game.css slides it), so its rows are written again only when they
  // change; a menu rebuilt on every redraw could not move.
  const root=$('hud-menu');let shell=root.querySelector('.menu');
  if(!shell||shell.dataset.game!==String(inGame)){
    root.innerHTML=`<div class="menu" data-game="${inGame}">${inGame?'<button type="button" class="brand" data-action="toggle-menu">':'<div class="brand">'}${pawnIcon('ferry')}<span class="brand-name">Istanbul<br>Exchange</span>${inGame?icon('chevron')+'</button><div class="menu-body"><div class="menu-inner"></div></div>':'</div>'}</div>`;
    shell=root.firstElementChild;menuRows='';
  }
  shell.classList.toggle('open',open);
  if(inGame){
    const brand=shell.querySelector('.brand'),body=shell.querySelector('.menu-body');
    brand.setAttribute('aria-expanded',String(open));brand.setAttribute('aria-label',t('Menu','Menü'));body.inert=!open;
    const rows=`<ul class="menu-list">${items}</ul><div class="menu-sound"><button type="button" class="icon-btn" data-action="toggle-sound" aria-pressed="${sound}" title="${t('Sound (M)','Ses (M)')}" aria-label="${t('Sound','Ses')}">${icon(sound?'sound':'mute')}</button><input type="range" class="range" min="0" max="100" step="5" value="${level}" data-volume="master" aria-label="${t('Master volume','Genel ses düzeyi')}" style="--v:${level}%"><output>${level}</output></div><p class="menu-status" role="status">${statusHtml()}</p>`;
    if(rows!==menuRows){menuRows=rows;body.firstElementChild.innerHTML=rows;}
  }
  const seat=cameraMode==='seat',cam=(action,glyph,label)=>`<button type="button" class="icon-btn" data-camera="${action}" aria-label="${label}" title="${label}">${icon(glyph)}</button>`;
  $('hud-cam').innerHTML=sceneFailed?'':`<div class="cam">${SCENERY[scenery].views.length>1?`<button type="button" class="icon-btn cam-view" data-action="cycle-view" title="${t('Switch the camera (V)','Kamerayı değiştir (V)')}">${icon('view')}<span>${t(...VIEWS[cameraMode])}</span></button>`:''}${seat?`<button type="button" class="icon-btn look-button" data-camera="look" aria-pressed="${lookLocked}">${t('Mouse look','Fare bakışı')}</button>`:''}<i></i>${cam('left','left',t('Turn left','Sola dön'))}${cam('right','right',t('Turn right','Sağa dön'))}${cam('in','plus',t('Zoom in','Yakınlaştır'))}${cam('out','minus',t('Zoom out','Uzaklaştır'))}${cam('reset','target',t('Reset camera','Kamerayı sıfırla'))}</div>`;
  $('stage').classList.toggle('looking',lookLocked);
}
async function ensureScene(){
  if(scene||sceneFailed)return;
  if(!scenePromise)scenePromise=(async()=>{
    try{await document.fonts?.ready;const {BoardScene}=await import('./scene.js?v=20261213-24');scene=new BoardScene($('scene-view'),{onSelect(index){selected=index;inspecting=true;renderDeed();updateScene(false);},onError(){fallbackScene();},onReady(backend){sceneBackend=backend;$('scene-loading').hidden=true;if(backend!=='WebGPU'&&cityDetail==='full'&&!read('omt-city-detail','')){cityDetail='balanced';updateScene(false);}renderMenu();},onLook(locked){lookLocked=locked;renderMenu();},onDice(knocks,delay){sounds.dice(knocks,delay);},onCard(event,duration){cardOpened=event;sounds.play('card',event,speedFactor());showCard(event,Math.round(duration*CARD_SHOWN[1]),duration);}});scene.setMode(cameraMode);updateScene(false);}
    catch(error){console.warn('3D view unavailable',error);fallbackScene();}
  })();
  return scenePromise;
}
function fallbackScene(){
  sceneFailed=true;$('scene-loading').hidden=true;
  $('scene-view').innerHTML=`<p class="scene-unavailable">${t('The 3D table needs WebGPU or WebGL 2, and this browser could not start either. You can keep playing: every roll, card and payment is written out in the captions and the table log.','3D masa WebGPU veya WebGL 2 gerektiriyor ve bu tarayıcı ikisini de başlatamadı. Oynamaya devam edebilirsin: her zar, kart ve ödeme altyazılarda ve oyun günlüğünde yazılı.')}</p>`;
  renderMenu();
}
const localPlayers=()=>Array.from({length:localCount},(_,i)=>({...localProfiles[i],id:`local-${i}`,name:clipName(localNames[i])||(localBots[i]?t(`Computer ${i+1}`,`Bilgisayar ${i+1}`):t(`Player ${i+1}`,`Oyuncu ${i+1}`)),bot:localBots[i]}));
// Before a game the table is laid for whoever is about to play.
const previewState=()=>({kind:'lobby',players:screen==='local'?localPlayers():[{...profile,id:'you',name:clipName(draftName)||t('You','Sen')}]});
const speedFactor=()=>speed==='fast'?.55:1;
// The table is drawn off-centre so the board clears the start card (before a game) and the dock (during one).
const sceneInset=()=>{const wide=innerWidth>900;return game()?{x:0,y:wide?34:90}:{x:wide?Math.min(230,innerWidth*.16):0,y:wide?0:-Math.min(190,innerHeight*.22)};};
function updateScene(animate=true){const shown=latest??previewState(),drinks=drinksOf(shown);noteDrinks(drinks);if(scene)scene.update(shown,{drinks,selected:game()&&inspecting?selected:null,viewer:local?null:session?.playerId,theme:timeOfDay(),palette,scenery,reducedMotion:motionOff(),animate,lang,speed:speedFactor(),lively,attract:!state,inset:sceneInset(),city:cityDetail,relief,view:windowView?'full':'plain'});}
function installState(nextState){
  const previous=latest;
  // A message that leaves the game where it was (a player switching drinks, a seat reconnecting) must not cut short
  // the move being played out: the replay goes on and ends on this state.
  if(animationBusy&&previous&&previous.kind!=='lobby'&&nextState.kind!=='lobby'&&nextState.revision===previous.revision){latest=nextState;renderHud();updateScene(false);return;}
  latest=nextState;state=latest;
  replayTimers.forEach(clearTimeout);replayTimers=[];clearTimeout(motionTimer);animationBusy=false;rollPending=false;hideCard();
  if(local){if(latest.phase==='finished')forget(LOCAL_SAVE);else save(LOCAL_SAVE,JSON.stringify(latest));}
  if($('modal').open&&$('rules-form')&&latest?.kind==='lobby'&&!session?.isHost)showHouseRules();
  // A new game starts with a clean HUD.
  if(latest.kind!=='lobby'&&(!previous||previous.kind==='lobby'||latest.revision<previous.revision)){feed=[];drawer=null;inspecting=false;debtShown=false;for(const id in shownCash)delete shownCash[id];for(const id in cashRolls)delete cashRolls[id];$('narration').innerHTML='';}
  if(previous&&previous.kind!=='lobby'&&latest.kind!=='lobby'&&latest.lastAction&&latest.revision!==previous.revision){
    if(['ROLL','BUY','AUCTION','REFUSE'].includes(latest.lastAction.type))selected=latest.pending?.property??latest.auction?.property??latest.players.find(p=>p.id===latest.lastAction.playerId)?.position??selected;
    // The 3D table and the captions follow one timeline built from the engine's events. Until an event plays,
    // the HUD keeps showing the table as it was, so a card's outcome or a payment is never revealed early.
    const {steps,total}=eventTimeline(latest.events,motionOff(),speedFactor());
    // A host's computer players wait for the move to play out at normal speed, so guests see every step.
    botReadyAt=Date.now()+(!local&&session?.isHost?eventTimeline(latest.events,false,1).total:0);
    const voice=e=>e.type==='turn'?(player(e.playerId)&&isYou(player(e.playerId))?'myturn':''):e.type;
    if(total){
      state=structuredClone(previous);animationBusy=true;rollPending=steps.some(step=>step.event.type==='roll');
      const tableCards=Boolean(scene&&sceneBackend&&!sceneFailed),sameCard=(a,b)=>a===b||JSON.stringify(a)===JSON.stringify(b);
      for(const step of steps){
        if(!(tableCards&&step.event.type==='card'))replayTimers.push(setTimeout(()=>sounds.play(voice(step.event),step.event,speedFactor()),step.at));
        replayTimers.push(setTimeout(()=>{stage(step.event);caption(step.event);renderHud();},step.at+step.duration*(REVEAL[step.event.type]??0)));
        // If the table never opened this card by the end of its step (it was still loading, say), show it here.
        if(step.event.type==='card'&&tableCards)replayTimers.push(setTimeout(()=>{if(!sameCard(cardOpened,step.event))showCard(step.event,2600);},step.at+step.duration));
        else if(step.event.type==='card')replayTimers.push(setTimeout(()=>showCard(step.event,0,step.duration),step.at+step.duration*CARD_SHOWN[0]),setTimeout(hideCard,step.at+step.duration*CARD_SHOWN[1]));
      }
      motionTimer=setTimeout(()=>{state=latest;animationBusy=false;render();scheduleBot();},total+50);
    } else {steps.forEach(step=>{caption(step.event);if(step.event.type==='card')showCard(step.event,4200);});const first=steps.find(step=>voice(step.event));if(first)sounds.play(voice(first.event),first.event,1);}
  }
  render();scheduleBot();
}
// Apply one played event to the copy of the table the panels show.
function stage(e){
  if(state===latest)return;
  const p=id=>state.players.find(x=>x.id===id),prop=i=>state.properties[i];
  switch(e.type){
    case 'roll':state.dice=e.dice;rollPending=false;break;
    case 'pay':
      if(p(e.from)){p(e.from).cash-=e.amount;cashFlash[e.from]={kind:'loss',amount:e.amount,at:Date.now()};}else if(e.from==='pot')state.freeParkingPot-=e.amount;
      if(p(e.to)){p(e.to).cash+=e.amount;cashFlash[e.to]={kind:'gain',amount:e.amount,at:Date.now()};}else if(e.to==='pot')state.freeParkingPot+=e.amount;
      break;
    case 'move':p(e.playerId).position=e.path.at(-1);break;
    case 'jail':Object.assign(p(e.playerId),{inJail:true,position:10});break;
    case 'release':p(e.playerId).inJail=false;break;
    case 'card':state.lastCard={type:e.deck,id:e.card,playerId:e.playerId};break;
    case 'buy':prop(e.property).owner=e.playerId;break;
    case 'build':case 'sell':prop(e.property).houses=e.houses;break;
    case 'mortgage':case 'unmortgage':prop(e.property).mortgaged=e.type==='mortgage';break;
    case 'trade':e.giveProperties.forEach(i=>{prop(i).owner=e.toId;});e.receiveProperties.forEach(i=>{prop(i).owner=e.fromId;});break;
    case 'bankrupt':p(e.playerId).bankrupt=true;break;
    case 'turn':state.turn=Math.max(0,state.players.findIndex(x=>x.id===e.playerId));if(e.round)state.round=e.round;break;
  }
}
function describe(e){
  const n=id=>`<b>${esc(name(id))}</b>`,sp=i=>esc(BOARD[i]?.name||''),side=id=>id==='pot'?t('Tea Break pot','Çay Molası kasası'):id?n(id):t('the bank','banka');
  const r=e.reason||{},why=({rent:t(`rent at ${sp(r.space)}`,`${sp(r.space)} kirası`),tax:sp(r.space),salary:t('START salary','Başlangıç geliri'),card:t('card','kart'),bail:t('Detour fee','Sapak ücreti'),buy:sp(r.space),auction:t(`auction · ${sp(r.space)}`,`artırma · ${sp(r.space)}`),build:t(`building · ${sp(r.space)}`,`inşaat · ${sp(r.space)}`),unmortgage:t(`mortgage lifted · ${sp(r.space)}`,`ipotek kaldırma · ${sp(r.space)}`),mortgage:t(`mortgage · ${sp(r.space)}`,`ipotek · ${sp(r.space)}`),interest:t(`10% interest · ${sp(r.space)}`,`%10 faiz · ${sp(r.space)}`),pot:t('Tea Break pot','Çay Molası kasası'),trade:t('trade','takas'),sell:t(`sale · ${sp(r.space)}`,`satış · ${sp(r.space)}`),bankrupt:t('bankruptcy','iflas')})[r.kind]||'';
  switch(e.type){
    case 'roll':{
      const extra=!e.doubles?'':e.inJail?t(' · doubles, out of the Detour',' · çift, Sapak’tan çıkış'):e.streak>=3?t(' · third doubles in a row: straight to the Detour',' · üst üste üçüncü çift: doğrudan Sapak’a'):e.streak===2?t(' · doubles again, roll once more, but a third sends you to the Detour',' · yine çift, bir kez daha at; üçüncüsü Sapak’a gönderir'):t(' · doubles, roll again after this move',' · çift, bu hamleden sonra tekrar at');
      return t(`${n(e.playerId)} rolls ${e.dice[0]} + ${e.dice[1]} = ${e.dice[0]+e.dice[1]}`,`${n(e.playerId)} ${e.dice[0]} + ${e.dice[1]} = ${e.dice[0]+e.dice[1]} attı`)+extra;
    }
    case 'move':return e.jump?t(`${n(e.playerId)} goes straight to the Detour, without passing START`,`${n(e.playerId)} Başlangıç’tan geçmeden doğrudan Sapak’a gider`):e.fly?(e.path[0]===(e.from+39)%40?t(`${n(e.playerId)} goes back to ${sp(e.path.at(-1))}`,`${n(e.playerId)} ${sp(e.path.at(-1))} karesine geri gider`):t(`${n(e.playerId)} travels to ${sp(e.path.at(-1))}`,`${n(e.playerId)} ${sp(e.path.at(-1))} karesine gider`)):null;
    case 'land':return t(`${n(e.playerId)} lands on ${sp(e.space)}`,`${n(e.playerId)} → ${sp(e.space)}`);
    case 'pay':return e.amount?`${side(e.from)} → ${side(e.to)}: <b>${cash(e.amount)}</b>${why?' · '+why:''}`:null;
    case 'debt':return t(`${n(e.playerId)} owes ${cash(e.amount)} and must raise cash`,`${n(e.playerId)} ${cash(e.amount)} borçlu; para bulmalı`);
    case 'jail':return t(`${n(e.playerId)} is on a Detour${e.cause==='doubles'?' after three doubles':''}`,`${n(e.playerId)} Sapak’ta${e.cause==='doubles'?' (üç çift zar)':''}`);
    case 'release':return t(`${n(e.playerId)} leaves the Detour${({doubles:' with doubles',card:' with a pass',bail:' by paying'})[e.method]||''}`,`${n(e.playerId)} Sapak’tan çıkar${({doubles:' (çift zar)',card:' (kart)',bail:' (ödeme)'})[e.method]||''}`);
    case 'jailStay':return t(`${n(e.playerId)} stays on the Detour (${e.attempt}/3)`,`${n(e.playerId)} Sapak’ta kalır (${e.attempt}/3)`);
    case 'card':return `${n(e.playerId)} · ${deckName(e.deck)}: “${esc(cardText(e.card,lang,award()))}”`;
    case 'note':return t('No buildings, nothing to repair','Bina yok, onarım yok');
    case 'buy':return e.auction?t(`${n(e.playerId)} wins ${sp(e.property)} at auction for ${cash(e.price)}`,`${n(e.playerId)} ${sp(e.property)} artırmasını ${cash(e.price)} ile kazanır`):t(`${n(e.playerId)} buys ${sp(e.property)} for ${cash(e.price)}`,`${n(e.playerId)} ${sp(e.property)} tapusunu ${cash(e.price)} ile alır`);
    case 'declined':return t(`${n(e.playerId)} passes on ${sp(e.property)}; it stays with the bank`,`${n(e.playerId)} ${sp(e.property)} almaz; bankada kalır`);
    case 'auction':return e.opening?t(`Opening lot ${e.lot} of ${e.lots}: ${sp(e.property)}, from ${cash(e.reserve)}`,`Açılış lotu ${e.lot}/${e.lots}: ${sp(e.property)}, ${cash(e.reserve)} ile başlar`):e.blind?t(`${n(e.playerId)} refuses ${sp(e.property)}; the others seal blind bids`,`${n(e.playerId)} ${sp(e.property)} tapusunu reddeder; diğerleri kapalı teklif verir`):t(`${sp(e.property)} goes to auction`,`${sp(e.property)} açık artırmada`);
    case 'sealed':return t(`${n(e.playerId)} seals a bid`,`${n(e.playerId)} teklifini mühürler`);
    case 'reveal':return t('Bids opened: ','Zarflar açıldı: ')+e.bids.map(b=>`${n(b.playerId)} ${b.amount?cash(b.amount):t('no bid','teklif yok')}`).join(' · ');
    case 'bid':return t(`${n(e.playerId)} bids ${cash(e.amount)}`,`${n(e.playerId)} ${cash(e.amount)} teklif eder`);
    case 'pass':return t(`${n(e.playerId)} drops out of the bidding`,`${n(e.playerId)} artırmadan çekilir`);
    case 'unsold':return t(`No bids. ${sp(e.property)} stays with the bank`,`Teklif yok. ${sp(e.property)} bankada kalır`);
    case 'own':return t(`${n(e.playerId)} owns this one. No rent`,`${n(e.playerId)} buranın sahibi. Kira yok`);
    case 'rentFree':return e.reason==='mortgaged'?t(`${sp(e.space)} is mortgaged. No rent`,`${sp(e.space)} ipotekli. Kira yok`):t('The owner is on a Detour. No rent','Sahibi Sapak’ta. Kira yok');
    case 'build':return e.houses===5?t(`${n(e.playerId)} builds a hotel on ${sp(e.property)}`,`${n(e.playerId)} ${sp(e.property)} üzerine otel kurar`):t(`${n(e.playerId)} builds house ${e.houses} on ${sp(e.property)}`,`${n(e.playerId)} ${sp(e.property)} üzerine ${e.houses}. evi kurar`);
    case 'sell':return t(`${n(e.playerId)} sells a building on ${sp(e.property)}`,`${n(e.playerId)} ${sp(e.property)} binasını satar`);
    case 'mortgage':return t(`${n(e.playerId)} mortgages ${sp(e.property)}`,`${n(e.playerId)} ${sp(e.property)} tapusunu ipotek eder`);
    case 'unmortgage':return t(`${n(e.playerId)} lifts the mortgage on ${sp(e.property)}`,`${n(e.playerId)} ${sp(e.property)} ipoteğini kaldırır`);
    case 'offer':return t(`${n(e.fromId)} offers ${n(e.toId)} a trade`,`${n(e.fromId)}, ${n(e.toId)} için takas önerir`);
    case 'trade':return t(`${n(e.toId)} accepts ${n(e.fromId)}’s trade`,`${n(e.toId)}, ${n(e.fromId)} ile takası kabul eder`)+(e.cooldown?t(` · no more trades for either for ${activeRules().tradeCooldown} round${activeRules().tradeCooldown===1?'':'s'}`,` · ikisi de ${activeRules().tradeCooldown} tur takas yapamaz`):'');
    case 'reject':return t(`${n(e.playerId)} declines the trade`,`${n(e.playerId)} takası reddeder`);
    case 'withdraw':return t(`${n(e.playerId)} withdraws the offer`,`${n(e.playerId)} teklifi geri çeker`);
    case 'bankrupt':return t(`${n(e.playerId)} is bankrupt${e.creditorId?'; assets pass to '+n(e.creditorId):''}`,`${n(e.playerId)} iflas etti${e.creditorId?'; varlıklar '+n(e.creditorId)+' oyuncusuna geçer':''}`);
    case 'win':return e.reason==='rounds'?t(`${n(e.playerId)} wins with the highest net worth`,`${n(e.playerId)} en yüksek net değerle kazanır`):t(`${n(e.playerId)} wins Istanbul Exchange`,`${n(e.playerId)} Istanbul Exchange’i kazanır`);
    case 'turn':return t(`Round ${e.round} · ${n(e.playerId)}’s turn`,`Tur ${e.round} · sıra ${n(e.playerId)}`);
    default:return null;
  }
}
// A caption appears when its event plays, so the words match the table: as a toast above the dock and as a
// line in the table log. Key moments can be read aloud.
const SPOKEN=new Set(['roll','card','buy','jail','debt','bankrupt','win','build','auction','reveal']);
const TAGS={roll:['Roll','Zar'],move:['Travel','Yolculuk'],land:['Lands','Varış'],pay:['Pays','Ödeme'],rent:['Rent','Kira'],debt:['Debt','Borç'],jail:['Detour','Sapak'],jailStay:['Detour','Sapak'],release:['Free','Çıkış'],card:['Card','Kart'],note:['Card','Kart'],buy:['Deal','Alım'],declined:['Pass','Pas'],auction:['Auction','Artırma'],bid:['Bid','Teklif'],sealed:['Blind bid','Kapalı teklif'],reveal:['Bids opened','Zarflar açıldı'],pass:['Auction','Artırma'],unsold:['Auction','Artırma'],own:['Home','Ev'],rentFree:['No rent','Kira yok'],build:['Build','İnşaat'],sell:['Sale','Satış'],mortgage:['Bank','Banka'],unmortgage:['Bank','Banka'],offer:['Trade','Takas'],trade:['Trade','Takas'],reject:['Trade','Takas'],withdraw:['Trade','Takas'],bankrupt:['Bankrupt','İflas'],win:['Winner','Kazanan'],turn:['Turn','Sıra']};
function caption(e){
  const html=describe(e);if(!html)return;
  const [en,tr]=TAGS[e.type==='pay'&&e.reason?.kind==='rent'?'rent':e.type]||TAGS.turn;
  feed.push({html});if(feed.length>240)feed=feed.slice(-200);
  const list=$('narration'),li=document.createElement('li');
  // Money coming in from the bank or the pot reads as a gain; money going out, a debt or a detour as a loss.
  li.className=e.type==='pay'?(player(e.to)&&!player(e.from)?'gain':player(e.from)?'loss':''):({debt:'loss',jail:'loss',bankrupt:'loss',buy:'gain',build:'gain',release:'gain',win:'gain'})[e.type]||'';
  li.innerHTML=`<span class="cap"><span class="tag">${t(en,tr)}</span> <span class="cap-text">${html}</span></span>`;list.append(li);list.hidden=false;
  while(list.children.length>3)list.firstElementChild.remove();
  setTimeout(()=>{if(li!==list.lastElementChild)li.remove();},6500);
  if(ttsPlay&&(SPOKEN.has(e.type)||(e.type==='pay'&&e.reason?.kind==='rent')))speak(li.querySelector('.cap-text').textContent,{seed:7,rate:1.12});
}
// Text to speech. Natural and neural voices sound far better than the old system ones, so they are preferred;
// each player gets their own voice and pitch.
const speech='speechSynthesis' in window?window.speechSynthesis:null;
function voiceFor(language,seed){
  const pool=(speech?.getVoices()||[]).filter(v=>v.lang?.toLowerCase().startsWith(language));
  if(!pool.length)return null;
  const score=v=>(/natural|neural|online|premium|enhanced|wavenet|google/i.test(v.name)?2:0)+(v.localService===false?.5:0);
  const best=Math.max(...pool.map(score)),top=pool.filter(v=>score(v)===best);
  return top[seed%top.length];
}
function speak(text,{seed=0,rate=1.03}={}){
  if(!speech||!text)return;
  const language=/[çğıöşüİ]/i.test(text)?'tr':lang,utterance=new SpeechSynthesisUtterance(text);
  utterance.lang=language==='tr'?'tr-TR':'en-US';utterance.voice=voiceFor(language,seed);utterance.pitch=[1,.86,1.14,.95,1.08,.9,1.04,1][seed%8];utterance.rate=rate;utterance.volume=Math.min(1,volume.master/80)*volume.voice/100;
  speech.speak(utterance);
}
// Computer seats act only after the table has finished showing the last move. They are driven by the device
// that owns the game: this one for a local table, the host's for an online room.
function scheduleBot(){
  clearTimeout(botTimer);
  const hosting=!local&&session?.isHost;
  if(!(local||hosting)||!latest||latest.kind==='lobby'||animationBusy||latest.phase==='finished')return;
  const next=chooseAction(latest);if(!next||!latest.players.find(p=>p.id===next.actor)?.bot)return;
  botTimer=setTimeout(async()=>{
    if(!latest||latest.kind==='lobby'||animationBusy||busy)return;
    const move=chooseAction(latest);if(!move||!latest.players.find(p=>p.id===move.actor)?.bot)return;
    try{if(local)installState(applyAction(latest,move.actor,move.action,secureRandom));else await session.botAct(move.actor,move.action);}
    catch(error){console.warn('Computer move failed',move,error);notice(error.message);}
  },Math.max(motionOff()?300:750*speedFactor(),botReadyAt-Date.now()+500));
}
function renderHud(){renderPlay();renderPlayers();renderDeed();renderDrawer();renderMenu();}
function render() {
  if(displayedTradeId && state?.trade?.id!==displayedTradeId){$('modal').close();displayedTradeId=null;}
  // Falling into debt opens your deeds, where the cash can be raised.
  const inDebt=game()&&state.phase==='debt'&&state.debt?.playerId===actor()&&!isBot(actor());
  if(inDebt&&!debtShown){drawer='deeds';drawerPlayer=null;}
  debtShown=inDebt;
  applyPreferences();renderStart();renderHud();renderChat();renderMusicDock();updateScene();
}
async function act(action, actorOverride) {
  if(busy||animationBusy)return false;
  busy=true;
  try {
    if(local) installState(applyAction(latest,actorOverride||actor(),action,secureRandom));
    else await session.dispatch(action);
    return true;
  } catch(error) {notice(error.message);return false;}
  finally{busy=false;renderHud();}
}
function secureRandom(){const b=new Uint32Array(1);crypto.getRandomValues(b);return b[0]/4294967296;}
async function connect() {
  if(busy)return;
  draftName=clipName($('player-name').value);if(!draftName){$('player-name').focus();return;}
  draftCode=$('room-code')?.value||draftCode;save('omt-player-name',draftName);busy=true;render();
  const next=new RoomSession({
    onState(nextState){if(session===next)installState(nextState);},
    onReaction(event){if(session===next)showReaction(event);},
    onMusic(snapshot){if(session===next&&musicGuest())musicHeard(snapshot);},
    onListeners(members){if(session===next&&next.isHost)dj.update(members,members.some(m=>m.listening));},
    onStatus(status){
      if(session!==next)return;
      setStatus(status.message);
      if(status.kind==='disconnected'&&!status.roomCode){state=null;session=null;busy=false;musicHandover();screen='home';history.replaceState(null,'',location.pathname);$('modal').close();render();notice(status.message);}
      else if(state){renderStart();renderHud();}
    },
    onError(message){if(session===next)notice(message);}
  });
  next.musicSource=()=>dj.snapshot();
  session=next;local=false;
  try{if(screen==='join')await next.join(draftCode,draftName,profile);else{await next.host(draftName,profile);if(session!==next)return;await next.setRules(pendingRules);}if(session===next){history.replaceState(null,'',`${location.pathname}${location.search}#room=${encodeURIComponent(next.roomCode)}`);musicHandover();}}
  catch(error){if(session!==next)return;next.leave(false);session=null;state=null;busy=false;musicHandover();render();notice(error.message);}
  finally{if(session===next){busy=false;render();}}
}
async function copyInvite(){
  const invite=new URL(location.pathname,location.origin),release=new URL(import.meta.url).searchParams.get('v');if(release)invite.searchParams.set('v',release);invite.hash=`room=${session.roomCode}`;const url=invite.href;
  try{await navigator.clipboard.writeText(url);notice(t('Invite link copied. Send it to your friends.','Davet bağlantısı kopyalandı. Arkadaşlarına gönder.'));}
  catch{openModal(t('Invite friends','Arkadaşlarını davet et'),`<label class="field">${t('Copy this link','Bu bağlantıyı kopyala')}<input readonly value="${esc(url)}"></label>`);}
}
function leave(keep=false){if(local&&!keep)forget(LOCAL_SAVE);session?.leave();session=null;state=null;latest=null;local=false;busy=false;animationBusy=false;chatLog=[];statusText='';drawer=null;inspecting=false;speech?.cancel();scene?.lockLook(false);clearTimeout(motionTimer);clearTimeout(botTimer);replayTimers.forEach(clearTimeout);replayTimers=[];$('narration').innerHTML='';$('narration').hidden=true;screen='home';history.replaceState(null,'',location.pathname);$('modal').close();musicHandover();render();}
// Any mix in either direction: deeds for deeds, deeds for cash, cash for cash, or just asking for (or sending) money.
function showTrade(target){
  // Players still cooling down from a trade are listed but cannot be picked; free ones come first, the chosen one at the top.
  const locked=x=>tradeWait(state,x.id)>0,p=me(),others=state.players.filter(x=>!x.bankrupt&&x.id!==p.id).sort((a,b)=>locked(a)-locked(b)||(b.id===target)-(a.id===target)),debt=state.phase==='debt'&&state.debt?.playerId===p.id,short=debt?Math.max(0,state.debt.amount-p.cash):0;
  const cooldown=state.settings.tradeCooldown,coolNote=cooldown?`<p class="small-muted">${t(`Trades cool down: once a trade goes through, both of you wait ${cooldown} round${cooldown===1?'':'s'} before trading again, with anyone.`,`Takaslar soğur: bir takas gerçekleşince ikiniz de herhangi biriyle yeniden takas yapmak için ${cooldown} tur beklersiniz.`)}</p>`:'';
  if(!others.length||locked(others[0])){openModal(t('Propose a trade','Takas öner'),`<p>${t('Everyone you could trade with has traded recently.','Takas yapabileceğin herkes yakın zamanda takas yaptı.')}</p><ul class="cool-list">${others.map(o=>`<li><i style="--c:${esc(o.color)}"></i>${esc(o.name)}<small>${t(`trades again in ${turns(tradeWait(state,o.id))}`,`${turns(tradeWait(state,o.id))} sonra takas`)}</small></li>`).join('')}</ul>${coolNote}`);return;}
  openModal(t('Propose a trade','Takas öner'),`<form id="trade-form"><label class="field">${t('Trade with','Takas yapılacak oyuncu')}<select id="trade-target">${others.map(o=>`<option value="${esc(o.id)}" ${locked(o)?'disabled':''}>${esc(o.name)}${locked(o)?' · '+t(`trades again in ${turns(tradeWait(state,o.id))}`,`${turns(tradeWait(state,o.id))} sonra takas`):''}</option>`).join('')}</select></label><p class="small-muted">${t('Anything goes, both ways: deeds for deeds, deeds for cash, or cash on its own. Leave a side empty to ask for something, or to give it.','Her şey olur, iki yönde de: tapuya tapu, tapuya para ya da yalnızca para. Bir şey istemek ya da vermek için bir tarafı boş bırak.')}</p>${debt?`<p class="trade-debt">${t(`You owe ${cash(state.debt.amount)} and hold ${cash(p.cash)}. Ask for at least ${cash(short)} to clear the debt.`,`${cash(state.debt.amount)} borcun ve ${cash(p.cash)} paran var. Borcu kapatmak için en az ${cash(short)} iste.`)}</p>`:''}<div class="trade-columns"><div><h3>${t('You send','Gönderdiğin')}</h3><label class="field">${t('Cash','Para')} <small>${t('you have','sende')} ${cash(p.cash)}</small><input id="give-cash" type="number" min="0" max="${p.cash}" value="0" required></label><div id="give-deeds">${tradeChecks(p.id,'give')}</div></div><div><h3>${t('You ask for','İstediğin')}</h3><label class="field">${t('Cash','Para')} <small id="their-cash">${t('they have','onda')} ${cash(others[0].cash)}</small><input id="receive-cash" type="number" min="0" max="${others[0].cash}" value="${Math.min(short,others[0].cash)}" required></label><div id="receive-deeds">${tradeChecks(others[0].id,'receive')}</div></div></div><p class="small-muted">${t('The other player must approve your offer. Sell all buildings in a color set before trading its deeds.','Diğer oyuncu teklifini onaylamalı. Bir gruptaki tapuyu takas etmeden önce grubun tüm binalarını sat.')}</p>${coolNote}<button class="button primary wide">${t('Send offer','Teklifi gönder')}</button></form>`);
  tradeTotals();
}
function tradeChecks(id,kind){const passes=player(id)?.jailCards.length||0;return (passes?`<label class="field">${t('Detour passes','Sapak kartları')} (${passes})<input id="${kind}-cards" type="number" min="0" max="${passes}" value="0"></label>`:'')+(BOARD.filter(s=>propertyState(s.index).owner===id).map(s=>`<label class="trade-check"><input type="checkbox" name="${kind}" value="${s.index}" data-price="${s.price}"><i ${s.color?`style="--g:${esc(s.color)}"`:''}></i><span class="tc-name">${esc(s.name)}</span><small class="tc-price">${propertyState(s.index).mortgaged?`<em>${t('mortgaged','ipotekli')}</em>`:''}${cash(s.price)}</small></label>`).join('')||`<p class="small-muted">${t('No deeds yet.','Henüz tapu yok.')}</p>`)+`<p class="trade-total" data-trade-total="${kind}"></p>`;}
// Each side of a trade offer, added up: the cash plus the printed price of every deed ticked.
function tradeTotals(){
  for(const kind of ['give','receive']){
    const el=document.querySelector(`[data-trade-total="${kind}"]`);if(!el)continue;
    const ticked=[...document.querySelectorAll(`#trade-form [name="${kind}"]:checked`)],deeds=ticked.reduce((sum,x)=>sum+Number(x.dataset.price||0),0),money=Math.max(0,Number($(kind==='give'?'give-cash':'receive-cash')?.value)||0);
    el.innerHTML=ticked.length||money?`<span>${ticked.length?t(`${ticked.length} deed${ticked.length>1?'s':''} · ${cash(deeds)} printed`,`${ticked.length} tapu · ${cash(deeds)} liste`):t('Cash only','Yalnızca para')}</span><strong>${cash(deeds+money)}</strong>`:`<span>${t('Nothing yet','Henüz bir şey yok')}</span><strong>${cash(0)}</strong>`;
  }
}
function reviewTrade(){
  const o=state.trade;if(!o)return;
  const assets=(amount,props,cards)=>`${cash(amount)}${props.length?' + '+props.map(i=>`${esc(BOARD[i].name)} <span class="tc-price">${cash(BOARD[i].price)}</span>${propertyState(i).mortgaged?' (M)':''}`).join(', '):''}${cards?' + '+t(`${cards} Detour pass${cards>1?'es':''}`,`${cards} Sapak kartı`):''}`;
  const mortgaged=[...o.giveProperties,...o.receiveProperties].some(i=>propertyState(i).mortgaged);
  const canAccept=local?!isBot(o.toId):actor()===o.toId,canCancel=local?!isBot(o.fromId):actor()===o.fromId;
  const identity=`data-trade="${esc(o.id)}"`;
  openModal(t('Trade offer','Takas teklifi'),`<p><strong>${esc(name(o.fromId))}</strong> → <strong>${esc(name(o.toId))}</strong></p><div class="trade-summary">${esc(name(o.fromId))} ${t('gives','verir')}:<br>${assets(o.giveCash,o.giveProperties,o.giveCards)}</div><div class="trade-summary">${esc(name(o.toId))} ${t('gives','verir')}:<br>${assets(o.receiveCash,o.receiveProperties,o.receiveCards)}</div>${mortgaged?`<p class="small-muted">${t('(M) deeds stay mortgaged. Whoever receives one pays the bank 10% of its mortgage value as soon as the trade is accepted.','(M) tapular ipotekli kalır. Alan oyuncu takas kabul edilince ipotek değerinin %10’unu bankaya öder.')}</p>`:''}${state.settings.tradeCooldown?`<p class="small-muted">${t(`Once accepted, neither of you can trade again for ${state.settings.tradeCooldown} round${state.settings.tradeCooldown===1?'':'s'}.`,`Kabul edilirse ikiniz de ${state.settings.tradeCooldown} tur boyunca yeniden takas yapamazsınız.`)}</p>`:''}${local&&!isBot(o.toId)?`<p>${t('Pass the device to','Cihazı şu oyuncuya ver')}: <strong>${esc(name(o.toId))}</strong></p>`:''}<div class="button-row">${canAccept?button(t('Accept trade','Takası kabul et'),'ACCEPT_TRADE','primary',false,identity)+button(t('Decline','Reddet'),'REJECT_TRADE','',false,identity):''}${canCancel?button(t('Withdraw','Geri çek'),'CANCEL_TRADE','',false,identity):''}</div>`);
  displayedTradeId=o.id;
}
function rulesSummary(r=activeRules()){
  return `<div class="rules-summary">${[
    [t('Starting cash','Başlangıç parası'),cash(r.startingCash)],
    [t('Salary / lap','Tur başına gelir'),cash(r.salary)],
    [t('Detour fee','Sapak ücreti'),cash(r.bail)],
    [t('Rent multiplier','Kira çarpanı'),r.rentMultiplier+'×'],
    [t('Auctions','Açık artırma'),r.auctions?t('On','Açık'):t('Off','Kapalı')],
    [t('Tea Break tax pot','Çay Molası vergi kasası'),r.freeParkingPot?t('On','Açık'):t('Off','Kapalı')],
    [t('Double salary on START','Başlangıç’ta çift gelir'),r.doubleSalaryOnGo?t('On','Açık'):t('Off','Kapalı')],
    [t('Build evenly','Eşit bina inşası'),r.evenBuilding?t('Required','Zorunlu'):t('Optional','İsteğe bağlı')],
    [t('Rent while on a Detour','Sapak’tayken kira'),r.jailRent?t('Collected','Alınır'):t('Not collected','Alınmaz')],
    [t('City Tax','Şehir Vergisi'),r.incomeTax==='choice'?t('₺200 or 10%','₺200 veya %10'):t('Flat ₺200','Sabit ₺200')],
    [t('Deeds dealt at start','Başta dağıtılan tapu'),r.dealProperties||t('None','Yok')],
    [t('Round limit','Tur sınırı'),r.roundLimit||t('None','Yok')],
    [t('Trade cooldown','Takas beklemesi'),r.tradeCooldown?t(`${r.tradeCooldown} round${r.tradeCooldown===1?'':'s'}`,`${r.tradeCooldown} tur`):t('Off','Kapalı')],
    [t('Opening auction','Açılış artırması'),r.openingAuction?t('On','Açık'):t('Off','Kapalı')],
    [t('Blind auction on refusal','Reddedince kapalı artırma'),r.blindAuction?t('On','Açık'):t('Off','Kapalı')],
  ].map(([label,value])=>`<div class="data-row"><span>${label}</span><strong>${value}</strong></div>`).join('')}</div>`;
}
function showHouseRules(){
  const r=activeRules(),editable=!state||(state.kind==='lobby'&&session?.isHost);
  const select=(key,label,values,format=cash)=>`<label class="field">${label}<select name="${key}" ${editable?'':'disabled'}>${values.map(v=>`<option value="${v}" ${r[key]===v?'selected':''}>${format(v)}</option>`).join('')}</select></label>`;
  const check=(key,label,description)=>`<label class="rule-check"><input type="checkbox" name="${key}" ${r[key]?'checked':''} ${editable?'':'disabled'}><span><strong>${label}</strong><small>${description}</small></span></label>`;
  openModal(t('House rules','Ev kuralları'),`<p class="modal-intro">${editable?t('Set the rules before the first roll. Everyone in the room plays by the same rules.','İlk zardan önce kuralları belirle. Odadaki herkes aynı kurallarla oynar.'):t('These rules are locked for this game.','Bu oyun için kurallar sabittir.')}</p><form id="rules-form"><div class="preset-grid">${Object.entries({classic:[t('Classic','Klasik'),t('The familiar balance.','Alışıldık denge.')],quick:[t('Fast fortunes','Hızlı servet'),t('Less cash, higher rent.','Az para, yüksek kira.')],generous:[t('Generous city','Cömert şehir'),t('Bigger starts and bonuses.','Bol para ve ödüller.')],short:[t('Short game','Kısa oyun'),t('Two deeds each, 20 rounds.','Kişi başı iki tapu, 20 tur.')]}).map(([key,[label,description]])=>`<button type="button" data-preset="${key}" class="preset-card" ${editable?'':'disabled'}><strong>${label}</strong><small>${description}</small></button>`).join('')}</div><div class="rules-fields">${select('startingCash',t('Starting cash','Başlangıç parası'),RULE_CHOICES.startingCash)}${select('salary',t('Salary when passing START','Başlangıç’tan geçiş geliri'),RULE_CHOICES.salary)}${select('bail',t('Detour fee','Sapak ücreti'),RULE_CHOICES.bail)}${select('rentMultiplier',t('Rent multiplier','Kira çarpanı'),RULE_CHOICES.rentMultiplier,v=>v+'×')}${select('incomeTax',t('City Tax','Şehir Vergisi'),RULE_CHOICES.incomeTax,v=>v==='flat'?t('Flat ₺200','Sabit ₺200'):t('Choose ₺200 or 10% of net worth','₺200 veya net değerin %10’u'))}${select('dealProperties',t('Short game: deeds dealt at start','Kısa oyun: başta dağıtılan tapu'),RULE_CHOICES.dealProperties,v=>v?t(`${v} each, paid from starting cash`,`Kişi başı ${v}, bedeli başlangıç parasından`):t('None','Yok'))}${select('roundLimit',t('Round limit','Tur sınırı'),RULE_CHOICES.roundLimit,v=>v?t(`${v} rounds, then richest wins`,`${v} tur, sonra en zengin kazanır`):t('None: last one standing','Yok: son kalan kazanır'))}${select('tradeCooldown',t('Trade cooldown','Takas beklemesi'),RULE_CHOICES.tradeCooldown,v=>v?t(`${v} round${v===1?'':'s'} between a player’s trades`,`Bir oyuncunun takasları arasında ${v} tur`):t('Off: trade any time','Kapalı: istediğin zaman takas'))}</div><p class="small-muted rules-note">${t('Trades are the only way money passes between players. A cooldown stops allies handing rent straight back to each other: after a trade, both players wait before trading again, with anyone.','Oyuncular arasında para yalnızca takasla geçer. Bekleme süresi, müttefiklerin kirayı birbirine hemen geri vermesini engeller: bir takastan sonra iki oyuncu da herhangi biriyle yeniden takas yapmak için bekler.')}</p>${check('auctions',t('Auction declined properties','Reddedilen mülkü artırmaya çıkar'),t('Switch off to leave them with the bank.','Kapalıysa mülk bankada kalır.'))}${check('blindAuction',t('Blind auction on refusal','Reddedince kapalı artırma'),t('The player who lands can refuse a deed outright. Everyone else then seals one bid, unseen; the highest wins and pays it.','Gelen oyuncu tapuyu tamamen reddedebilir. Diğer herkes görmeden tek bir kapalı teklif verir; en yüksek teklif kazanır ve onu öder.'))}${check('openingAuction',t('Opening auction','Açılış artırması'),t('Before the first roll, one random deed per player is auctioned, one at a time, from half its price. Each player can win one.','İlk zardan önce oyuncu başına rastgele bir tapu, teker teker, fiyatının yarısından başlayarak artırmaya çıkar. Her oyuncu bir tane kazanabilir.'))}${check('freeParkingPot',t('Tea Break tax pot','Çay Molası vergi kasası'),t('Paid city taxes go into a pot. Landing on Tea Break collects it.','Ödenen şehir vergileri kasaya gider. Çay Molası’na gelen kasayı alır.'))}${check('doubleSalaryOnGo',t('Double salary on START','Başlangıç’ta çift gelir'),t('Landing exactly on START doubles that salary payment.','Tam Başlangıç’a gelince o geçişteki gelir ikiye katlanır.'))}${check('jailRent',t('Collect rent while on a Detour','Sapak’tayken kira al'),t('Switch off and owners on a Detour collect nothing.','Kapalıysa Sapak’taki mülk sahipleri kira alamaz.'))}${check('evenBuilding',t('Build evenly across a color set','Renk grubunda eşit inşa et'),t('Switch off to develop one district ahead of its neighbors.','Kapalıysa bir semtte diğerlerinden önce gelişebilirsin.'))}<p class="small-muted">${t('The bank always has 32 houses and 12 hotels. All money is fictional.','Bankada her zaman 32 ev ve 12 otel bulunur. Para hayalidir.')}</p>${editable?`<button type="submit" class="button primary wide">${t('Save house rules','Ev kurallarını kaydet')}</button>`:''}</form>`);
}
function fillRulesForm(value){for(const [key,v]of Object.entries(value)){const el=$('rules-form').elements.namedItem(key);if(el.type==='checkbox')el.checked=v;else el.value=String(v);}}
// Names for every accessory option, in both languages.
function showCustomization(index=null){
  profileTarget=index;
  const p=index!==null?localProfiles[index]:(state?.kind==='lobby'?session.players.find(x=>x.id===session.playerId):profile)||profile;
  openModal(t('Your piece','Taşın'),`<p class="modal-intro">${t('Choose a piece, a color and a finish. This is how your friends will see you on the board.','Bir taş, bir renk ve bir kaplama seç. Arkadaşların tahtada seni böyle görecek.')}</p><form id="profile-form"><div class="pawn-picker">${TOKEN_OPTIONS.map(o=>`<label class="pawn-option"><input type="radio" name="pawn" value="${o.id}" ${p.token===o.id?'checked':''}><span>${pawnIcon(o.id)}<strong>${lang==='tr'?o.labelTr:o.label}</strong></span></label>`).join('')}</div><fieldset class="color-picker"><legend>${t('Your color','Rengin')}</legend>${colors.map((c,i)=>`<label class="color-option" style="--choice:${c}"><input type="radio" name="color" value="${c}" ${p.color===c?'checked':''} aria-label="${t('Color','Renk')} ${i+1}"><span></span></label>`).join('')}</fieldset><fieldset class="finish-picker"><legend>${t('Finish','Kaplama')}</legend>${FINISHES.map(f=>`<label class="finish-option"><input type="radio" name="finish" value="${f}" ${p.finish===f?'checked':''}><span class="finish-${f}">${({pewter:t('Pewter','Kalay'),gold:t('Gold','Altın'),bronze:t('Bronze','Bronz'),enamel:t('Painted','Boyalı')})[f]}</span></label>`).join('')}</fieldset><div class="customization-preview" style="color:${p.color}">${pawnIcon(p.token)}<span>${t('Preview','Önizleme')}</span></div><button class="button primary wide" type="submit">${t('Use this piece','Bu taşı kullan')}</button></form>`);
}
// This player's report to the playlist: whether its music is on, and its vote. In a room it goes to the host (only when
// it changes); otherwise straight to this device's playlist, whose clock runs while this player can hear it.
function reportMusic(){
  const report={listening:music.listening,vote:musicVote};
  if(inRoom()){const key=JSON.stringify(report);if(key!==musicSent&&session.reportMusic(report))musicSent=key;}
  else dj.update([{id:'local',...report}],music.hearing);
}
// The music changes hands: a room joined, hosted or left. A guest's own playlist rests until it is on its own again.
function musicHandover(){
  musicSent='';musicVote=null;musicShown=null;
  if(musicGuest())dj.update([],false);
  reportMusic();music.follow(roomMusic());renderMusicUi();
}
// The playlist moved on: play from it, and show the change.
function musicHeard(snapshot){
  music.follow(snapshot);
  const key=JSON.stringify({...snapshot,elapsed:0}),previous=musicShown;
  if(previous&&key===JSON.stringify({...previous,elapsed:0}))return;
  musicShown=snapshot;musicNotice(snapshot,previous);renderMusicUi();
}
// In a room, a listener hears when someone else votes, and when a vote changes the track.
function musicNotice(snapshot,previous){
  if(!inRoom()||!previous||!music.listening)return;
  if(snapshot.seq!==previous.seq){
    const track=music.byId.get(snapshot.track);
    if(snapshot.reason==='vote'&&track)notice(t(`The table voted. Now playing: ${track.title}.`,`Masa oyladı. Şimdi çalan: ${track.title}.`));
    return;
  }
  const votes=snapshot.votes||{},count=`${Object.keys(votes).length}/${snapshot.need}`;
  if(musicSeen.size>200)musicSeen.clear();
  for(const [id,choice] of Object.entries(votes)){
    const key=`${snapshot.seq}:${id}:${choice}`;
    if(id===session.playerId||previous.votes?.[id]===choice||musicSeen.has(key))continue;
    musicSeen.add(key);
    const who=name(id),title=music.byId.get(choice)?.title;
    notice(choice==='skip'?t(`${who} votes to skip this track (${count}). Open Music in the menu to vote too.`,`${who} bu parçayı geçmek için oy verdi (${count}). Sen de oy vermek için menüden Müzik'i aç.`):t(`${who} votes to play ${title} (${count}). Open Music in the menu to vote too.`,`${who} ${title} çalsın diye oy verdi (${count}). Sen de oy vermek için menüden Müzik'i aç.`));
  }
}
// A vote: skip, or a track to play instead. The same button again takes it back. On a device of its own it acts at once.
function castVote(choice){
  const snapshot=roomMusic();
  if(!snapshot)return;
  if(!music.listening){notice(inRoom()?t('Turn your music on to vote. Only players who are listening can.','Oy vermek için müziğini aç. Yalnızca dinleyenler oy verebilir.'):t('Turn sound and music on first.','Önce sesi ve müziği aç.'));return;}
  musicVote=musicVote?.seq===snapshot.seq&&musicVote.choice===choice?null:{seq:snapshot.seq,choice};
  reportMusic();renderMusicUi();
}
const clock=seconds=>{const s=Math.round(seconds);return `${Math.floor(s/60)}:${String(s%60).padStart(2,'0')}`;};
// In Settings, under the volume sliders: the track playing, and the way to the playlist.
function musicRow(){
  const s=roomMusic(),track=s?.running?music.byId.get(s.track):null;
  return `<div class="now-playing" data-music-row><span>${t('Now playing','Çalan')}</span><b>${esc(nowPlaying(track))}</b><button type="button" class="button tiny" data-action="music">${t('Playlist','Çalma listesi')}</button></div>`;
}
// The Music window: what plays, the votes, the kinds of music, every track, and the credits.
function musicPanelHtml(){
  if(!music.tracks)return `<p class="modal-intro">${t('Loading the music…','Müzik yükleniyor…')}</p>`;
  const room=inRoom(),guest=musicGuest(),s=roomMusic()||{seq:0,track:null,running:false,categories:[],votes:{},listeners:[],need:1};
  const listening=music.listening,current=music.byId.get(s.track),on=new Set(s.categories),votes=s.votes||{};
  const mine=musicVote?.seq===s.seq?musicVote.choice:null,count=choice=>Object.values(votes).filter(v=>v===choice).length,tally=n=>room&&n?` · ${n}`:'';
  const people=room?session.players.filter(p=>p.connected&&!p.bot):[],who=ids=>ids.map(id=>esc(people.find(p=>p.id===id)?.name||'?')).join(', ');
  const deaf=people.filter(p=>!s.listeners.includes(p.id)).map(p=>p.id);
  const rule=t('Anyone with their music on can vote to skip a track or to play another; when more than half of those listening agree, it changes for everyone.','Müziği açık olan herkes parçayı geçmek ya da başka bir parça çalmak için oy verebilir; dinleyenlerin yarısından fazlası aynı fikirde olunca parça herkes için değişir.');
  const intro=room?`${t('Everyone in the room hears the same track.','Odadaki herkes aynı parçayı duyar.')} ${guest?t('The host chooses what kinds of music play.','Hangi tür müziklerin çalacağını oda sahibi seçer.'):t('You choose what kinds of music play.','Hangi tür müziklerin çalacağını sen seçersin.')} ${rule}`:t('Choose what kinds of music play, skip a track, or pick one to hear now.','Hangi tür müziklerin çalacağını seç, bir parçayı geç ya da hemen dinlemek için birini seç.');
  const hint=music.paused&&sound?`<p class="music-hint">${room?t('Your music is paused, so you cannot vote. The table plays on.','Müziğin duraklatıldı, bu yüzden oy veremezsin. Masada müzik sürüyor.'):t('The music is paused.','Müzik duraklatıldı.')} <button type="button" class="button tiny" data-action="music-play" data-key="play">${t('Play','Çal')}</button></p>`:!sound?`<p class="music-hint">${room?t('Your sound is off, so you cannot vote.','Sesin kapalı, bu yüzden oy veremezsin.'):t('Sound is off.','Ses kapalı.')} <button type="button" class="button tiny" data-action="toggle-sound" data-key="sound">${t('Turn sound on','Sesi aç')}</button></p>`
    :!volume.music?`<p class="music-hint">${room?t('Your music is off, so you cannot vote. Raise the slider to listen and vote.','Müziğin kapalı, bu yüzden oy veremezsin. Dinlemek ve oy vermek için kaydırıcıyı aç.'):t('Your music is off. Raise the slider to listen.','Müziğin kapalı. Dinlemek için kaydırıcıyı aç.')}</p>`:'';
  const playing=current&&s.running;
  const now=`<div class="music-now"><div><small>${t('Now playing','Çalan')}</small><b>${playing?esc(current.title):t('Nothing yet','Henüz bir şey yok')}</b><span>${playing?`${esc(composer(current))} · ${esc(current.by)} · ${clock(current.seconds)}`:room?t('The music starts when someone in the room turns theirs on.','Odadan biri müziğini açınca müzik başlar.'):t('It starts when sound and music are on.','Ses ve müzik açıkken başlar.')}</span></div><button type="button" class="button small ${mine==='skip'?'primary':''}" data-action="music-vote" data-choice="skip" data-key="skip" aria-pressed="${mine==='skip'}" ${listening&&current?'':'disabled'}>${room?(mine==='skip'?t('Voted to skip','Geçmek için oy verdin'):t('Vote to skip','Geçmek için oy ver')):t('Skip','Geç')}${tally(count('skip'))}</button></div>`;
  const votesLine=room?`<p class="music-tally">${s.listeners.length?`${t('Votes','Oylar')} <b>${Object.keys(votes).length}/${s.need}</b> · ${t('listening','dinleyen')}: ${who(s.listeners)}${deaf.length?` · ${t('music off, cannot vote','müziği kapalı, oy veremez')}: ${who(deaf)}`:''}`:t('No one is listening, so there is nothing to vote on.','Kimse dinlemiyor, oylanacak bir şey yok.')}</p>`:'';
  const slider=`<label class="vol music-vol"><span>${t('Your music','Müziğin')}</span><input type="range" class="range" min="0" max="100" step="5" value="${volume.music}" data-volume="music" data-key="vol" style="--v:${volume.music}%"><output>${volume.music}</output></label>`;
  const cats=`<fieldset class="music-cats" ${guest?'disabled':''}><legend>${t('What plays','Neler çalar')}${guest?` <small>${t('chosen by the host','oda sahibi seçer')}</small>`:''}</legend>${CATEGORIES.map(c=>`<label class="music-cat"><input type="checkbox" name="music-cat" value="${c.id}" data-key="c-${c.id}" ${on.has(c.id)?'checked':''}><span>${t(...c.name)} <small>${music.tracks.filter(x=>x.category===c.id).length}</small></span></label>`).join('')}</fieldset>`;
  const list=CATEGORIES.filter(c=>on.has(c.id)).map(c=>`<li><h3>${t(...c.name)}</h3><ul>${music.tracks.filter(x=>x.category===c.id).map(x=>{
    const here=x.id===s.track,picked=mine===x.id;
    return `<li class="${here?'on':''}"><span><b>${esc(x.title)}</b><small>${esc(composer(x))} · ${esc(x.by)} · ${clock(x.seconds)}</small></span>${here?`<em>${s.running?t('Playing','Çalıyor'):t('Paused','Duraklatıldı')}</em>`:`<button type="button" class="button tiny ${picked?'primary':''}" data-action="music-vote" data-choice="${x.id}" data-key="t-${x.id}" aria-pressed="${picked}" ${listening?'':'disabled'}>${room?(picked?t('Voted','Oy verdin'):t('Vote','Oy ver')):t('Play','Çal')}${tally(count(x.id))}</button>`}</li>`;
  }).join('')}</ul></li>`).join('');
  const credits=`<details class="music-credits"><summary>${t('Music credits','Müzik künyesi')}</summary><ul>${music.tracks.filter(x=>x.credit).map(x=>`<li>${esc(x.title)} (${esc(x.composer==='Traditional'?t('traditional','geleneksel'):x.composer)}), ${t('played by','çalan')} ${esc(x.by)} · <a href="${esc(x.licenceUrl)}" target="_blank" rel="noopener">${esc(x.licence)}</a> · <a href="${esc(x.page)}" target="_blank" rel="noopener">${t('source','kaynak')}</a></li>`).join('')}<li>${t('Every other track is public domain or CC0.','Diğer bütün parçalar kamu malı ya da CC0.')} <a href="./assets/music/CREDITS.md" target="_blank" rel="noopener">${t('All the recordings','Bütün kayıtlar')}</a></li></ul></details>`;
  return `<p class="modal-intro">${intro}</p>${hint}${now}${votesLine}${slider}${cats}<ul class="music-list">${list}</ul>${credits}`;
}
function showMusic(){openModal(t('Music','Müzik'),`<div class="music-panel" data-music-panel>${musicPanelHtml()}</div>`);}
// Redraw whatever shows the music: the row in Settings and the Music window, keeping the focus where it was. Never
// under a slider that is being dragged.
function renderMusicUi(){
  renderMusicDock();
  document.querySelectorAll('[data-music-row]').forEach(el=>{el.outerHTML=musicRow();});
  const panel=document.querySelector('[data-music-panel]');
  if(!panel||panel.querySelector('input[type=range]:active'))return;
  const key=panel.contains(document.activeElement)?document.activeElement.dataset.key:null;
  panel.innerHTML=musicPanelHtml();
  if(key)panel.querySelector(`[data-key="${key}"]`)?.focus();
}
// The music player, top right: the track playing and how far in, play and pause, skip, and the music's own volume.
// In a room skip is a vote, as in the Music window, and pausing only stops the music for you: the table plays on.
function musicDockHtml(){
  const s=roomMusic(),track=s?.track?music.byId.get(s.track):null,on=music.listening,room=inRoom(),level=volume.music;
  const voted=musicVote?.seq===s?.seq&&musicVote.choice==='skip',votes=room&&s?Object.values(s.votes||{}).filter(v=>v==='skip').length:0;
  const skip=room?(voted?t('Take back your vote to skip (N)','Geçme oyunu geri al (N)'):t('Vote to skip this track (N)','Bu parçayı geçmek için oy ver (N)')):t('Next track (N)','Sonraki parça (N)');
  const canSkip=room?on&&!!track:!!music.tracks?.length;
  const title=track?track.title:music.tracks?t('Music','Müzik'):t('Loading the music…','Müzik yükleniyor…');
  const sub=track?`${composer(track)} · ${track.by}`:on?t('Starting…','Başlıyor…'):t('Press play for music','Müzik için çal’a bas');
  return `<div class="mplayer ${on?'on':''}"><div class="mp-top"><button type="button" class="mp-play" data-action="music-play" aria-pressed="${on}" aria-label="${on?t('Pause the music','Müziği duraklat'):t('Play music','Müzik çal')}" title="${on?t('Pause (P)','Duraklat (P)'):t('Play (P)','Çal (P)')}">${icon(on?'pause':'play')}</button><button type="button" class="icon-btn mp-skip" data-action="music-skip" aria-pressed="${voted}" aria-label="${skip}" title="${skip}" ${canSkip?'':'disabled'}>${icon('skip')}${votes?`<b>${votes}/${s.need}</b>`:''}</button><div class="mp-track" title="${esc(track?nowPlaying(track):title)}"><b>${esc(title)}</b><small>${esc(sub)}</small></div><button type="button" class="icon-btn" data-action="music" aria-label="${t('Playlist','Çalma listesi')}" title="${t('Playlist','Çalma listesi')}">${icon('list')}</button></div><div class="mp-progress" aria-hidden="true"><span data-mp-at>0:00</span><i class="mp-bar"><i data-mp-bar></i></i><span>${track?clock(track.seconds):'0:00'}</span></div><div class="mp-vol"><button type="button" class="icon-btn" data-action="music-mute" aria-pressed="${!level}" aria-label="${level?t('Mute the music','Müziği kapat'):t('Unmute the music','Müziği aç')}" title="${level?t('Mute','Sessiz'):t('Unmute','Sesi aç')}">${icon(level?'sound':'mute')}</button><input type="range" class="range" min="0" max="100" step="5" value="${level}" data-volume="music" aria-label="${t('Music volume','Müzik ses düzeyi')}" style="--v:${level}%"><output>${level}</output></div></div>`;
}
// Never rebuilt under its slider while it is dragged; the focus stays on the control that had it.
function renderMusicDock(){
  const el=$('hud-music');if(!el||el.querySelector('input[type=range]:active'))return;
  const focused=el.contains(document.activeElement)?document.activeElement:null,key=focused?.dataset.action||(focused?.dataset.volume?'volume':'');
  el.innerHTML=musicDockHtml();tickMusicDock();
  if(key)el.querySelector(key==='volume'?'[data-volume]':`[data-action="${key}"]`)?.focus();
}
// How far into the track the table is, once a second.
function tickMusicDock(){
  const bar=document.querySelector('[data-mp-bar]');if(!bar)return;
  const track=music.byId.get(music.schedule?.track),at=track?Math.min(track.seconds,music.position()):0;
  bar.style.width=track?`${(at/track.seconds*100).toFixed(2)}%`:'0%';
  const time=document.querySelector('[data-mp-at]');if(time)time.textContent=clock(at);
}
setInterval(tickMusicDock,1000);
// Play: music on for this player, whatever stood in the way (the pause, a music fader at 0, sound switched off).
function startMusic(){
  music.paused=false;save('omt-music-paused','off');
  if(!volume.music)setVolume('music',musicLevel||60);
  if(!sound){sound=true;save('omt-game-sound','on');if(!volume.master)setVolume('master',80);sounds.configure({sound,night:night()});const box=document.querySelector('#appearance-form [name="sound"]');if(box)box.checked=true;renderMenu();}
  sounds.unlock();music.sync();
}
function toggleMusic(){
  if(music.listening){music.paused=true;save('omt-music-paused','on');music.sync();}
  else startMusic();
  renderMusicUi();
}
// Skip: at once on a device of its own (paused or not); a vote in a room.
function skipMusic(){
  if(inRoom()){castVote('skip');return;}
  if(music.tracks?.length)dj.next('vote');
}
function muteMusic(){
  if(volume.music){musicLevel=volume.music;setVolume('music',0);}
  else startMusic();
  renderMusicUi();
}
function showAppearance(){
  const seg=(key,options,value)=>`<div class="seg">${options.map(([v,label])=>`<label><input type="radio" name="${key}" value="${v}" ${v===value?'checked':''}><span>${label}</span></label>`).join('')}</div>`;
  const check=(key,on,label,description,disabled=false)=>`<label class="rule-check"><input type="checkbox" name="${key}" ${on?'checked':''} ${disabled?'disabled':''}><span><strong>${label}</strong><small>${description}</small></span></label>`;
  openModal(t('Settings','Ayarlar'),`<p class="modal-intro">${t('These choices change your view only. Your friends keep theirs.','Bu seçimler yalnızca senin görünümünü değiştirir.')}</p><form id="appearance-form"><div class="settings-grid"><div class="field">${t('Language','Dil')}${seg('lang',[['en','English'],['tr','Türkçe']],lang)}</div><div class="field span">${t('Time of day','Günün saati')}${seg('theme',[['system',t('Browser','Tarayıcı')],['light',t('Day','Gündüz')],['dark',t('Night','Gece')],['istanbul',t('Istanbul','İstanbul')]],theme)}<small class="seg-note" data-time-note>${esc(timeNote(theme))}</small></div><div class="field">${t('Game speed','Oyun hızı')}${seg('speed',[['normal',t('Normal','Normal')],['fast',t('Fast','Hızlı')]],speed)}</div><div class="field">${t('Scenery','Sahne')}${seg('scenery',Object.entries(SCENERY).map(([id,o])=>[id,t(...o.name)]),scenery)}</div><label class="field">${t('Tabletop','Masa örtüsü')}<select name="palette"><option value="auto" ${palette==='auto'?'selected':''}>${t('Linen by day, midnight felt by night','Gündüz keten, gece lacivert çuha')}</option><option value="stone" ${palette==='stone'?'selected':''}>${t('Walnut table','Ceviz masa')}</option><option value="bosphorus" ${palette==='bosphorus'?'selected':''}>${t('Bosphorus felt','Boğaz çuhası')}</option><option value="terracotta" ${palette==='terracotta'?'selected':''}>${t('Light oak','Açık meşe')}</option></select></label><div class="field span">${t('City models','Şehir modelleri')}${seg('city',[['full',t('Full','Tam')],['balanced',t('Balanced','Dengeli')],['landmarks',t('Landmarks only','Yalnız simgeler')],['off',t('Off','Kapalı')]],cityDetail)}<small class="seg-note">${t('The buildings, trees, roads, railways and trains, landmarks and bridges on the map. Full draws them all; Balanced the main roads and fewer houses and trees; Landmarks only keeps the highways, railways and trains. Fewer run smoother on slower devices.','Haritadaki binalar, ağaçlar, yollar, demiryolları ve trenler, simge yapılar ve köprüler. Tam hepsini çizer; Dengeli ana yolları, daha az ev ve ağacı; Yalnız simgeler otoyolları, demiryollarını ve trenleri bırakır. Azaltmak yavaş cihazlarda daha akıcı çalışır.')}</small></div></div>${check('relief',relief,t('Hills on the map','Haritada tepeler'),t('Istanbul’s hills and valleys rise from the map, at a lower height than in life. Switch off for a flat map on slower devices.','İstanbul’un tepeleri ve vadileri haritadan yükselir, gerçeğinden alçak. Yavaş cihazlarda düz harita için kapat.'))}${check('windowView',windowView,t('View from the windows','Pencereden manzara'),t('The Bosphorus and the Asian shore in 3D outside the room. Switch off to keep only the sky and the sea on slower devices.','Odanın dışında 3B Boğaz ve Anadolu yakası. Yavaş cihazlarda yalnız gökyüzü ve deniz kalsın diye kapat.'))}${check('lively',lively,t('Living city','Canlı şehir'),t('Moving water and ferries on the Bosphorus. Switch off to save battery.','Boğaz’da hareketli su ve vapurlar. Pil tasarrufu için kapat.'))}${check('sound',sound,t('Sound','Ses'),t('Dice, coins and cards, over wind, sea and gulls on the Bosphorus.','Zar, para ve kart sesleri; arkada Boğaz’ın rüzgârı, denizi ve martıları.'))}<div class="vols" role="group" aria-label="${t('Volume','Ses düzeyi')}">${Object.keys(VOLUMES).map(key=>`<label class="vol"><span>${t(...VOLUMES[key])}</span><input type="range" class="range" min="0" max="100" step="5" value="${volume[key]}" data-volume="${key}" style="--v:${volume[key]}%" ${key==='voice'&&!speech?'disabled':''}><output>${volume[key]}</output></label>`).join('')}</div>${musicRow()}${check('ttsChat',ttsChat,t('Read chat aloud','Sohbeti sesli oku'),t('Each player gets their own voice. Natural voices are used when your device has them.','Her oyuncunun kendi sesi olur. Cihazında varsa doğal sesler kullanılır.'),!speech)}${check('ttsPlay',ttsPlay,t('Announce the play','Oyunu sesli anlat'),t('A narrator reads rolls, cards, purchases and rent as they happen.','Anlatıcı zarları, kartları, alımları ve kiraları olduğu anda okur.'),!speech)}${check('reduced',reduceMotion,t('Reduce motion','Hareketi azalt'),t('Skip dice and piece animations. Your system preference is also respected.','Zar ve taş animasyonlarını atla. Sistem tercihin de dikkate alınır.'))}<div class="keys"><kbd>Space</kbd><span>${t('Roll, buy, or end your turn','Zar at, satın al veya sırayı devret')}</span><kbd>B</kbd><span>${t('Buy','Satın al')} · <kbd>A</kbd> ${t('auction','artırma')} · <kbd>R</kbd> ${t('refuse','reddet')} · <kbd>T</kbd> ${t('trade','takas')}</span><kbd>D</kbd><span>${t('Deeds','Tapular')} · <kbd>L</kbd> ${t('log','günlük')} · <kbd>C</kbd> ${t('chat','sohbet')} · <kbd>S</kbd> ${t('sip','yudumla')} · <kbd>K</kbd> ${t('tea or coffee','çay ya da kahve')}</span><kbd>V</kbd><span>${t('Camera','Kamera')} · <kbd>M</kbd> ${t('sound','ses')} · <kbd>H</kbd> ${t('minimize','küçült')} · <kbd>Esc</kbd> ${t('close','kapat')}</span><kbd>P</kbd><span>${t('Play or pause the music','Müziği çal veya duraklat')} · <kbd>N</kbd> ${t('next track','sonraki parça')}</span></div><button type="submit" class="button primary wide">${t('Save','Kaydet')}</button></form>${sceneBackend?`<p class="small-muted">${t('Renderer','Çizim')}: ${esc(sceneBackend)}</p>`:''}`);
}
// Chat lines and emotes: logged, shown above the speaker's character with a matching face, and read aloud.
function showReaction(event){
  const mine=!local&&event.playerId===session?.playerId,seed=Math.max(0,state?.players.findIndex(p=>p.id===event.playerId)??0);
  if(event.reaction==='tea'){
    // A sip of tea or coffee (or a fresh one once it is empty): seen at the player's place, or said over their piece.
    const done=scene?.ready?scene.sip(event.playerId):{kind:'sip',drink:drinksOf(latest)[event.playerId]??'tea',seen:false},coffee=done.drink==='coffee';
    sounds.play(done.kind==='refill'?(coffee?'serve':'pour'):'sip');
    if(!done.seen)scene?.say(event.playerId,done.kind==='refill'?(coffee?t('Gets a fresh coffee','Taze kahve gelir'):t('Pours a fresh tea','Taze çay koyar')):(coffee?t('Sips coffee','Kahvesini yudumlar'):t('Sips tea','Çayını yudumlar')),1600,false);
    return;
  }
  if(event.reaction==='chat'){
    chatLog.push({playerId:event.playerId,text:event.text,at:Date.now()});sounds.play('chat');
    scene?.say(event.playerId,event.text,Math.min(9000,Math.max(2000,900+event.text.length*60)));
    if(ttsChat&&!mine)speak(event.text,{seed});
  } else {
    const emote=EMOTES[event.reaction];if(!emote)return;
    chatLog.push({playerId:event.playerId,text:t(emote[1],emote[2]),emote:true,at:Date.now()});
    if(scene?.ready){scene.express(event.playerId,emote[3],2400);scene.say(event.playerId,t(emote[1],emote[2]),1900,false);}
    else{const el=document.createElement('div');el.className='reaction-bubble';el.innerHTML=`<span>${esc(name(event.playerId))}<small>${t(emote[1],emote[2])}</small></span>`;$('reaction-layer').append(el);setTimeout(()=>el.remove(),2600);}
  }
  if(chatLog.length>80)chatLog=chatLog.slice(-60);
  renderChat();
}
// What everyone at the table drinks. In a room the roster is the latest word (a player may switch mid-game); a
// pass-and-play game keeps its own list; the players in the state are the fallback.
function drinksOf(shown){
  const out={};for(const p of shown?.players||[])out[p.id]=p.drink==='coffee'?'coffee':'tea';
  if(local)for(const id in localDrinks){if(id in out)out[id]=localDrinks[id];}
  else for(const p of session?.players||[])if(p.id in out)out[p.id]=p.drink==='coffee'?'coffee':'tea';
  return out;
}
const myDrink=()=>drinksOf(latest)[local?speakerId():session?.playerId]??profile.drink??'tea';
// A switch at any place is logged and said over the player, as the table swaps the glass for a cup; the only sound
// is the new one set down on its saucer.
function noteDrinks(now){
  for(const [id,kind] of Object.entries(now))if(shownDrinks[id]&&shownDrinks[id]!==kind){
    const text=kind==='coffee'?t('Switches to Turkish coffee','Türk kahvesine geçer'):t('Switches to tea','Çaya geçer');
    sounds.play('serve');scene?.say(id,text,1800,false);
    chatLog.push({playerId:id,text,emote:true,at:Date.now()});if(chatLog.length>80)chatLog=chatLog.slice(-60);
    setTimeout(renderChat);
  }
  shownDrinks=now;
}
async function switchDrink(){
  const id=local?speakerId():session?.playerId;if(!id||!latest)return;
  const next=myDrink()==='coffee'?'tea':'coffee';
  if(local){localDrinks[id]=next;updateScene(false);renderHud();renderStart();return;}
  profile={...profile,drink:next};save('omt-drink',next);
  try{await session.setDrink(next);}catch(err){notice(err.message);}
}
// In a pass-and-play game the person at the device speaks as the current human player.
const speakerId=()=>isBot(actor())?state.players.find(p=>!p.bot&&!p.bankrupt)?.id:actor();
async function toggleFullscreen(){
  try{if(document.fullscreenElement)await document.exitFullscreen();else await document.documentElement.requestFullscreen({navigationUI:'hide'});}
  catch{notice(t('Fullscreen is not available in this browser.','Bu tarayıcıda tam ekran kullanılamıyor.'));}
}
document.addEventListener('fullscreenchange',()=>{renderMenu();scene?.resize();});
const nextView=()=>{const views=SCENERY[scenery].views;return views[(views.indexOf(cameraMode)+1)%views.length];};
function setView(mode){cameraMode=mode;save('omt-camera',mode);scene?.setMode(mode);renderMenu();}
function toggleSound(){
  sound=!sound;save('omt-game-sound',sound?'on':'off');
  if(sound&&!volume.master)setVolume('master',80);
  sounds.configure({sound,night:night()});sounds.unlock();sounds.play('test');renderMenu();renderMusicUi();
}
// A slider moved: the level applies at once and is kept. Raising the master level switches sound on.
function setVolume(key,value){
  if(!(key in volume))return;
  volume[key]=percent(value);save('omt-vol-'+key,String(volume[key]));
  if(key==='master'&&volume.master>0&&!sound){sound=true;save('omt-game-sound','on');const box=document.querySelector('#appearance-form [name="sound"]');if(box)box.checked=true;renderMenu();}
  sounds.configure({sound,ambience:volume.ambience>0});sounds.setVolume(volume);sounds.unlock();
  document.querySelectorAll(`[data-volume="${key}"]`).forEach(el=>{if(el!==document.activeElement)el.value=volume[key];el.style.setProperty('--v',volume[key]+'%');const out=el.parentElement.querySelector('output');if(out)out.textContent=volume[key];});
  if(key==='music'||key==='master')renderMusicUi();
}
document.addEventListener('input',e=>{const el=e.target.closest?.('[data-volume]');if(el)setVolume(el.dataset.volume,el.value);});
// Letting go of a slider plays a sample at the new level.
document.addEventListener('change',e=>{
  const el=e.target.closest?.('[data-volume]');if(!el)return;
  if(el.dataset.volume==='voice')speak(t('Your turn','Sıra sende'),{seed:7});else if(el.dataset.volume!=='ambience'&&el.dataset.volume!=='music')sounds.play('test');
  if(el.closest('#hud-menu')){renderMenu();document.querySelector('#hud-menu [data-volume]')?.focus();}
  if(el.dataset.volume==='music')renderMusicUi();
});
// The host (or a player on their own) chooses the kinds of music. At least one stays on.
document.addEventListener('change',e=>{
  if(e.target.name!=='music-cat'||musicGuest())return;
  const ids=[...document.querySelectorAll('[name="music-cat"]:checked')].map(el=>el.value);
  if(!dj.setCategories(ids)){e.target.checked=true;notice(t('Keep at least one kind of music on.','En az bir müzik türü açık kalmalı.'));return;}
  save('omt-music-cats',ids.join(','));
});
// Open a drawer, or close it when it is already showing the same thing.
function openDrawer(kind,who=null,keep=false){
  if(!game())return;
  if(!keep&&drawer===kind&&(kind!=='deeds'||(drawerPlayer||null)===who))drawer=null;else{drawer=kind;drawerPlayer=who;}
  renderDrawer();
}
const startLocal=players=>{local=true;session=null;statusText='';installState(createGame(players,pendingRules));};
// A computer player for an online room: a free piece and color, and one of the ready-made outfits.
const BOT_NAMES=['Tombili','Pamuk','Duman','Zeytin','Fıstık','Boncuk'];
function botProfile(){
  const taken=key=>new Set(state.players.map(p=>p[key])),look=BLOB_PRESETS[Math.floor(Math.random()*BLOB_PRESETS.length)];
  return {name:BOT_NAMES.find(n=>!taken('name').has(n))||'Bot',token:TOKEN_OPTIONS.find(o=>!taken('token').has(o.id))?.id||'cat',color:colors.find(c=>!taken('color').has(c))||colors[0],finish:'enamel',body:look.body,hat:look.hat,glasses:look.glasses,neck:look.neck,badge:look.badge};
}
document.addEventListener('click',async e=>{
  sounds.unlock();
  // On a narrow window a click anywhere else closes the menu; its camera and sound rows keep it open.
  if(menuOpen&&narrow.matches&&!e.target.closest('[data-action="toggle-menu"],.menu-body [data-action="cycle-view"],.menu-sound'))setTimeout(()=>{menuOpen=false;renderMenu();});
  const camera=e.target.closest('[data-camera]');if(camera){const c=camera.dataset.camera;if(c==='look')scene?.lockLook(!lookLocked);else if(c==='reset')scene?.resetCamera();else if(c==='left'||c==='right')scene?.rotate(c==='left'?-.35:.35);else scene?.zoom(c==='in'?1:-1);return;}
  const preset=e.target.closest('[data-preset]');if(preset){fillRulesForm(RULE_PRESETS[preset.dataset.preset]);document.querySelectorAll('[data-preset]').forEach(b=>b.classList.toggle('selected',b===preset));return;}
  const reaction=e.target.closest('[data-reaction]');if(reaction){try{if(local)showReaction({playerId:speakerId(),reaction:reaction.dataset.reaction});else await session.react(reaction.dataset.reaction);}catch(err){notice(err.message);}return;}
  const space=e.target.closest('[data-inspect]');if(space){selected=Number(space.dataset.inspect);inspecting=true;renderDeed();updateScene(false);return;}
  const b=e.target.closest('[data-action]');if(!b||b.disabled)return;e.preventDefault();const a=b.dataset.action;
  if(a==='toggle-menu'){if(drawer){drawer=null;menuOpen=true;renderDrawer();}else menuOpen=!menuOpen;if(!narrow.matches)save('omt-menu',menuOpen?'open':'closed');renderMenu();return;}
  if(a==='dock-min'){toggleDock();return;}
  if(a==='drink'){await switchDrink();return;}
  if(a==='sip'){try{if(local)showReaction({playerId:speakerId(),reaction:'tea'});else await session.react('tea');}catch(err){notice(err.message);}return;}
  if(a==='toggle-chat'){chatOpen=!chatOpen;renderChat();$('chat-input')?.focus();return;}
  if(a==='close-deed'){inspecting=false;renderDeed();updateScene(false);return;}
  if(a==='close-drawer'){drawer=null;renderDrawer();return;}
  if(a==='drawer'){openDrawer(b.dataset.drawer,null,b.dataset.open!==undefined);return;}
  if(a==='player'){openDrawer('deeds',b.dataset.player);return;}
  if(a==='ledger-player'){drawerPlayer=b.dataset.player;renderDrawer();return;}
  if(a==='cycle-view'){setView(nextView());return;}
  if(a==='toggle-sound'){toggleSound();return;}
  if(a==='music'){showMusic();return;}
  if(a==='music-play'){toggleMusic();return;}
  if(a==='music-skip'){skipMusic();return;}
  if(a==='music-mute'){muteMusic();return;}
  if(a==='music-vote'){castVote(b.dataset.choice);return;}
  if(a==='how-to'){openModal(t('How to play','Nasıl oynanır'),rules());return;}
  if(a==='resume'){try{const saved=JSON.parse(read(LOCAL_SAVE,'null'));if(saved?.version!==STATE_VERSION||!Array.isArray(saved.players)||!saved.players[saved.turn])throw 0;local=true;session=null;statusText='';installState(saved);}catch{forget(LOCAL_SAVE);local=false;state=null;latest=null;render();notice(t('That saved game could not be opened.','Kayıtlı oyun açılamadı.'));}return;}
  if(a==='quick'){localCount=4;localBots=[false,true,true,true,false,false];localNames[0]||=clipName(draftName);startLocal(localPlayers());return;}
  if(a==='rematch'){startLocal(state.players.map(({id,name:label,token:piece,color,finish,body,hat,glasses,neck,badge,bot})=>({id,name:label,token:piece,color,finish,body,hat,glasses,neck,badge,bot})));return;}
  if(a==='cancel-connect'){const pending=session;session=null;pending?.leave(false);state=null;latest=null;busy=false;statusText='';musicHandover();render();return;}
  if(['home','join','local'].includes(a)){if(busy)return;screen=a;applyPreferences();renderStart();updateScene(false);return;}
  if(animationBusy&&['review-trade','sell-group-confirm','bankrupt-confirm','trade'].includes(a))return;
  if(a==='fullscreen'){await toggleFullscreen();return;}
  if(a==='toggle-tts'){ttsChat=!ttsChat;save('omt-tts-chat',ttsChat?'on':'off');if(!ttsChat)speech?.cancel();renderChat();return;}
  if(a==='house-rules'){showHouseRules();return;}if(a==='appearance'){showAppearance();return;}if(a==='customize'){showCustomization(b.dataset.profileIndex===undefined?null:Number(b.dataset.profileIndex));return;}
  if(a==='copy'){await copyInvite();return;}
  if(a==='start'){try{await session.startGame();}catch(err){notice(err.message);}return;}
  if(a==='add-bot'){try{await session.addBot(botProfile());}catch(err){notice(err.message);}return;}
  if(a==='kick'){try{session.kick(b.dataset.player);}catch(err){notice(err.message);}return;}
  if(a==='leave-confirm'){openModal(t('Leave the table?','Masadan ayrıl?'),local?`<p>${t('Your game is saved on this device. You can pick it up again from the start screen.','Oyunun bu cihazda kayıtlı. Başlangıç ekranından devam edebilirsin.')}</p><div class="button-row">${button(t('Save and leave','Kaydet ve çık'),'leave-keep','primary')}${button(t('End this game','Oyunu bitir'),'leave','danger')}</div>`:`<p>${session?.isHost?t('You are the host. Leaving will end this room for everyone.','Oda sahibisin. Ayrılınca oda herkes için kapanır.'):t('Your current game will close on this device.','Bu cihazdaki oyundan ayrılacaksın.')}</p>${button(t('Leave table','Masadan ayrıl'),'leave','danger wide')}`);return;}
  if(a==='leave'||a==='leave-keep'){leave(a==='leave-keep');return;}
  if(a==='bankrupt-confirm'){openModal(t('Declare bankruptcy?','İflas et?'),`<p>${t('You will leave this game and your assets will settle your debt. Sell buildings or mortgage deeds first if you want to keep playing.','Bu oyundan elenirsin; varlıkların borcuna karşılık kullanılır. Devam etmek için önce bina satabilir veya ipotek yapabilirsin.')}</p>${button(t('Declare bankruptcy','İflas et'),'BANKRUPT','danger wide')}`);return;}
  if(a==='trade'){showTrade(b.dataset.target);return;}if(a==='review-trade'){reviewTrade();return;}
  if(a==='bid-quick'){await act({type:'BID',amount:Number(b.dataset.amount)});return;}
  if(a==='sell-group-confirm'){const i=Number(b.dataset.property),group=GROUPS[BOARD[i].group].spaces,total=group.reduce((sum,x)=>sum+propertyState(x).houses*BOARD[x].buildCost/2,0);openModal(t('Sell every building in this group?','Bu gruptaki tüm binalar satılsın mı?'),`<p>${group.map(x=>esc(BOARD[x].name)).join(', ')}.</p><p>${t(`The bank pays you ${cash(total)}. You keep the deeds; their rents return to the undeveloped rate.`,`Banka sana ${cash(total)} öder. Tapular sende kalır; kiralar binasız tutara döner.`)}</p>${button(t(`Sell buildings for ${cash(total)}`,`Binaları ${cash(total)} karşılığı sat`),'SELL_GROUP','wide',false,`data-property="${i}"`)}`);return;}
  const action={type:a};if(b.dataset.property)action.property=Number(b.dataset.property);if(b.dataset.choice)action.choice=b.dataset.choice;if(b.dataset.trade)action.tradeId=b.dataset.trade;
  const override=local&&['ACCEPT_TRADE','REJECT_TRADE'].includes(a)?state.trade.toId:undefined;
  if(await act(action,override))if(['ACCEPT_TRADE','REJECT_TRADE','CANCEL_TRADE','BANKRUPT','SELL_GROUP'].includes(a))$('modal').close();
});
document.addEventListener('submit',async e=>{
  e.preventDefault();
  if(e.target.id==='rules-form'){try{const form=e.target,value=Object.fromEntries(Object.keys(DEFAULT_RULES).map(k=>{const el=form.elements.namedItem(k);return[k,el.type==='checkbox'?el.checked:typeof DEFAULT_RULES[k]==='string'?el.value:Number(el.value)];}));const normalized=normalizeRules(value);if(state?.kind==='lobby')await session.setRules(normalized);else pendingRules=normalized;$('modal').close();render();notice(t('House rules saved.','Ev kuralları kaydedildi.'));}catch(err){notice(err.message);}return;}
  if(e.target.id==='chat-form'){const input=$('chat-input'),text=input.value.trim();if(!text)return;try{if(local)showReaction({playerId:speakerId(),reaction:'chat',text:text.replace(/\s+/g,' ').slice(0,200)});else await session.chat(text);input.value='';}catch(err){notice(err.message);}return;}
  if(e.target.id==='profile-form'){try{const form=e.target,field=key=>form.elements.namedItem(key).value,{name:_,...value}=sanitizeProfile({...(profileTarget!==null?localProfiles[profileTarget]:profile),token:field('pawn'),color:field('color'),finish:field('finish')});if(profileTarget!==null)localProfiles[profileTarget]=value;else{profile=value;save('omt-pawn',profile.token);save('omt-pawn-color',profile.color);save('omt-finish',profile.finish);save('omt-body',profile.body);save('omt-hat',profile.hat);save('omt-glasses',profile.glasses);save('omt-neck',profile.neck);save('omt-badge',profile.badge);if(state?.kind==='lobby')await session.updateProfile(value);}$('modal').close();render();}catch(err){notice(err.message);}return;}
  if(e.target.id==='appearance-form'){
    const field=key=>e.target.elements.namedItem(key);
    lang=field('lang').value;theme=field('theme').value;speed=field('speed').value;palette=field('palette').value;scenery=SCENERY[field('scenery').value]?field('scenery').value:scenery;lively=field('lively').checked;relief=field('relief').checked;windowView=field('windowView').checked;sound=field('sound').checked;reduceMotion=field('reduced').checked;ttsChat=field('ttsChat').checked;ttsPlay=field('ttsPlay').checked;cityDetail=CITY_DETAILS.includes(field('city').value)?field('city').value:cityDetail;
    save('omt-lang',lang);saveTheme();save('omt-game-speed',speed);save('omt-board-palette',palette);save('omt-scenery',scenery);save('omt-game-lively',lively?'on':'off');save('omt-relief',relief?'on':'off');save('omt-window-view',windowView?'on':'off');save('omt-game-sound',sound?'on':'off');save('omt-game-motion',reduceMotion?'reduced':'system');save('omt-tts-chat',ttsChat?'on':'off');save('omt-tts-play',ttsPlay?'on':'off');save('omt-city-detail',cityDetail);
    if(!SCENERY[scenery].views.includes(cameraMode))setView('board');
    sounds.configure({sound,ambience:volume.ambience>0,night:night()});sounds.unlock();sounds.play('test');if(!ttsChat&&!ttsPlay)speech?.cancel();$('modal').close();render();return;
  }
  if(e.target.id==='online-form'){await connect();}
  if(e.target.id==='local-form')startLocal(localPlayers());
  if(e.target.id==='bid-form')await act({type:'BID',amount:Number($('bid-amount').value)});
  if(e.target.id==='trade-form'){const action={type:'OFFER_TRADE',targetId:$('trade-target').value,giveCash:Number($('give-cash').value),receiveCash:Number($('receive-cash').value),giveProperties:[...e.target.querySelectorAll('[name="give"]:checked')].map(x=>Number(x.value)),receiveProperties:[...e.target.querySelectorAll('[name="receive"]:checked')].map(x=>Number(x.value)),giveCards:Number($('give-cards')?.value||0),receiveCards:Number($('receive-cards')?.value||0)};if(await act(action))$('modal').close();}
});
document.addEventListener('input',e=>{if(e.target.id==='give-cash'||e.target.id==='receive-cash')tradeTotals();if(e.target.id==='player-name')draftName=e.target.value;if(e.target.id==='room-code')draftCode=e.target.value;if(e.target.dataset.localName!==undefined)localNames[Number(e.target.dataset.localName)]=e.target.value;if(e.target.id==='player-name'||e.target.dataset.localName!==undefined)updateScene(false);});
document.addEventListener('change',e=>{
  if(e.target.name==='theme'&&e.target.closest('#appearance-form')){const note=document.querySelector('[data-time-note]');if(note)note.textContent=timeNote(e.target.value);}
  if(e.target.id==='local-count'){localCount=Number(e.target.value);renderStart();updateScene(false);}
  if(e.target.dataset.localBot!==undefined){localBots[Number(e.target.dataset.localBot)]=e.target.checked;renderStart();updateScene(false);}
  if(e.target.id==='trade-target'){const other=player(e.target.value);$('receive-deeds').innerHTML=tradeChecks(e.target.value,'receive');$('their-cash').textContent=`${t('they have','onda')} ${cash(other?.cash)}`;$('receive-cash').max=other?.cash||0;}
  if(e.target.closest('#trade-form'))tradeTotals();
  if(e.target.closest('#profile-form')){const form=$('profile-form'),preview=form.querySelector('.customization-preview');preview.style.color=form.elements.namedItem('color').value;preview.querySelector('svg').outerHTML=pawnIcon(form.elements.namedItem('pawn').value);}
});
// Keyboard: Space plays the main move; letters open the tools. Typing in a field is left alone.
document.addEventListener('keydown',e=>{
  if(e.defaultPrevented||e.ctrlKey||e.metaKey||e.altKey||$('modal').open)return;
  if(e.key==='Escape'){if(menuOpen&&narrow.matches){menuOpen=false;renderMenu();}else if(inspecting){inspecting=false;renderDeed();updateScene(false);}else if(drawer){drawer=null;renderDrawer();}else if(chatOpen){chatOpen=false;renderChat();}return;}
  if(/^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName)||!game())return;
  const key=e.key.toLowerCase(),press=selector=>{const el=document.querySelector(selector);if(el&&!el.disabled){e.preventDefault();el.click();}};
  if(key===' '||key==='enter'){if(!e.target.closest('button,a'))press('#dock [data-primary]');}
  else if(key==='b')press('#dock [data-action="BUY"]');
  else if(key==='a')press('#dock [data-action="AUCTION"]');
  else if(key==='r')press('#dock [data-action="REFUSE"]');
  else if(key==='p')press('#hud-music [data-action="music-play"]');
  else if(key==='n')press('#hud-music [data-action="music-skip"]');
  else if(key==='t')press('.dock-tools [data-action="trade"]');
  else if(key==='s')press('.dock-tools [data-action="sip"]');
  else if(key==='k')press('.dock-tools [data-action="drink"]');
  else if(key==='d')openDrawer('deeds');
  else if(key==='l')openDrawer('log');
  else if(key==='v')setView(nextView());
  else if(key==='m')toggleSound();
  else if(key==='h'&&game())toggleDock();
  else if(key==='c'){e.preventDefault();$('chat-input')?.focus();}
});
$('close-modal').addEventListener('click',()=>$('modal').close());
$('modal').addEventListener('click',e=>{if(e.target===$('modal')){const r=$('modal').getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)$('modal').close();}});
window.addEventListener('beforeunload',e=>{if(game()&&!local&&state.phase!=='finished'){e.preventDefault();e.returnValue='';}});
window.addEventListener('resize',()=>{updateScene(false);fitNames();});
// The time of day can turn while the game is open: the browser's theme switches, or the sun rises or sets over Istanbul.
function syncTimeOfDay(){if(night()===shownNight)return;applyPreferences();sounds.configure({night:shownNight});updateScene(false);}
systemTheme.addEventListener('change',syncTimeOfDay);setInterval(syncTimeOfDay,30000);document.addEventListener('visibilitychange',()=>{if(!document.hidden)syncTimeOfDay();});
systemMotion.addEventListener('change',()=>render());
speech?.getVoices(); // Chrome loads its voice list lazily.
if(draftCode)screen='join';render();ensureScene();
