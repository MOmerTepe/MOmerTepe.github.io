import { BOARD, GROUPS, OWNABLE_TYPES, CARDS, CARD_BY_ID, cardText } from './board.js?v=20261213-24';
import { DEFAULT_RULES, normalizeRules } from './rules.js?v=20261213-24';
import { PLAYER_COLORS, TOKEN_OPTIONS, sanitizeProfile } from './cosmetics.js?v=20261213-24';

export const STATE_VERSION = 2;
const check = (condition,message) => { if (!condition) throw new Error(message); };
const byId = (state,id) => state.players.find(player => player.id === id);
const current = state => state.players[state.turn];
const active = state => state.players.filter(player => !player.bankrupt);
const cashAmount = value => Number.isSafeInteger(value) && value >= 0;
const ownable = index => Number.isInteger(index) && BOARD[index] && OWNABLE_TYPES.includes(BOARD[index].type);
const groupSpaces = index => GROUPS[BOARD[index]?.group]?.spaces || [index];
const ownsSet = (state,index,id) => groupSpaces(index).every(i => state.properties[i].owner === id);
const nextPhase = state => state.extraRoll ? 'roll' : 'end';
const mortgageValue = index => Math.floor(BOARD[index].price/2);
// The 10% interest owed when a mortgaged deed changes hands.
const transferInterest = index => Math.ceil(mortgageValue(index)/10);
const startAward = settings => settings.salary * (settings.doubleSalaryOnGo ? 2 : 1);
const PASS_CARD = {chance:'o-pass',community:'c-pass'};
// Turns left before a player may trade again: a completed trade locks both players for the table's trade cooldown.
export const tradeWait = (state,id) => Math.max(0,(state?.tradeCooldowns?.[id] ?? 0) - (state?.turnCount ?? 0));
// The lowest bid an open auction takes: more than the highest bid, and at least the reserve on an opening lot.
export const minimumBid = auction => Math.max((auction?.highestBid ?? 0) + 1,auction?.reserve || 1);
// The active players in turn order, starting with the one after the given player.
function playersAfter(state,id) {
  const start = state.players.findIndex(p => p.id === id);
  return state.players.map((_,i) => state.players[(start+1+i) % state.players.length]).filter(p => !p.bankrupt && p.id !== id);
}
// What one player may see of the game: in a blind auction the other players' sealed bids are only marked as sealed.
// The host sends every guest this view, so a bid stays secret until the envelopes are opened.
export function viewFor(state,viewerId) {
  if (!state?.auction?.blind || !state.auction.bids) return state;
  const bids = Object.fromEntries(Object.entries(state.auction.bids).map(([id,amount]) => [id,id === viewerId ? amount : true]));
  return {...state,auction:{...state.auction,bids}};
}
function log(state,text) {
  state.log.push({id:++state.logSequence,text});
  if (state.log.length > 100) state.log.shift();
}
// Structured, ordered events for one action: the 3D table and the narration replay them.
function emit(state,event) { state.events.push(event); }
function random(rng) {
  const value = rng();
  check(typeof value === 'number' && value >= 0 && value < 1,'Random source must return a number between 0 and 1.');
  return value;
}
const rollDie = rng => Math.floor(random(rng) * 6) + 1;
function shuffle(list,rng) {
  const result = [...list];
  for (let i=result.length-1;i>0;i--) { const j = Math.floor(random(rng)*(i+1)); [result[i],result[j]] = [result[j],result[i]]; }
  return result;
}
const why = (kind,extra={}) => ({kind,...extra});
function reasonText(reason) {
  const space = BOARD[reason.space]?.name;
  return ({rent:`rent at ${space}`,tax:space,card:'a card',bail:'leaving the Detour',buy:`buying ${space}`,auction:`winning ${space}`,build:`building at ${space}`,unmortgage:`lifting the mortgage on ${space}`,interest:`interest on ${space}`,payEach:'a card'})[reason.kind] || reason.kind;
}

export function createGame(players,options={},rng=Math.random) {
  check(Array.isArray(players) && players.length >= 2 && players.length <= 6,'A game needs 2–6 players.');
  const settings = normalizeRules(options);
  const ids = new Set();
  const roster = players.map((player,index) => {
    check(player && typeof player.id === 'string' && player.id.length > 0 && !ids.has(player.id),'Every player needs a unique id.');
    check(typeof player.name === 'string' && player.name.trim().length > 0,'Every player needs a name.');
    ids.add(player.id);
    const profile = sanitizeProfile(player,{color:PLAYER_COLORS[index % PLAYER_COLORS.length],token:TOKEN_OPTIONS[index % TOKEN_OPTIONS.length].id});
    return {id:player.id,...profile,bot:player.bot === true,position:0,cash:settings.startingCash,inJail:false,jailTurns:0,jailCards:[],bankrupt:false};
  });
  const state = {
    version:STATE_VERSION,players:roster,turn:0,phase:'roll',dice:[0,0],doubles:0,extraRoll:false,round:1,
    properties:Object.fromEntries(BOARD.filter(space => OWNABLE_TYPES.includes(space.type)).map(space => [space.index,{owner:null,houses:0,mortgaged:false}])),
    bank:{houses:32,hotels:12},pending:null,auction:null,debt:null,trade:null,
    decks:{chance:shuffle(CARDS.chance.map(c => c.id),rng),community:shuffle(CARDS.community.map(c => c.id),rng)},
    log:[],logSequence:0,revision:0,winner:null,standings:null,lastCard:null,lastMove:null,lastAction:null,events:[],settings,freeParkingPot:0,
    // turnCount counts every turn started, for the trade cooldown; opening holds the opening auction while it runs.
    turnCount:0,tradeCooldowns:{},opening:null,
  };
  log(state,`${roster.map(p => p.name).join(', ')} joined Istanbul Exchange. ${roster[0].name} goes first.`);
  if (settings.dealProperties) {
    // Short game: the banker deals deeds and each player pays the printed price.
    const deck = shuffle(Object.keys(state.properties).map(Number),rng);
    for (let round=0;round<settings.dealProperties;round++) for (const player of roster) {
      const at = deck.findIndex(index => BOARD[index].price <= player.cash);
      if (at < 0) continue;
      const [index] = deck.splice(at,1);
      player.cash -= BOARD[index].price; state.properties[index].owner = player.id;
      log(state,`${player.name} was dealt ${BOARD[index].name} for ₺${BOARD[index].price}.`);
    }
  }
  if (settings.openingAuction) {
    // One random deed per player goes under the hammer before the first roll; each player can win one of them.
    const lots = shuffle(Object.keys(state.properties).map(Number).filter(index => !state.properties[index].owner),rng).slice(0,roster.length);
    if (lots.length) {
      state.opening = {lots,next:0,winners:[]};
      log(state,`Opening auction: ${lots.length} deeds, one at a time. Each player can win one, and bids start at half the printed price.`);
      openNextLot(state);
    }
  }
  return state;
}

