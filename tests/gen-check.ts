import { generateUniverse, getSurface } from '../src/world/gen';
const t0 = Date.now();
const u = generateUniverse(12345);
console.log('systems', Object.keys(u.systems).length, 'bodies', Object.keys(u.bodies).length, 'ms', Date.now() - t0);
const terra = getSurface(u, 'sol:terra');
const counts: Record<string, number> = {}, feats: Record<string, number> = {};
for (const t of terra.tiles) { counts[t.t] = (counts[t.t] ?? 0) + 1; if (t.f) feats[t.f] = (feats[t.f] ?? 0) + 1; }
console.log('terra', terra.w, terra.h, 'hq', u.terraHQ, counts, feats);
console.log('homes', JSON.stringify(u.homeHex).slice(0, 200));
let t1 = Date.now(); for (const b of Object.values(u.bodies)) if (b.w) getSurface(u, b.id); console.log('all surfaces ms', Date.now() - t1);
