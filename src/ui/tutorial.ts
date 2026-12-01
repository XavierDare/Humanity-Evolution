// Guided first game: a card in the left column walks a new player through the first turns. Each step finishes on its
// own when the game state shows it was done; "Show me" opens the screen it talks about.
import type { GameState } from '../sim/state';
import { icon } from './icons';

export interface TutorialState { step: number; t0: number; done?: boolean }
interface Step { title: string; text: string; done: (s: GameState, f: TutFlags) => boolean; show?: { label: string; act: string; id: string } }
export interface TutFlags { pediaSeen: boolean; tutorialTurns: number }

const mine = (s: GameState) => s.settlements.filter(x => x.owner === 'player');
export const STEPS: Step[] = [
  { title: 'Found your capital', text: 'Select the <b>Settler Convoy</b> (click it, or its row in the outliner on the right) and move it to a good site: water nearby, ruins to scavenge, defensible ground. Then press <b>F</b> or the Found button.',
    done: s => mine(s).length > 0, show: { label: 'Select the convoy', act: 'tutsel', id: 'settler' } },
  { title: 'Choose research', text: 'Open the <b>Technology</b> screen (T, or the first button in the left bar) and click a project. Research unlocks new units, buildings and improvements.',
    done: s => !!s.research.current, show: { label: 'Open technology', act: 'screen', id: 'tech' } },
  { title: 'Train a unit', text: 'Click your city\'s banner to open it, then pick a unit in the <b>Build</b> tab. A <b>Recon Team</b> scouts fast; an <b>Engineer Crew</b> builds mines and farms on deposits.',
    done: s => mine(s).some(x => x.queue.length > 0) || s.units.some(u => u.owner === 'player' && u.id >= (s.tutorial?.base ?? Infinity)), show: { label: 'Open the city', act: 'tutcity', id: '' } },
  { title: 'Explore', text: 'Select a scout and press <b>E</b> to auto-explore, or click a far hex to send it there. Scouts head for <b>expedition sites</b>, where they can excavate (X) for research and artifacts.',
    done: s => s.units.some(u => u.owner === 'player' && u.auto === 'explore') || s.turn > 6 },
  { title: 'End the turn', text: 'Press the round <b>End Turn</b> button (Enter). If it asks for something first, click it to jump there, or press <b>Shift+Enter</b> to end the turn anyway.',
    done: (_s, f) => f.tutorialTurns >= 2 },
  { title: 'Grow the city', text: 'In the city screen, add a <b>building</b> (farms, workshops, barracks). Each settlement has its own stockpile, power and workforce; supply routes later pool them together.',
    done: s => mine(s).some(x => x.buildings.length > 1), show: { label: 'Open the city', act: 'tutcity', id: '' } },
  { title: 'Look things up', text: 'The <b>Civilopedia</b> (F1, or the ? button) explains every unit, building, technology, civilization and system. The <b>Objectives</b> card below suggests what to aim for next.',
    done: (_s, f) => f.pediaSeen, show: { label: 'Open the Civilopedia', act: 'pedia', id: 'concept:basics' } },
];

/** Move to the next step once the current one is done (several can finish at once). */
export function advanceTutorial(s: GameState, f: TutFlags) {
  const t = s.tutorial; if (!t || t.done) return;
  while (t.step < STEPS.length && STEPS[t.step].done(s, f)) t.step++;
  if (t.step >= STEPS.length) t.done = true;
}

export function tutorialCard(s: GameState) {
  const t = s.tutorial; if (!t) return '';
  if (t.done) return `<div class="head">${icon('help', '', 14)} Tutorial<span class="sp"></span></div><div class="body"><b class="good">Tutorial complete.</b>
    <div class="small dim">You know the basics. Follow the Objectives card, and press F1 whenever you want to look something up.</div>
    <div class="tut-btns"><button class="btn sm gold" data-act="tutskip">Close</button></div></div>`;
  const st = STEPS[t.step];
  return `<div class="head">${icon('help', '', 14)} Tutorial ${t.step + 1}/${STEPS.length}<span class="sp"></span></div><div class="body"><b>${st.title}</b><div class="small">${st.text}</div>
    <div class="tut-btns">${st.show ? `<button class="btn sm gold" data-act="${st.show.act}" data-id="${st.show.id}">${st.show.label}</button>` : ''}<button class="btn sm" data-act="tutskip">Skip tutorial</button></div></div>`;
}