// The opening auction's next lot, offered to everyone who has not won one yet, or the first turn once it is over.
function openNextLot(state) {
  const opening = state.opening;
  while (opening.next < opening.lots.length) {
    const property = opening.lots[opening.next++];
    const bidders = state.players.filter(p => !p.bankrupt && !opening.winners.includes(p.id));
    if (!bidders.length) break;
    if (state.properties[property].owner) continue;
    // Each lot is opened by the next player round the table.
    const first = state.players.map((_,i) => state.players[(opening.next-1+i) % state.players.length]).find(p => bidders.includes(p));
    state.auction = {property,highestBid:0,highestBidder:null,activeBidders:bidders.map(p => p.id),bidderId:first.id,returnPhase:'roll',
      reserve:mortgageValue(property),opening:{lot:opening.next,lots:opening.lots.length}};
    state.phase = 'auction';
    emit(state,{type:'auction',property,opening:true,lot:opening.next,lots:opening.lots.length,reserve:state.auction.reserve});
    log(state,`Opening lot ${opening.next} of ${opening.lots.length}: ${BOARD[property].name}, from ₺${state.auction.reserve}. ${first.name} bids first.`);
    return;
  }
  state.opening = null; state.auction = null; state.phase = 'roll';
  emit(state,{type:'turn',playerId:current(state).id,round:state.round});
  log(state,`The opening auction is over. ${current(state).name}'s turn.`);
}

export function calculateRent(state,index,diceTotal=state.dice.reduce((sum,die) => sum + die,0),cardMultiplier=1) {
  if (!ownable(index)) return 0;
  const asset = state.properties[index];
  if (!asset || !asset.owner || asset.mortgaged) return 0;
  const space = BOARD[index];
  const multiplier = (state.settings?.rentMultiplier ?? DEFAULT_RULES.rentMultiplier) * cardMultiplier;
  if (space.type === 'railroad') {
    const count = BOARD.filter(s => s.type === 'railroad' && state.properties[s.index].owner === asset.owner).length;
    return Math.ceil(space.rents[count-1] * multiplier);
  }
  if (space.type === 'utility') {
    const count = BOARD.filter(s => s.type === 'utility' && state.properties[s.index].owner === asset.owner).length;
    return Math.ceil(diceTotal * (count === 2 ? 10 : 4) * multiplier);
  }
  return Math.ceil(space.rents[asset.houses] * (asset.houses === 0 && ownsSet(state,index,asset.owner) ? 2 : 1) * multiplier);
}

// Cash plus what the bank pays for liquidating unencumbered assets and buildings.
export function assetValue(state,playerId) {
  const player = byId(state,playerId);
  if (!player) return 0;
  return player.cash + Object.entries(state.properties).reduce((sum,[index,asset]) => {
    if (asset.owner !== playerId) return sum;
    const space = BOARD[index];
    return sum + (asset.mortgaged ? 0 : Math.floor(space.price/2)) + asset.houses * (space.buildCost || 0)/2;
  },0);
}

// Classic net worth: cash, printed deed prices (half when mortgaged) and buildings at cost.
// Used for the 10% income tax and to rank players when a round limit ends the game.
export function netWorth(state,playerId) {
  const player = byId(state,playerId);
  if (!player) return 0;
  return player.cash + Object.entries(state.properties).reduce((sum,[index,asset]) => {
    if (asset.owner !== playerId) return sum;
    const space = BOARD[index];
    return sum + (asset.mortgaged ? mortgageValue(index) : space.price) + asset.houses * (space.buildCost || 0);
  },0);
}

function receive(state,player,amount,reason,from=null) {
  if (amount <= 0) return;
  player.cash += amount;
  emit(state,{type:'pay',from,to:player.id,amount,reason});
}

function charge(state,payer,amount,creditorId,reason,returnPhase=nextPhase(state),effect=null) {
  if (amount <= 0) return true;
  if (payer.cash >= amount) {
    payer.cash -= amount;
    if (creditorId) {
      byId(state,creditorId).cash += amount;
      emit(state,{type:'pay',from:payer.id,to:creditorId,amount,reason});
    } else if (effect?.split?.length) {
      const share = amount / effect.split.length;
      for (const id of effect.split) { byId(state,id).cash += share; emit(state,{type:'pay',from:payer.id,to:id,amount:share,reason}); }
    } else {
      if (effect?.parkingContribution) state.freeParkingPot += amount;
      emit(state,{type:'pay',from:payer.id,to:effect?.parkingContribution ? 'pot' : null,amount,reason});
    }
    log(state,`${payer.name} paid ₺${amount} ${creditorId ? `to ${byId(state,creditorId).name}` : effect?.split ? 'to the other players' : 'to the bank'} (${reasonText(reason)}).`);
    return true;
  }
  state.debt = {playerId:payer.id,creditorId,amount,reason:reasonText(reason),why:reason,returnPhase,effect};
  state.phase = 'debt';
  state.trade = null;
  emit(state,{type:'debt',playerId:payer.id,to:creditorId,amount,reason});
  log(state,`${payer.name} owes ₺${amount} for ${reasonText(reason)}. Sell buildings or mortgage properties to pay.`);
  return false;
}

