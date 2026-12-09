import test from 'node:test';
import assert from 'node:assert/strict';
import {createGame,applyAction,netWorth} from '../engine.js';
import {BOARD,CARDS} from '../board.js';
import {chooseAction} from '../ai.js';

const two = (rules={},extra={}) => createGame([{id:'p0',name:'Ada',...extra},{id:'p1',name:'Bora'}],rules);
const dice = (...values) => { let i=0; return () => (values[i++]-0.5)/6; };
const act = (state,type,extra={},actor='p0',rng=()=>0.4) => applyAction(state,actor,{type,...extra},rng);

test('both decks hold 16 distinct cards, shuffle per game and cycle under the deck',() => {
  const state=two();
  for (const deck of ['chance','community']) {
    assert.equal(CARDS[deck].length,16);
    assert.deepEqual([...state.decks[deck]].sort(),CARDS[deck].map(c => c.id).sort());
  }
  let next=two(); next.decks.chance=['o-dividend','o-fine'];
  next=act(next,'ROLL',{},'p0',dice(3,4));
  assert.deepEqual(next.decks.chance,['o-fine','o-dividend']);
  assert.equal(next.players[0].cash,1550);
  assert.deepEqual(next.events.map(e => e.type),['roll','move','land','card','pay']);
});

test('a Detour pass leaves the deck while held, can be traded and returns when used',() => {
  let state=two(); state.decks.chance=['o-pass','o-fine'];
  state=act(state,'ROLL',{},'p0',dice(3,4));
  assert.deepEqual(state.players[0].jailCards,['chance']);
  assert.deepEqual(state.decks.chance,['o-fine']);
  state=act(state,'OFFER_TRADE',{targetId:'p1',giveCards:1,receiveCash:30});
  state=act(state,'ACCEPT_TRADE',{tradeId:state.trade.id},'p1');
  assert.deepEqual(state.players[1].jailCards,['chance']);
  assert.equal(state.players[0].cash,1530);
  state=act(state,'END_TURN');
  Object.assign(state.players[1],{inJail:true,position:10});
  state=act(state,'PAY_BAIL',{},'p1');
  assert.equal(state.players[1].inJail,false);
  assert.equal(state.players[1].cash,1470);
  assert.deepEqual(state.decks.chance,['o-fine','o-pass']);
});

test('pay-each and collect-each cards move money between every active player',() => {
  let state=createGame(['A','B','C'].map((name,i) => ({id:`p${i}`,name})));
  state.decks.chance=['o-council'];
  state=act(state,'ROLL',{},'p0',dice(3,4));
  assert.deepEqual(state.players.map(p => p.cash),[1400,1550,1550]);
  state=createGame(['A','B','C'].map((name,i) => ({id:`p${i}`,name})));
  state.decks.community=['c-nameday']; state.players[2].cash=4;
  state=act(state,'ROLL',{},'p0',dice(1,1));
  assert.deepEqual(state.players.map(p => p.cash),[1514,1490,0]);
});

test('nearest-utility card charges ten times the dice regardless of the owner’s utilities',() => {
  let state=two(); state.properties[12].owner='p1'; state.decks.chance=['o-utility'];
  state=act(state,'ROLL',{},'p0',dice(3,4));
  assert.equal(state.players[0].position,12);
  assert.equal(state.players[0].cash,1430);
});

test('income tax choice offers ₺200 or 10% of net worth',() => {
  let state=two({incomeTax:'choice'}); state.properties[39].owner='p0';
  state=act(state,'ROLL',{},'p0',dice(1,3));
  assert.equal(state.phase,'tax');
  assert.equal(state.pending.percent,Math.ceil(netWorth(state,'p0')/10));
  assert.equal(state.pending.percent,190);
  assert.throws(() => act(state,'END_TURN'),/City Tax/);
  state=act(state,'PAY_TAX',{choice:'percent'});
  assert.equal(state.players[0].cash,1310);
  assert.equal(state.phase,'end');
});

test('owners on a Detour collect rent unless the house rule turns it off',() => {
  for (const jailRent of [true,false]) {
    let state=two({jailRent}); state.properties[3].owner='p1'; Object.assign(state.players[1],{inJail:true,position:10});
    state=act(state,'ROLL',{},'p0',dice(1,2));
    assert.equal(state.players[1].cash,jailRent ? 1504 : 1500);
  }
});

test('short game deals deeds that players pay for, and a round limit ranks net worth',() => {
  const dealt=two({dealProperties:3});
  for (const p of dealt.players) {
    const deeds=Object.entries(dealt.properties).filter(([,a]) => a.owner===p.id);
    assert.equal(deeds.length,3);
    assert.equal(p.cash,1500-deeds.reduce((sum,[i]) => sum+BOARD[i].price,0));
  }
  let state=two({roundLimit:10}); state.round=10; state.turn=1; state.phase='end'; state.properties[39].owner='p1';
  state=act(state,'END_TURN',{},'p1');
  assert.equal(state.phase,'finished');
  assert.equal(state.winner,'p1');
  assert.deepEqual(state.standings.map(s => s.worth),[1900,1500]);
});

test('accepting a mortgaged deed charges 10% interest to the receiver',() => {
  let state=two(); Object.assign(state.properties[39],{owner:'p0',mortgaged:true});
  state=act(state,'OFFER_TRADE',{targetId:'p1',giveProperties:[39],receiveCash:100});
  state=act(state,'ACCEPT_TRADE',{tradeId:state.trade.id},'p1');
  assert.equal(state.players[1].cash,1380);
  assert.equal(state.properties[39].owner,'p1');
});

test('computer players finish a full game without illegal actions',() => {
  let seed=0x2f1a;
  const rng=() => { seed=(Math.imul(1664525,seed)+1013904223)>>>0; return seed/4294967296; };
  let state=createGame(['A','B','C','D'].map((name,i) => ({id:`p${i}`,name,bot:true})),{roundLimit:50},rng), steps=0;
  while (state.phase!=='finished' && steps<6000) {
    const move=chooseAction(state);
    assert.ok(move,`bot found an action in phase ${state.phase}`);
    state=applyAction(state,move.actor,move.action,rng); steps++;
  }
  assert.equal(state.phase,'finished');
});
