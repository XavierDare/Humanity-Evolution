import { RES_INFO, RESOURCES, type Res } from '../data/types';
import { UNIT_MAP } from '../data/units';
import { FACTION_MAP } from '../data/galaxy';
import { ALL_SITES, REGION_MAP, SITE_MAP, getMods, unitsFree, type GameState, type ManifestItem, type Route } from '../sim/state';
import {
  canRouteTo, computeLegs, createRoute, legDays, siteDocksUsed, tripDays, validEscortsFor, validTransportsFor,
} from '../sim/logistics';
import { groupPower } from '../sim/combat';

interface Draft {
  editId: number | null;
  from: string; to: string; transport: string; transports: number;
  escorts: Record<string, number>;
  out: ManifestItem[]; back: ManifestItem[];
}

const esc = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');

export class RouteDialog {
  el: HTMLElement;
  draft: Draft | null = null;
  constructor(private getState: () => GameState, private onDone: (msg: string, ok: boolean) => void) {
    this.el = document.getElementById('modal')!;
    this.el.addEventListener('input', e => this.onInput(e));
    this.el.addEventListener('change', e => this.onInput(e, true));
    this.el.addEventListener('click', e => this.onClick(e));
  }

  open(opts: { to?: string; from?: string; edit?: Route } = {}) {
    const s = this.getState();
    const owned = ALL_SITES.filter(d => s.sites[d.id].owned);
    if (opts.edit) {
      const r = opts.edit;
      this.draft = { editId: r.id, from: r.from, to: r.to, transport: r.transport, transports: r.transports,
        escorts: { ...r.escorts }, out: r.out.map(x => ({ ...x })), back: r.back.map(x => ({ ...x })) };
    } else {
      const from = opts.from ?? s.hq;
      const to = opts.to ?? owned.find(d => d.id !== from)?.id ?? from;
      const isFaction = !!SITE_MAP[to]?.faction;
      this.draft = { editId: null, from, to, transport: '', transports: 1, escorts: {},
        out: [{ res: isFaction ? FACTION_MAP[SITE_MAP[to].faction!].wants[0] : 'food', target: isFaction ? 50 : 100, reserve: isFaction ? 50 : 40 }], back: [] };
      // If the destination is a faction homeworld, default from = nearest owned site in same view or HQ
      this.pickTransport();
    }
    this.el.classList.add('open');
    this.render();
  }

  close() { this.el.classList.remove('open'); this.draft = null; this.el.innerHTML = ''; }

  private freeFor(unit: string) {
    const s = this.getState();
    let n = unitsFree(s, unit);
    if (this.draft?.editId != null) {
      const r = s.routes.find(x => x.id === this.draft!.editId);
      if (r) { if (r.transport === unit) n += r.transports; n += r.escorts[unit] ?? 0; }
    }
    return n;
  }

  private pickTransport() {
    const s = this.getState(), d = this.draft!;
    const legs = computeLegs(s, d.from, d.to);
    if (typeof legs === 'string') return;
    const valid = validTransportsFor(legs).filter(u => (s.units[u] ?? 0) > 0);
    if (!valid.includes(d.transport)) d.transport = valid.sort((a, b) => this.freeFor(b) - this.freeFor(a))[0] ?? '';
    d.transports = Math.max(1, Math.min(d.transports, this.freeFor(d.transport) || 1));
    const esc = validEscortsFor(legs);
    for (const k of Object.keys(d.escorts)) if (!esc.includes(k)) delete d.escorts[k];
  }

  private onInput(e: Event, structural = false) {
    const t = e.target as HTMLInputElement | HTMLSelectElement;
    const d = this.draft; if (!d) return;
    const f = t.dataset.f;
    if (!f) return;
    const num = Math.max(0, Math.floor(Number(t.value) || 0));
    if (f === 'from' || f === 'to') { (d as any)[f] = t.value; this.pickTransport(); this.render(); return; }
    if (f === 'transport') { d.transport = t.value; this.pickTransport(); this.render(); return; }
    if (f === 'transports') d.transports = Math.max(1, num);
    if (f === 'escort') d.escorts[t.dataset.u!] = num;
    if (f === 'mres' || f === 'mtarget' || f === 'mreserve') {
      const list = t.dataset.dir === 'back' ? d.back : d.out;
      const item = list[Number(t.dataset.i)];
      if (f === 'mres') item.res = t.value as Res;
      if (f === 'mtarget') item.target = num;
      if (f === 'mreserve') item.reserve = num;
    }
    if (structural) this.render(); else this.renderSummary();
  }