function sendToJail(state,player,cause) {
  const from = player.position;
  if (!state.lastMove) state.lastMove = {id:state.revision+1,playerId:player.id,from,path:[],teleports:[]};
  state.lastMove.teleports.push({at:state.lastMove.path.length,from,to:10});
  state.lastMove.path.push(10);
  emit(state,{type:'move',playerId:player.id,from,path:[10],jump:true});
  player.position = 10;
  player.inJail = true;
  player.jailTurns = 0;
  state.extraRoll = false;
  state.doubles = 0;
  state.phase = 'end';
  emit(state,{type:'jail',playerId:player.id,cause});
  log(state,`${player.name} must take a detour. Roll doubles or pay ₺${state.settings.bail} to leave.`);
}

function release(state,player,method) {
  player.inJail = false; player.jailTurns = 0;
  emit(state,{type:'release',playerId:player.id,method});
}

function move(state,player,steps,rng,options={}) {
  const {collectSalary=true} = options;
  const oldPosition = player.position;
  const total = oldPosition + steps;
  if (!state.lastMove) state.lastMove = {id:state.revision+1,playerId:player.id,from:oldPosition,path:[],teleports:[]};
  const path = [];
  for (let step=1;step<=Math.abs(steps);step++) path.push(((oldPosition + Math.sign(steps)*step) % 40 + 40) % 40);
  state.lastMove.path.push(...path);
  emit(state,{type:'move',playerId:player.id,from:oldPosition,path,...(options.fly ? {fly:true} : {})});
  player.position = ((total % 40) + 40) % 40;
  if (collectSalary && steps > 0 && total >= 40) {
    const salary = state.settings.salary * (state.settings.doubleSalaryOnGo && player.position === 0 ? 2 : 1);
    receive(state,player,salary,why('salary',{exact:player.position === 0}));
    log(state,`${player.name} ${player.position === 0 ? 'landed on' : 'passed'} START and collected ₺${salary}.`);
  }
  land(state,player,rng,options);
}

function moveTo(state,player,destination,rng,options={}) {
  move(state,player,(destination-player.position+40)%40,rng,options);
}

function drawCard(state,player,deck,rng) {
  state.decks ??= {chance:CARDS.chance.map(c => c.id),community:CARDS.community.map(c => c.id)};
  const id = state.decks[deck].shift();
  const card = CARD_BY_ID[id], effect = card.effect;
  // Cards go back under the deck; a Detour pass stays with its holder until used.
  if (effect.kind !== 'pass') state.decks[deck].push(id);
  const text = cardText(id,'en',startAward(state.settings));
  state.lastCard = {type:deck,id,text,playerId:player.id};
  emit(state,{type:'card',playerId:player.id,deck,card:id});
  log(state,`${player.name}: ${text}`);
  const reason = why('card',{card:id});
  // Card moves fly the piece straight to the destination instead of stepping square by square.
  if (effect.kind === 'moveTo') return moveTo(state,player,effect.to,rng,{fly:true});
  if (effect.kind === 'nearest') {
    const targets = BOARD.filter(s => s.type === effect.target).map(s => s.index);
    const destination = targets.find(index => index > player.position) ?? targets[0];
    return moveTo(state,player,destination,rng,effect.target === 'railroad' ? {rentMultiplier:2,fly:true} : {utilityTen:true,fly:true});
  }
  if (effect.kind === 'back') return move(state,player,-effect.steps,rng,{collectSalary:false,fly:true});
  if (effect.kind === 'jail') return sendToJail(state,player,'card');
  if (effect.kind === 'pass') { player.jailCards.push(deck); return; }
  if (effect.kind === 'money') {
    if (effect.amount > 0) receive(state,player,effect.amount,reason);
    else charge(state,player,-effect.amount,null,reason);
    return;
  }
  if (effect.kind === 'repairs') {
    const amount = Object.values(state.properties).filter(a => a.owner === player.id).reduce((sum,a) => sum + (a.houses === 5 ? effect.hotel : a.houses*effect.house),0);
    if (!amount) emit(state,{type:'note',playerId:player.id,note:'noRepairs'});
    charge(state,player,amount,null,reason);
    return;
  }
  const others = active(state).filter(p => p.id !== player.id);
  if (effect.kind === 'payEach') charge(state,player,effect.amount*others.length,null,reason,nextPhase(state),{split:others.map(p => p.id)});
  else if (effect.kind === 'collectEach') {
    // shortcut: a player short of cash pays what they hold instead of entering debt; the sums are tiny.
    for (const other of others) {
      const amount = Math.min(effect.amount,other.cash);
      if (!amount) continue;
      other.cash -= amount;
      receive(state,player,amount,reason,other.id);
    }
  }
}

