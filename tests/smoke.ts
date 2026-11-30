// Fast sanity checks: early-game stability and that every victory condition can fire.
import assert from 'node:assert/strict';
import { newGame } from '../src/sim/state';
import { tick } from '../src/sim/sim';
import { invade, signAccord } from '../src/sim/factions';
import { FACTIONS } from '../src/data/galaxy';

// 1. Untouched start survives 300 days
{
  const s = newGame(42);
  for (let i = 0; i < 300; i++) tick(s, 1);
  assert.ok(s.sites.cheyenne.pop > 12, 'starting colony should grow when left alone');
  assert.ok(!s.defeat);
  console.log('✔ idle start survives 300 days, pop', s.sites.cheyenne.pop.toFixed(1));
}
// 2. Liberation: overwhelming fleet in Kessar's Reach
{
  const s = newGame(1);
  s.research.done.push('p_ftl', 'w_laser');
  s.factions.vharr.contacted = true;
  s.units.dreadnought = 40;
  s.patrols['sys:kessar'] = { dreadnought: 40 };
  tick(s, 1);
  assert.equal(invade(s, 'vharr'), null);
  assert.equal(s.victory, 'liberation');
  assert.ok(s.research.done.includes('f_vharr'));
  console.log('✔ liberation victory');
}
// 3. Concord: five star-faring accords
{
  const s = newGame(2);
  for (const f of FACTIONS.filter(f => f.starfaring && f.id !== 'vharr').slice(0, 5)) {
    s.factions[f.id].contacted = true; s.factions[f.id].relation = 70; s.factions[f.id].status = 'contact';
    assert.equal(signAccord(s, f.id), null);
  }
  tick(s, 1);
  assert.equal(s.victory, 'concord');
  console.log('✔ concord victory');
}
// 4. Terra Reborn: restoration project completes when materials are delivered
{
  const s = newGame(3);
  s.research.done.push('s_restore');
  Object.assign(s.sites.cheyenne.stock, { alloys: 5000, components: 5000, exotics: 500, food: 5000, water: 5000 });
  s.sites.cheyenne.buildings.warehouse = 20;
  for (let i = 0; i < 400 && !s.victory; i++) tick(s, 1);
  assert.equal(s.victory, 'restoration');
  console.log('✔ restoration victory on day', s.day);
}