  private onClick(e: Event) {
    const b = (e.target as HTMLElement).closest('[data-a]') as HTMLElement | null;
    if (!b || !this.draft) return;
    const d = this.draft;
    const a = b.dataset.a;
    if (a === 'cancel') return this.close();
    if (a === 'addm') { (b.dataset.dir === 'back' ? d.back : d.out).push({ res: 'alloys', target: 100, reserve: 0 }); this.render(); }
    if (a === 'delm') { (b.dataset.dir === 'back' ? d.back : d.out).splice(Number(b.dataset.i), 1); this.render(); }
    if (a === 'swap') { [d.from, d.to] = [d.to, d.from]; this.pickTransport(); this.render(); }
    if (a === 'ok') this.submit();
  }

  private submit() {
    const s = this.getState(), d = this.draft!;
    let old: Route | undefined;
    if (d.editId != null) {
      old = s.routes.find(r => r.id === d.editId);
      s.routes = s.routes.filter(r => r.id !== d.editId);
    }
    const res = createRoute(s, d.from, d.to, d.transport, d.transports, d.escorts, d.out.filter(m => m.target > 0), d.back.filter(m => m.target > 0));
    if (typeof res === 'string') {
      if (old) s.routes.push(old);
      const err = this.el.querySelector('.rd-error');
      if (err) err.textContent = res;
      return;
    }
    if (old) {
      res.stats = old.stats;
      // keep convoy in motion if possible, else returned cargo goes home
      if (old.from === res.from && old.to === res.to) res.convoy = old.convoy;
      else for (const [k, v] of Object.entries(old.convoy.cargo)) {
        if (k === 'colonists') s.sites[old.from].pop += v ?? 0; else s.sites[old.from].stock[k as Res] = (s.sites[old.from].stock[k as Res] ?? 0) + (v ?? 0);
      }
      res.id = old.id; s.nextId--;
    }
    this.close();
    this.onDone(old ? 'Route updated.' : 'Route established.', true);
  }

  private manifestRows(list: ManifestItem[], dir: 'out' | 'back', toFaction: boolean, fromFaction: boolean) {
    return list.map((m, i) => `<div class="mrow">
      <select data-f="mres" data-dir="${dir}" data-i="${i}">${RESOURCES.map(r => `<option value="${r}"${r === m.res ? ' selected' : ''}>${RES_INFO[r].icon} ${RES_INFO[r].name}</option>`).join('')}</select>
      <label>${toFaction ? 'per trip' : 'fill dest. to'} <input type="number" min="0" step="10" value="${m.target}" data-f="mtarget" data-dir="${dir}" data-i="${i}"></label>
      ${fromFaction ? '<span class="small muted">(bought with ₡)</span>' : `<label>keep at origin <input type="number" min="0" step="10" value="${m.reserve}" data-f="mreserve" data-dir="${dir}" data-i="${i}"></label>`}
      <button data-a="delm" data-dir="${dir}" data-i="${i}" class="tiny">✕</button></div>`).join('');
  }

