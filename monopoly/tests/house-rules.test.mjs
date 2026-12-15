import test from 'node:test';
import assert from 'node:assert/strict';
import {createGame,applyAction,tradeWait,minimumBid,viewFor} from '../engine.js';
import {BOARD} from '../board.js';
import {DEFAULT_RULES,normalizeRules} from '../rules.js';
import {chooseAction} from '../ai.js';

const table = (count=3,rules={},rng=Math.random) => createGame(['Ada','Bora','Cem','Deniz'].slice(0,count).map((name,i) => ({id:`p${i}`,name})),rules,rng);
const dice = (...values) => { let i=0; return () => (values[i++]-0.5)/6; };
const act = (state,type,extra={},actor='p0',rng=()=>0.4) => applyAction(state,actor,{type,...extra},rng);
// Ends turns round the table until it is the given player's turn again.
const endTurn = state => { state.phase='end'; return act(state,'END_TURN',{},state.players[state.turn].id); };
const passTo = (state,id) => { do state = endTurn(state); while (state.players[state.turn].id !== id); return state; };

test('the new house rules validate and default to a two-round trade cooldown',() => {
  assert.equal(DEFAULT_RULES.tradeCooldown,2);
  assert.equal(DEFAULT_RULES.openingAuction,false);
  assert.equal(DEFAULT_RULES.blindAuction,false);
  assert.equal(normalizeRules({tradeCooldown:5}).tradeCooldown,5);
  assert.throws(() => normalizeRules({tradeCooldown:4}),/tradeCooldown/);
  assert.throws(() => normalizeRules({blindAuction:'yes'}),/blindAuction/);
});

test('a trade locks both players out of trading, with anyone, for the cooldown',() => {
  let state=table(3);
  state=act(state,'OFFER_TRADE',{targetId:'p1',receiveCash:100});
  state=act(state,'ACCEPT_TRADE',{tradeId:state.trade.id},'p1');
  assert.equal(state.players[0].cash,1600);
  // Two rounds of three players: six turns.
  assert.equal(tradeWait(state,'p0'),6);
  assert.equal(tradeWait(state,'p1'),6);
  assert.equal(tradeWait(state,'p2'),0);
  assert.equal(state.events.find(e => e.type === 'trade').cooldown,6);
  // The money cannot go straight back, nor round through a third player.
  assert.throws(() => act(state,'OFFER_TRADE',{targetId:'p1',giveCash:100}),/You traded recently/);
  assert.throws(() => act(state,'OFFER_TRADE',{targetId:'p2',giveCash:100}),/You traded recently. You can trade again in 6 turns/);
  state=endTurn(endTurn(state));
  state.phase='end';
  assert.throws(() => act(state,'OFFER_TRADE',{targetId:'p1',giveCash:10},'p2'),/Bora traded recently and can trade again in 4 turns/);
  // One round later Ada still waits; after the second she may trade again.
  state=passTo(state,'p0');
  assert.equal(tradeWait(state,'p0'),3);
  state=passTo(state,'p0');
  assert.equal(tradeWait(state,'p0'),0);
  state=act(state,'OFFER_TRADE',{targetId:'p1',giveCash:100});
  assert.ok(state.trade);
});

test('a cooldown of 0 lets players trade as often as they like',() => {
  let state=table(2,{tradeCooldown:0});
  state=act(state,'OFFER_TRADE',{targetId:'p1',receiveCash:100});
  state=act(state,'ACCEPT_TRADE',{tradeId:state.trade.id},'p1');
  assert.equal(tradeWait(state,'p0'),0);
  state=act(state,'OFFER_TRADE',{targetId:'p1',giveCash:100});
  state=act(state,'ACCEPT_TRADE',{tradeId:state.trade.id},'p1');
  assert.deepEqual(state.players.map(p => p.cash),[1500,1500]);
});

test('an old saved game without a turn count still plays',() => {
  let state=table(2);
  delete state.turnCount; delete state.tradeCooldowns;
  state=act(state,'OFFER_TRADE',{targetId:'p1',receiveCash:10});
  state=act(state,'ACCEPT_TRADE',{tradeId:state.trade.id},'p1');
  assert.equal(tradeWait(state,'p1'),4);
});

test('the opening auction sells one random deed per player, at most one each, from half the printed price',() => {
  let state=table(3,{openingAuction:true});
  assert.equal(state.phase,'auction');
  assert.equal(state.opening.lots.length,3);
  assert.equal(new Set(state.opening.lots).size,3);
  const first=state.opening.lots[0];
  assert.equal(state.auction.property,first);
  assert.equal(state.auction.reserve,Math.floor(BOARD[first].price/2));
  assert.equal(minimumBid(state.auction),state.auction.reserve);
  assert.equal(state.auction.bidderId,'p0');
  assert.deepEqual(state.events.map(e => e.type),['auction']);
  assert.throws(() => act(state,'ROLL'),/Finish the auction/);
  assert.throws(() => act(state,'BID',{amount:state.auction.reserve-1}),/start at/);
  // Ada wins the first lot.
  state=act(state,'BID',{amount:state.auction.reserve});
  state=act(state,'PASS',{},'p1');
  state=act(state,'PASS',{},'p2');
  assert.equal(state.properties[first].owner,'p0');
  assert.equal(state.players[0].cash,1500-Math.floor(BOARD[first].price/2));
  // The second lot is opened by the next player, and Ada is out of the bidding.
  assert.equal(state.auction.property,state.opening.lots[1]);
  assert.deepEqual(state.auction.activeBidders,['p1','p2']);
  assert.equal(state.auction.bidderId,'p1');
  assert.throws(() => act(state,'BID',{amount:500}),/auction turn/);
  // Nobody wants it: it stays with the bank.
  state=act(state,'PASS',{},'p1');
  state=act(state,'PASS',{},'p2');
  assert.equal(state.properties[state.opening.lots[1]].owner,null);
  // The last lot: Cem opens, Bora outbids him.
  const last=state.opening.lots[2];
  assert.equal(state.auction.bidderId,'p2');
  state=act(state,'BID',{amount:state.auction.reserve},'p2');
  state=act(state,'BID',{amount:state.auction.reserve+10},'p1');
  state=act(state,'PASS',{},'p2');
  assert.equal(state.properties[last].owner,'p1');
  // Then the first turn begins.
  assert.equal(state.phase,'roll');
  assert.equal(state.opening,null);
  assert.equal(state.auction,null);
  assert.deepEqual(state.events.at(-1),{type:'turn',playerId:'p0',round:1});
  state=act(state,'ROLL',{},'p0',dice(1,2));
  assert.equal(state.players[0].position,3);
});

