import { FACTION_MAP, LANES, SOL_JUMP, SOL_TERRA, SYSTEMS, SYSTEM_MAP, laneId } from '../data/galaxy';
import { REGION_MAP, SITE_MAP, ALL_SITES, type GameState } from '../sim/state';
import { convoyPosition, fxQueue, routeLegs } from '../sim/logistics';
import { UNIT_MAP } from '../data/units';

export const W = 1000, H = 600;
export type Selection = { type: 'site'; id: string } | { type: 'system'; id: string } | null;

interface Hit { x: number; y: number; r: number; label: string; onClick: () => void }

export class MapView {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  view = 'terra';
  scale = 1; ox = 0; oy = 0;
  hits: Hit[] = [];
  hover: Hit | null = null;
  mouse = { x: -1, y: -1 };
  bg: Record<string, HTMLCanvasElement> = {};
  onSelect: (sel: Selection) => void = () => {};
  onView: (v: string) => void = () => {};
  selected: Selection = null;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d')!;
    canvas.addEventListener('mousemove', e => {
      const p = this.toWorld(e);
      this.mouse = p;
      this.hover = this.hitTest(p.x, p.y);
      canvas.style.cursor = this.hover ? 'pointer' : 'default';
    });
    canvas.addEventListener('mouseleave', () => { this.hover = null; this.mouse = { x: -1, y: -1 }; });
    canvas.addEventListener('click', e => {
      const p = this.toWorld(e);
      const h = this.hitTest(p.x, p.y);
      if (h) h.onClick();
    });
  }

  toWorld(e: MouseEvent) {
    const r = this.canvas.getBoundingClientRect();
    const dpr = this.canvas.width / r.width;
    return { x: ((e.clientX - r.left) * dpr - this.ox) / this.scale, y: ((e.clientY - r.top) * dpr - this.oy) / this.scale };
  }
  hitTest(x: number, y: number) {
    for (let i = this.hits.length - 1; i >= 0; i--) {
      const h = this.hits[i];
      if (Math.hypot(h.x - x, h.y - y) <= h.r) return h;
    }
    return null;
  }

  resize() {
    const r = this.canvas.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    const w = Math.max(1, Math.round(r.width * dpr)), h = Math.max(1, Math.round(r.height * dpr));
    if (this.canvas.width !== w || this.canvas.height !== h) { this.canvas.width = w; this.canvas.height = h; }
    this.scale = Math.min(w / W, h / H);
    this.ox = (w - W * this.scale) / 2;
    this.oy = (h - H * this.scale) / 2;
  }

  // ------------------------------------------------------------ backgrounds
  background(view: string): HTMLCanvasElement {
    const key = view === 'terra' ? 'terra' : view === 'galaxy' ? 'galaxy' : 'space';
    if (this.bg[key]) return this.bg[key];
    const c = document.createElement('canvas');
    c.width = W; c.height = H;
    const g = c.getContext('2d')!;
    let seed = key.length * 9301 + 49297;
    const rnd = () => ((seed = (seed * 9301 + 49297) % 233280) / 233280);
    if (key === 'terra') {
      const grad = g.createLinearGradient(0, 0, 0, H);
      grad.addColorStop(0, '#2a1d17'); grad.addColorStop(1, '#1a1210');
      g.fillStyle = grad; g.fillRect(0, 0, W, H);
      for (let i = 0; i < 900; i++) {
        const x = rnd() * W, y = rnd() * H, r = 5 + rnd() * 40;
        g.fillStyle = `rgba(${90 + rnd() * 60},${55 + rnd() * 30},${35 + rnd() * 20},${0.04 + rnd() * 0.06})`;
        g.beginPath(); g.arc(x, y, r, 0, 7); g.fill();
      }
      // ocean (gulf) and glacier
      g.fillStyle = 'rgba(20,40,60,0.85)';
      g.beginPath(); g.moveTo(560, 600); g.bezierCurveTo(600, 520, 700, 530, 760, 560); g.bezierCurveTo(820, 520, 900, 540, 1000, 500); g.lineTo(1000, 600); g.fill();
      g.beginPath(); g.moveTo(0, 0); g.lineTo(0, 480); g.bezierCurveTo(40, 420, 30, 300, 60, 200); g.bezierCurveTo(80, 120, 60, 60, 120, 0); g.fill();
      const ice = g.createRadialGradient(230, 90, 10, 230, 90, 140);
      ice.addColorStop(0, 'rgba(200,230,255,0.35)'); ice.addColorStop(1, 'rgba(200,230,255,0)');
      g.fillStyle = ice; g.fillRect(0, 0, W, H);
      const salt = g.createRadialGradient(200, 360, 5, 200, 360, 80);
      salt.addColorStop(0, 'rgba(240,230,210,0.25)'); salt.addColorStop(1, 'rgba(240,230,210,0)');
      g.fillStyle = salt; g.fillRect(0, 0, W, H);
      // craters
      for (let i = 0; i < 40; i++) {
        const x = 100 + rnd() * 850, y = 40 + rnd() * 520, r = 4 + rnd() * 22;
        g.fillStyle = 'rgba(10,6,4,0.5)'; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill();
        g.strokeStyle = `rgba(255,${100 + rnd() * 80},40,${0.1 + rnd() * 0.2})`; g.lineWidth = 1.5;
        g.beginPath(); g.arc(x, y, r, 0, 7); g.stroke();
      }
      // exclusion zone glows
      for (const [x, y, r] of [[480, 430, 110], [760, 260, 140]]) {
        const ez = g.createRadialGradient(x, y, 5, x, y, r);
        ez.addColorStop(0, 'rgba(60,255,180,0.22)'); ez.addColorStop(1, 'rgba(60,255,180,0)');
        g.fillStyle = ez; g.fillRect(0, 0, W, H);
      }
      // ruined road grid
      g.strokeStyle = 'rgba(200,160,120,0.07)'; g.lineWidth = 1;
      for (let i = 0; i < 30; i++) { g.beginPath(); g.moveTo(rnd() * W, rnd() * H); g.lineTo(rnd() * W, rnd() * H); g.stroke(); }
    } else {
      g.fillStyle = '#05070d'; g.fillRect(0, 0, W, H);
      if (key === 'galaxy') {
        for (let i = 0; i < 14; i++) {
          const x = rnd() * W, y = rnd() * H, r = 80 + rnd() * 200;
          const neb = g.createRadialGradient(x, y, 5, x, y, r);
          const hue = [260, 200, 320, 180][i % 4];
          neb.addColorStop(0, `hsla(${hue},70%,50%,0.10)`); neb.addColorStop(1, 'hsla(0,0%,0%,0)');
          g.fillStyle = neb; g.fillRect(0, 0, W, H);
        }
      }
      for (let i = 0; i < 700; i++) {
        const a = rnd();
        g.fillStyle = `rgba(255,255,255,${a * a * 0.8})`;
        g.fillRect(rnd() * W, rnd() * H, a > 0.95 ? 2 : 1, a > 0.95 ? 2 : 1);
      }
    }
    this.bg[key] = c;
    return c;
  }

  // ------------------------------------------------------------ draw
  draw(s: GameState) {
    this.resize();
    const ctx = this.ctx;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#000'; ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
    ctx.setTransform(this.scale, 0, 0, this.scale, this.ox, this.oy);
    ctx.drawImage(this.background(this.view), 0, 0);
    this.hits = [];
    const t = performance.now() / 1000;
    if (this.view === 'terra') this.drawTerra(s, t);
    else if (this.view === 'sol') this.drawSol(s, t);
    else if (this.view === 'galaxy') this.drawGalaxy(s, t);
    else this.drawSystem(s, this.view, t);
    this.drawRoutes(s);
    this.drawFx();
    if (this.hover) {
      ctx.font = '13px system-ui, sans-serif';
      const w = ctx.measureText(this.hover.label).width + 14;
      const x = Math.min(W - w - 4, this.mouse.x + 12), y = Math.max(4, this.mouse.y - 28);
      ctx.fillStyle = 'rgba(10,16,24,0.92)'; ctx.strokeStyle = '#3a5a78';
      ctx.fillRect(x, y, w, 22); ctx.strokeRect(x, y, w, 22);
      ctx.fillStyle = '#e8f0f8'; ctx.fillText(this.hover.label, x + 7, y + 15);
    }
  }

  private label(text: string, x: number, y: number, color = '#cfe3f5', size = 12) {
    const ctx = this.ctx;
    ctx.font = `${size}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(0,0,0,0.7)'; ctx.fillText(text, x + 1, y + 1);
    ctx.fillStyle = color; ctx.fillText(text, x, y);
    ctx.textAlign = 'left';
  }

  private siteNode(s: GameState, id: string, t: number, radius = 10, color?: string) {
    const d = SITE_MAP[id], st = s.sites[id];
    const ctx = this.ctx;
    const isSel = this.selected?.type === 'site' && this.selected.id === id;
    const owned = st.owned;
    const fac = d.faction ? FACTION_MAP[d.faction] : null;
    const c = color ?? (owned ? '#4fe3ff' : fac ? fac.color : d.tags.includes('wreck') ? '#2c7a5e' : '#8a8f99');
    if (owned) {
      ctx.strokeStyle = 'rgba(79,227,255,0.35)'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(d.x, d.y, radius + 5 + Math.sin(t * 2) * 1.5, 0, 7); ctx.stroke();
    }
    ctx.fillStyle = c;
    ctx.beginPath(); ctx.arc(d.x, d.y, radius, 0, 7); ctx.fill();
    if (!owned && d.tags.includes('wreck')) { ctx.strokeStyle = '#3ef0c0'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(d.x - 5, d.y - 5); ctx.lineTo(d.x + 5, d.y + 5); ctx.moveTo(d.x + 5, d.y - 5); ctx.lineTo(d.x - 5, d.y + 5); ctx.stroke(); }
    ctx.strokeStyle = 'rgba(0,0,0,0.6)'; ctx.lineWidth = 2; ctx.stroke();
    if (s.hq === id) { this.label('★', d.x, d.y + 4, '#000', 12); }
    if (isSel) {
      ctx.strokeStyle = '#fff'; ctx.lineWidth = 2; ctx.setLineDash([4, 4]);
      ctx.beginPath(); ctx.arc(d.x, d.y, radius + 10, t % 7, t % 7 + 6.3); ctx.stroke(); ctx.setLineDash([]);
    }
    if (st.stats.starving && owned) this.label('⚠', d.x + radius + 6, d.y - radius, '#ff5050', 14);
    this.label(d.name, d.x, d.y + radius + 16, owned ? '#e9f7ff' : '#aab4c0');
    const threat = s.regions[d.region]?.threat ?? 0;
    this.hits.push({ x: d.x, y: d.y, r: radius + 8, label: `${d.name}${owned ? ` — ${st.pop.toFixed(1)}k pop` : ''} · ${REGION_MAP[d.region].name} threat ${threat.toFixed(0)}`,
      onClick: () => this.onSelect({ type: 'site', id }) });
  }

  private navButton(x: number, y: number, label: string, target: string) {
    const ctx = this.ctx;
    ctx.font = '12px system-ui, sans-serif';
    const w = ctx.measureText(label).width + 20;
    ctx.fillStyle = 'rgba(30,60,90,0.8)'; ctx.strokeStyle = '#5fb8ff';
    ctx.fillRect(x - w / 2, y - 12, w, 24); ctx.strokeRect(x - w / 2, y - 12, w, 24);
    ctx.fillStyle = '#dff1ff'; ctx.textAlign = 'center'; ctx.fillText(label, x, y + 4); ctx.textAlign = 'left';
    this.hits.push({ x, y, r: w / 2, label, onClick: () => this.onView(target) });
  }

  drawTerra(s: GameState, t: number) {
    const ctx = this.ctx;
    // region labels
    this.label('ASH WASTES', 300, 60, 'rgba(255,220,180,0.35)', 14);
    this.label('XENO EXCLUSION ZONE', 620, 360, 'rgba(120,255,200,0.4)', 14);
    this.label('RUINED CORRIDOR', 560, 560, 'rgba(255,200,160,0.35)', 14);
    for (const d of ALL_SITES) if (d.view === 'terra') this.siteNode(s, d.id, t);
    if (s.sites.haven.owned || s.projects.some(p => p.id === 'haven')) this.navButton(930, 30, '▲ Orbit / Sol', 'sol');
    if (s.sites.haven.buildings.station_tether) {
      const d = SITE_MAP.saltflats;
      ctx.strokeStyle = 'rgba(200,240,255,0.6)'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(d.x, d.y); ctx.lineTo(d.x, 0); ctx.stroke();
      this.label('TETHER', d.x + 30, 20, '#cfefff', 11);
    }
  }

  drawSol(s: GameState, t: number) {
    const ctx = this.ctx;
    const sun = { x: 60, y: 300 };
    const g = ctx.createRadialGradient(sun.x, sun.y, 5, sun.x, sun.y, 90);
    g.addColorStop(0, '#fff6c0'); g.addColorStop(0.3, 'rgba(255,200,80,0.6)'); g.addColorStop(1, 'rgba(255,150,0,0)');
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(sun.x, sun.y, 90, 0, 7); ctx.fill();
    ctx.strokeStyle = 'rgba(120,160,200,0.15)'; ctx.lineWidth = 1;
    const radii = new Set<number>();
    for (const d of ALL_SITES) if (d.view === 'sol' && d.id !== 'haven' && d.id !== 'luna') radii.add(Math.round(Math.hypot(d.x - sun.x, d.y - sun.y)));
    radii.add(Math.round(Math.hypot(SOL_TERRA.x - sun.x, SOL_TERRA.y - sun.y)));
    for (const r of radii) { ctx.beginPath(); ctx.arc(sun.x, sun.y, r, 0, 7); ctx.stroke(); }
    // Terra
    ctx.fillStyle = '#7a5a40'; ctx.beginPath(); ctx.arc(SOL_TERRA.x, SOL_TERRA.y, 14, 0, 7); ctx.fill();
    ctx.strokeStyle = '#ff9050'; ctx.lineWidth = 1.5; ctx.stroke();
    this.label('Terra', SOL_TERRA.x - 22, SOL_TERRA.y + 4, '#ffd0a0');
    this.hits.push({ x: SOL_TERRA.x, y: SOL_TERRA.y, r: 16, label: 'Terra — open surface map', onClick: () => this.onView('terra') });
    if (s.sites.haven.buildings.station_tether) {
      ctx.strokeStyle = 'rgba(200,240,255,0.7)'; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.moveTo(SOL_TERRA.x, SOL_TERRA.y); ctx.lineTo(SITE_MAP.haven.x, SITE_MAP.haven.y); ctx.stroke();
    }
    for (const d of ALL_SITES) {
      if (d.view !== 'sol') continue;
      const r = d.tags.includes('gasgiant') ? 14 : d.tags.includes('asteroid') ? 7 : d.id === 'haven' ? 6 : 9;
      const color = d.id === 'haven' && !s.sites.haven.owned ? (s.projects.some(p => p.id === 'haven') ? '#ffd166' : '#555') : undefined;
      this.siteNode(s, d.id, t, r, color);
    }
    if (s.research.done.includes('p_ftl')) this.navButton(SOL_JUMP.x, SOL_JUMP.y, '⟁ Fold Point → Galaxy', 'galaxy');
    else this.label('Fold Point (requires Fold Drive)', SOL_JUMP.x - 60, SOL_JUMP.y + 4, 'rgba(255,255,255,0.3)', 11);
    this.navButton(90, 40, '▼ Terra surface', 'terra');
  }

  drawGalaxy(s: GameState, t: number) {
    const ctx = this.ctx;
    for (const [a, b] of LANES) {
      if (!s.knownSystems.includes(a) || !s.knownSystems.includes(b)) continue;
      const A = SYSTEM_MAP[a], B = SYSTEM_MAP[b];
      const th = s.regions[laneId(a, b)].threat;
      const vis = s.surveyed.includes(a) || s.surveyed.includes(b);
      ctx.strokeStyle = vis ? `hsla(${Math.max(0, 120 - th * 1.6)},80%,55%,0.55)` : 'rgba(255,255,255,0.12)';
      ctx.lineWidth = vis ? 2 : 1;
      ctx.setLineDash(vis ? [] : [4, 6]);
      ctx.beginPath(); ctx.moveTo(A.x, A.y); ctx.lineTo(B.x, B.y); ctx.stroke();
      ctx.setLineDash([]);
      if (vis) {
        const mx = (A.x + B.x) / 2, my = (A.y + B.y) / 2;
        this.hits.push({ x: mx, y: my, r: 10, label: `${REGION_MAP[laneId(a, b)].name}: threat ${th.toFixed(0)}`, onClick: () => {} });
      }
    }
    for (const sys of SYSTEMS) {
      if (!s.knownSystems.includes(sys.id)) continue;
      const surveyed = s.surveyed.includes(sys.id);
      const fac = sys.faction ? FACTION_MAP[sys.faction] : null;
      const g = ctx.createRadialGradient(sys.x, sys.y, 1, sys.x, sys.y, 26);
      g.addColorStop(0, sys.star); g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(sys.x, sys.y, 26, 0, 7); ctx.fill();
      ctx.fillStyle = sys.star; ctx.beginPath(); ctx.arc(sys.x, sys.y, 5, 0, 7); ctx.fill();
      if (surveyed && fac) {
        const fs = s.factions[fac.id];
        ctx.strokeStyle = fac.color; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(sys.x, sys.y, 12, 0, 7); ctx.stroke();
        if (fs.status === 'war') this.label('⚔', sys.x + 16, sys.y - 10, '#ff5050', 13);
        if (fs.status === 'accord') this.label('🤝', sys.x + 16, sys.y - 10, '#8fd16a', 12);
        if (fs.status === 'occupied') this.label('⚑', sys.x + 16, sys.y - 10, '#4fe3ff', 13);
      }
      const owned = ALL_SITES.some(d => d.view === sys.id && s.sites[d.id].owned) || (sys.id === 'sol');
      if (owned) { ctx.strokeStyle = 'rgba(79,227,255,0.6)'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(sys.x, sys.y, 17 + Math.sin(t * 2), 0, 7); ctx.stroke(); }
      const isSel = this.selected?.type === 'system' && this.selected.id === sys.id;
      if (isSel) { ctx.strokeStyle = '#fff'; ctx.setLineDash([4, 4]); ctx.beginPath(); ctx.arc(sys.x, sys.y, 22, 0, 7); ctx.stroke(); ctx.setLineDash([]); }
      const name = surveyed ? sys.name : sys.name + ' (?)';
      this.label(name, sys.x, sys.y + 32, surveyed ? '#e9f7ff' : '#8090a0');
      if (s.missions.some(m => m.target === sys.id)) this.label('scout en route…', sys.x, sys.y + 46, '#ffd166', 10);
      this.hits.push({ x: sys.x, y: sys.y, r: 18, label: surveyed ? `${sys.name}${fac ? ' — ' + fac.name : ''} (double-click to enter)` : `${sys.name}: unsurveyed`,
        onClick: () => {
          const already = this.selected?.type === 'system' && this.selected.id === sys.id;
          if (already && surveyed) this.onView(sys.id === 'sol' ? 'sol' : sys.id);
          else this.onSelect({ type: 'system', id: sys.id });
        } });
    }
  }

  drawSystem(s: GameState, sysId: string, t: number) {
    const ctx = this.ctx;
    const sys = SYSTEM_MAP[sysId];
    const star = { x: 150, y: 300 };
    const g = ctx.createRadialGradient(star.x, star.y, 4, star.x, star.y, 110);
    g.addColorStop(0, '#ffffff'); g.addColorStop(0.25, sys.star); g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(star.x, star.y, 110, 0, 7); ctx.fill();
    this.label(sys.name.toUpperCase(), 500, 40, 'rgba(255,255,255,0.5)', 16);
    ctx.strokeStyle = 'rgba(120,160,200,0.15)';
    for (const d of ALL_SITES) {
      if (d.view !== sysId) continue;
      ctx.beginPath(); ctx.arc(star.x, star.y, Math.hypot(d.x - star.x, d.y - star.y), 0, 7); ctx.stroke();
    }
    for (const d of ALL_SITES) if (d.view === sysId) this.siteNode(s, d.id, t, d.tags.includes('homeworld') ? 16 : d.tags.includes('gasgiant') ? 14 : 9);
    this.navButton(sys.jump.x, sys.jump.y - 30, '⟁ Galaxy', 'galaxy');
    ctx.strokeStyle = 'rgba(180,140,255,0.6)'; ctx.beginPath(); ctx.arc(sys.jump.x, sys.jump.y, 8 + Math.sin(t * 3) * 2, 0, 7); ctx.stroke();
  }

  drawRoutes(s: GameState) {
    const ctx = this.ctx;
    for (const r of s.routes) {
      const legs = routeLegs(s, r);
      for (const l of legs) {
        if (l.view !== this.view) continue;
        ctx.strokeStyle = l.type === 'tether' ? 'rgba(200,240,255,0.5)' : r.active ? 'rgba(95,184,255,0.45)' : 'rgba(150,150,150,0.3)';
        ctx.lineWidth = 2; ctx.setLineDash([6, 5]);
        ctx.lineDashOffset = -(performance.now() / 60) % 11;
        ctx.beginPath(); ctx.moveTo(l.ax, l.ay); ctx.lineTo(l.bx, l.by); ctx.stroke();
        ctx.setLineDash([]);
      }
      const p = convoyPosition(s, r);
      if (p && p.view === this.view) {
        ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.dir);
        const escorts = Object.values(r.escorts).reduce((a, b) => a + b, 0);
        ctx.fillStyle = r.convoy.phase === 'go' ? '#ffd166' : '#9fd0ff';
        ctx.beginPath(); ctx.moveTo(8, 0); ctx.lineTo(-6, -5); ctx.lineTo(-6, 5); ctx.closePath(); ctx.fill();
        if (escorts) { ctx.strokeStyle = '#ff8a8a'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(0, 0, 11, 0, 7); ctx.stroke(); }
        ctx.restore();
        const cargo = Object.entries(r.convoy.cargo).filter(([, v]) => v).map(([k, v]) => `${Math.round(v!)} ${k}`).join(', ');
        this.hits.push({ x: p.x, y: p.y, r: 10, label: `${r.name}: ${r.transports}× ${UNIT_MAP[r.transport].name}${escorts ? `, ${escorts} escorts` : ', UNESCORTED'} — ${cargo || 'empty'}`, onClick: () => {} });
      }
    }
  }

  drawFx() {
    const ctx = this.ctx;
    const now = performance.now();
    for (const f of fxQueue) {
      if (f.view !== this.view) continue;
      const age = (now - f.t) / 1000;
      if (age > 2.5) continue;
      const r = 6 + age * 30;
      ctx.strokeStyle = f.kind === 'raid' ? `rgba(255,70,70,${1 - age / 2.5})` : `rgba(255,220,100,${1 - age / 2.5})`;
      ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(f.x, f.y, r, 0, 7); ctx.stroke();
      this.label(f.kind === 'raid' ? 'AMBUSH!' : 'repelled', f.x, f.y - r - 4, f.kind === 'raid' ? '#ff6060' : '#ffd166', 12);
    }
  }
}
