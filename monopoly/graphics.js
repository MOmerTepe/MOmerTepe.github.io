// Small, original line drawings for the pawn picker and the player list.
const paths = {
  ferry: '<path d="M4 16h24l-4 9H8zM9 16V9h14v7M12 9V5h8v4M3 28q4-4 8 0t8 0 8 0"/><path d="M12 12h2m4 0h2"/>',
  cat: '<path d="M9 27V15L7 6l8 5h3l7-5-1 11v10zM10 20q6 4 12 0M12 15h1m6 0h1M24 25q7 0 4-9"/>',
  tower: '<path d="M8 28h16M10 28V13h12v15M8 13l8-10 8 10zM8 17h16M14 28v-7h4v7M13 14v2m6-2v2"/>',
  tulip: '<path d="M16 29V17M16 23Q5 23 5 16q9 0 11 7M16 26q11-1 11-8-8 0-11 8M16 18C7 18 7 6 7 6l6 5 3-8 3 8 6-5s0 12-9 12z"/>',
  tea: '<path d="M9 6h14q-6 8-1 19H10q5-11-1-19zM6 28h20M10 17h12M12 3h8"/>',
  tram: '<rect x="7" y="7" width="18" height="18" rx="3"/><path d="M10 7l3-4h7l3 4M7 17h18M16 7v10M10 25l-3 4m15-4 3 4M10 22h2m8 0h2"/>',
  simit: '<circle cx="16" cy="16" r="11"/><circle cx="16" cy="16" r="4.5"/><path d="M9 9.5l1.2 1M22.8 9.5l-1.2 1M8 19l1.4-.4M24 19l-1.4-.4M16 6v1.6M13 25.5h1.6M18.5 25.2l1.3-.7"/>',
  gull: '<path d="M3 13q6-6 13 2 7-8 13-2"/><path d="M12 19q4 4 8 0q-4-3-8 0zM20 18l4-1M14 23l-1 4m6-4 1 4"/>',
  cezve: '<path d="M9 11h13l-1.5 4q4 5.5 0 12H10.5q-4-6.5 0-12zM22 12l8-4M7 11l-2.5-2M10 19h11"/>',
  lantern: '<path d="M12 9h8l2 4v11l-2 3h-8l-2-3V13zM13 6h6v3h-6zM16 2v4M10 13h12M10 24h12M16 13v11"/>',
  house: '<path d="M4 15L16 5l12 10M7 13v15h18V13M13 28V18h6v10"/>',
  hotel: '<path d="M6 29V4h20v25M3 29h26M13 29v-7h6v7M11 9h2m6 0h2M11 15h2m6 0h2"/>',
  dice: '<rect x="5" y="5" width="22" height="22" rx="4"/><circle cx="11" cy="11" r="1"/><circle cx="21" cy="21" r="1"/><circle cx="16" cy="16" r="1"/>',
};
// How long each kind of game event plays on the 3D table. The table and the captions both
// schedule from eventTimeline(), so the words always match what is on screen.
export const EVENT_MS = Object.freeze({roll:2500, step:260, jump:950, fly:1500, land:350, card:4000, pay:1150, buy:1100, build:650, sell:450, mortgage:500, unmortgage:500, jail:500, release:300, bankrupt:1300, win:2000, turn:400, auction:400, bid:250, pass:200, sealed:350, reveal:1400, trade:800, debt:600, rentFree:500, own:300, unsold:300, declined:300, jailStay:400});
// The shortest a sped-up event may play: the dice still need time to settle, and a card to be read.
const FLOOR_MS = Object.freeze({roll:1700, card:2600});
export function eventTimeline(events = [], reduced = false, speed = 1) {
  const steps = [];
  let at = 0;
  for (const event of events) {
    const base = event.type === 'move' ? (event.jump ? EVENT_MS.jump : event.fly ? EVENT_MS.fly : event.path.length * EVENT_MS.step) : event.type === 'pay' && !event.amount ? 0 : EVENT_MS[event.type] ?? 0;
    const duration = reduced ? 0 : Math.round(Math.max(Math.min(base, FLOOR_MS[event.type] ?? 0), base * speed));
    steps.push({ event, at, duration }); at += duration;
  }
  return { steps, total: at };
}
export function pawnIcon(id='ferry',className='pawn-icon') {
  return `<svg class="${className}" viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths[id]||paths.ferry}</svg>`;
}

