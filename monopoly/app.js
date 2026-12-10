import { BOARD, GROUPS, spaceLabel, cardText } from './board.js?v=20261210-1';
import { STATE_VERSION, createGame, applyAction, calculateRent, netWorth } from './engine.js?v=20261210-1';
import { RoomSession } from './network.js?v=20261210-1';
import { DEFAULT_RULES, RULE_PRESETS, RULE_CHOICES, normalizeRules } from './rules.js?v=20261210-1';
import { chooseAction } from './ai.js?v=20261210-1';
import { TOKEN_OPTIONS, PLAYER_COLORS, FINISHES, BLOB_COLORS, HATS, GLASSES, NECKWEAR, BADGES, BLOB_PRESETS, sanitizeProfile } from './cosmetics.js?v=20261210-1';
import { pawnIcon, TableSounds, eventTimeline } from './graphics.js?v=20261210-1';

const $ = (id) => document.getElementById(id);
const esc = (value) => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const read = (key, fallback) => { try { return localStorage.getItem(key) || fallback; } catch { return fallback; } };
const save = (key, value) => { try { localStorage.setItem(key, value); } catch {} };
const LOCAL_SAVE = 'omt-monopoly-local';
const forget = key => { try { localStorage.removeItem(key); } catch {} };
let lang = read('omt-lang', navigator.language.startsWith('tr') ? 'tr' : 'en');
let theme = read('omt-theme','system');
// latest is the authoritative game; state is what the panels show, which trails latest while a move replays.
let state = null, latest = null, session = null, local = false, selected = 1, busy = false, screen = 'home', noticeTimer, displayedTradeId = null;
let draftName = read('omt-player-name',''), draftCode = new URLSearchParams(location.hash.slice(1)).get('room') || '', localCount = 2;
let localNames = ['', '', '', '', '', ''], localBots = [false, false, false, false, false, false];
let replayTimers = [], botTimer = null, sceneBackend = '', chatLog = [], cashFlash = {}, lookLocked = false;
const colors = PLAYER_COLORS;
let profile=sanitizeProfile({token:read('omt-pawn','ferry'),color:read('omt-pawn-color',colors[0]),finish:read('omt-finish',''),body:read('omt-body',''),hat:read('omt-hat','none'),glasses:read('omt-glasses','none'),neck:read('omt-neck','bowtie'),badge:read('omt-badge','none')});
let localProfiles=TOKEN_OPTIONS.map((p,i)=>({token:p.id,color:colors[i%colors.length],finish:FINISHES[i%FINISHES.length],...(({id,...look})=>look)(BLOB_PRESETS[i%BLOB_PRESETS.length])}));
let pendingRules={...DEFAULT_RULES},palette=read('omt-board-palette','stone'),cameraMode=read('omt-camera','orbit')==='seat'?'seat':'orbit';
let sound=read('omt-game-sound','off')==='on',reduceMotion=read('omt-game-motion','system')==='reduced';
let ttsChat=read('omt-tts-chat','on')==='on',ttsPlay=read('omt-tts-play','off')==='on';
let scene=null,scenePromise=null,sceneFailed=false,animationBusy=false,motionTimer=null,profileTarget=null;
const systemMotion=matchMedia('(prefers-reduced-motion: reduce)'),systemTheme=matchMedia('(prefers-color-scheme: dark)');
const motionOff=()=>reduceMotion||systemMotion.matches;
const sounds=new TableSounds({sound});
// Expressions a player can pull from the chat panel: symbol, label, and the face their character makes.
const EMOTES={wave:['👋','Hello','Merhaba','wave'],gg:['👏','Well played','İyi oyundu','happy'],laugh:['😂','Ha!','Ha!','laugh'],wow:['😮','Wow','Vay','surprised'],lucky:['🍀','Lucky','Şanslı','happy'],think:['🤔','Hmm…','Hmm…','think'],sad:['😢','Oh no','Eyvah','sad'],angry:['😠','Grr','Hıh','angry']};
// When, within each event's playing time, its caption appears and the panels catch up (0 = start, 1 = end).
const REVEAL={roll:.95,card:.46,move:1,pay:.65,buy:.85};
const activeRules=()=>state?.settings || pendingRules;
const t = (en,tr) => lang === 'tr' ? tr : en;
const cash = (value) => '₺' + Number(value || 0).toLocaleString('en-US');
const game = () => state && state.kind !== 'lobby';
const current = () => game() ? state.players[state.turn] : null;
const actor = () => local ? (state?.debt?.playerId || state?.auction?.bidderId || current()?.id) : session?.playerId;
const me = () => state?.players.find(p => p.id === actor());
const player = id => state?.players.find(p => p.id === id);
const name = id => player(id)?.name || t('Bank','Banka');
const isBot = id => local && !!player(id)?.bot;
const canTurn = () => game() && actor() === current()?.id && !current()?.bankrupt && !isBot(actor());
const award = () => (activeRules().salary || 0) * (activeRules().doubleSalaryOnGo ? 2 : 1);
const deckName = deck => deck === 'chance' ? t('Opportunity','Fırsat') : t('City Fund','Şehir Fonu');
const activeId = () => state?.debt?.playerId || state?.auction?.bidderId || current()?.id;
const button = (label, action, cls='', disabled=false, extra='') => `<button type="button" class="button ${cls}" data-action="${action}" ${disabled || ((busy||animationBusy)&&/^[A-Z_]+$/.test(action)) ? 'disabled' : ''} ${extra}>${label}</button>`;
const panel = (title, body, extra='') => `<section class="panel"><div class="panel-title"><h2>${title}</h2>${extra}</div>${body}</section>`;
const token = (p,active=false) => `<span class="token sculpted-token ${active ? 'current' : ''}" data-player="${esc(p.id)}" style="--token:${esc(p.color)}" title="${esc(p.name)}">${pawnIcon(p.token)}<small>${state?.players.indexOf(p)+1 || '·'}</small></span>`;
const copy = {home:['home','ana sayfa'],projects:['projects','projeler'],games:['games','oyunlar'],gamesTitle:['Games','Oyunlar'],resume:['resume','özgeçmiş'],siteLabel:['Site navigation','Site gezinme'],languageLabel:['Language','Dil'],themeLabel:['Color theme','Renk teması'],howTo:['how to play ↗','nasıl oynanır ↗'],table:['ISTANBUL / THE TABLE','İSTANBUL / OYUN MASASI'],boardHint:['Select a space to inspect its deed.','Tapuyu incelemek için bir kare seç.'],footer:['A property game, made for friends.','Arkadaşlar için bir emlak oyunu.']};
const rules = () => {
  const r=activeRules();
  return `<p>${t('Buy your way around Istanbul. Collect districts, build on complete color sets, and be the last player who has not gone bankrupt.','İstanbul sokaklarında mülk al. Aynı renkteki semtleri topla, binalar inşa et ve iflas etmeden kalan son oyuncu ol.')}</p><p class="small-muted">${t(`This table uses ${ruleName()} rules. The amounts below match this table.`,`Bu masada ${ruleName()} kuralları geçerli. Aşağıdaki tutarlar bu masaya aittir.`)}</p><ol class="rules-list">
<li>${t(`Everyone starts with ${cash(r.startingCash)}. Roll two dice; collect ${cash(r.salary)} when passing START.`,`Herkes ${cash(r.startingCash)} ile başlar. İki zar at; Başlangıç’tan geçerken ${cash(r.salary)} al.`)} ${r.doubleSalaryOnGo?t(`Landing exactly on START pays ${cash(r.salary*2)} instead, including START cards.`,`Tam Başlangıç’a gelince ${cash(r.salary*2)} alırsın; Başlangıç’a götüren kartlar da buna dahildir.`):t('Landing exactly on START pays the same salary, including START cards.','Tam Başlangıç’a gelince aynı geliri alırsın; Başlangıç’a götüren kartlar da buna dahildir.')} ${t('Doubles give another roll. Three doubles in one turn send you to Detour.','Çift zar tekrar oynatır. Bir turda üç çift zar seni Sapak’a gönderir.')}</li>
<li>${r.auctions?t('Buy an unowned property or send it to auction. Everyone can bid, including the player who declined it. Once you pass, you leave that auction.','Sahipsiz mülkü satın al veya açık artırmaya çıkar. Almayı reddeden oyuncu dahil herkes teklif verebilir. Pas geçen oyuncu o artırmaya geri dönemez.'):t('Buy an unowned property or skip the purchase. Auctions are off, so a declined property stays with the bank.','Sahipsiz mülkü satın al veya satın almadan geç. Açık artırma kapalı; reddedilen mülk bankada kalır.')}</li>
<li>${t(`Pay rent to the owner when you land on their property. This table applies ${r.rentMultiplier}× rent to districts, stations, and utilities, rounded up to a whole lira.`,`Başkasının mülküne gelirsen kira ödersin. Bu masada semt, istasyon ve hizmet kiralarına ${r.rentMultiplier}× çarpan uygulanır; sonuç tam liraya yukarı yuvarlanır.`)} ${t('A complete color set doubles undeveloped rent before rounding and allows building: four houses, then a hotel.','Tam renk grubu, binasız kirayı yuvarlamadan önce ikiye katlar ve inşaata izin verir: dört ev, ardından otel.')} ${r.evenBuilding?t('Build and sell evenly across the color set.','Renk grubunda binaları eşit şekilde inşa et ve sat.'):t('You may build and sell in any order across the color set.','Renk grubundaki binaları istediğin sırayla inşa edebilir ve satabilirsin.')}</li>
<li>${t('Select a deed to build, sell buildings, mortgage, or lift a mortgage on your turn. Own a complete unmortgaged color set before building. Sell all its buildings before mortgaging a deed. Mortgaged properties earn no rent.','Sıra sendeyken tapuyu seçerek bina yap, bina sat, ipotek koy veya kaldır. İnşaat için renk grubunun tamamına sahip ol ve tüm ipotekleri kaldır. Bir tapuyu ipotek etmeden önce grubun tüm binalarını sat. İpotekli mülk kira kazandırmaz.')}</li>
<li>${t('Opportunity and City Fund are shuffled 16-card decks. A used card goes back under its deck; a Detour pass stays with you until you use it or trade it.','Fırsat ve Şehir Fonu karıştırılmış 16 kartlık destelerdir. Kullanılan kart destenin altına döner; Sapak kartı kullanana veya takas edene kadar sende kalır.')} ${r.incomeTax==='choice'?t(`On City Tax choose: pay ${cash(200)} or 10% of your net worth (cash, deed prices and buildings).`,`Şehir Vergisi’nde seç: ${cash(200)} öde veya net değerinin %10’unu (para, tapu fiyatları ve binalar).`):t(`City Tax is a flat ${cash(200)}.`,`Şehir Vergisi sabit ${cash(200)}.`)}</li>
<li>${t('Trade cash, properties and Detour passes with another player on your turn. They must accept the exact offer. Properties in a developed color set cannot be traded. A mortgaged deed keeps its mortgage, and its new owner pays the bank 10% interest straight away.','Sıra sendeyken diğer oyuncularla para, mülk ve Sapak kartı takası yap. Karşı taraf aynı teklifi kabul etmelidir. Binalı renk grubundaki mülkler takas edilemez. İpotekli tapu ipoteğiyle el değiştirir; yeni sahibi bankaya hemen %10 faiz öder.')}</li>
<li>${r.bail===0?t('In Detour, leave for free before rolling or try for doubles. Your third failed attempt releases you for free and you move by that roll.','Sapak’tayken zar atmadan ücretsiz çık veya çift zar dene. Üçüncü başarısız denemede ücretsiz çıkar, attığın zar kadar ilerlersin.'):t(`In Detour, pay ${cash(r.bail)} before rolling, use a release card, or try for doubles. On the third failed attempt, pay ${cash(r.bail)} before moving by that roll.`,`Sapak’tayken zar atmadan ${cash(r.bail)} öde, çıkış kartı kullan veya çift zar dene. Üçüncü başarısız denemede ${cash(r.bail)} ödeyip attığın zar kadar ilerlersin.`)} ${r.jailRent?t('Owners on a Detour still collect rent.','Sapak’taki mülk sahipleri kira almaya devam eder.'):t('Owners on a Detour collect no rent.','Sapak’taki mülk sahipleri kira alamaz.')} ${t('If you owe more than you have, sell buildings, mortgage properties, or negotiate a trade to settle the debt; you can also declare bankruptcy.','Borcunu ödeyemiyorsan bina sat, mülk ipotek et veya takas yap; iflas da edebilirsin.')}</li>
${r.dealProperties||r.roundLimit?`<li>${r.dealProperties?t(`Short game: everyone is dealt ${r.dealProperties} random deeds at the start and pays the bank for them.`,`Kısa oyun: herkese başta rastgele ${r.dealProperties} tapu dağıtılır ve bedeli bankaya ödenir.`):''} ${r.roundLimit?t(`After ${r.roundLimit} rounds the player with the highest net worth wins.`,`${r.roundLimit} turdan sonra net değeri en yüksek oyuncu kazanır.`):''}</li>`:''}
</ol><p>${r.freeParkingPot?t('Paid board taxes feed the Tea Break pot. Landing on Tea Break collects and clears it. Card fees, repairs, and bail do not enter the pot; an unpaid tax enters only when paid.','Ödenen tahta vergileri Çay Molası kasasına gider. Çay Molası’na gelen kasayı alır ve kasa sıfırlanır. Kart ücretleri, onarım ve kefalet kasaya girmez; borç kalan vergi yalnızca ödendiğinde eklenir.'):t('Tea Break has no fee and pays nothing.','Çay Molası’nda ücret veya ödeme yoktur.')}</p><p class="small-muted">${t('The building supply is always limited to 32 houses and 12 hotels. If no houses are available to downgrade a hotel, you can still sell all buildings in its color group. All money is fictional.','Bina sayısı her zaman 32 ev ve 12 otelle sınırlıdır. Bir oteli evlere dönüştürmek için bankada yeterli ev yoksa renk grubundaki tüm binaları yine de satabilirsin. Para hayalidir.')}</p><p class="small-muted">${t('Online: 2–6 players. Share your room link only with friends. The host keeps the game open; refreshing or closing their tab ends the room. Guests can rejoin from the same browser tab. Connections use PeerJS’s shared signaling and relay services; some networks may block them. No account is needed.','Çevrimiçi: 2–6 oyuncu. Oda bağlantısını arkadaşlarınla paylaş. Oda sahibi sekmeyi açık tutmalı; yeniler veya kapatırsa oda sona erer. Misafirler aynı tarayıcı sekmesinden tekrar katılabilir. Bağlantılar PeerJS sinyalleşme ve aktarım hizmetlerini kullanır; bazı ağlar bunları engelleyebilir. Hesap gerekmez.')}</p>`;
};

