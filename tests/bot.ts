// Full-game playtest in Node: the scripted player (tests/autoplay.ts) plays from the Settler Convoy onward and
// reports progress every 25 turns, which objectives it reached and when, and what went wrong.
// Run: npx tsx tests/bot.ts   (env TURNS=400, SEED=…, PATH_ID=purity|hybrid|xeno)
import { newGame, endTurn, OBJECTIVES, totalPop, hqOf } from '../src/sim/turn';
import { makeBot } from './autoplay';

const TURNS = Number(process.env.TURNS ?? 400);
const s = newGame(Number(process.env.SEED ?? 777));
const bot = makeBot(s, { path: (process.env.PATH_ID as any) ?? 'hybrid' });
const t0 = Date.now();
for (let t = 0; t < TURNS && !s.victory && !s.defeat; t++) {
  bot.turn();
  endTurn(s);
  bot.afterTurn();
  if (s.turn % 25 === 0) {
    const hq = hqOf(s), st = hq?.stock ?? {};
    const r = (k: string) => Math.round((st as any)[k] ?? 0);
    console.log(`T${s.turn} obj ${s.objective}/${OBJECTIVES.length} techs ${s.research.done.length} pop ${totalPop(s).toFixed(0)} cities ${bot.mine().length} units ${bot.units().length} ` +
      `| food ${r('food')} water ${r('water')} alloys ${r('alloys')} comp ${r('components')} fuel ${r('fuel')} | contacts ${Object.values(s.factions).filter(f => f.contacted).length} wars ${Object.values(s.factions).filter(f => f.status === 'war').length}`);
  }
}
console.log('\nResult:', s.victory ?? (s.defeat ? 'DEFEAT' : 'none'), 'turn', s.turn, 'pop', totalPop(s).toFixed(1), `(${((Date.now() - t0) / 1000).toFixed(0)} s)`);
console.log('Objectives reached:', Object.entries(bot.reached).map(([k, v]) => `${k} T${v}`).join(', '));
console.log('Next objective:', OBJECTIVES[s.objective]?.title ?? 'all done');
console.log('Path:', s.paths?.chosen, 'doctrines', s.paths?.doctrines.join(','), '| leader level', s.leader?.level, 'perks', s.leader?.perks.length);
console.log('Star-faring civilizations:', ['vharr','ossuan','talkesh','drenn','aelith','korrgan','synthari'].map(f => `${f} ${s.factions[f].status} ${Math.round(s.factions[f].relation)}`).join(', '), '| credits', Math.round(s.credits));
console.log('Settlements:', bot.mine().map(x => `${x.name}(${x.body.split(':')[1]}) ${x.pop.toFixed(0)}`).join(', '));
console.log('Society: civics', Object.values(s.civics ?? {}).join(','), '| stability', bot.mine().map(x => Math.round(x.stability ?? 0)).join(','), '| riots', s.log.filter(l => /Riots in/.test(l.text)).length, 'uprisings', s.log.filter(l => /Uprising|risen up/.test(l.text)).length,
  '| crises', s.log.filter(l => /^⚠ .*!/.test(l.text) && /Plague|Strike|Machines|Spies|Separatists|Storm/.test(l.text)).map(l => `T${l.turn} ${l.text.slice(2, 22)}`).join('; '), '| demands', s.log.filter(l => /^(Purists|Hybridists|Transcendents):/.test(l.text)).length);
const bad = s.log.filter(l => l.kind === 'bad');
const kinds = new Map<string, number>(); for (const l of bad) { const k = l.text.replace(/\d+/g, '#').slice(0, 70); kinds.set(k, (kinds.get(k) ?? 0) + 1); }
console.log(`Bad events: ${bad.length}; most common:\n  ` + [...kinds].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([k, n]) => `${n}× ${k}`).join('\n  '));
