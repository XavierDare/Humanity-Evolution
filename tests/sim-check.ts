// Headless: start a game and run turns, checking stability.
import { newGame, endTurn, totalPop, OWNER_NAME } from '../src/sim/turn';
import { EVENTS } from '../src/sim/units';
const t0 = Date.now();
const s = newGame(4242);
console.log('setup ms', Date.now() - t0, 'units', s.units.length, 'settlements', s.settlements.length);
const hq = s.settlements[0];
console.log('HQ', hq.name, hq.c, hq.r, 'buildings', hq.buildings.map(b => b.type).join(','));
const own: Record<string, number> = {}; for (const u of s.units) own[u.owner] = (own[u.owner] ?? 0) + 1; console.log(own);
const t1 = Date.now();
for (let i = 0; i < 60; i++) endTurn(s);
console.log('60 turns ms', Date.now() - t1, 'turn', s.turn, 'pop', totalPop(s).toFixed(1), 'events', EVENTS.length);
console.log('HQ stock', JSON.stringify(Object.fromEntries(Object.entries(hq.stock).map(([k, v]) => [k, Math.round(v!)]))), 'research', s.research.done.length);
const own2: Record<string, number> = {}; for (const u of s.units) own2[u.owner] = (own2[u.owner] ?? 0) + 1; console.log(own2);
console.log(s.log.slice(-12).map(l => `T${l.turn} ${l.text}`).join('\n'));
