import { newGame } from '../src/sim/state';
import { tick } from '../src/sim/sim';
const s = newGame(42);
for (let i = 0; i < 300; i++) tick(s, 1);
const c = s.sites.cheyenne;
console.log('day', s.day, 'pop', c.pop.toFixed(2), 'stock', JSON.stringify(Object.fromEntries(Object.entries(c.stock).map(([k,v])=>[k,Math.round(v!)]))));
console.log('energy', c.stats.energyProd, c.stats.energyCons, 'research/day', c.stats.research, 'credits', s.credits.toFixed(1));
console.log(s.log.slice(-8).map(l=>l.day+': '+l.text).join('\n'));