  render() {
    const s = this.getState(), d = this.draft; if (!d) return;
    const owned = ALL_SITES.filter(x => s.sites[x.id].owned);
    const dests = ALL_SITES.filter(x => x.id !== d.from && !canRouteTo(s, x.id));
    const legs = computeLegs(s, d.from, d.to);
    const legErr = typeof legs === 'string' ? legs : null;
    const transports = typeof legs === 'string' ? [] : validTransportsFor(legs);
    const escorts = typeof legs === 'string' ? [] : validEscortsFor(legs);
    const toFaction = !!SITE_MAP[d.to]?.faction && !s.sites[d.to].owned;
    const fac = toFaction ? FACTION_MAP[SITE_MAP[d.to].faction!] : null;
    const opt = (x: typeof ALL_SITES[number], sel: string) => `<option value="${x.id}"${x.id === sel ? ' selected' : ''}>${esc(x.name)}${x.faction && !s.sites[x.id].owned ? ' (xeno)' : ''} — ${x.view === 'terra' ? 'Terra' : x.view === 'sol' ? 'Sol' : x.view}</option>`;
    this.el.innerHTML = `<div class="dialog">
      <h2>${d.editId != null ? 'Edit' : 'New'} Supply Route</h2>
      <div class="row">
        <label>From <select data-f="from">${owned.map(x => opt(x, d.from)).join('')}</select></label>
        <button data-a="swap" class="tiny" title="Swap">⇄</button>
        <label>To <select data-f="to">${dests.map(x => opt(x, d.to)).join('')}${dests.some(x => x.id === d.to) ? '' : `<option selected value="${d.to}">${esc(SITE_MAP[d.to]?.name ?? '?')}</option>`}</select></label>
      </div>
      ${fac ? `<p class="small">Trading with the <b style="color:${fac.color}">${esc(fac.name)}</b>. They want ${fac.wants.map(r => RES_INFO[r].name).join(', ')} (premium price, raises relations & knowledge) and sell ${fac.offers.map(r => RES_INFO[r].name).join(', ')}.</p>` : ''}
      <div class="rd-path small">${legErr ? `<span class="bad">${esc(legErr)}</span>` : (legs as any[]).map(l => `<span class="leg">${l.type}${l.region ? ` · ${esc(REGION_MAP[l.region].name)} (threat ${Math.round(s.regions[l.region].threat)})` : ''}</span>`).join(' → ')}</div>
      ${legErr ? '' : `
      <h3>Transports</h3>
      <div class="row">
        <select data-f="transport">${transports.map(u => `<option value="${u}"${u === d.transport ? ' selected' : ''}>${UNIT_MAP[u].name} (idle ${this.freeFor(u)}, cap ${UNIT_MAP[u].cargo})</option>`).join('') || '<option value="">— none can travel this route —</option>'}</select>
        <label>× <input type="number" min="1" value="${d.transports}" data-f="transports"></label>
      </div>
      ${transports.length && !transports.some(u => (s.units[u] ?? 0) > 0) ? `<p class="warn small">You own no ${transports.map(u => UNIT_MAP[u].name).join(' / ')}. Build one first.</p>` : ''}
      <h3>Escorts</h3>
      <div class="row">${escorts.map(u => `<label>${UNIT_MAP[u].name} (idle ${this.freeFor(u)}) <input type="number" min="0" value="${d.escorts[u] ?? 0}" data-f="escort" data-u="${u}"></label>`).join('') || '<span class="muted">No escort types can travel this route.</span>'}</div>
      <h3>Outbound cargo <button data-a="addm" data-dir="out" class="tiny">+ add</button></h3>
      ${this.manifestRows(d.out, 'out', toFaction, false)}
      <h3>Return cargo <button data-a="addm" data-dir="back" class="tiny">+ add</button></h3>
      ${this.manifestRows(d.back, 'back', false, toFaction)}
      <div class="rd-summary small"></div>`}
      <div class="rd-error bad"></div>
      <div class="row end"><button data-a="cancel">Cancel</button><button data-a="ok" class="primary"${legErr ? ' disabled' : ''}>${d.editId != null ? 'Save' : 'Establish route'}</button></div>
    </div>`;
    this.renderSummary();
  }

  private renderSummary() {
    const s = this.getState(), d = this.draft; if (!d) return;
    const el = this.el.querySelector('.rd-summary'); if (!el) return;
    const legs = computeLegs(s, d.from, d.to);
    if (typeof legs === 'string' || !d.transport) { el.innerHTML = ''; return; }
    const days = tripDays(s, legs, d.transport);
    const cap = Math.floor(d.transports * (UNIT_MAP[d.transport].cargo ?? 0) * getMods(s).cargoMult);
    const risks = legs.filter(l => l.region).map(l => {
      const reg = REGION_MAP[l.region!], th = s.regions[l.region!].threat;
      const pow = groupPower(s, d.escorts, reg.shield, true);
      const raider = th * reg.scale;
      const chance = Math.min(0.85, th / 100 * (0.25 + legDays(s, l, d.transport) / 25)) * Math.max(0.1, getMods(s).raidChanceMult);
      return `${esc(reg.name)}: ambush ${Math.round(chance * 100)}%/leg, raiders ≈${Math.round(raider)} vs escort ${Math.round(pow)} ${pow >= raider * 1.4 ? '<span class="good">safe</span>' : pow >= raider * 0.8 ? '<span class="warn">contested</span>' : '<span class="bad">vulnerable</span>'}`;
    });
    const docks = [d.from, d.to].filter(x => !(SITE_MAP[x].faction && !s.sites[x].owned)).map(x => {
      const used = siteDocksUsed(s, x, d.editId ?? undefined);
      return `${esc(SITE_MAP[x].name)} docks ${used}/${s.sites[x].stats.docks}`;
    }).join(' · ');
    el.innerHTML = `Capacity ${cap}/trip · ${days.toFixed(1)} days each way · ${docks}<br>${risks.join('<br>') || '<span class="good">No raid risk on this route.</span>'}`;
  }
}