function applyPreferences() {
  document.documentElement.lang = lang;
  document.title = `Istanbul Exchange · ${t('Games','Oyunlar')} · Ömer Tepe`;
  document.documentElement.style.colorScheme = theme === 'system' ? 'light dark' : theme;
  document.querySelectorAll('[data-lang]').forEach(b => b.classList.toggle('active',b.dataset.lang === lang));
  document.querySelectorAll('[data-theme]').forEach(b => { b.classList.toggle('active',b.dataset.theme === theme); b.textContent = ({system:t('system','sistem'),light:t('light','açık'),dark:t('dark','koyu')})[b.dataset.theme]; });
  document.querySelectorAll('[data-copy]').forEach(el => el.textContent = t(...copy[el.dataset.copy]));
  document.querySelectorAll('[data-copy-aria]').forEach(el => el.setAttribute('aria-label',t(...copy[el.dataset.copyAria])));
}
function notice(message) { clearTimeout(noticeTimer); $('notice').textContent = message; $('notice').hidden = false; noticeTimer = setTimeout(() => $('notice').hidden = true,6500); }
function openModal(title,content) { displayedTradeId=null; $('modal-title').textContent=title; $('modal-content').innerHTML=content; if (!$('modal').open) $('modal').showModal(); }
function propertyState(index) { return state?.properties?.[index] || {owner:null,houses:0,mortgaged:false}; }
function landing() {
  if (screen==='local') return `<div class="center-content"><div class="brand-mark">${t('PASS & PLAY','AYNI EKRANDA')}</div><h2 class="turn-title">${t('Gather around.','Bir araya gelin.')}</h2><p class="turn-detail">${t('Take turns on this device. Tick “Computer” to seat a computer player.','Bu cihazda sırayla oynayın. Bilgisayar oyuncusu için “Bilgisayar”ı işaretle.')}</p><form id="local-form"><label class="field">${t('Players','Oyuncular')}<select id="local-count">${[2,3,4,5,6].map(n=>`<option ${n===localCount?'selected':''}>${n}</option>`).join('')}</select></label><div class="local-players">${Array.from({length:localCount},(_,i)=>`<div class="local-player"><label class="field">${t('Player','Oyuncu')} ${i+1}<input data-local-name="${i}" maxlength="24" value="${esc(localNames[i])}" placeholder="${localBots[i]?t('Computer','Bilgisayar'):t('Player','Oyuncu')} ${i+1}"></label><label class="bot-toggle"><input type="checkbox" data-local-bot="${i}" ${localBots[i]?'checked':''}> ${t('Computer','Bilgisayar')}</label></div>`).join('')}</div>${auctionToggle()}<div class="button-row">${button(t('Back','Geri'),'home') }<button class="button primary" type="submit">${t('Start game →','Oyuna başla →')}</button></div></form></div>`;
  return `<div class="center-content"><div class="brand-mark">EST. 2026 / 2–6 ${t('PLAYERS','OYUNCU')}</div><h2 class="game-title"><span>Istanbul</span><span>Exchange.</span></h2><p class="intro">${t('A city to share. A fortune to make.','Paylaşılacak bir şehir. Kurulacak bir servet.')}</p><form id="online-form" class="setup-form"><label class="field">${t('Your name','Adın')}<input id="player-name" autocomplete="nickname" maxlength="24" placeholder="${t('What should we call you?','Sana ne diyelim?')}" value="${esc(draftName)}" required></label>${screen==='join' ? `<label class="field">${t('Room code','Oda kodu')}<input id="room-code" maxlength="12" autocapitalize="characters" autocomplete="off" spellcheck="false" placeholder="XXXX-XXXX" value="${esc(draftCode)}" required></label><div class="button-row">${button(t('Back','Geri'),'home')}<button class="button primary" type="submit" ${busy?'disabled':''}>${busy?t('Connecting…','Bağlanıyor…'):t('Join room →','Odaya katıl →')}</button></div>` : `<button class="button primary wide" type="submit" ${busy?'disabled':''}>${busy?t('Creating room…','Oda açılıyor…'):t('Create a room →','Oda oluştur →')}</button><div class="button-row">${button(t('Join with a code','Kod ile katıl'),'join','wide')}</div>`}</form>${button(t('or play on this device','veya bu cihazda oyna'),'local','text-button local-link')}${read(LOCAL_SAVE,'')?button(t('resume your local game ↗','yerel oyuna devam et ↗'),'resume','text-button local-link'):''}<p class="fine-print">${t('No accounts. Bring your friends.','Hesap gerekmez. Arkadaşlarını çağır.')}</p></div>`;
}
function diceHtml() {
  const pips={1:[5],2:[1,9],3:[1,5,9],4:[1,3,7,9],5:[1,3,5,7,9],6:[1,3,4,6,7,9]};
  return `<div class="dice" aria-label="${state.dice?.every(n=>n>0)?t('Dice','Zarlar')+': '+state.dice.join(', '):t('Ready to roll','Zar atmaya hazır')}">${(state.dice?.every(n=>n>0)?state.dice:[1,1]).map(n=>`<div class="die" aria-hidden="true">${pips[n].map(p=>`<span class="pip" style="grid-row:${Math.ceil(p/3)};grid-column:${(p-1)%3+1}"></span>`).join('')}</div>`).join('')}</div>`;
}
function renderCenter() {
  let html;
  if(!state) html=landing();
  else if(state.kind==='lobby') html=`<div class="center-content"><div class="brand-mark">${t('YOUR TABLE','OYUN MASAN')}</div><h2 class="game-title"><span>Istanbul</span><span>Exchange.</span></h2><div class="room-code-center">${esc(session.roomCode)}</div><p class="lobby-names">${state.players.map(p=>esc(p.name)).join(' · ')}</p><p class="turn-detail">${t('Share the room link with your friends.','Oda bağlantısını arkadaşlarınla paylaş.')}</p>${button(t('Copy invite link ↗','Davet bağlantısını kopyala ↗'),'copy','wide')}<div class="button-row">${session.isHost ? button(t('Start game →','Oyuna başla →'),'start','primary wide',state.players.filter(p=>p.connected).length<2) : `<p class="small-muted">${t('Waiting for the host to start.','Oda sahibinin başlatması bekleniyor.')}</p>`}</div><p class="fine-print">${t('The host keeps this tab open during play.','Oda sahibi oyun boyunca bu sekmeyi açık tutmalı.')}</p></div>`;
  else {
    const p=current(), mine=canTurn(), who=player(activeId()), myAction=actor()===activeId()&&!isBot(activeId());
    let title=mine?t('Your move.','Sıra sende.'):t(`${p.name}’s move.`,`${p.name} oynuyor.`), detail='',controls='',dice=true;
    if(local) title=t(`${p.name}’s move.`,`${p.name} oynuyor.`);
    if(state.phase==='roll'){
      detail=p.inJail?t(`On a detour. Roll doubles to get out, or pay ${cash(state.settings.bail)} before rolling.`,`Sapak’tasın. Çift zar at veya atmadan önce ${cash(state.settings.bail)} öde.`):state.extraRoll?t('Doubles. Take another roll.','Çift zar. Bir kez daha at.'):t('The next district is a roll away.','Sıradaki semt bir zar uzağında.');
      controls=button(t('Roll dice →','Zar at →'),'ROLL','primary wide',!mine);
      if(p.inJail) controls+=`<div class="button-row">${button(p.jailCards.length?t('Use Detour pass','Sapak kartını kullan'):t(`Pay ${cash(state.settings.bail)} to leave`,`${cash(state.settings.bail)} öde ve çık`),'PAY_BAIL','',!mine)}</div>`;
    } else if(state.phase==='purchase'){
      const square=BOARD[state.pending.property]; title=square.name;detail=t(`Unowned. The asking price is ${cash(square.price)}.`,`Sahipsiz. Satış fiyatı ${cash(square.price)}.`);dice=false;
      controls=button(t(`Buy for ${cash(square.price)}`,`${cash(square.price)} öde ve al`),'BUY','primary wide',!mine||p.cash<square.price)+`<div class="button-row">${button(state.settings.auctions?t('Send to auction','Açık artırmaya çıkar'):t('Skip purchase','Satın almadan geç'),'AUCTION','wide',!mine)}</div>`;
    } else if(state.phase==='auction'){
      const a=state.auction;title=BOARD[a.property].name;dice=false;
      detail=t(`${name(a.bidderId)} to bid. Highest: ${cash(a.highestBid)}${a.highestBidder?' · '+name(a.highestBidder):''}.`,`${name(a.bidderId)} teklif veriyor. En yüksek: ${cash(a.highestBid)}${a.highestBidder?' · '+name(a.highestBidder):''}.`);
      controls=`<form id="bid-form"><label class="field">${t('Your bid','Teklifin')}<input id="bid-amount" type="number" inputmode="numeric" min="${a.highestBid+1}" max="${who?.cash||0}" value="${Math.max(a.highestBid+1,Math.min(a.highestBid+10,who?.cash||0))}" ${myAction?'':'disabled'} required></label><div class="button-row"><button class="button primary" ${!myAction||busy?'disabled':''}>${t('Place bid','Teklif ver')}</button>${button(t('Pass','Pas'),'PASS','',!myAction)}</div></form>`;
    } else if(state.phase==='tax'){
      const tax=state.pending;title=BOARD[tax.tax].name;dice=false;
      detail=t(`Choose how to pay: a flat ${cash(tax.flat)}, or 10% of your net worth, which is ${cash(tax.percent)}.`,`Ödeme şeklini seç: sabit ${cash(tax.flat)} veya net değerinin %10’u olan ${cash(tax.percent)}.`);
      controls=button(t(`Pay ${cash(tax.flat)} flat`,`Sabit ${cash(tax.flat)} öde`),'PAY_TAX','primary wide',!mine,'data-choice="flat"')+`<div class="button-row">${button(t(`Pay 10% · ${cash(tax.percent)}`,`%10 öde · ${cash(tax.percent)}`),'PAY_TAX','wide',!mine,'data-choice="percent"')}</div>`;
    } else if(state.phase==='debt'){
      const debtor=player(state.debt.playerId),short=Math.max(0,state.debt.amount-(debtor?.cash||0));
      title=t(`${name(state.debt.playerId)} owes ${cash(state.debt.amount)}.`,`${name(state.debt.playerId)}: ${cash(state.debt.amount)} borç.`);dice=false;
      detail=t(`${debtor?.name} has ${cash(debtor?.cash)}: raise ${cash(short)} more. Mortgage deeds or sell buildings below, or trade with another player for cash. The debt clears as soon as there is enough.`,`${debtor?.name} elinde ${cash(debtor?.cash)} var: ${cash(short)} daha bulmalı. Aşağıdan tapu ipotek et, bina sat ya da para için takas yap. Yeterli para olunca borç hemen ödenir.`);
      controls=button(t('Trade for cash ↗','Para için takas ↗'),'trade','primary wide',!myAction||!!state.trade)+`<div class="button-row">${button(t('Declare bankruptcy','İflas et'),'bankrupt-confirm','danger wide',!myAction)}</div>`;
    } else if(state.phase==='finished'){
      title=t(`${name(state.winner)} wins.`,`${name(state.winner)} kazandı.`);dice=false;
      detail=state.standings?t(`The ${state.settings.roundLimit}-round limit is reached. The highest net worth wins.`,`${state.settings.roundLimit} tur sınırına ulaşıldı. Net değeri en yüksek oyuncu kazanır.`):t('Istanbul has a new landlord. Well played.','İstanbul’un yeni bir sahibi var. İyi oyundu.');
      const ranks=state.standings||state.players.map(x=>({id:x.id,worth:x.bankrupt?0:netWorth(state,x.id)})).sort((a,b)=>b.worth-a.worth);
      controls=`<ol class="standings">${ranks.map(x=>`<li><span>${esc(name(x.id))}</span><strong>${player(x.id)?.bankrupt?t('bankrupt','iflas'):cash(x.worth)}</strong></li>`).join('')}</ol>`+button(t('Back to the table','Masaya dön'),'leave','primary wide');
    } else {
      detail=t('Manage your deeds or propose a trade before passing the dice.','Zarları devretmeden önce mülklerini yönet veya takas öner.');
      controls=button(t('End turn →','Sırayı devret →'),'END_TURN','primary wide',!mine);
    }
    if(['roll','end'].includes(state.phase))controls+=`<div class="button-row">${button(t('Propose a trade ↗','Takas öner ↗'),'trade','small wide',!mine||!!state.trade)}</div>`;
    if(local&&isBot(activeId())&&state.phase!=='finished'&&!state.trade)detail=t(`${who.name} is a computer player and is deciding…`,`${who.name} bilgisayar oyuncusu; karar veriyor…`);
    if(state.trade){title=t('A deal on the table.','Masada bir teklif var.');detail=t(`${name(state.trade.fromId)} has made an offer to ${name(state.trade.toId)}. Resolve it before continuing.`,`${name(state.trade.fromId)}, ${name(state.trade.toId)} için teklif verdi. Devam etmek için sonuçlandırın.`);controls=button(t('Review trade →','Takası incele →'),'review-trade','primary wide');dice=false;}
    html=`<div class="center-content"><div class="center-label">${state.phase==='finished'?'ISTANBUL EXCHANGE':'ISTANBUL EXCHANGE / '+esc(local?t('LOCAL TABLE','YEREL OYUN'):session?.roomCode||'')+' · '+t('ROUND','TUR')+' '+state.round+(state.settings.roundLimit?'/'+state.settings.roundLimit:'')}</div><h2 class="turn-title">${esc(title)}</h2>${dice?diceHtml():`<div class="center-rule"></div>`}<p class="turn-detail">${esc(detail)}</p>${state.lastCard&&state.phase!=='finished'?`<p class="card-reveal"><span class="eyebrow">${deckName(state.lastCard.type)} · ${esc(name(state.lastCard.playerId))}</span>${esc(cardText(state.lastCard.id,lang,award()))}</p>`:''}<div class="setup-form">${controls}</div>${state.phase!=='finished'?`<p class="center-balance">${esc(who?.name || p.name)} · ${cash(who?.cash ?? p.cash)}</p>`:''}${assetsHtml()}${local&&!state.players.some(x=>x.bot)?`<p class="fine-print">${t('Pass this device to the player whose turn it is.','Cihazı sırası gelen oyuncuya ver.')}</p>`:''}</div>`;
  }
  $('board-center').innerHTML=html;
  $('board-center').classList.toggle('rolling',animationBusy&&state?.lastAction?.type==='ROLL');
  if(!state&&busy)$('board-center').querySelector('.center-content').insertAdjacentHTML('beforeend',button(t('Cancel connection','Bağlantıyı iptal et'),'cancel-connect','text-button local-link'));
  if(!state&&screen!=='local'){
    const chooser=document.createElement('button');chooser.type='button';chooser.className='pawn-summary';chooser.dataset.action='customize';chooser.innerHTML=`<span style="color:${profile.color}">${pawnIcon(profile.token)}</span><span>${t('Your piece','Oyun taşın')}<strong>${tokenLabel(profile.token)}</strong></span><span class="small-muted">${t('change ↗','değiştir ↗')}</span>`;
    const firstButton=$('online-form').querySelector('button');$('online-form').insertBefore(chooser,firstButton.closest('.button-row')||firstButton);
  }
  if(!state&&screen==='local'){
    document.querySelectorAll('[data-local-name]').forEach((input,i)=>{const chooser=document.createElement('button');chooser.type='button';chooser.className='local-pawn-choice';chooser.dataset.action='customize';chooser.dataset.profileIndex=i;chooser.setAttribute('aria-label',t(`Customize player ${i+1}`,`Oyuncu ${i+1} özelleştir`));chooser.innerHTML=`<span style="color:${localProfiles[i].color}">${pawnIcon(localProfiles[i].token)}</span>`;input.parentElement.append(chooser);});
    $('local-form').insertAdjacentHTML('beforeend',button(t('House rules ↗','Ev kuralları ↗'),'house-rules','text-button wide'));
  }
}
function auctionToggle(){
  const r=activeRules(),locked=state?.kind==='lobby'&&!session?.isHost;
  return `<label class="rule-check compact"><input type="checkbox" data-auction-toggle ${r.auctions?'checked':''} ${locked||game()?'disabled':''}><span><strong>${t('Auctions','Açık artırma')}</strong><small>${r.auctions?t('A declined deed goes up for auction.','Reddedilen tapu artırmaya çıkar.'):t('Off: a declined deed stays with the bank.','Kapalı: reddedilen tapu bankada kalır.')}</small></span></label>`;
}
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
// The deeds of the player at this device, with their money moves, right under the turn controls.
function assetsHtml(){
  const p=me();if(!game()||!p||p.bankrupt||state.phase==='finished'||isBot(p.id))return '';
  const owned=BOARD.filter(s=>propertyState(s.index).owner===p.id),debt=state.phase==='debt'&&state.debt?.playerId===p.id;
  const rows=owned.map(s=>{
    const prop=propertyState(s.index),a=deedActions(s.index),i=s.index,note=prop.mortgaged?t('mortgaged','ipotekli'):prop.houses===5?t('hotel','otel'):prop.houses?t(`${prop.houses} house${prop.houses>1?'s':''}`,`${prop.houses} ev`):'';
    const actions=[s.buildCost&&prop.houses<5?button(t(`Build ${cash(s.buildCost)}`,`İnşa ${cash(s.buildCost)}`),'BUILD','tiny',!a.can||!a.buildable,`data-property="${i}"`):'',prop.houses?button(t(`Sell +${cash(s.buildCost/2)}`,`Sat +${cash(s.buildCost/2)}`),'SELL_BUILDING','tiny',!a.can||!a.sellable,`data-property="${i}"`):'',button(prop.mortgaged?t(`Lift −${cash(a.lift)}`,`Kaldır −${cash(a.lift)}`):t(`Mortgage +${cash(a.value)}`,`İpotek +${cash(a.value)}`),prop.mortgaged?'UNMORTGAGE':'MORTGAGE','tiny'+(debt&&!prop.mortgaged?' primary':''),!a.can||!a.mortgageable,`data-property="${i}"`)].join('');
    return `<li class="asset${prop.mortgaged?' is-mortgaged':''}" style="--group:${esc(s.color||'var(--muted)')}"><button type="button" class="asset-name" data-inspect="${i}">${esc(s.name)}${note?`<small>${note}</small>`:''}</button><span class="asset-actions">${actions}</span></li>`;
  }).join('');
  return `<section class="assets${debt?' urgent':''}" aria-label="${t('Your deeds','Tapuların')}"><div class="assets-head"><h3>${t('Your deeds','Tapuların')} · ${owned.length}</h3><span>${t('mortgage · build · sell','ipotek · inşa · sat')}</span></div>${rows?`<ul>${rows}</ul>`:`<p class="small-muted">${t('No deeds yet. Land on an unowned space to buy it.','Henüz tapu yok. Sahipsiz bir kareye gelince satın alabilirsin.')}</p>`}</section>`;
}
function renderRoom() {
  if(!state){
    $('room-panel').innerHTML=panel(t('The game','Oyun'),`<p>${t('Buy districts. Collect rent. Build your corner of the city.','Semtler al. Kira topla. Şehrin bir köşesini kur.')}</p><div class="data-row"><span>${t('At the table','Masada')}</span><strong>2–6 ${t('players','oyuncu')}</strong></div><div class="data-row"><span>${t('Starting cash','Başlangıç')}</span><strong>₺1,500</strong></div><div class="data-row"><span>${t('The objective','Hedef')}</span><strong>${t('Last one standing','Son kalan kazanır')}</strong></div>`);
    $('players-panel').innerHTML=panel(t('How to begin','Nasıl başlanır'),`<p>${t('Create a room and send the link to friends. Once everyone joins, the host starts the game.','Oda oluştur ve bağlantıyı arkadaşlarına gönder. Herkes katıldığında oda sahibi oyunu başlatır.')}</p><p class="small-muted">${t('Host stays online. No sign-up.','Oda sahibi çevrimiçi kalır. Kayıt gerekmez.')}</p>`);return;
  }
  $('room-panel').innerHTML=panel(local?t('Local table','Yerel oyun'):t('Private room','Özel oda'),`${local?`<p>${t('One device. Everyone at the table.','Tek cihaz. Herkes aynı masada.')}</p>`:`<div class="large-code">${esc(session.roomCode)}</div><p class="small-muted">${session.isHost?t('You are hosting. Keep this tab open.','Oda sahibisin. Sekmeyi açık tut.'):t('Connected to the host’s table.','Oda sahibinin masasına bağlısın.')}</p>${button(t('Copy invite link','Davet bağlantısını kopyala'),'copy','small wide')}`}<div class="button-row">${button(t('Leave table','Masadan ayrıl'),'leave-confirm','small')}</div>`);
  const roster=session?.players||[];
  $('players-panel').innerHTML=panel(t('Players','Oyuncular'),state.players.map(p=>{
    const connected=local||roster.find(r=>r.id===p.id)?.connected!==false;
    const flash=cashFlash[p.id]&&Date.now()-cashFlash[p.id].at<1400?cashFlash[p.id].kind:'';
    return `<div data-player-row="${esc(p.id)}" class="player-row ${game()&&activeId()===p.id?'active':''} ${p.bankrupt?'out':''}">${token(p)}<div><div class="player-name">${esc(p.name)}${!local&&p.id===session.playerId?' · '+t('you','sen'):''}${p.bot?' · '+t('computer','bilgisayar'):''}</div><div class="player-meta">${p.bankrupt?t('BANKRUPT','İFLAS'):!connected?t('RECONNECTING','YENİDEN BAĞLANIYOR'):game()?(p.inJail?t('ON A DETOUR','SAPAKTA'):esc(spaceLabel(BOARD[p.position])))+' · '+t('worth','değer')+' '+cash(netWorth(state,p.id))+(p.jailCards?.length?' · '+t(`${p.jailCards.length} pass`,`${p.jailCards.length} kart`):''):tokenLabel(p.token)}</div></div><span class="player-cash ${flash}">${game()?cash(p.cash):'✓'}</span>${!game()&&session?.isHost&&!connected?button(t('Remove','Çıkar'),'kick','small',false,`data-player="${esc(p.id)}"`):''}</div>`;
  }).join(''),`<span class="small-muted">${state.players.filter(p=>!p.bankrupt).length}/6</span>`);
}
function renderProperty() {
  const square=BOARD[selected],prop=propertyState(selected),r=activeRules();
  if(!square) return;
  let content=`${square.color?`<div class="deed-band" style="--group:${esc(square.color)}"></div>`:''}<div class="property-title">${esc(square.name)}</div>`;
  if(square.price){
    content+=`<div class="data-row"><span>${t('Deed value','Tapu değeri')}</span><strong>${cash(square.price)}</strong></div><div class="data-row"><span>${t('Owner','Sahibi')}</span><strong>${prop.owner?esc(name(prop.owner)):t('Unowned','Sahipsiz')}</strong></div>`;
    if(prop.mortgaged)content+=`<p class="small-muted">${t('MORTGAGED · No rent due','İPOTEKLİ · Kira alınmaz')}</p>`;
    if(square.rents){
      const rentRow=(label,amount)=>`<tr><td>${label}</td><td>${cash(Math.ceil(amount*r.rentMultiplier))}</td></tr>`;
      content+=`<table class="rent-table" aria-label="${t('Rent schedule with this table’s rules','Bu masanın kurallarına göre kira tablosu')}"><tbody>${square.rents.map((amount,i)=>rentRow(square.type==='railroad'?t(`${i+1} station${i?'s':''}`,`${i+1} istasyon`):i===0?t('Base rent','Temel kira'):i===5?t('Hotel','Otel'):t(`${i} house${i>1?'s':''}`,`${i} ev`),amount)+(i===0&&square.type==='property'?rentRow(t('Complete set, no buildings','Tam grup, binasız'),amount*2):'')).join('')}</tbody></table>`;
    } else if(square.type==='utility') content+=`<p>${t(`One utility: ${4*r.rentMultiplier}× the dice total. Both utilities: ${10*r.rentMultiplier}× the dice total.`,`Bir hizmet: zar toplamının ${4*r.rentMultiplier} katı. İki hizmet: zar toplamının ${10*r.rentMultiplier} katı.`)}</p>`;
    content+=`<p class="small-muted">${t(`These rents include this table’s ${r.rentMultiplier}× multiplier, rounded up to a whole lira.`,`Bu kiralara masanın ${r.rentMultiplier}× çarpanı dahildir; tutarlar tam liraya yukarı yuvarlanır.`)}${square.type==='railroad'?' '+t('A next-station card doubles rent before rounding.','Sonraki istasyon kartı kirayı yuvarlamadan önce ikiye katlar.'):''}</p>`;
    if(square.buildCost)content+=`<div class="data-row"><span>${t('Build cost','İnşaat')}</span><strong>${cash(square.buildCost)}</strong></div>`;
    content+=`<div class="data-row"><span>${prop.mortgaged?t('Lift mortgage','İpoteği kaldır'):t('Mortgage value','İpotek değeri')}</span><strong>${cash(prop.mortgaged?Math.ceil(square.price*55/100):Math.floor(square.price/2))}</strong></div>`;
    if(game()&&prop.owner)content+=`<div class="data-row"><span>${t('Current rent','Güncel kira')}</span><strong>${prop.mortgaged?cash(0):square.type==='utility'?t('By dice roll','Zara göre'):cash(calculateRent(state,selected))}</strong></div>`;
    const a=deedActions(selected);
    if(a){
      content+=`<div class="button-row">${square.buildCost?button(t('Build +','İnşa et +'),'BUILD','small',!a.can||!a.buildable,`data-property="${selected}"`):''}${prop.houses?button(t('Sell building','Bina sat'),'SELL_BUILDING','small',!a.can||!a.sellable,`data-property="${selected}"`):''}</div><div class="button-row">${button(prop.mortgaged?t('Lift mortgage','İpoteği kaldır'):t('Mortgage','İpotek et'),prop.mortgaged?'UNMORTGAGE':'MORTGAGE','small wide',!a.can||!a.mortgageable,`data-property="${selected}"`)}</div>`;
      if(a.complete&&a.groupBuilt)content+=button(t('Sell all group buildings','Gruptaki tüm binaları sat'),'sell-group-confirm','small wide',!a.can,`data-property="${selected}"`);
      if(square.buildCost&&!a.complete)content+=`<p class="small-muted">${t('Own the complete color set to build.','İnşa etmek için renk grubunu tamamla.')}</p>`;
      if(square.buildCost&&a.complete)content+=`<p class="small-muted">${r.evenBuilding?t('Build and sell evenly across this color set.','Bu renk grubunda binaları eşit şekilde inşa et ve sat.'):t('You can build and sell in any order across this color set.','Bu renk grubunda istediğin sırayla bina inşa edebilir ve satabilirsin.')}</p>`;
      if(square.buildCost)content+=`<p class="small-muted">${t(`Bank: ${state.bank.houses} houses · ${state.bank.hotels} hotels`,`Banka: ${state.bank.houses} ev · ${state.bank.hotels} otel`)}</p>`;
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
    content+=`<p>${info[square.type]||t('Land here to resolve a city event.','Bir şehir olayını çözmek için buraya gel.')}</p>`;
  }
  // The 3D board is the main way to pick a space; this list keeps every space reachable by keyboard.
  $('property-panel').innerHTML=panel(t('Deed inspector','Tapu detayı'),content,`<select id="space-select" class="space-select" aria-label="${t('Inspect a space','Bir kareyi incele')}">${BOARD.map(s=>`<option value="${s.index}" ${s.index===selected?'selected':''}>${String(s.index).padStart(2,'0')} · ${esc(s.name)}</option>`).join('')}</select>`);
}
function renderActivity() {
  $('activity-panel').innerHTML=game()?panel(t('Table log','Oyun günlüğü'),`<ol class="activity-list">${[...state.log].reverse().slice(0,20).map(e=>`<li>${esc(e.text)}</li>`).join('')}</ol>`):'';
}
// Table talk: typed lines and emotes. The form is built once so a redraw never eats what you are typing.
function renderChat(){
  if(!state){$('chat-panel').innerHTML='';return;}
  const key=lang+ttsChat;
  if($('chat-panel').dataset.key!==key||!$('chat-form')){
    $('chat-panel').dataset.key=key;
    $('chat-panel').innerHTML=panel(t('Table talk','Masa sohbeti'),`<ol class="chat-log" id="chat-log" aria-live="polite"></ol><div class="reaction-buttons emote-buttons" aria-label="${t('Expressions','İfadeler')}">${Object.entries(EMOTES).map(([key,[symbol,en,tr]])=>`<button type="button" data-reaction="${key}" aria-label="${t(en,tr)}" title="${t(en,tr)}">${symbol}</button>`).join('')}</div><form id="chat-form" class="chat-form"><input id="chat-input" maxlength="200" autocomplete="off" enterkeyhint="send" placeholder="${t('Say something to the table…','Masaya bir şey söyle…')}" aria-label="${t('Chat message','Sohbet mesajı')}"><button class="button small" type="submit">${t('Send','Gönder')}</button></form>`,`<button type="button" class="text-button" data-action="toggle-tts" aria-pressed="${ttsChat}" title="${t('Read chat aloud','Sohbeti sesli oku')}">${ttsChat?t('voice on','ses açık'):t('voice off','ses kapalı')}</button>`);
  }
  const list=$('chat-log');
  list.innerHTML=chatLog.slice(-40).map(m=>`<li${m.emote?' class="emote"':''}><b style="color:${esc(player(m.playerId)?.color||'inherit')}">${esc(name(m.playerId))}</b> ${esc(m.text)}</li>`).join('')||`<li class="small-muted">${t('Say hello to the table. Your character says it out loud.','Masaya merhaba de. Karakterin bunu yüksek sesle söyler.')}</li>`;
  list.scrollTop=list.scrollHeight;
}
function tokenLabel(id){const option=TOKEN_OPTIONS.find(x=>x.id===id)||TOKEN_OPTIONS[0];return lang==='tr'?option.labelTr:option.label;}
function ruleName(){const r=activeRules(),key=Object.keys(RULE_PRESETS).find(k=>Object.keys(DEFAULT_RULES).every(x=>r[x]===RULE_PRESETS[k][x]));return({classic:t('Classic','Klasik'),quick:t('Fast fortunes','Hızlı servet'),generous:t('Generous city','Cömert şehir'),short:t('Short game','Kısa oyun')})[key]||t('Custom','Özel');}
function renderExtras(){
  $('room-panel').querySelectorAll('.room-extras,.rule-mini').forEach(el=>el.remove());
  const seat=cameraMode==='seat',full=!!document.fullscreenElement;
  $('board-tools').innerHTML=`<div class="view-switch" aria-label="${t('Camera','Kamera')}"><button type="button" class="view-button ${seat?'':'active'}" data-camera="orbit" aria-pressed="${!seat}">${t('Table view','Masa görünümü')}</button><button type="button" class="view-button ${seat?'active':''}" data-camera="seat" aria-pressed="${seat}">${t('Seat view (first person)','Koltuk görünümü (birinci şahıs)')}</button></div><div class="board-tool-actions">${button(full?t('Exit fullscreen','Tam ekrandan çık'):t('Fullscreen ⛶','Tam ekran ⛶'),'fullscreen','tool-button')}${button(t('House rules','Ev kuralları'),'house-rules','tool-button')}${button(t('Appearance + sound','Görünüm + ses'),'appearance','tool-button')}</div>`;
  $('board-stage').classList.toggle('looking',lookLocked);
  $('scene-caption').hidden=sceneFailed;$('scene-caption').innerHTML=`<span>${sceneBackend?`<b class="backend">${sceneBackend}</b> `:''}${seat?(lookLocked?t('Mouse look on · click to inspect the space under the dot · Esc to stop','Fare bakışı açık · noktanın altındaki kareyi incelemek için tıkla · durdurmak için Esc'):t('Drag to look around · scroll to lean in · select a deed','Etrafa bakmak için sürükle · eğilmek için kaydır · tapu seç')):t('Drag to orbit · scroll to zoom · select a deed','Döndürmek için sürükle · yakınlaştır · tapu seç')}</span><div class="camera-buttons">${seat?`<button type="button" class="look-button" data-camera="look" aria-pressed="${lookLocked}">${t('Mouse look','Fare bakışı')}</button>`:''}<button type="button" data-camera="left" aria-label="${t('Turn left','Sola dön')}">↶</button><button type="button" data-camera="right" aria-label="${t('Turn right','Sağa dön')}">↷</button><button type="button" data-camera="in" aria-label="${t('Zoom in','Yakınlaştır')}">+</button><button type="button" data-camera="out" aria-label="${t('Zoom out','Uzaklaştır')}">−</button><button type="button" data-camera="reset" aria-label="${t('Reset camera','Kamerayı sıfırla')}">⌖</button></div>`;
  const r=activeRules();
  $('event-ribbon').innerHTML=`<div><span class="eyebrow">${game()?t('AT THE TABLE','MASADA'):t('THE HOUSE RULES','EV KURALLARI')}</span><p>${game()?esc(state.lastCard?cardText(state.lastCard.id,lang,award()):state.log.at(-1)?.text):`${esc(ruleName())} · ${cash(r.startingCash)} ${t('to start','başlangıç')} · ${cash(r.salary)} ${t('per lap','her tur')}`}</p></div>${r.freeParkingPot?`<div class="pot-counter">${pawnIcon('tea')}<span>${t('Tea Break pot','Çay Molası kasası')}<strong>${cash(state?.freeParkingPot||0)}</strong></span></div>`:''}`;
  if(state){
    $('room-panel').insertAdjacentHTML('beforeend',`<div class="room-extras"><button class="text-button" data-action="house-rules">${esc(ruleName())} · ${t('view rules ↗','kuralları gör ↗')}</button>${state.kind==='lobby'?button(`${pawnIcon(profile.token)} ${t('Dress up your blob','Blob’unu giydir')}`,'customize','small wide')+auctionToggle():''}</div>`);
  } else {
    const rows=$('room-panel').querySelectorAll('.data-row strong');if(rows[1])rows[1].textContent=cash(r.startingCash);
    $('room-panel').insertAdjacentHTML('beforeend',`<div class="rule-mini">${button(`${esc(ruleName())} · ${t('edit rules ↗','kuralları düzenle ↗')}`,'house-rules','small wide')}${auctionToggle()}</div>`);
  }
  document.body.dataset.palette=palette;document.body.classList.toggle('reduce-motion',motionOff());
}
async function ensureScene(){
  if(scene||sceneFailed)return;
  if(!scenePromise)scenePromise=(async()=>{
    try{await document.fonts?.ready;const {BoardScene}=await import('./scene.js?v=20261210-1');scene=new BoardScene($('scene-view'),{onSelect(index){selected=index;renderProperty();updateScene(false);},onError(){fallbackScene();},onReady(backend){sceneBackend=backend;$('scene-loading').hidden=true;renderExtras();},onLook(locked){lookLocked=locked;renderExtras();}});scene.setMode(cameraMode);updateScene(false);}
    catch(error){console.warn('3D view unavailable',error);fallbackScene();}
  })();
  return scenePromise;
}
function fallbackScene(){
  sceneFailed=true;$('scene-loading').hidden=true;
  $('scene-view').innerHTML=`<p class="scene-unavailable">${t('The 3D table needs WebGPU or WebGL 2, and this browser could not start either. You can keep playing from the panel: every roll, card and payment is written out there and in the captions.','3D masa WebGPU veya WebGL 2 gerektiriyor ve bu tarayıcı ikisini de başlatamadı. Panelden oynamaya devam edebilirsin: her zar, kart ve ödeme orada ve altyazılarda yazılı.')}</p>`;
  renderExtras();
}
const localPlayers=()=>Array.from({length:localCount},(_,i)=>({...localProfiles[i],id:`local-${i}`,name:localNames[i].trim()||(localBots[i]?t(`Computer ${i+1}`,`Bilgisayar ${i+1}`):t(`Player ${i+1}`,`Oyuncu ${i+1}`)),bot:localBots[i]}));
// Before a game the table seats whoever is about to play, so everyone's blob can be seen while they dress it up.
const previewState=()=>({kind:'lobby',players:screen==='local'?localPlayers():[{...profile,id:'you',name:draftName.trim()||t('You','Sen')}]});
function updateScene(animate=true){if(scene)scene.update(latest??previewState(),{selected,viewer:local?null:session?.playerId,theme:theme==='system'?(systemTheme.matches?'dark':'light'):theme,palette,reducedMotion:motionOff(),animate,lang});}
function installState(nextState){
  const previous=latest;latest=nextState;state=latest;
  replayTimers.forEach(clearTimeout);replayTimers=[];clearTimeout(motionTimer);animationBusy=false;
  if(local){if(latest.phase==='finished')forget(LOCAL_SAVE);else save(LOCAL_SAVE,JSON.stringify(latest));}
  if($('modal').open&&$('rules-form')&&latest?.kind==='lobby'&&!session?.isHost)showHouseRules();
  if(previous&&previous.kind!=='lobby'&&latest.kind!=='lobby'&&latest.lastAction&&latest.revision!==previous.revision){
    if(['ROLL','BUY','AUCTION'].includes(latest.lastAction.type))selected=latest.pending?.property??latest.auction?.property??latest.players.find(p=>p.id===latest.lastAction.playerId)?.position??selected;
    // The 3D table and the captions follow one timeline built from the engine's events. Until an event plays,
    // the panels keep showing the table as it was, so a card's outcome or a payment is never revealed early.
    const {steps,total}=eventTimeline(latest.events,motionOff());
    if(total){
      state=structuredClone(previous);animationBusy=true;
      for(const step of steps)replayTimers.push(setTimeout(()=>{stage(step.event);caption(step.event);renderCenter();renderRoom();renderProperty();renderExtras();},step.at+step.duration*(REVEAL[step.event.type]??0)));
      motionTimer=setTimeout(()=>{state=latest;animationBusy=false;render();scheduleBot();},total+50);
    } else steps.forEach(step=>caption(step.event));
    sounds.play(latest.phase==='finished'?'finished':latest.lastAction.type);
  }
  render();scheduleBot();
}
// Apply one played event to the copy of the table the panels show.
function stage(e){
  if(state===latest)return;
  const p=id=>state.players.find(x=>x.id===id),prop=i=>state.properties[i];
  switch(e.type){
    case 'roll':state.dice=e.dice;break;
    case 'pay':
      if(p(e.from)){p(e.from).cash-=e.amount;cashFlash[e.from]={kind:'loss',at:Date.now()};}else if(e.from==='pot')state.freeParkingPot-=e.amount;
      if(p(e.to)){p(e.to).cash+=e.amount;cashFlash[e.to]={kind:'gain',at:Date.now()};}else if(e.to==='pot')state.freeParkingPot+=e.amount;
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
      const extra=!e.doubles?'':e.inJail?t(' · doubles: out of the Detour!',' · çift: Sapak’tan çıkış!'):e.streak>=3?t(' · third doubles in a row: straight to the Detour',' · üst üste üçüncü çift: doğrudan Sapak’a'):e.streak===2?t(' · doubles again! Roll once more, but a third sends you to the Detour',' · yine çift! Bir kez daha at; üçüncüsü Sapak’a gönderir'):t(' · doubles! Roll again after this move',' · çift! Bu hamleden sonra tekrar at');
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
    case 'auction':return t(`${sp(e.property)} goes to auction`,`${sp(e.property)} açık artırmada`);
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
    case 'trade':return t(`${n(e.toId)} accepts ${n(e.fromId)}’s trade`,`${n(e.toId)}, ${n(e.fromId)} ile takası kabul eder`);
    case 'reject':return t(`${n(e.playerId)} declines the trade`,`${n(e.playerId)} takası reddeder`);
    case 'withdraw':return t(`${n(e.playerId)} withdraws the offer`,`${n(e.playerId)} teklifi geri çeker`);
    case 'bankrupt':return t(`${n(e.playerId)} is bankrupt${e.creditorId?'; assets pass to '+n(e.creditorId):''}`,`${n(e.playerId)} iflas etti${e.creditorId?'; varlıklar '+n(e.creditorId)+' oyuncusuna geçer':''}`);
    case 'win':return e.reason==='rounds'?t(`${n(e.playerId)} wins with the highest net worth`,`${n(e.playerId)} en yüksek net değerle kazanır`):t(`${n(e.playerId)} wins Istanbul Exchange`,`${n(e.playerId)} Istanbul Exchange’i kazanır`);
    case 'turn':return t(`Round ${e.round} · ${n(e.playerId)}’s turn`,`Tur ${e.round} · sıra ${n(e.playerId)}`);
    default:return null;
  }
}
// A caption appears when its event plays, so the words match the table; key moments can be read aloud.
const SPOKEN=new Set(['roll','card','buy','jail','debt','bankrupt','win','build','auction']);
function caption(e){
  const html=describe(e);if(!html)return;
  const list=$('narration'),li=document.createElement('li');li.className=`narration-${e.type}`;li.innerHTML=html;list.append(li);list.hidden=false;
  while(list.children.length>5)list.firstElementChild.remove();
  if(ttsPlay&&(SPOKEN.has(e.type)||(e.type==='pay'&&e.reason?.kind==='rent')))speak(li.textContent,{seed:7,rate:1.12});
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
  utterance.lang=language==='tr'?'tr-TR':'en-US';utterance.voice=voiceFor(language,seed);utterance.pitch=[1,.86,1.14,.95,1.08,.9,1.04,1][seed%8];utterance.rate=rate;
  speech.speak(utterance);
}
// Computer seats act only after the table has finished showing the last move.
function scheduleBot(){
  clearTimeout(botTimer);
  if(!local||!latest||latest.kind==='lobby'||animationBusy||latest.phase==='finished')return;
  const next=chooseAction(latest);if(!next||!latest.players.find(p=>p.id===next.actor)?.bot)return;
  botTimer=setTimeout(()=>{
    if(!local||!latest||animationBusy||busy)return;
    const move=chooseAction(latest);if(!move||!latest.players.find(p=>p.id===move.actor)?.bot)return;
    try{installState(applyAction(latest,move.actor,move.action,secureRandom));}catch(error){console.warn('Computer move failed',move,error);notice(error.message);}
  },motionOff()?300:750);
}
function render() { if(displayedTradeId && state?.trade?.id!==displayedTradeId){$('modal').close();displayedTradeId=null;}applyPreferences();renderCenter();renderRoom();renderProperty();renderChat();renderActivity();renderExtras();updateScene();if(local)$('connection').textContent=t('● Local table · pass & play','● Yerel oyun · aynı cihaz');else if(!state&&!busy)$('connection').textContent=t('2–6 players · online or local','2–6 oyuncu · çevrimiçi veya yerel'); }
async function act(action, actorOverride) {
  if(busy||animationBusy)return false;
  busy=true;
  try {
    if(local) installState(applyAction(latest,actorOverride||actor(),action,secureRandom));
    else await session.dispatch(action);
    return true;
  } catch(error) {notice(error.message);return false;}
  finally{busy=false;renderCenter();renderProperty();}
}
function secureRandom(){const b=new Uint32Array(1);crypto.getRandomValues(b);return b[0]/4294967296;}
async function connect() {
  if(busy)return;
  draftName=$('player-name').value.trim();if(!draftName){$('player-name').focus();return;}
  draftCode=$('room-code')?.value||draftCode;save('omt-player-name',draftName);busy=true;render();
  const next=new RoomSession({
    onState(nextState){if(session===next)installState(nextState);},
    onReaction(event){if(session===next)showReaction(event);},
    onStatus(status){
      if(session!==next)return;
      $('connection').textContent=status.message;
      if(status.kind==='disconnected'&&!status.roomCode){state=null;session=null;busy=false;screen='home';history.replaceState(null,'',location.pathname);$('modal').close();render();notice(status.message);}
      else if(state){renderRoom();renderExtras();}
    },
    onError(message){if(session===next)notice(message);}
  });
  session=next;local=false;
  try{if(screen==='join')await next.join(draftCode,draftName,profile);else{await next.host(draftName,profile);if(session!==next)return;await next.setRules(pendingRules);}if(session===next)history.replaceState(null,'',`${location.pathname}${location.search}#room=${encodeURIComponent(next.roomCode)}`);}
  catch(error){if(session!==next)return;next.leave(false);session=null;state=null;busy=false;render();notice(error.message);}
  finally{if(session===next){busy=false;render();}}
}
async function copyInvite(){
  const invite=new URL(location.pathname,location.origin),release=new URL(import.meta.url).searchParams.get('v');if(release)invite.searchParams.set('v',release);invite.hash=`room=${session.roomCode}`;const url=invite.href;
  try{await navigator.clipboard.writeText(url);notice(t('Invite link copied. Send it to your friends.','Davet bağlantısı kopyalandı. Arkadaşlarına gönder.'));}
  catch{openModal(t('Invite friends','Arkadaşlarını davet et'),`<label class="field">${t('Copy this link','Bu bağlantıyı kopyala')}<input readonly value="${esc(url)}"></label>`);}
}
function leave(){if(local)forget(LOCAL_SAVE);session?.leave();session=null;state=null;latest=null;local=false;busy=false;animationBusy=false;chatLog=[];speech?.cancel();scene?.lockLook(false);clearTimeout(motionTimer);clearTimeout(botTimer);replayTimers.forEach(clearTimeout);replayTimers=[];$('narration').innerHTML='';$('narration').hidden=true;screen='home';history.replaceState(null,'',location.pathname);$('modal').close();render();}
// Any mix in either direction: deeds for deeds, deeds for cash, cash for cash, or just asking for (or sending) money.
function showTrade(){
  const p=me(),others=state.players.filter(x=>!x.bankrupt&&x.id!==p.id),debt=state.phase==='debt'&&state.debt?.playerId===p.id,short=debt?Math.max(0,state.debt.amount-p.cash):0;
  openModal(t('Propose a trade','Takas öner'),`<form id="trade-form"><label class="field">${t('Trade with','Takas yapılacak oyuncu')}<select id="trade-target">${others.map(o=>`<option value="${esc(o.id)}">${esc(o.name)}</option>`).join('')}</select></label><p class="small-muted">${t('Anything goes, both ways: deeds for deeds, deeds for cash, or cash on its own. Leave a side empty to ask for something, or to give it.','Her şey olur, iki yönde de: tapuya tapu, tapuya para ya da yalnızca para. Bir şey istemek ya da vermek için bir tarafı boş bırak.')}</p>${debt?`<p class="trade-debt">${t(`You owe ${cash(state.debt.amount)} and hold ${cash(p.cash)}. Ask for at least ${cash(short)} to clear the debt.`,`${cash(state.debt.amount)} borcun ve ${cash(p.cash)} paran var. Borcu kapatmak için en az ${cash(short)} iste.`)}</p>`:''}<div class="trade-columns"><div><h3>${t('You send','Gönderdiğin')}</h3><label class="field">${t('Cash','Para')} <small>${t('you have','sende')} ${cash(p.cash)}</small><input id="give-cash" type="number" min="0" max="${p.cash}" value="0" required></label><div id="give-deeds">${tradeChecks(p.id,'give')}</div></div><div><h3>${t('You ask for','İstediğin')}</h3><label class="field">${t('Cash','Para')} <small id="their-cash">${t('they have','onda')} ${cash(others[0].cash)}</small><input id="receive-cash" type="number" min="0" max="${others[0].cash}" value="${Math.min(short,others[0].cash)}" required></label><div id="receive-deeds">${tradeChecks(others[0].id,'receive')}</div></div></div><p class="small-muted">${t('The other player must approve your offer. Sell all buildings in a color set before trading its deeds.','Diğer oyuncu teklifini onaylamalı. Bir gruptaki tapuyu takas etmeden önce grubun tüm binalarını sat.')}</p><button class="button primary wide">${t('Send offer →','Teklifi gönder →')}</button></form>`);
}
function tradeChecks(id,kind){const passes=player(id)?.jailCards.length||0;return (passes?`<label class="field">${t('Detour passes','Sapak kartları')} (${passes})<input id="${kind}-cards" type="number" min="0" max="${passes}" value="0"></label>`:'')+BOARD.filter(s=>propertyState(s.index).owner===id).map(s=>`<label class="trade-check"><input type="checkbox" name="${kind}" value="${s.index}"> ${esc(s.name)}${propertyState(s.index).mortgaged?' (M)':''}</label>`).join('')||`<p class="small-muted">${t('No deeds yet.','Henüz tapu yok.')}</p>`;}
function reviewTrade(){
  const o=state.trade;if(!o)return;
  const assets=(amount,props,cards)=>`${cash(amount)}${props.length?' + '+props.map(i=>esc(BOARD[i].name)+(propertyState(i).mortgaged?' (M)':'')).join(', '):''}${cards?' + '+t(`${cards} Detour pass${cards>1?'es':''}`,`${cards} Sapak kartı`):''}`;
  const mortgaged=[...o.giveProperties,...o.receiveProperties].some(i=>propertyState(i).mortgaged);
  const canAccept=local?!isBot(o.toId):actor()===o.toId,canCancel=local?!isBot(o.fromId):actor()===o.fromId;
  const identity=`data-trade="${esc(o.id)}"`;
  openModal(t('Trade offer','Takas teklifi'),`<p><strong>${esc(name(o.fromId))}</strong> → <strong>${esc(name(o.toId))}</strong></p><div class="trade-summary">${esc(name(o.fromId))} ${t('gives','verir')}:<br>${assets(o.giveCash,o.giveProperties,o.giveCards)}</div><div class="trade-summary">${esc(name(o.toId))} ${t('gives','verir')}:<br>${assets(o.receiveCash,o.receiveProperties,o.receiveCards)}</div>${mortgaged?`<p class="small-muted">${t('(M) deeds stay mortgaged. Whoever receives one pays the bank 10% of its mortgage value as soon as the trade is accepted.','(M) tapular ipotekli kalır. Alan oyuncu takas kabul edilince ipotek değerinin %10’unu bankaya öder.')}</p>`:''}${local&&!isBot(o.toId)?`<p>${t('Pass the device to','Cihazı şu oyuncuya ver')}: <strong>${esc(name(o.toId))}</strong></p>`:''}<div class="button-row">${canAccept?button(t('Accept trade','Takası kabul et'),'ACCEPT_TRADE','primary',false,identity)+button(t('Decline','Reddet'),'REJECT_TRADE','',false,identity):''}${canCancel?button(t('Withdraw','Geri çek'),'CANCEL_TRADE','',false,identity):''}</div>`);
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
  ].map(([label,value])=>`<div class="data-row"><span>${label}</span><strong>${value}</strong></div>`).join('')}</div>`;
}
function showHouseRules(){
  const r=activeRules(),editable=!state||(state.kind==='lobby'&&session?.isHost);
  const select=(key,label,values,format=cash)=>`<label class="field">${label}<select name="${key}" ${editable?'':'disabled'}>${values.map(v=>`<option value="${v}" ${r[key]===v?'selected':''}>${format(v)}</option>`).join('')}</select></label>`;
  const check=(key,label,description)=>`<label class="rule-check"><input type="checkbox" name="${key}" ${r[key]?'checked':''} ${editable?'':'disabled'}><span><strong>${label}</strong><small>${description}</small></span></label>`;
  openModal(t('House rules','Ev kuralları'),`<p class="modal-intro">${editable?t('Set the rules before the first roll. Everyone in the room plays by the same rules.','İlk zardan önce kuralları belirle. Odadaki herkes aynı kurallarla oynar.'):t('These rules are locked for this game.','Bu oyun için kurallar sabittir.')}</p><form id="rules-form"><div class="preset-grid">${Object.entries({classic:[t('Classic','Klasik'),t('The familiar balance.','Alışıldık denge.')],quick:[t('Fast fortunes','Hızlı servet'),t('Less cash, higher rent.','Az para, yüksek kira.')],generous:[t('Generous city','Cömert şehir'),t('Bigger starts and bonuses.','Bol para ve ödüller.')],short:[t('Short game','Kısa oyun'),t('Two deeds each, 20 rounds.','Kişi başı iki tapu, 20 tur.')]}).map(([key,[label,description]])=>`<button type="button" data-preset="${key}" class="preset-card" ${editable?'':'disabled'}><strong>${label}</strong><small>${description}</small></button>`).join('')}</div><div class="rules-fields">${select('startingCash',t('Starting cash','Başlangıç parası'),RULE_CHOICES.startingCash)}${select('salary',t('Salary when passing START','Başlangıç’tan geçiş geliri'),RULE_CHOICES.salary)}${select('bail',t('Detour fee','Sapak ücreti'),RULE_CHOICES.bail)}${select('rentMultiplier',t('Rent multiplier','Kira çarpanı'),RULE_CHOICES.rentMultiplier,v=>v+'×')}${select('incomeTax',t('City Tax','Şehir Vergisi'),RULE_CHOICES.incomeTax,v=>v==='flat'?t('Flat ₺200','Sabit ₺200'):t('Choose ₺200 or 10% of net worth','₺200 veya net değerin %10’u'))}${select('dealProperties',t('Short game: deeds dealt at start','Kısa oyun: başta dağıtılan tapu'),RULE_CHOICES.dealProperties,v=>v?t(`${v} each, paid from starting cash`,`Kişi başı ${v}, bedeli başlangıç parasından`):t('None','Yok'))}${select('roundLimit',t('Round limit','Tur sınırı'),RULE_CHOICES.roundLimit,v=>v?t(`${v} rounds, then richest wins`,`${v} tur, sonra en zengin kazanır`):t('None: last one standing','Yok: son kalan kazanır'))}</div>${check('auctions',t('Auction declined properties','Reddedilen mülkü artırmaya çıkar'),t('Switch off to leave them with the bank.','Kapalıysa mülk bankada kalır.'))}${check('freeParkingPot',t('Tea Break tax pot','Çay Molası vergi kasası'),t('Paid city taxes go into a pot. Landing on Tea Break collects it.','Ödenen şehir vergileri kasaya gider. Çay Molası’na gelen kasayı alır.'))}${check('doubleSalaryOnGo',t('Double salary on START','Başlangıç’ta çift gelir'),t('Landing exactly on START doubles that salary payment.','Tam Başlangıç’a gelince o geçişteki gelir ikiye katlanır.'))}${check('jailRent',t('Collect rent while on a Detour','Sapak’tayken kira al'),t('Switch off and owners on a Detour collect nothing.','Kapalıysa Sapak’taki mülk sahipleri kira alamaz.'))}${check('evenBuilding',t('Build evenly across a color set','Renk grubunda eşit inşa et'),t('Switch off to develop one district ahead of its neighbors.','Kapalıysa bir semtte diğerlerinden önce gelişebilirsin.'))}<p class="small-muted">${t('The bank always has 32 houses and 12 hotels. All money is fictional.','Bankada her zaman 32 ev ve 12 otel bulunur. Para hayalidir.')}</p>${editable?`<button type="submit" class="button primary wide">${t('Save house rules','Ev kurallarını kaydet')}</button>`:''}</form>`);
}
function fillRulesForm(value){for(const [key,v]of Object.entries(value)){const el=$('rules-form').elements.namedItem(key);if(el.type==='checkbox')el.checked=v;else el.value=String(v);}}
// Names for every accessory option, in both languages.
const LOOKS={none:['None','Yok'],chef:['Chef’s toque','Aşçı külahı'],deerstalker:['Deerstalker','Dedektif şapkası'],tricorn:['Pirate tricorn','Korsan şapkası'],aviator:['Aviator cap and goggles','Pilot başlığı ve gözlüğü'],wizard:['Wizard hat','Büyücü şapkası'],crown:['Royal crown','Kraliyet tacı'],beanie:['Winter beanie','Kışlık bere'],headphones:['DJ headphones','DJ kulaklığı'],cowboy:['Cowboy hat','Kovboy şapkası'],top:['Top hat','Silindir şapka'],round:['Round glasses','Yuvarlak gözlük'],eyepatch:['Pirate eyepatch','Korsan göz bandı'],visor:['Cyber visor','Siber vizör'],monocle:['Gold monocle','Altın monokl'],bowtie:['Collar and bow tie','Yaka ve papyon'],neckerchief:['Chef’s neckerchief','Aşçı fuları'],capelet:['Detective capelet','Dedektif pelerini'],bandana:['Pirate bandana','Korsan bandanası'],'aviator-scarf':['Aviator scarf','Pilot atkısı'],'wizard-cape':['Wizard capelet','Büyücü pelerini'],'royal-cape':['Royal cape','Kraliyet pelerini'],scarf:['Striped winter scarf','Çizgili kış atkısı'],'cyber-collar':['Cyber collar','Siber yaka'],'cowboy-bandana':['Paisley bandana','Şal desenli bandana'],ascot:['Collar and ascot','Yaka ve fular'],sheriff:['Sheriff star','Şerif yıldızı'],medallion:['Royal medallion','Kraliyet madalyonu'],core:['Cyber core','Siber çekirdek']};
// The framework's ready-made outfits.
const PRESET_NAMES={lavender:['Lavender with a bow tie','Papyonlu lavanta'],chef:['Chef','Aşçı'],detective:['Detective','Dedektif'],pirate:['Pirate','Korsan'],aviator:['Aviator','Pilot'],wizard:['Wizard','Büyücü'],royal:['Royal','Kraliyet'],winter:['Cozy winter','Kış'],dj:['Cyber DJ','Siber DJ'],cowboy:['Cowboy','Kovboy'],aristocrat:['Aristocrat','Aristokrat']};
const lookName=v=>t(...LOOKS[v]);
function showCustomization(index=null){
  profileTarget=index;
  const p=index!==null?localProfiles[index]:(state?.kind==='lobby'?session.players.find(x=>x.id===session.playerId):profile)||profile;
  openModal(t('Your piece and blob','Taşın ve blob’un'),`<p class="modal-intro">${t('Choose a piece and dress up your blob, or start from one of the ready-made outfits. Your color paints your bow tie. This is how your friends will see you at the table.','Bir taş seç ve blob’unu giydir ya da hazır kıyafetlerden biriyle başla. Rengin papyonunu boyar. Arkadaşların masada seni böyle görecek.')}</p><form id="profile-form"><div class="pawn-picker">${TOKEN_OPTIONS.map(o=>`<label class="pawn-option"><input type="radio" name="pawn" value="${o.id}" ${p.token===o.id?'checked':''}><span>${pawnIcon(o.id)}<strong>${lang==='tr'?o.labelTr:o.label}</strong></span></label>`).join('')}</div><fieldset class="color-picker"><legend>${t('Your color','Rengin')}</legend>${colors.map((c,i)=>`<label class="color-option" style="--choice:${c}"><input type="radio" name="color" value="${c}" ${p.color===c?'checked':''} aria-label="${t('Color','Renk')} ${i+1}"><span></span></label>`).join('')}</fieldset><fieldset class="finish-picker"><legend>${t('Finish','Kaplama')}</legend>${FINISHES.map(f=>`<label class="finish-option"><input type="radio" name="finish" value="${f}" ${p.finish===f?'checked':''}><span class="finish-${f}">${({pewter:t('Pewter','Kalay'),gold:t('Gold','Altın'),bronze:t('Bronze','Bronz'),enamel:t('Painted','Boyalı')})[f]}</span></label>`).join('')}</fieldset><label class="field">${t('Ready-made outfit','Hazır kıyafet')}<select name="preset"><option value="">${t('Choose one to fill in the pieces below','Aşağıdaki parçaları doldurmak için birini seç')}</option>${BLOB_PRESETS.map(o=>`<option value="${o.id}">${t(...PRESET_NAMES[o.id])}</option>`).join('')}</select></label><fieldset class="color-picker look-picker"><legend>${t('Blob color','Blob rengi')}</legend>${BLOB_COLORS.map((c,i)=>`<label class="color-option" style="--choice:${c}"><input type="radio" name="body" value="${c}" ${p.body===c?'checked':''} aria-label="${t('Blob color','Blob rengi')} ${i+1}"><span></span></label>`).join('')}</fieldset>${[['hat',t('Hat','Şapka'),HATS],['glasses',t('Glasses','Gözlük'),GLASSES],['neck',t('Around the neck','Boyunda'),NECKWEAR],['badge',t('Chest badge','Göğüs rozeti'),BADGES]].map(([key,label,list])=>`<label class="field">${label}<select name="${key}">${list.map(v=>`<option value="${v}" ${p[key]===v?'selected':''}>${lookName(v)}</option>`).join('')}</select></label>`).join('')}<div class="customization-preview" style="color:${p.color}">${pawnIcon(p.token)}<span>${t('Your next fortune starts here.','Bir sonraki servetin burada başlar.')}</span></div><button class="button primary wide" type="submit">${t('Use this piece','Bu taşı kullan')}</button></form>`);
}
function showAppearance(){
  openModal(t('Your table','Senin masan'),`<p class="modal-intro">${t('These choices change your view only. Your friends keep theirs.','Bu seçimler yalnızca senin görünümünü değiştirir.')}</p><form id="appearance-form"><label class="field">${t('Tabletop palette','Masa paleti')}<select name="palette"><option value="stone" ${palette==='stone'?'selected':''}>${t('Walnut table','Ceviz masa')}</option><option value="bosphorus" ${palette==='bosphorus'?'selected':''}>${t('Bosphorus felt','Boğaz çuhası')}</option><option value="terracotta" ${palette==='terracotta'?'selected':''}>${t('Light oak','Açık meşe')}</option></select></label><label class="rule-check"><input type="checkbox" name="sound" ${sound?'checked':''}><span><strong>${t('Table sounds','Masa sesleri')}</strong><small>${t('Soft dice, purchase, and building sounds.','Hafif zar, satın alma ve inşa sesleri.')}</small></span></label><label class="rule-check"><input type="checkbox" name="ttsChat" ${ttsChat?'checked':''} ${speech?'':'disabled'}><span><strong>${t('Read chat aloud','Sohbeti sesli oku')}</strong><small>${t('Each player gets their own voice. Natural voices are used when your device has them.','Her oyuncunun kendi sesi olur. Cihazında varsa doğal sesler kullanılır.')}</small></span></label><label class="rule-check"><input type="checkbox" name="ttsPlay" ${ttsPlay?'checked':''} ${speech?'':'disabled'}><span><strong>${t('Announce the play','Oyunu sesli anlat')}</strong><small>${t('A narrator reads rolls, cards, purchases and rent as they happen.','Anlatıcı zarları, kartları, alımları ve kiraları olduğu anda okur.')}</small></span></label><label class="rule-check"><input type="checkbox" name="reduced" ${reduceMotion?'checked':''}><span><strong>${t('Reduce motion','Hareketi azalt')}</strong><small>${t('Skip dice and piece animations. Your system preference is also respected.','Zar ve taş animasyonlarını atla. Sistem tercihin de dikkate alınır.')}</small></span></label><button type="submit" class="button primary wide">${t('Save preferences','Tercihleri kaydet')}</button></form>`);
}
// Chat lines and emotes: logged, shown above the speaker's character with a matching face, and read aloud.
function showReaction(event){
  const mine=!local&&event.playerId===session?.playerId,seed=Math.max(0,state?.players.findIndex(p=>p.id===event.playerId)??0);
  if(event.reaction==='chat'){
    chatLog.push({playerId:event.playerId,text:event.text});sounds.play('chat');
    scene?.say(event.playerId,event.text,Math.min(9000,Math.max(2000,900+event.text.length*60)));
    if(ttsChat&&!mine)speak(event.text,{seed});
  } else {
    const emote=EMOTES[event.reaction];if(!emote)return;
    chatLog.push({playerId:event.playerId,text:`${emote[0]} ${t(emote[1],emote[2])}`,emote:true});
    if(scene?.ready){scene.express(event.playerId,emote[3],2400);scene.say(event.playerId,emote[0],1900,false);}
    else{const el=document.createElement('div');el.className='reaction-bubble';el.innerHTML=`<strong>${emote[0]}</strong><span>${esc(name(event.playerId))}<small>${t(emote[1],emote[2])}</small></span>`;$('reaction-layer').append(el);setTimeout(()=>el.remove(),2600);}
  }
  if(chatLog.length>80)chatLog=chatLog.slice(-60);
  renderChat();
}
// In a pass-and-play game the person at the device speaks as the current human player.
const speakerId=()=>isBot(actor())?state.players.find(p=>!p.bot&&!p.bankrupt)?.id:actor();
async function toggleFullscreen(){
  try{if(document.fullscreenElement)await document.exitFullscreen();else await document.documentElement.requestFullscreen({navigationUI:'hide'});}
  catch{notice(t('Fullscreen is not available in this browser.','Bu tarayıcıda tam ekran kullanılamıyor.'));}
}
document.addEventListener('fullscreenchange',()=>{document.body.classList.toggle('table-fullscreen',!!document.fullscreenElement);renderExtras();scene?.resize();});
document.addEventListener('click',async e=>{
  sounds.unlock();
  const camera=e.target.closest('[data-camera]');if(camera){const c=camera.dataset.camera;if(c==='orbit'||c==='seat'){cameraMode=c;save('omt-camera',c);scene?.setMode(c);renderExtras();}else if(c==='look')scene?.lockLook(!lookLocked);else if(c==='reset')scene?.resetCamera();else if(c==='left'||c==='right')scene?.rotate(c==='left'?-.35:.35);else scene?.zoom(c==='in'?1:-1);return;}
  const preset=e.target.closest('[data-preset]');if(preset){fillRulesForm(RULE_PRESETS[preset.dataset.preset]);document.querySelectorAll('[data-preset]').forEach(b=>b.classList.toggle('selected',b===preset));return;}
  const reaction=e.target.closest('[data-reaction]');if(reaction){try{if(local)showReaction({playerId:speakerId(),reaction:reaction.dataset.reaction});else await session.react(reaction.dataset.reaction);}catch(err){notice(err.message);}return;}
  const pref=e.target.closest('[data-theme],[data-lang]');if(pref){if(pref.dataset.theme){theme=pref.dataset.theme;save('omt-theme',theme);}else{lang=pref.dataset.lang;save('omt-lang',lang);}render();return;}
  const space=e.target.closest('[data-inspect]');if(space){selected=Number(space.dataset.inspect);renderProperty();updateScene(false);return;}
  const b=e.target.closest('[data-action]');if(!b||b.disabled)return;e.preventDefault();const a=b.dataset.action;
  if(a==='resume'){try{const saved=JSON.parse(read(LOCAL_SAVE,'null'));if(saved?.version!==STATE_VERSION||!Array.isArray(saved.players)||!saved.players[saved.turn])throw 0;local=true;session=null;installState(saved);}catch{forget(LOCAL_SAVE);local=false;state=null;render();notice(t('That saved game could not be opened.','Kayıtlı oyun açılamadı.'));}return;}
  if(a==='cancel-connect'){const pending=session;session=null;pending?.leave(false);state=null;busy=false;render();return;}
  if(['home','join','local'].includes(a)){if(busy)return;screen=a;renderCenter();updateScene(false);return;}
  if(animationBusy&&['review-trade','sell-group-confirm','bankrupt-confirm','trade'].includes(a))return;
  if(a==='fullscreen'){await toggleFullscreen();return;}
  if(a==='toggle-tts'){ttsChat=!ttsChat;save('omt-tts-chat',ttsChat?'on':'off');if(!ttsChat)speech?.cancel();renderChat();return;}
  if(a==='house-rules'){showHouseRules();return;}if(a==='appearance'){showAppearance();return;}if(a==='customize'){showCustomization(b.dataset.profileIndex===undefined?null:Number(b.dataset.profileIndex));return;}
  if(a==='copy'){await copyInvite();return;}
  if(a==='start'){try{await session.startGame();}catch(err){notice(err.message);}return;}
  if(a==='kick'){try{session.kick(b.dataset.player);}catch(err){notice(err.message);}return;}
  if(a==='leave-confirm'){openModal(t('Leave the table?','Masadan ayrıl?'),`<p>${session?.isHost?t('You are the host. Leaving will end this room for everyone.','Oda sahibisin. Ayrılınca oda herkes için kapanır.'):t('Your current game will close on this device.','Bu cihazdaki oyundan ayrılacaksın.')}</p>${button(t('Leave table','Masadan ayrıl'),'leave','danger wide')}`);return;}
  if(a==='leave'){leave();return;}
  if(a==='bankrupt-confirm'){openModal(t('Declare bankruptcy?','İflas et?'),`<p>${t('You will leave this game and your assets will settle your debt. Sell buildings or mortgage deeds first if you want to keep playing.','Bu oyundan elenirsin; varlıkların borcuna karşılık kullanılır. Devam etmek için önce bina satabilir veya ipotek yapabilirsin.')}</p>${button(t('Declare bankruptcy','İflas et'),'BANKRUPT','danger wide')}`);return;}
  if(a==='trade'){showTrade();return;}if(a==='review-trade'){reviewTrade();return;}
  if(a==='sell-group-confirm'){const i=Number(b.dataset.property),group=GROUPS[BOARD[i].group].spaces,total=group.reduce((sum,x)=>sum+propertyState(x).houses*BOARD[x].buildCost/2,0);openModal(t('Sell every building in this group?','Bu gruptaki tüm binalar satılsın mı?'),`<p>${group.map(x=>esc(BOARD[x].name)).join(', ')}.</p><p>${t(`The bank pays you ${cash(total)}. You keep the deeds; their rents return to the undeveloped rate.`,`Banka sana ${cash(total)} öder. Tapular sende kalır; kiralar binasız tutara döner.`)}</p>${button(t(`Sell buildings for ${cash(total)}`,`Binaları ${cash(total)} karşılığı sat`),'SELL_GROUP','wide',false,`data-property="${i}"`)}`);return;}
  const action={type:a};if(b.dataset.property)action.property=Number(b.dataset.property);if(b.dataset.choice)action.choice=b.dataset.choice;if(b.dataset.trade)action.tradeId=b.dataset.trade;
  const override=local&&['ACCEPT_TRADE','REJECT_TRADE'].includes(a)?state.trade.toId:undefined;
  if(await act(action,override))if(['ACCEPT_TRADE','REJECT_TRADE','CANCEL_TRADE','BANKRUPT','SELL_GROUP'].includes(a))$('modal').close();
});
document.addEventListener('submit',async e=>{
  e.preventDefault();
  if(e.target.id==='rules-form'){try{const form=e.target,value=Object.fromEntries(Object.keys(DEFAULT_RULES).map(k=>{const el=form.elements.namedItem(k);return[k,el.type==='checkbox'?el.checked:typeof DEFAULT_RULES[k]==='string'?el.value:Number(el.value)];}));const normalized=normalizeRules(value);if(state?.kind==='lobby')await session.setRules(normalized);else pendingRules=normalized;$('modal').close();render();notice(t('House rules saved.','Ev kuralları kaydedildi.'));}catch(err){notice(err.message);}return;}
  if(e.target.id==='chat-form'){const input=$('chat-input'),text=input.value.trim();if(!text)return;try{if(local)showReaction({playerId:speakerId(),reaction:'chat',text:text.replace(/\s+/g,' ').slice(0,200)});else await session.chat(text);input.value='';}catch(err){notice(err.message);}return;}
  if(e.target.id==='profile-form'){try{const form=e.target,field=key=>form.elements.namedItem(key).value,{name:_,...value}=sanitizeProfile({token:field('pawn'),color:field('color'),finish:field('finish'),body:field('body'),hat:field('hat'),glasses:field('glasses'),neck:field('neck'),badge:field('badge')});if(profileTarget!==null)localProfiles[profileTarget]=value;else{profile=value;save('omt-pawn',profile.token);save('omt-pawn-color',profile.color);save('omt-finish',profile.finish);save('omt-body',profile.body);save('omt-hat',profile.hat);save('omt-glasses',profile.glasses);save('omt-neck',profile.neck);save('omt-badge',profile.badge);if(state?.kind==='lobby')await session.updateProfile(value);}$('modal').close();render();}catch(err){notice(err.message);}return;}
  if(e.target.id==='appearance-form'){const field=key=>e.target.elements.namedItem(key);palette=field('palette').value;sound=field('sound').checked;reduceMotion=field('reduced').checked;ttsChat=field('ttsChat').checked;ttsPlay=field('ttsPlay').checked;save('omt-board-palette',palette);save('omt-game-sound',sound?'on':'off');save('omt-game-motion',reduceMotion?'reduced':'system');save('omt-tts-chat',ttsChat?'on':'off');save('omt-tts-play',ttsPlay?'on':'off');sounds.configure({sound});sounds.unlock();sounds.play('BUILD');if(!ttsChat&&!ttsPlay)speech?.cancel();$('modal').close();render();return;}
  if(e.target.id==='online-form'){await connect();}
  if(e.target.id==='local-form'){local=true;session=null;installState(createGame(localPlayers(),pendingRules));}
  if(e.target.id==='bid-form')await act({type:'BID',amount:Number($('bid-amount').value)});
  if(e.target.id==='trade-form'){const action={type:'OFFER_TRADE',targetId:$('trade-target').value,giveCash:Number($('give-cash').value),receiveCash:Number($('receive-cash').value),giveProperties:[...e.target.querySelectorAll('[name="give"]:checked')].map(x=>Number(x.value)),receiveProperties:[...e.target.querySelectorAll('[name="receive"]:checked')].map(x=>Number(x.value)),giveCards:Number($('give-cards')?.value||0),receiveCards:Number($('receive-cards')?.value||0)};if(await act(action))$('modal').close();}
});
document.addEventListener('input',e=>{if(e.target.id==='player-name')draftName=e.target.value;if(e.target.id==='room-code')draftCode=e.target.value;if(e.target.dataset.localName!==undefined)localNames[Number(e.target.dataset.localName)]=e.target.value;if(e.target.id==='player-name'||e.target.dataset.localName!==undefined)updateScene(false);});
document.addEventListener('change',async e=>{if(e.target.name==='preset'&&e.target.value){const look=BLOB_PRESETS.find(o=>o.id===e.target.value),form=e.target.form;for(const key of ['hat','glasses','neck','badge'])form.elements.namedItem(key).value=look[key];form.querySelector(`input[name=body][value="${look.body}"]`).checked=true;}if(e.target.id==='local-count'){localCount=Number(e.target.value);renderCenter();updateScene(false);}if(e.target.dataset.localBot!==undefined){localBots[Number(e.target.dataset.localBot)]=e.target.checked;renderCenter();}if(e.target.id==='space-select'){selected=Number(e.target.value);renderProperty();updateScene(false);$('space-select')?.focus();}
  if(e.target.dataset.auctionToggle!==undefined){const auctions=e.target.checked;try{if(state?.kind==='lobby')await session.setRules({...state.settings,auctions});else pendingRules={...pendingRules,auctions};}catch(err){notice(err.message);}render();return;}
  if(e.target.id==='trade-target'){const other=player(e.target.value);$('receive-deeds').innerHTML=tradeChecks(e.target.value,'receive');$('their-cash').textContent=`${t('they have','onda')} ${cash(other?.cash)}`;$('receive-cash').max=other?.cash||0;}if(e.target.closest('#profile-form')){const form=$('profile-form'),preview=form.querySelector('.customization-preview');preview.style.color=form.elements.namedItem('color').value;preview.querySelector('svg').outerHTML=pawnIcon(form.elements.namedItem('pawn').value);}});
$('rules-button').addEventListener('click',()=>openModal(t('How to play','Nasıl oynanır'),rules()));
$('close-modal').addEventListener('click',()=>$('modal').close());
$('modal').addEventListener('click',e=>{if(e.target===$('modal')){const r=$('modal').getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)$('modal').close();}});
window.addEventListener('beforeunload',e=>{if(game()&&!local&&state.phase!=='finished'){e.preventDefault();e.returnValue='';}});
systemTheme.addEventListener('change',()=>updateScene(false));systemMotion.addEventListener('change',()=>render());
speech?.getVoices(); // Chrome loads its voice list lazily.
if(!['stone','bosphorus','terracotta'].includes(palette))palette='stone';
if(draftCode)screen='join';render();ensureScene();
