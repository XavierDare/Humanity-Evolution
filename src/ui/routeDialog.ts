import { RES_INFO, RESOURCES, type Res } from '../data/types';
import { UNIT_MAP } from '../data/units';
import { FACTION_MAP } from '../data/factions';
import { settlementById, uni, type GameState, type ManifestItem, type RouteKind } from '../sim/state';
import { createRoute, idleEscorts, idleUnits, routeKind, transportsFor } from '../sim/logistics';
import { unitLabel } from '../sim/units';
import { esc } from './hud';

interface Draft { edit: number | null; from: number; to: number; water: boolean; transport: string; n: number; escorts: number[]; out: ManifestItem[]; back: ManifestItem[] }

export class RouteDialog {
  el = document.getElementById('modal')!;
  d: Draft | null = null;
  constructor(private S: () => GameState, private done: (msg: string) => void) {
    this.el.addEventListener('change', e => this.input(e as any, true));
    this.el.addEventListener('input', e => this.input(e as any, false));
    this.el.addEventListener('click', e => this.click(e));
  }

  open(o: { from?: number; to?: number; edit?: number } = {}) {
    const s = this.S();
    const mine = s.settlements.filter(x => x.owner === 'player');
    if (o.edit != null) {
      const r = s.routes.find(x => x.id === o.edit)!;
      this.d = { edit: r.id, from: r.from, to: r.to, water: r.kind === 'water', transport: r.transport, n: r.n, escorts: [], out: r.out.map(x => ({ ...x })), back: r.back.map(x => ({ ...x })) };
    } else {
      const to = o.to ?? mine.find(x => x.id !== (o.from ?? s.hq))?.id ?? s.hq;
      const foreign = settlementById(s, to)?.owner !== 'player';
      const f = foreign ? FACTION_MAP[settlementById(s, to)!.owner] : null;
      this.d = { edit: null, from: o.from ?? s.hq, to, water: false, transport: '', n: 1, escorts: [],
        out: [{ res: f ? f.wants[0] : 'food', target: f ? 40 : 80, reserve: f ? 40 : 40 }], back: [] };
      this.pickTransport();
    }
    this.el.classList.add('open');
    this.render();
  }
  close() { this.el.classList.remove('open'); this.el.innerHTML = ''; this.d = null; }

  private kind(): RouteKind | string {
    const s = this.S(), d = this.d!;
    const a = settlementById(s, d.from), b = settlementById(s, d.to);
    if (!a || !b) return 'Choose settlements';
    return routeKind(s, a, b, d.water);
  }
  private pickTransport() {
    const s = this.S(), d = this.d!;
    const k = this.kind();
    if (!['ground', 'water', 'lift', 'tether', 'space', 'ftl'].includes(k)) return;
    const opts = transportsFor(k as RouteKind);
    const a = settlementById(s, d.from)!;
    if (!opts.includes(d.transport)) d.transport = opts.sort((x, y) => idleUnits(s, y, a, k as RouteKind).length - idleUnits(s, x, a, k as RouteKind).length)[0];
    d.escorts = d.escorts.filter(e => idleEscorts(s, a, k as RouteKind).some(u => u.id === e));
  }

  private input(e: Event & { target: HTMLInputElement }, structural: boolean) {
    const t = e.target, d = this.d; if (!d || !t.dataset.f) return;
    const f = t.dataset.f, num = Math.max(0, Math.floor(Number(t.value) || 0));
    if (f === 'from' || f === 'to') { (d as any)[f] = Number(t.value); this.pickTransport(); this.render(); return; }
    if (f === 'water') { d.water = t.checked; this.pickTransport(); this.render(); return; }
    if (f === 'transport') { d.transport = t.value; this.render(); return; }
    if (f === 'n') d.n = Math.max(1, num);
    if (f === 'esc') { const id = Number(t.value); d.escorts = t.checked ? [...d.escorts, id] : d.escorts.filter(x => x !== id); }
    if (f.startsWith('m')) {
      const it = (t.dataset.dir === 'back' ? d.back : d.out)[Number(t.dataset.i)];
      if (f === 'mres') it.res = t.value as Res; if (f === 'mt') it.target = num; if (f === 'mr') it.reserve = num;
    }
    if (structural && (f === 'n' || f === 'esc')) this.render();
  }
  private click(e: Event) {
    const b = (e.target as HTMLElement).closest('[data-a]') as HTMLElement | null;
    if (!b || !this.d) return;
    const d = this.d, a = b.dataset.a;
    if (a === 'cancel') this.close();
    if (a === 'add') { (b.dataset.dir === 'back' ? d.back : d.out).push({ res: 'alloys', target: 80, reserve: 0 }); this.render(); }
    if (a === 'del') { (b.dataset.dir === 'back' ? d.back : d.out).splice(Number(b.dataset.i), 1); this.render(); }
    if (a === 'swap') { [d.from, d.to] = [d.to, d.from]; this.pickTransport(); this.render(); }
    if (a === 'ok') this.submit();
  }
  private submit() {
    const s = this.S(), d = this.d!;
    if (d.edit != null) {
      const r = s.routes.find(x => x.id === d.edit)!;
      r.out = d.out.filter(m => m.target > 0); r.back = d.back.filter(m => m.target > 0);
      this.close(); this.done('Route updated.'); return;
    }
    const res = createRoute(s, d.from, d.to, { water: d.water, transport: d.transport, n: d.n, escorts: d.escorts, out: d.out.filter(m => m.target > 0), back: d.back.filter(m => m.target > 0) });
    if (typeof res === 'string') { this.el.querySelector('.err')!.textContent = res; return; }
    this.close(); this.done('Route established. The convoy departs at the end of the turn.');
  }

