// Civics screen: policy slots, humanity's internal factions, running crises, settlement stability and breakaways.
import type { GameState, Settlement } from '../sim/state';
import { CIVICS, CIVIC_CATS, CIVIC_MAP, INNER, type InnerFaction } from '../data/civics';
import { amnestyCost, civicCost, civicError, civicsOf, CRISES, innerApproval, innerBonuses, innerShare, slotsOf, stabilityColor, stabilityLabel, stabilityOf } from '../sim/society';
import { TECH_MAP } from '../data/techs';

const esc = (t: unknown) => String(t ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));
const tipAttr = (h: string) => ` data-tip="${esc(h)}"`;
const sgn = (v: number) => (v > 0 ? '+' : '') + v;

/** Tooltip body with the reasons behind a settlement's stability. */
export function stabilityTip(s: GameState, st: Settlement) {
  const t = stabilityOf(s, st), v = Math.round(st.stability ?? t.value);
  return `<h4>Stability ${v} (${stabilityLabel(v)})</h4>` + t.parts.map(([k, n]) => `<div class="kv"><span>${esc(k)}</span><span class="${n < 0 ? 'bad' : 'good'}">${sgn(n)}</span></div>`).join('')
    + `<div class="kv"><span>Heading toward</span><span>${Math.round(t.value)}</span></div><div class="small dim" style="margin-top:4px">70+ content: +10% output, faster growth. Under 40 unrest, under 25 strikes and riots, under 10 for 4 turns: uprising.</div>`;
}
export function stabilityChip(s: GameState, st: Settlement) {
  const v = Math.round(st.stability ?? stabilityOf(s, st).value);
  return `<span class="stab" style="--sc:${stabilityColor(v)}"${tipAttr(stabilityTip(s, st))}>${v} ${stabilityLabel(v)}</span>`;
}

export function civicsScreen(s: GameState) {
  const enacted = civicsOf(s), cost = civicCost(s);
  const slots = slotsOf(s).map(slot => {
    const cur = s.civics?.[slot] ? CIVIC_MAP[s.civics[slot]!] : null;
    const opts = CIVICS.filter(c => (slot === 'free' || c.cat === slot) && c.id !== cur?.id && (slot !== 'free' || !enacted.includes(c.id)));
    return `<div class="cv-slot"><div class="cv-cat">${slot === 'free' ? 'Free slot' : CIVIC_CATS[slot as keyof typeof CIVIC_CATS]}</div>
      <div class="cv-cur">${cur ? `<b>${esc(cur.name)}</b><span>${esc(cur.desc)}</span>` : '<span class="dim">Empty</span>'}</div>
      <div class="cv-opts">${opts.map(c => { const err = civicError(s, slot, c.id); const locked = err && /research|path|Forbidden/.test(err);
        return `<button class="cv-opt${locked ? ' locked' : ''}" data-act="civic" data-id="${slot}:${c.id}"${err ? ' disabled' : ''}${tipAttr(`<h4>${esc(c.name)}</h4>${esc(c.desc)}${c.approval ? '<br>' + Object.entries(c.approval).map(([f, v]) => `${INNER[f as InnerFaction].name} ${sgn(v!)}`).join(', ') : ''}${err ? `<br><span class="warn">${esc(err)}${c.tech && /research/.test(err) ? `: ${esc(TECH_MAP[c.tech]?.name)}` : ''}</span>` : `<br>Enact for ${cost} credits (5 turns of unrest while the colonies adjust)`}`)}>${esc(c.name)}</button>`; }).join('')}</div></div>`;
  }).join('');
  const sh = innerShare(s), bonus = innerBonuses(s);
  const factions = (Object.keys(INNER) as InnerFaction[]).map(f => { const a = innerApproval(s, f), I = INNER[f];
    return `<div class="cv-fac"${tipAttr(`<h4>${I.name}</h4>${esc(I.desc)}<br>` + a.parts.map(([k, n]) => `<div class="kv"><span>${esc(k)}</span><span>${k === 'Base' ? n : sgn(n)}</span></div>`).join('') + `<br>Bonus when they speak for 25%+ of humanity and approve at 70+: ${I.bonus}. Under 30 they make demands.`)}>
      <div class="cv-fh"><b style="color:${I.color}">${I.name}</b><span class="dim">${Math.round(sh[f] * 100)}% of humanity</span>${bonus.includes(f) ? `<span class="good">${esc(I.bonus)}</span>` : ''}</div>
      <div class="cv-bar"><div style="width:${a.value}%;background:${a.value < 30 ? '#ff5a4a' : a.value >= 70 ? '#8fd16a' : I.color}"></div></div><div class="small">Approval ${Math.round(a.value)}</div></div>`; }).join('');
  const crises = (s.crises ?? []).map(c => `<div class="cv-crisis"><b>${esc(CRISES[c.id]?.name)}</b>${c.target != null ? ` in ${esc(s.settlements.find(x => x.id === c.target)?.name ?? '?')}` : ''}<span class="dim"> · ${c.left} turns left</span></div>`).join('') || '<div class="dim">None. Crises break out now and then in the middle years.</div>';
  const cities = s.settlements.filter(x => x.owner === 'player').map(st => `<div class="cv-city"><span>${esc(st.name)}</span>${stabilityChip(s, st)}</div>`).join('');
  const rebels = s.settlements.filter(x => x.rebel).map(st => `<div class="cv-city"><span class="bad">${esc(st.name)}</span><button class="btn sm gold" data-act="amnesty" data-id="${st.id}"${s.credits < amnestyCost(st) ? ' disabled' : ''}>Offer amnesty (${amnestyCost(st)} credits)</button></div>`).join('');
  return `<div class="cv"><div class="cv-col"><div class="cat">Civics <span class="dim small">· changing one costs ${cost} credits</span></div><div class="cv-slots">${slots}</div></div>
    <div class="cv-col"><div class="cat">Humanity's factions</div>${factions}<div class="cat">Crises</div>${crises}<div class="cat">Settlement stability</div>${cities}${rebels ? `<div class="cat">Broken away</div>${rebels}` : ''}</div></div>`;
}
