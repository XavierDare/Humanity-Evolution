// Pointy-top hex grid in "odd-r" offset coordinates (col, row).

export interface Hex { c: number; r: number }

export const HEX_SIZE = 1;
const SQ3 = Math.sqrt(3);

export function hexToWorld(c: number, r: number) {
  return { x: HEX_SIZE * SQ3 * (c + 0.5 * (r & 1)), z: HEX_SIZE * 1.5 * r };
}

function toCube(c: number, r: number) {
  const x = c - (r - (r & 1)) / 2;
  const z = r;
  return { x, y: -x - z, z };
}

export function hexDist(a: Hex, b: Hex) {
  const A = toCube(a.c, a.r), B = toCube(b.c, b.r);
  return Math.max(Math.abs(A.x - B.x), Math.abs(A.y - B.y), Math.abs(A.z - B.z));
}

const DIRS_EVEN = [[1, 0], [0, -1], [-1, -1], [-1, 0], [-1, 1], [0, 1]];
const DIRS_ODD = [[1, 0], [1, -1], [0, -1], [-1, 0], [0, 1], [1, 1]];

export function neighbors(c: number, r: number, w: number, h: number): Hex[] {
  const dirs = r & 1 ? DIRS_ODD : DIRS_EVEN;
  const out: Hex[] = [];
  for (const [dc, dr] of dirs) {
    const nc = c + dc, nr = r + dr;
    if (nc >= 0 && nc < w && nr >= 0 && nr < h) out.push({ c: nc, r: nr });
  }
  return out;
}

export function hexesInRange(center: Hex, rad: number, w: number, h: number): Hex[] {
  const out: Hex[] = [];
  for (let r = Math.max(0, center.r - rad); r <= Math.min(h - 1, center.r + rad); r++) {
    for (let c = Math.max(0, center.c - rad - 1); c <= Math.min(w - 1, center.c + rad + 1); c++) {
      if (hexDist(center, { c, r }) <= rad) out.push({ c, r });
    }
  }
  return out;
}

/** A* over a hex grid. cost(c,r) returns movement cost or Infinity if impassable. */
export function findPath(start: Hex, goal: Hex, w: number, h: number, cost: (c: number, r: number) => number, maxCost = Infinity): Hex[] | null {
  const key = (c: number, r: number) => r * w + c;
  const g = new Map<number, number>();
  const came = new Map<number, number>();
  const open: { k: number; f: number }[] = [];
  const sk = key(start.c, start.r), gk = key(goal.c, goal.r);
  g.set(sk, 0);
  open.push({ k: sk, f: hexDist(start, goal) });
  const closed = new Set<number>();
  while (open.length) {
    let bi = 0;
    for (let i = 1; i < open.length; i++) if (open[i].f < open[bi].f) bi = i;
    const cur = open.splice(bi, 1)[0];
    if (cur.k === gk) {
      const path: Hex[] = [];
      let k: number | undefined = gk;
      while (k !== undefined) { path.unshift({ c: k % w, r: Math.floor(k / w) }); k = came.get(k); }
      return path;
    }
    if (closed.has(cur.k)) continue;
    closed.add(cur.k);
    const cc = cur.k % w, cr = Math.floor(cur.k / w);
    for (const n of neighbors(cc, cr, w, h)) {
      const nk = key(n.c, n.r);
      if (closed.has(nk)) continue;
      const step = cost(n.c, n.r);
      if (!isFinite(step)) continue;
      const ng = g.get(cur.k)! + step;
      if (ng > maxCost) continue;
      if (ng < (g.get(nk) ?? Infinity)) {
        g.set(nk, ng); came.set(nk, cur.k);
        open.push({ k: nk, f: ng + hexDist(n, goal) });
      }
    }
  }
  return null;
}

/** All hexes reachable within a movement budget (Dijkstra). */
export function reachable(start: Hex, budget: number, w: number, h: number, cost: (c: number, r: number) => number): Map<number, number> {
  const key = (c: number, r: number) => r * w + c;
  const best = new Map<number, number>([[key(start.c, start.r), 0]]);
  const q: Hex[] = [start];
  while (q.length) {
    const cur = q.shift()!;
    const cg = best.get(key(cur.c, cur.r))!;
    for (const n of neighbors(cur.c, cur.r, w, h)) {
      const step = cost(n.c, n.r);
      if (!isFinite(step)) continue;
      // a unit may always take one step if it has any movement left
      const ng = cg + step;
      const allowed = ng <= budget || (cg === 0 && budget > 0);
      if (!allowed) continue;
      const nk = key(n.c, n.r);
      const capped = Math.min(ng, budget);
      if (capped < (best.get(nk) ?? Infinity) || (!best.has(nk))) {
        if (best.has(nk) && best.get(nk)! <= ng) continue;
        best.set(nk, ng);
        q.push(n);
      }
    }
  }
  return best;
}