// The table's sounds are real recordings, cut by tools/build_sounds.py from CC0 recordings on Freesound (credits in
// assets/sounds/CREDITS.md): dice on wood, a piece hopping over the board, banknotes, cards, a gavel and a hand bell,
// a cell door, tea glasses and saucers, over the room's background through its windows: waves on the quay, the wind,
// Istanbul's gulls by day and a quiet harbour with crickets after dark, and now and then a ferry's horn. They load
// the first time sound is switched on, the table sounds first and the long background beds after them.
const SOUND_DIR = new URL('./assets/sounds/', import.meta.url);
const SOUND_VERSION = '20261212-1';
const BEDS = ['sea', 'wind', 'gulls', 'night'];
// The beds' levels against the table sounds. Gulls are the day's, the harbour and its crickets the night's.
const BED_LEVEL = { sea: .5, wind: .3, gulls: .28, night: .4 };
// Where each kind of table sound sits in the mix.
const LEVEL = { 'dice-shake': .5, 'dice-hit': .85, 'dice-tap': .5, 'dice-throw': .75, 'token-hop': .4, 'token-land': .6, 'piece-place': .65, 'notes-one': .45, 'notes-few': .5, 'notes-many': .5, 'card-draw': .5, 'card-flip': .45, 'card-return': .3, deed: .55, stamp: .55, bell: .4, 'gavel-tap': .5, gavel: .7, jail: .5, release: .5, crumple: .45, applause: .7, handshake: .5, 'glass-ting': .4, 'glass-tink': .28, sip: .55, 'glass-down': .5, pour: .5, stir: .4, gull: .22, horn: .3 };
const NOTES = [500, 100, 50, 20, 10, 5, 1];
// How many notes change hands for an amount, as the table counts them out.
const noteCount = amount => { let count = 0; for (const value of NOTES) { count += Math.floor(amount / value); amount %= value; } return count; };
// Equal-power fades, so two passes of a bed crossfading never dip.
const FADE_IN = Float32Array.from({ length: 64 }, (_, i) => Math.sin(i / 63 * Math.PI / 2));
const FADE_OUT = Float32Array.from(FADE_IN).reverse();
async function eachAtOnce(items, size, task) { let next = 0; await Promise.all(Array.from({ length: size }, async () => { while (next < items.length) await task(items[next++]); })); }