  private rows(list: ManifestItem[], dir: string, foreignTo: boolean, foreignFrom: boolean) {
    return list.map((m, i) => `<div class="mrow2"><select data-f="mres" data-dir="${dir}" data-i="${i}">${RESOURCES.map(r => `<option value="${r}"${r === m.res ? ' selected' : ''}>${RES_INFO[r].icon} ${RES_INFO[r].name}</option>`).join('')}</select>
      <label>${foreignTo || foreignFrom ? 'per trip' : 'fill destination to'} <input type="number" min="0" step="10" value="${m.target}" data-f="mt" data-dir="${dir}" data-i="${i}"></label>
      ${foreignFrom ? '<small class="muted">bought with ₡</small>' : `<label>keep at origin <input type="number" min="0" step="10" value="${m.reserve}" data-f="mr" data-dir="${dir}" data-i="${i}"></label>`}
      <button data-a="del" data-dir="${dir}" data-i="${i}" class="btn sm">✕</button></div>`).join('');
  }

  render() {
    const s = this.S(), d = this.d; if (!d) return;
    const U = uni(s);
    const mine = s.settlements.filter(x => x.owner === 'player');
    const dests = s.settlements.filter(x => x.id !== d.from && (x.owner === 'player' || (s.factions[x.owner]?.contacted && !x.orbital)));
    const name = (x: typeof mine[number]) => `${x.name} — ${U.bodies[x.body].name}${x.orbital ? ' orbit' : ''}${x.owner !== 'player' ? ' (xeno)' : ''}`;
    const k = this.kind();
    const ok = ['ground', 'water', 'lift', 'tether', 'space', 'ftl'].includes(k);
    const a = settlementById(s, d.from)!;
    const to = settlementById(s, d.to);
    const foreignTo = !!to && to.owner !== 'player';
    const edit = d.edit != null;
    const idleT = ok ? idleUnits(s, d.transport, a, k as RouteKind).reduce((x, u) => x + u.count, 0) : 0;
    const escs = ok ? idleEscorts(s, a, k as RouteKind) : [];
    this.el.innerHTML = `<div class="dialog frame"><div class="head">${edit ? 'Edit' : 'New'} supply route</div><div class="body">
      <div class="row"><label>From <select data-f="from"${edit ? ' disabled' : ''}>${mine.map(x => `<option value="${x.id}"${x.id === d.from ? ' selected' : ''}>${esc(name(x))}</option>`).join('')}</select></label>
      ${edit ? '' : '<button class="btn sm" data-a="swap">⇄</button>'}
      <label>To <select data-f="to"${edit ? ' disabled' : ''}>${dests.map(x => `<option value="${x.id}"${x.id === d.to ? ' selected' : ''}>${esc(name(x))}</option>`).join('')}</select></label>
      ${!edit ? `<label title="Use boats between coastal settlements"><input type="checkbox" data-f="water"${d.water ? ' checked' : ''}> by sea</label>` : ''}</div>
      <p class="small">${ok ? `Route type: <b>${k}</b>${k === 'tether' ? ' (instant, cannot be raided)' : ''}` : `<span class="bad">${esc(k)}</span>`}</p>
      ${foreignTo && to ? `<p class="small">Trading with the <b style="color:${FACTION_MAP[to.owner].color}">${FACTION_MAP[to.owner].name}</b>: they want ${FACTION_MAP[to.owner].wants.map(r => RES_INFO[r].name).join(', ')} and sell ${FACTION_MAP[to.owner].offers.map(r => RES_INFO[r].name).join(', ')}.</p>` : ''}
      ${ok && !edit ? `<h3>Convoy</h3><div class="row"><select data-f="transport">${transportsFor(k as RouteKind).map(t => `<option value="${t}"${t === d.transport ? ' selected' : ''}>${UNIT_MAP[t].name} (cap ${UNIT_MAP[t].cargo})</option>`).join('')}</select>
        <label>× <input type="number" min="1" value="${d.n}" data-f="n"></label><small class="${idleT >= d.n ? 'muted' : 'bad'}">${idleT} idle nearby</small></div>
        <h3>Escorts</h3><div class="esc">${escs.map(u => `<label><input type="checkbox" value="${u.id}" data-f="esc"${d.escorts.includes(u.id) ? ' checked' : ''}> ${esc(unitLabel(s, u))} <small>HP ${u.hp}</small></label>`).join('') || '<span class="muted small">No idle combat units nearby. Unescorted convoys are easy prey.</span>'}</div>` : ''}
      ${ok ? `<h3>Outbound cargo <button class="btn sm" data-a="add" data-dir="out">+ add</button></h3>${this.rows(d.out, 'out', foreignTo, false)}
      <h3>Return cargo <button class="btn sm" data-a="add" data-dir="back">+ add</button></h3>${this.rows(d.back, 'back', false, foreignTo)}` : ''}
      <div class="err bad"></div>
      <div class="row end"><button class="btn" data-a="cancel">Cancel</button><button class="btn gold" data-a="ok"${ok ? '' : ' disabled'}>${edit ? 'Save' : 'Establish route'}</button></div></div></div>`;
  }
}
