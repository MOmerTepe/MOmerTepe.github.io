// Computer players for local tables and the host's room. They only choose among actions the engine accepts.
import { BOARD, GROUPS } from './board.js?v=20261213-24';
import { applyAction } from './engine.js?v=20261213-24';

const legal = (state, actor, action) => { try { applyAction(state, actor, action, () => .5); return true; } catch { return false; } };
const owned = (state, id) => Object.entries(state.properties).filter(([, asset]) => asset.owner === id).map(([index]) => Number(index));
const groupOf = index => GROUPS[BOARD[index].group]?.spaces || BOARD.filter(s => s.type === BOARD[index].type).map(s => s.index);
// Would owning this deed complete a set for this player?
const completes = (state, id, index) => groupOf(index).every(i => i === index || state.properties[i].owner === id);
// Keep more cash on hand once opponents have built.
const reserve = (state, id) => 120 + Math.min(380, Object.values(state.properties).filter(a => a.owner && a.owner !== id).reduce((sum, a) => sum + a.houses * 25, 0));

function deedValue(state, id, index, giving) {
  const base = state.properties[index].mortgaged ? BOARD[index].price / 2 : BOARD[index].price;
  const sets = giving ? groupOf(index).every(i => state.properties[i].owner === id) : completes(state, id, index);
  return base * (sets ? 2.5 : 1);
}

function tradeGain(state, id) {
  const trade = state.trade, mine = trade.toId === id;
  const give = mine ? trade.receiveProperties : trade.giveProperties, get = mine ? trade.giveProperties : trade.receiveProperties;
  const cashIn = mine ? trade.giveCash - trade.receiveCash : trade.receiveCash - trade.giveCash;
  const cards = (mine ? trade.giveCards - trade.receiveCards : trade.receiveCards - trade.giveCards) * 50;
  const other = mine ? trade.fromId : trade.toId;
  // Handing over a set-completing deed is costly even if we never owned the rest.
  const handed = give.reduce((sum, i) => sum + deedValue(state, id, i, true) + (completes(state, other, i) ? BOARD[i].price * 1.5 : 0), 0);
  return cashIn + cards + get.reduce((sum, i) => sum + deedValue(state, id, i, false), 0) - handed;
}

function improve(state, id, cash) {
  const keep = reserve(state, id);
  const deeds = owned(state, id);
  for (const index of deeds.filter(i => state.properties[i].mortgaged).sort((a, b) => completes(state, id, b) - completes(state, id, a))) {
    if (cash - Math.ceil(Math.floor(BOARD[index].price / 2) * 1.1) >= keep * 1.5 && legal(state, id, { type: 'UNMORTGAGE', property: index })) return { type: 'UNMORTGAGE', property: index };
  }
  // Develop the most valuable buildable district, cheapest level first.
  const buildable = deeds.filter(i => BOARD[i].buildCost && cash - BOARD[i].buildCost >= keep)
    .sort((a, b) => state.properties[a].houses - state.properties[b].houses || BOARD[b].price - BOARD[a].price);
  for (const index of buildable) if (legal(state, id, { type: 'BUILD', property: index })) return { type: 'BUILD', property: index };
  return null;
}

function raiseCash(state, id) {
  const deeds = owned(state, id);
  const free = deeds.filter(i => !state.properties[i].mortgaged && groupOf(i).every(g => state.properties[g].houses === 0));
  // Mortgage deeds outside complete sets first, then sell buildings, then mortgage the rest.
  for (const index of free.filter(i => !completes(state, id, i)).sort((a, b) => BOARD[a].price - BOARD[b].price)) return { type: 'MORTGAGE', property: index };
  for (const index of deeds.filter(i => state.properties[i].houses > 0).sort((a, b) => state.properties[b].houses - state.properties[a].houses)) {
    if (legal(state, id, { type: 'SELL_BUILDING', property: index })) return { type: 'SELL_BUILDING', property: index };
    if (legal(state, id, { type: 'SELL_GROUP', property: index })) return { type: 'SELL_GROUP', property: index };
  }
  for (const index of free) return { type: 'MORTGAGE', property: index };
  return { type: 'BANKRUPT' };
}

// The most a player pays for a deed at auction: more for one that completes their set or blocks another's.
function auctionLimit(state, id, index) {
  const me = state.players.find(p => p.id === id);
  const blocks = state.players.some(p => p.id !== id && !p.bankrupt && completes(state, p.id, index));
  return Math.min(BOARD[index].price * (completes(state, id, index) ? 1.6 : blocks ? 1.25 : .9), me.cash - 40);
}

/** The next move for whoever must act now: {actor, action}, or null when the game is over. */
export function chooseAction(state) {
  if (!state || state.phase === 'finished') return null;
  if (state.trade) {
    const actor = state.trade.toId;
    return { actor, action: { type: tradeGain(state, actor) > 0 ? 'ACCEPT_TRADE' : 'REJECT_TRADE', tradeId: state.trade.id } };
  }
  if (state.phase === 'auction') {
    const { auction } = state, index = auction.property;
    if (auction.blind) {
      // Everyone seals at once: a computer player that has not sealed yet goes first, so it never waits on a person.
      const waiting = auction.activeBidders.filter(id => !Object.hasOwn(auction.bids, id));
      const actor = waiting.find(id => state.players.find(p => p.id === id)?.bot) ?? waiting[0];
      // A sealed bid is paid in full, so it is shaded below what the deed is worth to this player.
      const bid = Math.floor(auctionLimit(state, actor, index) * .8 / 5) * 5;
      return { actor, action: bid >= Math.max(10, BOARD[index].price / 4) ? { type: 'BID', amount: bid } : { type: 'PASS' } };
    }
    const actor = auction.bidderId;
    const bid = Math.max(auction.highestBid + Math.max(10, Math.round(BOARD[index].price / 100) * 10), auction.reserve || 0);
    return { actor, action: bid <= auctionLimit(state, actor, index) ? { type: 'BID', amount: bid } : { type: 'PASS' } };
  }
  // A traded mortgage's interest can leave the trade partner, not the current player, in debt.
  if (state.phase === 'debt') return { actor: state.debt.playerId, action: raiseCash(state, state.debt.playerId) };
  const me = state.players[state.turn], actor = me.id;
  if (state.phase === 'tax') return { actor, action: { type: 'PAY_TAX', choice: state.pending.percent < state.pending.flat ? 'percent' : 'flat' } };
  if (state.phase === 'purchase') {
    const index = state.pending.property, price = BOARD[index].price;
    const buy = me.cash >= price && (me.cash - price >= reserve(state, actor) || completes(state, actor, index));
    return { actor, action: { type: buy ? 'BUY' : 'AUCTION' } };
  }
  const better = improve(state, actor, me.cash);
  if (better) return { actor, action: better };
  if (state.phase === 'roll') {
    const unowned = Object.values(state.properties).filter(a => !a.owner).length;
    // Early on, leave the Detour fast to keep buying; late, sit tight and collect rent.
    if (me.inJail && unowned > 8 && (me.jailCards.length || me.cash - state.settings.bail >= reserve(state, actor))) return { actor, action: { type: 'PAY_BAIL' } };
    return { actor, action: { type: 'ROLL' } };
  }
  return { actor, action: { type: 'END_TURN' } };
}

