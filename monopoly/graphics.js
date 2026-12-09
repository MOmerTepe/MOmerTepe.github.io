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
export const EVENT_MS = Object.freeze({roll:2500, step:260, jump:950, fly:1500, land:350, card:4000, pay:1150, buy:1100, build:650, sell:450, mortgage:500, unmortgage:500, jail:500, release:300, bankrupt:1300, win:2000, turn:400, auction:400, bid:250, pass:200, trade:800, debt:600, rentFree:500, own:300, unsold:300, declined:300, jailStay:400});
export function eventTimeline(events = [], reduced = false) {
  const steps = [];
  let at = 0;
  for (const event of events) {
    const duration = reduced ? 0 : event.type === 'move' ? (event.jump ? EVENT_MS.jump : event.fly ? EVENT_MS.fly : event.path.length * EVENT_MS.step) : event.type === 'pay' && !event.amount ? 0 : EVENT_MS[event.type] ?? 0;
    steps.push({ event, at, duration }); at += duration;
  }
  return { steps, total: at };
}
export function pawnIcon(id='ferry',className='pawn-icon') {
  return `<svg class="${className}" viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths[id]||paths.ferry}</svg>`;
}

// Soft synthesized table sounds; silent until the player switches them on.
export class TableSounds {
  constructor({sound=false}={}){this.sound=sound;this.context=null;}
  configure(options){Object.assign(this,options);}
  unlock(){if(!this.sound)return;try{this.context??=new (window.AudioContext||window.webkitAudioContext)();if(this.context.state==='suspended')this.context.resume();}catch{}}
  play(kind){
    if(!this.sound||!this.context||this.context.state!=='running')return;
    const notes=kind==='ROLL'?[160,220,130,260]:kind==='BUILD'?[330,440,660]:kind==='finished'?[262,330,392,523]:kind==='BUY'||kind==='BID'?[440,660]:kind==='chat'?[520,660]:[392];
    notes.forEach((f,i)=>{const time=this.context.currentTime+i*.065,o=this.context.createOscillator(),g=this.context.createGain();o.type=kind==='ROLL'?'triangle':'sine';o.frequency.setValueAtTime(f,time);g.gain.setValueAtTime(0,time);g.gain.linearRampToValueAtTime(.045,time+.008);g.gain.exponentialRampToValueAtTime(.001,time+.13);o.connect(g);g.connect(this.context.destination);o.start(time);o.stop(time+.14);});
  }
}