function land(state,player,rng,{rentMultiplier=1,utilityTen=false}={}) {
  const space = BOARD[player.position];
  state.phase = nextPhase(state);
  emit(state,{type:'land',playerId:player.id,space:space.index});
  log(state,`${player.name} arrived at ${space.name}.`);
  if (ownable(space.index)) {
    const asset = state.properties[space.index], owner = byId(state,asset.owner);
    if (!asset.owner) {
      state.pending = {property:space.index,returnPhase:state.phase};
      state.phase = 'purchase';
    } else if (asset.owner === player.id) emit(state,{type:'own',playerId:player.id,space:space.index});
    else if (asset.mortgaged) emit(state,{type:'rentFree',playerId:player.id,space:space.index,reason:'mortgaged'});
    else if (owner.inJail && !state.settings.jailRent) {
      emit(state,{type:'rentFree',playerId:player.id,space:space.index,reason:'jail'});
      log(state,`${owner.name} is on a detour, so no rent is due.`);
    } else {
      const total = state.dice[0] + state.dice[1];
      const rent = utilityTen && space.type === 'utility' ? Math.ceil(total*10*state.settings.rentMultiplier) : calculateRent(state,space.index,undefined,rentMultiplier);
      charge(state,player,rent,asset.owner,why('rent',{space:space.index}));
    }
  } else if (space.type === 'tax') {
    if (state.settings.incomeTax === 'choice' && space.index === 4) {
      state.pending = {tax:space.index,returnPhase:state.phase,flat:space.amount,percent:Math.ceil(netWorth(state,player.id)/10)};
      state.phase = 'tax';
    } else charge(state,player,space.amount,null,why('tax',{space:space.index}),nextPhase(state),{parkingContribution:state.settings.freeParkingPot});
  } else if (space.type === 'parking' && state.settings.freeParkingPot && state.freeParkingPot > 0) {
    const pot = state.freeParkingPot;
    state.freeParkingPot = 0;
    receive(state,player,pot,why('pot'),'pot');
    log(state,`${player.name} collected the ₺${pot} Tea Break pot.`);
  }
  else if (space.type === 'goToJail') sendToJail(state,player,'space');
  else if (space.type === 'chance' || space.type === 'community') drawCard(state,player,space.type,rng);
}

function settleDebt(state,rng) {
  if (!state.debt) return;
  const debt = state.debt;
  const player = byId(state,debt.playerId);
  if (player.cash < debt.amount) return;
  state.debt = null;
  state.phase = debt.returnPhase;
  charge(state,player,debt.amount,debt.creditorId,debt.why || why(debt.reason),debt.returnPhase,debt.effect);
  if (debt.effect?.release) release(state,player,'bail');
  if (debt.effect?.move) move(state,player,debt.effect.move,rng);
}

function finishAuction(state) {
  const auction = state.auction;
  state.auction = null;
  if (auction.highestBidder) {
    const winner = byId(state,auction.highestBidder);
    winner.cash -= auction.highestBid;
    emit(state,{type:'pay',from:winner.id,to:null,amount:auction.highestBid,reason:why('auction',{space:auction.property})});
    state.properties[auction.property].owner = winner.id;
    emit(state,{type:'buy',playerId:winner.id,property:auction.property,price:auction.highestBid,auction:true});
    log(state,`${winner.name} won ${BOARD[auction.property].name} at auction for ₺${auction.highestBid}.`);
  } else {
    emit(state,{type:'unsold',property:auction.property});
    log(state,`No bids for ${BOARD[auction.property].name}; it stays with the bank.`);
  }
  if (auction.opening && state.opening) {
    if (auction.highestBidder) state.opening.winners.push(auction.highestBidder);
    return openNextLot(state);
  }
  state.phase = auction.returnPhase;
}

// A sealed bid (0 for none) in a blind auction. When every bidder has sealed one, the envelopes are opened: the highest
// bid wins and is paid in full, and a tie goes to the first of them in turn order after the player who refused.
function sealBid(state,player,amount) {
  const auction = state.auction;
  auction.bids[player.id] = amount;
  emit(state,{type:'sealed',playerId:player.id,property:auction.property});
  log(state,`${player.name} sealed a bid.`);
  const waiting = auction.activeBidders.filter(id => !Object.hasOwn(auction.bids,id));
  if (waiting.length) { auction.bidderId = waiting[0]; return; }
  let best = null;
  for (const id of auction.activeBidders) if (auction.bids[id] > 0 && (!best || auction.bids[id] > auction.bids[best])) best = id;
  auction.highestBidder = best; auction.highestBid = best ? auction.bids[best] : 0;
  const bids = auction.activeBidders.map(id => ({playerId:id,amount:auction.bids[id]}));
  emit(state,{type:'reveal',property:auction.property,bids,winner:best});
  log(state,`The sealed bids for ${BOARD[auction.property].name}: ${bids.map(b => `${byId(state,b.playerId).name} ${b.amount ? `₺${b.amount}` : 'no bid'}`).join(', ')}.`);
  finishAuction(state);
}

function advanceAuction(state,previousBidder) {
  const auction = state.auction;
  const candidates = auction.activeBidders.filter(id => id !== auction.highestBidder);
  if (!candidates.length) return finishAuction(state);
  const start = state.players.findIndex(p => p.id === previousBidder);
  for (let offset=1;offset<=state.players.length;offset++) {
    const candidate = state.players[(start+offset)%state.players.length].id;
    if (candidates.includes(candidate)) { auction.bidderId=candidate; return; }
  }
}

function finishByWorth(state) {
  const standings = active(state).map(p => ({id:p.id,worth:netWorth(state,p.id)})).sort((a,b) => b.worth-a.worth);
  state.phase = 'finished'; state.winner = standings[0].id; state.standings = standings;
  emit(state,{type:'win',playerId:state.winner,reason:'rounds',standings});
  log(state,`The ${state.settings.roundLimit}-round limit is reached. ${byId(state,state.winner).name} wins with a net worth of ₺${standings[0].worth}.`);
}