test('opening lots skip deeds already dealt, and computer players finish the opening auction',() => {
  let state=table(4,{openingAuction:true,dealProperties:2});
  for (const index of state.opening.lots) assert.equal(state.properties[index].owner,null);
  for (const p of state.players) p.bot=true;
  for (let i=0;i<200&&state.phase==='auction';i++) { const move=chooseAction(state); state=applyAction(state,move.actor,move.action,()=>.4); }
  assert.equal(state.phase,'roll');
  const won=state.players.map(p => Object.entries(state.properties).filter(([i,a]) => a.owner===p.id).length-2);
  assert.ok(won.every(n => n===0 || n===1),`each player wins at most one lot: ${won}`);
});

test('refusing a deed opens a blind auction for everyone else; the highest sealed bid wins and pays',() => {
  let state=act(table(4),'ROLL',{},'p0',dice(1,2));
  assert.throws(() => act(state,'REFUSE'),/Blind auctions are off/);
  state=act(table(4,{blindAuction:true}),'ROLL',{},'p0',dice(1,2));
  state=act(state,'REFUSE');
  assert.equal(state.phase,'auction');
  assert.equal(state.auction.blind,true);
  assert.deepEqual(state.auction.activeBidders,['p1','p2','p3']);
  assert.equal(state.lastAction.property,3);
  assert.throws(() => act(state,'BID',{amount:50}),/You refused this deed/);
  // Bids are sealed at once, in any order, and only once.
  state=act(state,'BID',{amount:40},'p2');
  assert.throws(() => act(state,'BID',{amount:60},'p2'),/already sealed/);
  assert.throws(() => act(state,'BID',{amount:5000},'p3'),/exceeds your cash/);
  assert.throws(() => act(state,'BID',{amount:0},'p3'),/above ₺0/);
  state=act(state,'BID',{amount:25},'p3');
  assert.deepEqual(state.events.map(e => e.type),['sealed']);
  assert.ok(!state.log.at(-1).text.includes('25'),'the log does not give a sealed amount away');
  // Each player sees only their own amount.
  assert.deepEqual(viewFor(state,'p3').auction.bids,{p2:true,p3:25});
  assert.deepEqual(viewFor(state,'p0').auction.bids,{p2:true,p3:true});
  assert.equal(state.auction.bids.p2,40,'the host keeps the real bids');
  assert.equal(state.auction.bidderId,'p1');
  state=act(state,'PASS',{},'p1');
  assert.deepEqual(state.events.map(e => e.type),['sealed','reveal','pay','buy']);
  assert.deepEqual(state.events[1].bids,[{playerId:'p1',amount:0},{playerId:'p2',amount:40},{playerId:'p3',amount:25}]);
  assert.equal(state.properties[3].owner,'p2');
  assert.equal(state.players[2].cash,1460);
  assert.equal(state.phase,'end');
  assert.equal(state.auction,null);
});

test('a tied blind auction goes to the first bidder after the player who refused; no bids leave the deed with the bank',() => {
  let state=act(table(3,{blindAuction:true}),'ROLL',{},'p0',dice(1,2));
  state=act(state,'REFUSE');
  state=act(state,'BID',{amount:30},'p2');
  state=act(state,'BID',{amount:30},'p1');
  assert.equal(state.properties[3].owner,'p1');
  state=act(table(3,{blindAuction:true,auctions:false}),'ROLL',{},'p0',dice(1,2));
  state=act(state,'REFUSE');
  state=act(state,'PASS',{},'p1');
  state=act(state,'PASS',{},'p2');
  assert.equal(state.properties[3].owner,null);
  assert.equal(state.events.at(-1).type,'unsold');
  assert.equal(state.phase,'end');
  assert.equal(viewFor(state,'p1'),state,'with no blind auction the view is the game itself');
});

test('computer players seal bids in a blind auction',() => {
  let state=act(table(3,{blindAuction:true}),'ROLL',{},'p0',dice(1,2));
  state.players[1].bot=true; state.players[2].bot=true;
  state=act(state,'REFUSE');
  for (let i=0;i<5&&state.phase==='auction';i++) { const move=chooseAction(state); assert.ok(state.players.find(p => p.id===move.actor).bot); state=applyAction(state,move.actor,move.action,()=>.4); }
  assert.equal(state.phase,'end');
});
