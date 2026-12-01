// Turn report: after End Turn, everything the turn produced, grouped (what needs attention, threats, diplomacy,
// progress, world news). Repeated lines collapse with a count; lines with a place or a screen jump there on click.
import type { GameState, LogEntry } from '../sim/state';
import { UNIT_MAP } from '../data/units';
import { icon } from './icons';

export interface ReportLine { text: string; act?: string; id?: string; arg?: string; n?: number }
export interface Report { turn: number; groups: { key: string; title: string; ic: string; lines: ReportLine[] }[]; important: boolean; count: number }

const esc = (t: string) => t.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));
/** Leading emoji and decoration off the log text (the UI uses icons instead). */
const clean = (t: string) => t.replace(/^[^\p{L}\p{N}(]+/u, '').trim();

function classify(e: LogEntry): 'threat' | 'diplomacy' | 'progress' | 'world' {
  const t = e.text;
  if (e.kind === 'combat') return 'threat';
  if (/war fleet|troops have landed|bombarded .* from orbit|declared war on us|We are at war|destroyed|captured|raid|ambush|stolen|dying|starv|thirst|shortage|falls|has fallen to/i.test(t) || e.kind === 'bad' && !/expired|declined|dissolved/.test(t)) return 'threat';
  if (/^(📜|🤝|☮|👁)|proposal|envoy|accord|alliance|treaty|tribute|vassal|peace|relations|aid:|send aid|declare war on/i.test(t)) return 'diplomacy';
  if (/Research complete| completed\.$| ready\.$|founded|Objective complete|level|perk|Doctrine|Expedition|artifact|charted/i.test(t) || e.kind === 'good' || e.kind === 'story') return 'progress';
  return 'world';
}

/**
 * Build the report for the log entries [from, to) of the turn that just ended, plus what needs attention now.
 * `idle` is the number of our units still waiting for orders.
 */
export function buildReport(s: GameState, from: number, to: number, idle: number): Report {
  const groups: Record<string, ReportLine[]> = { attention: [], threat: [], diplomacy: [], progress: [], world: [] };
  // collapse repeats: same text once digits are ignored
  const seen = new Map<string, ReportLine>();
  for (const e of s.log.slice(from, to)) {
    if (/^Turn \d+\./.test(e.text)) continue;
    const g = classify(e), key = g + clean(e.text).replace(/\d+/g, '#');
    const prev = seen.get(key);
    if (prev) { prev.n = (prev.n ?? 1) + 1; continue; }
    const line: ReportLine = { text: clean(e.text), ...(e.at ? { act: 'goto', arg: JSON.stringify(e.at) } : {}) };
    seen.set(key, line); groups[g].push(line);
  }
  // what needs a decision now
  const A = groups.attention;
  if (!s.research.current) A.push({ text: 'Choose a research project', act: 'screen', id: 'tech' });
  for (const st of s.settlements.filter(x => x.owner === 'player' && !x.queue.length && !x.buildings.some(b => b.left > 0))) A.push({ text: `${st.name} has nothing in production`, act: 'selst', id: String(st.id) });
  for (const u of s.units.filter(x => x.owner === 'player' && x.orbitSat && x.orbitSat.fuel <= 3)) A.push({ text: `${UNIT_MAP[u.type].name}: ${u.orbitSat!.fuel} turns of fuel left`, act: 'selunit', id: String(u.id) });
  if (s.leader?.offer?.length) A.push({ text: `${s.leader.name} can choose a new perk`, act: 'screen', id: 'leader' });
  if (idle) A.push({ text: `${idle} unit${idle > 1 ? 's' : ''} waiting for orders`, act: 'nextunit' });
  const meta: Record<string, [string, string]> = { attention: ['Needs attention', 'objective'], threat: ['Threats & combat', 'warning'], diplomacy: ['Diplomacy', 'diplomacy'], progress: ['Progress', 'research'], world: ['World news', 'log'] };
  const out = Object.entries(groups).filter(([, l]) => l.length).map(([key, lines]) => ({ key, title: meta[key][0], ic: meta[key][1], lines: lines.slice(0, 8) }));
  const count = out.reduce((n, g) => n + g.lines.length, 0);
  return { turn: s.turn - 1, groups: out, count, important: groups.threat.length > 0 || groups.diplomacy.length > 0 || groups.progress.some(l => /Research complete|founded|Objective/.test(l.text)) };
}

export function reportHtml(r: Report | null, open: boolean) {
  if (!r || !r.count) return '';
  if (!open) return `<button class="rep-pill" data-act="reportopen">${icon('log', '', 14)} Turn ${r.turn} report <b>${r.count}</b></button>`;
  const line = (l: ReportLine) => `<div class="rep-l${l.act ? ' link' : ''}"${l.act ? ` data-act="${l.act}"${l.id ? ` data-id="${esc(l.id)}"` : ''}${l.arg ? ` data-arg="${esc(l.arg)}"` : ''}` : ''}>${esc(l.text)}${l.n && l.n > 1 ? ` <span class="rep-n">×${l.n}</span>` : ''}</div>`;
  return `<div class="rep frame"><div class="head">${icon('log', '', 14)} Turn ${r.turn} report<span class="sp"></span><button class="btn sm" data-act="reportclose">${icon('close', '', 12)}</button></div>
    <div class="rep-body">${r.groups.map(g => `<div class="rep-g rep-${g.key}"><div class="rep-t">${icon(g.ic, '', 13)} ${g.title}</div>${g.lines.map(line).join('')}</div>`).join('')}</div></div>`;
}