export class TableSounds {
  constructor({sound=false,ambience=true,night=false,volume={}}={}){
    this.sound=sound;this.ambience=ambience;this.night=night;this.context=null;this.bed=null;this.buses=null;
    this.volume={master:80,fx:80,ambience:80,music:80,...volume};
    // The background music (music.js), which starts and stops with everything else here.
    this.music=null;
    this.groups=null;this.buffers=new Map();this.loading=null;this.last=new Map();this.diceAt=0;this.throwTimer=0;
    if(typeof document!=='undefined')document.addEventListener('visibilitychange',()=>this.syncAmbience());
  }
  configure(options){Object.assign(this,options);this.syncAmbience();}
  // Everything is mixed through four faders: effects, background and music each feed the master. A slider at 80 is
  // unity; the curve is squared, so the steps sound even and 100 is about half as loud again.
  bus(name){
    if(!this.buses){
      const c=this.context,master=c.createGain(),fx=c.createGain(),ambience=c.createGain(),music=c.createGain();
      fx.connect(master);ambience.connect(master);music.connect(master);master.connect(c.destination);
      this.buses={master,fx,ambience,music};this.setVolume({},0);
    }
    return this.buses[name];
  }
  setVolume(volume={},glide=.05){
    Object.assign(this.volume,volume);
    if(!this.buses)return;
    const now=this.context.currentTime;
    for(const name of ['master','fx','ambience','music']){const gain=this.buses[name].gain,level=(Math.max(0,Math.min(100,Number(this.volume[name])||0))/80)**2;if(glide)gain.setTargetAtTime(level,now,glide);else gain.value=level;}
  }
  unlock(){
    if(!this.sound)return;
    try{
      this.context??=new (window.AudioContext||window.webkitAudioContext)();
      this.load();
      if(this.context.state==='suspended')this.context.resume().then(()=>this.syncAmbience()).catch(()=>{});
      else this.syncAmbience();
    }catch{}
  }
  // The list of takes, then the takes themselves, a few at a time. A take that fails to load is simply not played.
  load(){
    if(this.loading)return this.loading;
    const fetchTake=async name=>{try{const response=await fetch(new URL(`${name}?v=${SOUND_VERSION}`,SOUND_DIR));if(response.ok)this.buffers.set(name,await this.context.decodeAudioData(await response.arrayBuffer()));}catch{}};
    return this.loading=(async()=>{
      try{this.groups=await (await fetch(new URL(`sounds.json?v=${SOUND_VERSION}`,SOUND_DIR))).json();}catch{this.groups={};return;}
      const names=groups=>groups.flatMap(group=>(this.groups[group]||[]).map(take=>take[0]));
      await eachAtOnce(names(Object.keys(this.groups).filter(group=>!BEDS.includes(group))),6,fetchTake);
      this.loaded?.();this.loaded=null;
      await eachAtOnce(names(BEDS),2,fetchTake);
      this.syncAmbience();
    })();
  }
  // One take of a group, never the same one twice running when there is a choice.
  take(group){
    const takes=(this.groups?.[group]||[]).filter(take=>this.buffers.has(take[0]));
    if(!takes.length)return null;
    let index=Math.floor(Math.random()*takes.length);
    if(takes.length>1&&takes[index][0]===this.last.get(group))index=(index+1)%takes.length;
    this.last.set(group,takes[index][0]);
    return {buffer:this.buffers.get(takes[index][0]),hit:takes[index][2]||0};
  }
  // Play a take `at` seconds from now. align: its strike (the loudest moment) falls at that time instead of its start.
  // stop: fade it out by that time. rate: a touch faster or slower, since no two knocks of a die are quite alike.
  hit(group,at=0,{gain=1,rate=1,pan=0,align=false,stop=0,out=null}={}){
    const c=this.context,take=c&&this.take(group);
    if(!take)return;
    let when=c.currentTime+Math.max(0,at),offset=0;
    if(align){when-=take.hit/rate;if(when<c.currentTime){offset=(c.currentTime-when)*rate;when=c.currentTime;}}
    const source=c.createBufferSource(),level=c.createGain();
    source.buffer=take.buffer;source.playbackRate.value=rate;level.gain.value=gain*(LEVEL[group]??.5);
    source.connect(level);
    let tail=level;
    if(pan&&c.createStereoPanner){const panner=c.createStereoPanner();panner.pan.value=pan;level.connect(panner);tail=panner;}
    tail.connect(out||this.bus('fx'));
    source.start(when,offset);
    if(stop){const end=c.currentTime+stop;if(end<=when){source.stop();return;}level.gain.setValueAtTime(level.gain.value,Math.max(when,end-.15));level.gain.linearRampToValueAtTime(0,end);source.stop(end+.02);}
  }
  // The background plays while sound and the background are on and the tab is in view; it fades in and out.
  // The music follows the same rules with its own fader.
  syncAmbience(){
    this.music?.sync();
    const c=this.context,want=Boolean(this.sound&&this.ambience&&c&&c.state==='running'&&this.groups&&!(typeof document!=='undefined'&&document.hidden));
    if(want&&!this.bed)this.startAmbience();
    const bed=this.bed;
    if(!bed)return;
    const now=c.currentTime,ramp=(param,value,time)=>{param.cancelScheduledValues(now);param.setValueAtTime(param.value,now);param.linearRampToValueAtTime(value,now+time);};
    clearTimeout(bed.gull);clearTimeout(bed.horn);clearTimeout(bed.end);
    if(!want){ramp(bed.out.gain,0,.6);bed.end=setTimeout(()=>this.stopAmbience(bed),800);return;}
    ramp(bed.out.gain,1,2.5);
    // Dusk and dawn: the gulls give way to the harbour at night, and back.
    for(const name of BEDS){ramp(bed.layers[name].node.gain,BED_LEVEL[name]*(name==='gulls'?(this.night?0:1):name==='night'?(this.night?1:0):1),6);this.loopBed(name);}
    bed.gull=setTimeout(()=>this.gulls(),4000+Math.random()*8000);
    bed.horn=setTimeout(()=>this.horn(),45000+Math.random()*90000);
  }
  startAmbience(){
    const c=this.context,out=c.createGain(),layers={};
    out.gain.value=0;out.connect(this.bus('ambience'));
    for(const name of BEDS){const node=c.createGain();node.gain.value=0;node.connect(out);layers[name]={node,sources:new Set(),timer:0,running:false};}
    this.bed={out,layers,gull:0,horn:0,end:0};
  }
  stopAmbience(bed){
    if(this.bed!==bed)return;
    clearTimeout(bed.gull);clearTimeout(bed.horn);
    for(const layer of Object.values(bed.layers)){clearTimeout(layer.timer);layer.sources.forEach(source=>{try{source.stop();}catch{}});}
    bed.out.disconnect();this.bed=null;
  }
  // A bed plays on and on: each pass starts a few seconds before the last one ends and they crossfade, so there is
  // no seam (and none from the MP3's padding either). The first pass starts somewhere in the middle.
  loopBed(name){
    const bed=this.bed,layer=bed?.layers[name],buffer=this.buffers.get(this.groups?.[name]?.[0]?.[0]);
    if(!layer||!buffer||layer.running)return;
    layer.running=true;
    const c=this.context,overlap=Math.min(4,buffer.duration/4);
    const pass=(when,offset)=>{
      if(this.bed!==bed)return;
      const source=c.createBufferSource(),fade=c.createGain(),end=when+buffer.duration-offset;
      source.buffer=buffer;fade.gain.value=0;source.connect(fade);fade.connect(layer.node);
      fade.gain.setValueCurveAtTime(FADE_IN,when,overlap);fade.gain.setValueCurveAtTime(FADE_OUT,end-overlap,overlap);
      source.start(when,offset);source.stop(end+.05);
      layer.sources.add(source);source.onended=()=>layer.sources.delete(source);
      const next=end-overlap;
      layer.timer=setTimeout(()=>pass(Math.max(next,c.currentTime+.05),0),Math.max(0,(next-c.currentTime-1.5)*1000));
    };
    pass(c.currentTime+.05,Math.random()*Math.max(0,buffer.duration-overlap*3));
  }
  // A gull close by calls now and then, off to one side; after dark they mostly sleep.
  gulls(){
    const bed=this.bed;
    if(!bed)return;
    this.hit('gull',0,{gain:(this.night?.5:.7)+Math.random()*.3,pan:Math.random()*1.4-.7,rate:.95+Math.random()*.1,out:bed.out});
    bed.gull=setTimeout(()=>this.gulls(),(this.night?50000:12000)+Math.random()*(this.night?70000:22000));
  }
  // A ferry sounds its horn across the water every few minutes.
  horn(){
    const bed=this.bed;
    if(!bed)return;
    this.hit('horn',0,{gain:.7+Math.random()*.3,pan:Math.random()*.8-.4,rate:.97+Math.random()*.06,out:bed.out});
    bed.horn=setTimeout(()=>this.horn(),150000+Math.random()*210000);
  }
  // The 3D table plays each throw out in its physics and reports every knock of the dice: when (seconds after the
  // throw, which is `delay` ms away), whether a die struck the table from the air or tipped and touched, and how hard.
  dice(knocks=[],delay=0){
    this.diceAt=typeof performance!=='undefined'?performance.now():Date.now();
    if(!this.sound||!this.context||this.context.state!=='running')return;
    for(const {at,kind,strength} of knocks)this.hit(kind==='hit'&&strength>.25?'dice-hit':'dice-tap',delay/1000+at,{gain:Math.min(1,.15+strength*.9),rate:.94+Math.random()*.12});
  }
  play(kind,event={},speed=1){
    if(!kind||!this.sound||!this.context||this.context.state!=='running')return;
    const s=Math.max(.5,speed),vary=()=>.96+Math.random()*.08;
    switch(kind){
      case 'roll':{
        // The dice are gathered up and shaken in the hands, then thrown. The table's physics plays the knocks of the
        // throw (dice()); without it (no table drawn, or reduced motion) a whole recorded throw stands in.
        const length=Math.max(1.7,2.5*s),thrown=length*.44,now=typeof performance!=='undefined'?performance.now():Date.now();
        this.hit('dice-shake',length*.17,{stop:thrown});
        clearTimeout(this.throwTimer);
        this.throwTimer=setTimeout(()=>{if(this.diceAt<now-200)this.hit('dice-throw',.12,{rate:vary()});},thrown*1000);
        break;
      }
      case 'move':{
        // Square by square the piece hops and comes down on the board; the last step, onto its square, is firmer.
        if(event.jump||event.fly){this.hit('token-land',(event.jump?EVENT_MS.jump:EVENT_MS.fly*.97)*s/1000,{align:true});break;}
        const step=EVENT_MS.step*s/1000,count=event.path?.length||0;
        for(let i=0;i<count;i++){if(i===count-1)this.hit('token-land',(i+1)*step,{align:true});else this.hit('token-hop',(i+1)*step-.01,{gain:.75+Math.random()*.25,rate:vary()});}
        break;
      }
      case 'pay':{
        // The payer takes the notes off the pile and tosses them over (a big payment is a longer count); the
        // payee gathers them in.
        if(!event.amount)break;
        const length=EVENT_MS.pay*s/1000,notes=noteCount(event.amount);
        this.hit(notes<=2?'notes-one':notes<=5?'notes-few':'notes-many',length*.22,{rate:vary()});
        if(notes>1)this.hit('notes-one',length*.92,{gain:.4,rate:vary()});
        break;
      }
      // The deed is dealt onto the buyer's place; an auction is closed with the gavel first.
      case 'buy':if(event.auction)this.hit('gavel',0,{align:true});this.hit('deed',EVENT_MS.buy*s/1000*.8,{align:true,rate:vary()});break;
      case 'card':{
        // Drawn off the deck and turned over; at the end it slides back under the deck, or a kept card goes to
        // its holder's place.
        const length=Math.max(2.6,4*s);
        this.hit('card-draw',.05);this.hit('card-flip',.45,{gain:.8});
        if(event.card?.endsWith('-pass'))this.hit('deed',length*.9,{align:true});else this.hit('card-return',length*.84);
        break;
      }
      // A house is set down on its square; a hotel goes down where the four houses were.
      case 'build':this.hit('piece-place',.02,{rate:vary()});if(event.houses===5)this.hit('piece-place',.2,{rate:vary()*.94});break;
      case 'sell':this.hit('token-hop',0,{gain:.8,rate:vary()});break;
      // The bank stamps a mortgaged deed; paid off, it is turned face up again.
      case 'mortgage':this.hit('stamp',.05);break;
      case 'unmortgage':this.hit('card-flip',0);break;
      case 'jail':this.hit('jail',0);break;
      case 'release':this.hit('release',0);break;
      case 'bankrupt':this.hit('crumple',.1);break;
      case 'win':this.hit('applause',.15);break;
      case 'trade':this.hit('handshake',0);this.hit('deed',.35,{gain:.8});break;
      // The auction: the hand bell opens it, each bid is a tap of the gavel, and a lot that does not sell is closed.
      case 'auction':this.hit('bell',0);break;
      case 'bid':this.hit('gavel-tap',0,{rate:vary()});break;
      case 'unsold':this.hit('gavel',0,{gain:.7,align:true});break;
      // A blind auction: each sealed bid is an envelope laid on the table; opening them is a card turned and the gavel.
      case 'sealed':this.hit('deed',0,{gain:.6,rate:vary()});break;
      case 'reveal':this.hit('card-flip',0);this.hit('gavel-tap',.5,{rate:vary()});break;
      // A spoon on a tea glass: twice for your turn, once for a line of chat; also the sound settings' sample.
      case 'myturn':this.hit('glass-ting',0);break;
      case 'test':if(this.buffers.size)this.hit('glass-ting',0);else this.loaded=()=>this.hit('glass-ting',0);break;
      case 'chat':this.hit('glass-tink',0,{rate:vary()});break;
      // Tea: the glass reaches the lips a moment in, and is set back on its saucer as it comes down.
      case 'sip':this.hit('sip',.85,{align:true,stop:1.35});this.hit('glass-down',1.7,{align:true});break;
      // A fresh glass: the tea runs in as the glass fills, then the spoon stirs it.
      case 'pour':this.hit('pour',.1,{stop:1.5});this.hit('stir',1.45);break;
      // A cup or glass set down on its saucer, and nothing else: switching drinks, or a fresh Turkish coffee (no spoon
      // goes in a Turkish coffee). It lands as the new one touches the table.
      case 'serve':this.hit('glass-down',1.05,{gain:.75,rate:vary()});break;
    }
  }
}