function nextTurn(state) {
  state.pending = null;
  state.trade = null;
  state.doubles = 0;
  state.extraRoll = false;
  state.dice = [0,0];
  const before = state.turn;
  state.turnCount = (state.turnCount ?? 0) + 1;
  for (let i=0;i<state.players.length;i++) {
    state.turn = (state.turn+1)%state.players.length;
    if (!current(state).bankrupt) break;
  }
  if (state.turn <= before) state.round = (state.round ?? 1) + 1;
  if (state.settings.roundLimit && state.round > state.settings.roundLimit) return finishByWorth(state);
  state.phase = 'roll';
  emit(state,{type:'turn',playerId:current(state).id,round:state.round});
  log(state,`${current(state).name}'s turn.`);
}

function tradeInterest(trade) {
  return {
    from:trade.receiveProperties.reduce((sum,index) => sum + (trade.mortgaged?.includes(index) ? transferInterest(index) : 0),0),
    to:trade.giveProperties.reduce((sum,index) => sum + (trade.mortgaged?.includes(index) ? transferInterest(index) : 0),0),
  };
}

function validateTrade(state,trade) {
  const from = byId(state,trade.fromId), to = byId(state,trade.toId);
  check(from && to && !from.bankrupt && !to.bankrupt && from !== to,'Choose another active player.');
  // The trade cooldown: money and deeds can only pass between players so often, so allies cannot hand rent straight back.
  for (const [who,you] of [[from,true],[to,false]]) {
    const wait = tradeWait(state,who.id);
    check(!wait,you ? `You traded recently. You can trade again in ${wait} turn${wait === 1 ? '' : 's'}.` : `${who.name} traded recently and can trade again in ${wait} turn${wait === 1 ? '' : 's'}.`);
  }
  check(cashAmount(trade.giveCash) && cashAmount(trade.receiveCash),'Trade cash must be a whole nonnegative amount.');
  check(from.cash >= trade.giveCash && to.cash >= trade.receiveCash,'A player no longer has enough cash for this trade.');
  check(Number.isInteger(trade.giveCards) && trade.giveCards >= 0 && trade.giveCards <= from.jailCards.length,'You do not hold that many Detour passes.');
  check(Number.isInteger(trade.receiveCards) && trade.receiveCards >= 0 && trade.receiveCards <= to.jailCards.length,'They do not hold that many Detour passes.');
  const all = [...trade.giveProperties,...trade.receiveProperties];
  check(new Set(all).size === all.length,'A property can appear only once in a trade.');
  for (const [indices,owner] of [[trade.giveProperties,from.id],[trade.receiveProperties,to.id]]) {
    check(Array.isArray(indices) && indices.length <= 28,'Invalid property list.');
    for (const index of indices) {
      check(ownable(index) && state.properties[index].owner === owner,'Only the property owner can trade it.');
      check(groupSpaces(index).every(i => state.properties[i].houses === 0),'Sell every building in a color group before trading a property from it.');
    }
  }
  check(all.length || trade.giveCash || trade.receiveCash || trade.giveCards || trade.receiveCards,'A trade must include cash, a property or a Detour pass.');
  trade.mortgaged = all.filter(index => state.properties[index].mortgaged);
  const interest = tradeInterest(trade);
  check(from.cash - trade.giveCash + trade.receiveCash >= interest.from,`${from.name} would need ₺${interest.from} for the 10% interest on mortgaged deeds.`);
  check(to.cash - trade.receiveCash + trade.giveCash >= interest.to,`${to.name} would need ₺${interest.to} for the 10% interest on mortgaged deeds.`);
}

function manageProperty(state,player,action) {
  const index = action.property;
  check(ownable(index),'Choose a valid property.');
  const asset = state.properties[index], space = BOARD[index];
  check(asset.owner === player.id,'You do not own this property.');
  const group = groupSpaces(index);
  if (action.type === 'BUILD') {
    check(state.phase !== 'debt','Pay the debt before building.');
    check(space.type === 'property','You can only build on a district.');
    check(ownsSet(state,index,player.id),'Own the complete color group before building.');
    check(group.every(i => !state.properties[i].mortgaged),'Unmortgage the complete group before building.');
    check(asset.houses < 5,'This district already has a hotel.');
    check(!state.settings.evenBuilding || asset.houses === Math.min(...group.map(i => state.properties[i].houses)),'Build evenly across the color group.');
    check(player.cash >= space.buildCost,'Not enough cash to build.');
    if (asset.houses === 4) {
      check(state.bank.hotels > 0,'The bank has no hotels left.');
      state.bank.hotels--; state.bank.houses += 4;
    } else { check(state.bank.houses > 0,'The bank has no houses left.'); state.bank.houses--; }
    asset.houses++; player.cash -= space.buildCost;
    emit(state,{type:'pay',from:player.id,to:null,amount:space.buildCost,reason:why('build',{space:index})});
    emit(state,{type:'build',playerId:player.id,property:index,houses:asset.houses});
    log(state,`${player.name} built ${asset.houses === 5 ? 'a hotel' : 'a house'} at ${space.name}.`);
  } else if (action.type === 'SELL_BUILDING') {
    check(asset.houses > 0,'This property has no buildings to sell.');
    check(!state.settings.evenBuilding || asset.houses === Math.max(...group.map(i => state.properties[i].houses)),'Sell buildings evenly across the color group.');
    if (asset.houses === 5) {
      check(state.bank.houses >= 4,'The bank needs four houses to exchange for this hotel.');
      state.bank.hotels++; state.bank.houses -= 4;
    } else state.bank.houses++;
    asset.houses--;
    emit(state,{type:'sell',playerId:player.id,property:index,houses:asset.houses});
    receive(state,player,space.buildCost/2,why('sell',{space:index}));
    log(state,`${player.name} sold a building at ${space.name} for ₺${space.buildCost/2}.`);
  } else if (action.type === 'SELL_GROUP') {
    check(space.type === 'property','Only a district color group can have buildings.');
    check(ownsSet(state,index,player.id),'You must own the complete color group.');
    check(group.some(i => state.properties[i].houses > 0),'This color group has no buildings to sell.');
    let proceeds=0;
    for (const i of group) {
      const deed=state.properties[i];
      proceeds += deed.houses*BOARD[i].buildCost/2;
      if (deed.houses === 5) state.bank.hotels++; else state.bank.houses += deed.houses;
      deed.houses=0;
      emit(state,{type:'sell',playerId:player.id,property:i,houses:0});
    }
    receive(state,player,proceeds,why('sell',{space:index}));
    log(state,`${player.name} sold all buildings in ${GROUPS[space.group].name} for ₺${proceeds}.`);
  } else if (action.type === 'MORTGAGE') {
    check(!asset.mortgaged,'This property is already mortgaged.');
    check(group.every(i => state.properties[i].houses === 0),'Sell every building in this color group before mortgaging.');
    asset.mortgaged = true;
    emit(state,{type:'mortgage',playerId:player.id,property:index});
    receive(state,player,mortgageValue(index),why('mortgage',{space:index}));
    log(state,`${player.name} mortgaged ${space.name} for ₺${mortgageValue(index)}.`);
  } else {
    check(state.phase !== 'debt','Pay the debt before unmortgaging.');
    check(asset.mortgaged,'This property is not mortgaged.');
    const cost = Math.ceil(mortgageValue(index)*11/10);
    check(player.cash >= cost,`You need ₺${cost} to unmortgage this property.`);
    player.cash -= cost; asset.mortgaged = false;
    emit(state,{type:'pay',from:player.id,to:null,amount:cost,reason:why('unmortgage',{space:index})});
    emit(state,{type:'unmortgage',playerId:player.id,property:index});
    log(state,`${player.name} unmortgaged ${space.name} for ₺${cost}.`);
  }
}

