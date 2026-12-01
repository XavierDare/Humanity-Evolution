// Long automated run for AI balance: a passive human capital, 300 turns, then each civilization's growth,
// colonies, war fleets, landings and inter-civilization clashes, plus how long turns take.
// Run: npx tsx tests/longrun.ts   (env TURNS=300, SEED=…)
import { newGame, endTurn } from '../src/sim/turn';
import { foundSettlement } from '../src/sim/units';
import { FACTIONS } from '../src/data/factions';
import { empirePower } from '../src/sim/empire';
import { UNIT_MAP } from '../src/data/units';

const TURNS = Number(process.env.TURNS ?? 300);
const s = newGame(Number(process.env.SEED ?? 4242));
const cv = s.units.find(u => u.type === 'settler')!;
const l = cv.loc as { k: 'surf'; body: string; c: number; r: number };
foundSettlement(s, cv, l.body, l.c, l.r, 'Cheyenne Deep');
// meet everyone so log lines about them are written; one alien war to exercise the war-fleet code
for (const f of FACTIONS) s.factions[f.id].contacted = true;
s.factions.drenn.status = 'war';
s.factionWars = ['korrgan|talkesh', 'drenn|ossuan'];

const t0 = Date.now(); let last = t0;
for (let i = 1; i <= TURNS; i++) {
  endTurn(s);
  if (i % 50 === 0) {
    const now = Date.now();
    console.log(`turn ${s.turn}: ${((now - last) / 50).toFixed(0)} ms/turn, units ${s.units.length} (alien ${s.units.filter(u => FACTIONS.some(f => f.id === u.owner)).length}), settlements ${s.settlements.length}, player units ${s.units.filter(u => u.owner === 'player').length}`);
    last = now;
  }
}
const count = (re: RegExp) => s.log.filter(x => re.test(x.text)).length;
console.log(`\nlog: colonies ${count(/founded a new colony/)}, war fleets ${count(/war fleet/)}, landings ${count(/troops have landed/)}, clashes ${count(/won a clash/)}, peace ${count(/have made peace/)}, bombard ${count(/bombard/i)}`);
console.log('\ncivilization        units ships cities  power');
for (const f of FACTIONS) {
  const u = s.units.filter(x => x.owner === f.id);
  console.log(`${f.name.padEnd(20)}${String(u.length).padStart(5)}${String(u.filter(x => x.loc.k === 'orbit' && UNIT_MAP[x.type].role === 'combat').length).padStart(6)}${String(s.settlements.filter(x => x.owner === f.id).length).padStart(7)}${empirePower(s, f.id).toFixed(0).padStart(7)}  ${s.factions[f.id].status}`);
}
console.log(`\nplayer: ${s.settlements.filter(x => x.owner === 'player').length} settlements, integrity ${s.settlements.filter(x => x.owner === 'player').map(x => x.integrity).join(',')}, defeat ${!!s.defeat}; total ${((Date.now() - t0) / 1000).toFixed(0)} s`);