function useJailCard(state,player) {
  const deck = player.jailCards.pop();
  state.decks[deck].push(PASS_CARD[deck]);
  release(state,player,'card');
  log(state,`${player.name} used a free detour pass.`);
}

export function applyAction(previous,actorId,action,rng=Math.random) {
  check(previous && previous.version === STATE_VERSION,'Unsupported game state.');
  check(action && typeof action.type === 'string','Choose a valid action.');
  check(previous.phase !== 'finished','The game is finished.');
  const state = structuredClone(previous);
  state.settings = normalizeRules(state.settings);
  state.freeParkingPot ??= 0;
  state.round ??= 1;
  state.turnCount ??= 0;
  state.tradeCooldowns ??= {};
  state.lastMove = null;
  state.events = [];
  state.lastAction = {id:state.revision+1,type:action.type,playerId:actorId};
  if (ownable(action.property)) state.lastAction.property = action.property;
  const player = byId(state,actorId);
  check(player && !player.bankrupt,'You are not an active player in this game.');
  const tradeResponse = ['ACCEPT_TRADE','REJECT_TRADE'].includes(action.type);
  if (tradeResponse) {
    check(state.trade && state.trade.toId === actorId,'There is no trade offer for you.');
    check(action.tradeId === state.trade.id,'This trade offer has changed. Review the current offer first.');
  } else if (state.phase === 'auction') {
    check(['BID','PASS'].includes(action.type),'Finish the auction first.');
    if (state.auction.blind) {
      check(state.auction.activeBidders.includes(actorId),actorId === state.auction.refusedBy ? 'You refused this deed, so the other players bid for it.' : 'You are not bidding in this auction.');
      check(!Object.hasOwn(state.auction.bids,actorId),'Your bid is already sealed.');
    } else check(state.auction.bidderId === actorId,'Wait for your auction turn.');
  } else {
    check(current(state).id === actorId,'It is not your turn.');
    if (state.phase === 'debt') check(['SELL_BUILDING','SELL_GROUP','MORTGAGE','BANKRUPT','OFFER_TRADE','CANCEL_TRADE'].includes(action.type),'Sell buildings, mortgage property, negotiate a trade, or declare bankruptcy.');
    if (state.phase === 'tax') check(action.type === 'PAY_TAX','Choose how to pay the City Tax first.');
  }

  switch (action.type) {
    case 'ROLL': {
      check(state.phase === 'roll','You cannot roll now.');
      check(!state.trade,'Finish or cancel the trade first.');
      state.lastCard = null;
      state.dice = [rollDie(rng),rollDie(rng)];
      const [a,b] = state.dice, steps = a+b, doubles = a===b;
      // streak counts doubles in this turn, so captions can say "second doubles" and why a third sends you away.
      emit(state,{type:'roll',playerId:player.id,dice:[a,b],doubles,inJail:player.inJail,streak:doubles && !player.inJail ? state.doubles+1 : 0});
      log(state,`${player.name} rolled ${a} + ${b}.`);
      if (player.inJail) {
        state.extraRoll = false;
        if (doubles) {
          release(state,player,'doubles');
          log(state,`${player.name} rolled doubles and left the detour.`);
          move(state,player,steps,rng);
        } else {
          player.jailTurns++;
          state.phase = 'end';
          if (player.jailTurns >= 3) {
            // A held pass is spent before any bail is charged.
            if (player.jailCards.length) { useJailCard(state,player); move(state,player,steps,rng); }
            else if (charge(state,player,state.settings.bail,null,why('bail'),'end',{release:true,move:steps})) {
              release(state,player,'bail'); move(state,player,steps,rng);
            }
          } else {
            emit(state,{type:'jailStay',playerId:player.id,attempt:player.jailTurns});
            log(state,`${player.name} stays on the detour (${player.jailTurns}/3 attempts).`);
          }
        }
      } else {
        state.extraRoll = doubles;
        state.doubles = doubles ? state.doubles+1 : 0;
        if (state.doubles >= 3) sendToJail(state,player,'doubles');
        else move(state,player,steps,rng);
      }
      break;
    }
    case 'BUY': {
      check(state.phase === 'purchase' && state.pending,'There is no property to buy.');
      const index = state.pending.property, price = BOARD[index].price;
      check(player.cash >= price,state.settings.auctions ? 'Not enough cash. Send the property to auction instead.' : 'Not enough cash. Skip this purchase instead.');
      state.lastAction.property = index;
      player.cash -= price; state.properties[index].owner = player.id;
      emit(state,{type:'pay',from:player.id,to:null,amount:price,reason:why('buy',{space:index})});
      emit(state,{type:'buy',playerId:player.id,property:index,price});
      state.phase = state.pending.returnPhase; state.pending = null;
      log(state,`${player.name} bought ${BOARD[index].name} for ₺${price}.`);
      break;
    }
    case 'AUCTION': {
      check(state.phase === 'purchase' && state.pending,'There is no property to auction.');
      state.lastAction.property = state.pending.property;
      if (!state.settings.auctions) {
        emit(state,{type:'declined',playerId:player.id,property:state.pending.property});
        log(state,`${player.name} declined ${BOARD[state.pending.property].name}; it stays with the bank.`);
        state.phase = state.pending.returnPhase; state.pending = null;
        break;
      }
      state.auction = {property:state.pending.property,highestBid:0,highestBidder:null,activeBidders:active(state).map(p => p.id),bidderId:player.id,returnPhase:state.pending.returnPhase};
      state.pending = null; state.phase = 'auction';
      emit(state,{type:'auction',playerId:player.id,property:state.auction.property});
      log(state,`${BOARD[state.auction.property].name} is up for auction. Everyone may bid, including ${player.name}.`);
      break;
    }
    case 'BID': {
      check(state.phase === 'auction','There is no auction.');
      if (state.auction.blind) {
        check(cashAmount(action.amount) && action.amount > 0,'Seal a whole amount above ₺0, or seal no bid.');
        check(player.cash >= action.amount,'Your bid exceeds your cash.');
        sealBid(state,player,action.amount); break;
      }
      check(cashAmount(action.amount) && action.amount > state.auction.highestBid,'Bid a whole amount higher than the current bid.');
      check(action.amount >= minimumBid(state.auction),`Bids on this lot start at ₺${minimumBid(state.auction)}.`);
      check(player.cash >= action.amount,'Your bid exceeds your cash.');
      state.auction.highestBid = action.amount; state.auction.highestBidder = player.id;
      emit(state,{type:'bid',playerId:player.id,amount:action.amount,property:state.auction.property});
      log(state,`${player.name} bid ₺${action.amount}.`);
      advanceAuction(state,actorId); break;
    }
    case 'PASS': {
      check(state.phase === 'auction','You can only pass during an auction.');
      if (state.auction.blind) { sealBid(state,player,0); break; }
      state.auction.activeBidders = state.auction.activeBidders.filter(id => id !== actorId);
      emit(state,{type:'pass',playerId:player.id,property:state.auction.property});
      log(state,`${player.name} passed on this auction.`);
      advanceAuction(state,actorId); break;
    }
    case 'REFUSE': {
      // A blind auction: the player who landed turns the deed down outright, and everyone else seals one bid for it.
      check(state.phase === 'purchase' && state.pending,'There is no property to refuse.');
      check(state.settings.blindAuction,'Blind auctions are off at this table.');
      const index = state.pending.property, bidders = playersAfter(state,actorId).map(p => p.id);
      state.lastAction.property = index;
      state.auction = {property:index,blind:true,refusedBy:actorId,bids:{},activeBidders:bidders,bidderId:bidders[0],highestBid:0,highestBidder:null,returnPhase:state.pending.returnPhase};
      state.pending = null; state.phase = 'auction';
      emit(state,{type:'auction',playerId:player.id,property:index,blind:true});
      log(state,`${player.name} refused ${BOARD[index].name}. The other players each seal one bid; the highest wins and pays it.`);
      break;
    }
    case 'PAY_TAX': {
      check(state.phase === 'tax' && state.pending?.tax !== undefined,'There is no tax to pay.');
      check(['flat','percent'].includes(action.choice),'Choose a flat fee or 10% of your net worth.');
      const {tax,returnPhase} = state.pending, amount = state.pending[action.choice];
      state.pending = null; state.phase = returnPhase;
      charge(state,player,amount,null,why('tax',{space:tax,choice:action.choice}),returnPhase,{parkingContribution:state.settings.freeParkingPot});
      break;
    }
    case 'END_TURN':
      check(state.phase === 'end','Finish your turn actions first.');
      check(!state.trade,'Finish or cancel the trade first.');
      nextTurn(state); break;
    case 'BUILD': case 'SELL_BUILDING': case 'SELL_GROUP': case 'MORTGAGE': case 'UNMORTGAGE':
      check(['roll','end','debt'].includes(state.phase),'Finish the current decision first.');
      check(!state.trade,'Finish or cancel the trade first.');
      manageProperty(state,player,action);
      settleDebt(state,rng); break;
    case 'PAY_BAIL':
      check(state.phase === 'roll' && player.inJail,'You can leave a detour before rolling.');
      check(!state.trade,'Finish or cancel the trade first.');
      if (player.jailCards.length) useJailCard(state,player);
      else if (charge(state,player,state.settings.bail,null,why('bail'),'roll',{release:true})) release(state,player,'bail');
      break;
    case 'BANKRUPT': {
      check(state.phase === 'debt' && state.debt.playerId === actorId,'You can declare bankruptcy only when you owe a debt.');
      const creditor = state.debt.creditorId ? byId(state,state.debt.creditorId) : null;
      if (player.cash) emit(state,{type:'pay',from:player.id,to:creditor?.id ?? (state.debt.effect?.parkingContribution ? 'pot' : null),amount:player.cash,reason:why('bankrupt')});
      if (creditor) creditor.cash += player.cash;
      else if (state.debt.effect?.parkingContribution) state.freeParkingPot += player.cash;
      player.cash = 0; player.bankrupt = true;
      for (const [index,asset] of Object.entries(state.properties)) {
        if (asset.owner !== actorId) continue;
        if (asset.houses === 5) state.bank.hotels++; else state.bank.houses += asset.houses;
        // Buildings are liquidated to the creditor at half cost; ownership survives.
        if (creditor && asset.houses) {
          const proceeds = asset.houses * BOARD[index].buildCost/2;
          creditor.cash += proceeds;
          emit(state,{type:'pay',from:null,to:creditor.id,amount:proceeds,reason:why('sell',{space:Number(index)})});
        }
        asset.owner = creditor?.id || null; asset.houses = 0;
        if (!creditor) asset.mortgaged = false;
      }
      // Held passes go to a creditor player, or back under their decks.
      for (const deck of player.jailCards) {
        if (creditor) creditor.jailCards.push(deck); else state.decks[deck].push(PASS_CARD[deck]);
      }
      player.jailCards = [];
      emit(state,{type:'bankrupt',playerId:player.id,creditorId:creditor?.id ?? null});
      state.debt = null; state.trade = null;
      log(state,`${player.name} is bankrupt${creditor ? `; remaining assets pass to ${creditor.name}` : '; remaining properties return to the bank'}.`);
      const survivors = active(state);
      if (survivors.length === 1) {
        state.phase = 'finished'; state.winner = survivors[0].id;
        emit(state,{type:'win',playerId:state.winner,reason:'last'});
        log(state,`${survivors[0].name} wins Istanbul Exchange!`);
      } else nextTurn(state);
      break;
    }
    case 'OFFER_TRADE': {
      check(['roll','end','debt'].includes(state.phase),'Finish your current decision before trading.');
      check(!state.trade,'Finish or cancel the existing offer first.');
      const trade = {id:`trade-${state.revision+1}`,fromId:actorId,toId:action.targetId,giveProperties:action.giveProperties ?? [],receiveProperties:action.receiveProperties ?? [],giveCash:action.giveCash ?? 0,receiveCash:action.receiveCash ?? 0,giveCards:action.giveCards ?? 0,receiveCards:action.receiveCards ?? 0};
      check(Array.isArray(trade.giveProperties) && Array.isArray(trade.receiveProperties),'Choose valid property lists.');
      validateTrade(state,trade); state.trade = trade;
      emit(state,{type:'offer',fromId:actorId,toId:trade.toId});
      log(state,`${player.name} offered a trade to ${byId(state,trade.toId).name}.`); break;
    }
    case 'ACCEPT_TRADE': {
      const trade = state.trade; validateTrade(state,trade);
      const from = byId(state,trade.fromId), to = byId(state,trade.toId), interest = tradeInterest(trade);
      from.cash += trade.receiveCash-trade.giveCash; to.cash += trade.giveCash-trade.receiveCash;
      if (trade.giveCash) emit(state,{type:'pay',from:from.id,to:to.id,amount:trade.giveCash,reason:why('trade')});
      if (trade.receiveCash) emit(state,{type:'pay',from:to.id,to:from.id,amount:trade.receiveCash,reason:why('trade')});
      trade.giveProperties.forEach(index => { state.properties[index].owner=to.id; });
      trade.receiveProperties.forEach(index => { state.properties[index].owner=from.id; });
      to.jailCards.push(...from.jailCards.splice(from.jailCards.length-trade.giveCards,trade.giveCards));
      from.jailCards.push(...to.jailCards.splice(to.jailCards.length-trade.receiveCards,trade.receiveCards));
      // Both players start the trade cooldown, counted in turns: so many rounds of the players still in the game.
      const cooldown = state.settings.tradeCooldown * active(state).length;
      if (cooldown) { state.tradeCooldowns[from.id] = state.tradeCooldowns[to.id] = state.turnCount + cooldown; }
      emit(state,{type:'trade',fromId:from.id,toId:to.id,giveProperties:trade.giveProperties,receiveProperties:trade.receiveProperties,cooldown});
      log(state,`${to.name} accepted ${from.name}'s trade.${cooldown ? ` Neither can trade again for ${state.settings.tradeCooldown} round${state.settings.tradeCooldown === 1 ? '' : 's'}.` : ''}`);
      for (const index of trade.mortgaged) charge(state,trade.giveProperties.includes(index) ? to : from,transferInterest(index),null,why('interest',{space:index}),state.phase);
      state.trade = null; settleDebt(state,rng); break;
    }
    case 'REJECT_TRADE':
      emit(state,{type:'reject',playerId:player.id});
      log(state,`${player.name} declined the trade.`); state.trade = null; break;
    case 'CANCEL_TRADE':
      check(state.trade?.fromId === actorId,'You have no offer to cancel.');
      check(action.tradeId === state.trade.id,'This trade offer has changed. Review the current offer first.');
      emit(state,{type:'withdraw',playerId:player.id});
      state.trade = null; log(state,`${player.name} cancelled the trade offer.`); break;
    default: throw new Error('Unknown game action.');
  }
  state.revision++;
  return state;
}
