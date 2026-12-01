// Hand-drawn 24×24 SVG icon set (no emoji, works offline).
const P: Record<string, string> = {
  food: '<path d="M12 21V8"/><path d="M12 8c-3-1-4-4-4-6 3 0 4 2 4 6zm0 0c3-1 4-4 4-6-3 0-4 2-4 6zM12 13c-3-1-4-4-4-6 3 0 4 2 4 6zm0 0c3-1 4-4 4-6-3 0-4 2-4 6zM12 18c-3-1-4-4-4-6 3 0 4 2 4 6zm0 0c3-1 4-4 4-6-3 0-4 2-4 6z" fill="currentColor" fill-opacity=".35"/>',
  water: '<path d="M12 3c4 5 6 8 6 11a6 6 0 0 1-12 0c0-3 2-6 6-11z" fill="currentColor" fill-opacity=".35"/>',
  scrap: '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M2 12h3M19 12h3M4.9 19.1 7 17M17 7l2.1-2.1"/>',
  ore: '<path d="M4 20 14 10M14 10l-4-4 3-3 8 8-3 3z" /><path d="M4 20l2 1" />',
  alloys: '<path d="M3 16l4-6h10l4 6z" fill="currentColor" fill-opacity=".35"/><path d="M7 10l2-3h6l2 3"/>',
  rare: '<path d="M6 4h12l4 6-10 11L2 10z" fill="currentColor" fill-opacity=".35"/><path d="M2 10h20M9 4l3 17 3-17"/>',
  components: '<rect x="6" y="6" width="12" height="12" rx="1" fill="currentColor" fill-opacity=".35"/><path d="M9 2v4M15 2v4M9 18v4M15 18v4M2 9h4M2 15h4M18 9h4M18 15h4"/><rect x="9.5" y="9.5" width="5" height="5"/>',
  salvage: '<path d="M12 2l4 7-4 13-4-13z" fill="currentColor" fill-opacity=".35"/><path d="M8 9h8M5 14l3-5M19 14l-3-5"/>',
  fuel: '<rect x="5" y="6" width="11" height="15" rx="2" fill="currentColor" fill-opacity=".35"/><path d="M8 6V3h5v3M16 9l3 3v6a2 2 0 0 1-4 0"/>',
  exotics: '<path d="M12 2l2 7 7 3-7 3-2 7-2-7-7-3 7-3z" fill="currentColor" fill-opacity=".35"/>',
  colonists: '<circle cx="9" cy="8" r="3"/><circle cx="17" cy="9" r="2.4"/><path d="M3 20c0-4 3-6 6-6s6 2 6 6M15 14c3 0 6 2 6 5"/>',
  pop: '<circle cx="12" cy="7" r="4"/><path d="M4 21c0-5 4-8 8-8s8 3 8 8"/>',
  energy: '<path d="M13 2 4 14h7l-1 8 9-12h-7z" fill="currentColor" fill-opacity=".35"/>',
  research: '<path d="M9 3h6M10 3v6l-6 10a2 2 0 0 0 2 3h12a2 2 0 0 0 2-3l-6-10V3"/><path d="M6 16h12" />',
  credits: '<circle cx="12" cy="12" r="9" fill="currentColor" fill-opacity=".25"/><path d="M15 8.5c-.8-1-2-1.5-3-1.5-2 0-3 1-3 2.5 0 3.5 6 2 6 5 0 1.5-1.2 2.5-3 2.5-1.2 0-2.4-.5-3.2-1.5M12 5v14"/>',
  housing: '<path d="M3 11 12 4l9 7v9H3z" fill="currentColor" fill-opacity=".3"/><path d="M10 20v-6h4v6"/>',
  storage: '<path d="M3 8l9-5 9 5v8l-9 5-9-5z" fill="currentColor" fill-opacity=".3"/><path d="M3 8l9 5 9-5M12 13v8"/>',
  dock: '<circle cx="12" cy="5" r="2"/><path d="M12 7v14M5 13a7 7 0 0 0 14 0M8 10h8"/>',
  defense: '<path d="M12 2l8 3v6c0 5-3.5 9-8 11-4.5-2-8-6-8-11V5z" fill="currentColor" fill-opacity=".3"/>',
  integrity: '<path d="M12 21C7 17 3 13 3 8.5A4.5 4.5 0 0 1 12 6a4.5 4.5 0 0 1 9 2.5C21 13 17 17 12 21z" fill="currentColor" fill-opacity=".3"/>',
  workers: '<path d="M4 20h16M7 20v-6l5-4 5 4v6"/><path d="M12 10V4l3 2"/>',
  move: '<path d="M4 12h14M13 6l6 6-6 6"/>',
  attack: '<circle cx="12" cy="12" r="7"/><path d="M12 2v5M12 17v5M2 12h5M17 12h5"/><circle cx="12" cy="12" r="1.5" fill="currentColor"/>',
  fortify: '<path d="M12 2l8 3v6c0 5-3.5 9-8 11-4.5-2-8-6-8-11V5z"/><path d="M8.5 12l2.5 2.5 5-5"/>',
  found: '<path d="M5 22V3"/><path d="M5 4h12l-2 4 2 4H5" fill="currentColor" fill-opacity=".35"/>',
  disband: '<path d="M6 6l12 12M18 6 6 18"/>',
  skip: '<path d="M6 3h12M6 21h12M7 3c0 5 10 5 10 9s-10 4-10 9M17 3c0 5-10 5-10 9"/>',
  landing: '<path d="M12 3v11M7 9l5 5 5-5"/><path d="M3 20c3-2 6-3 9-3s6 1 9 3"/>',
  fly: '<path d="M12 2c3 3 4 7 4 11l-4 3-4-3c0-4 1-8 4-11z" fill="currentColor" fill-opacity=".3"/><path d="M8 13l-3 4h4M16 13l3 4h-4M10 19l2 3 2-3"/>',
  jump: '<path d="M12 12m-2 0a2 2 0 1 0 4 0a4 4 0 1 0-8 0a6 6 0 1 0 12 0a8 8 0 1 0-16 0"/>',
  route: '<circle cx="5" cy="18" r="2.5"/><circle cx="19" cy="6" r="2.5"/><path d="M7 16c4-2 2-8 6-9s3-1 4-1"/>',
  tech: '<circle cx="12" cy="12" r="2" fill="currentColor"/><ellipse cx="12" cy="12" rx="10" ry="4"/><ellipse cx="12" cy="12" rx="10" ry="4" transform="rotate(60 12 12)"/><ellipse cx="12" cy="12" rx="10" ry="4" transform="rotate(120 12 12)"/>',
  logistics: '<path d="M2 6h11v10H2zM13 9h4l4 4v3h-8z" fill="currentColor" fill-opacity=".25"/><circle cx="6" cy="18" r="2"/><circle cx="17" cy="18" r="2"/>',
  diplomacy: '<path d="M2 12l4-4 4 2 3-3 3 1 6 4-3 3-4 4c-1 1-2 1-3 0l-5-4-2 1z" fill="currentColor" fill-opacity=".25"/><path d="M10 10l4 3"/>',
  log: '<path d="M6 3h10l3 3v15H6z" fill="currentColor" fill-opacity=".2"/><path d="M9 9h7M9 13h7M9 17h5"/>',
  radiation: '<circle cx="12" cy="12" r="10" fill="currentColor" fill-opacity=".18"/><circle cx="12" cy="12" r="1.8" fill="currentColor"/><path d="M12 10.2 8.6 4.3A8 8 0 0 1 15.4 4.3zM13.6 12.9l6.8 0a8 8 0 0 1-3.4 5.9zM10.4 12.9l-3.4 5.9a8 8 0 0 1-3.4-5.9z" fill="currentColor"/>',
  sound: '<path d="M4 9h4l5-4v14l-5-4H4z" fill="currentColor" fill-opacity=".3"/><path d="M16 9a4 4 0 0 1 0 6M18.5 6.5a7.5 7.5 0 0 1 0 11"/>',
  mute: '<path d="M4 9h4l5-4v14l-5-4H4z" fill="currentColor" fill-opacity=".3"/><path d="M16 9l5 6M21 9l-5 6"/>',
  help: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6V14"/><circle cx="12" cy="17.5" r=".8" fill="currentColor"/>',
  save: '<path d="M4 4h13l3 3v13H4z" fill="currentColor" fill-opacity=".2"/><path d="M8 4v5h8V4M8 20v-6h8v6"/>',
  load: '<path d="M3 7h7l2 2h9v11H3z" fill="currentColor" fill-opacity=".2"/><path d="M12 18v-6M9 15l3-3 3 3"/>',
  newgame: '<path d="M12 4v16M4 12h16"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M4.9 19.1L7 17M17 7l2.1-2.1"/>',
  objective: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1.5" fill="currentColor"/>',
  galaxy: '<path d="M12 12c4-4 10-2 9 3s-8 6-12 3-5-10 1-13 11 1 9 5" /><circle cx="12" cy="12" r="1.5" fill="currentColor"/>',
  system: '<circle cx="12" cy="12" r="3" fill="currentColor" fill-opacity=".5"/><ellipse cx="12" cy="12" rx="10" ry="5"/><circle cx="20" cy="10.5" r="1.4" fill="currentColor"/>',
  planet: '<circle cx="12" cy="12" r="6" fill="currentColor" fill-opacity=".3"/><path d="M3 15c3 2 15-1 18-7"/>',
  surface: '<path d="M12 2l8 4.5v9L12 20l-8-4.5v-9z" fill="currentColor" fill-opacity=".25"/><path d="M12 11l8-4.5M12 11v9M12 11 4 6.5"/>',
  endturn: '<path d="M5 12h12M12 6l6 6-6 6"/><path d="M20 4v16"/>',
  search: '<circle cx="10.5" cy="10.5" r="6"/><path d="M15 15l6 6"/><path d="M8 10.5h5M10.5 8v5"/>',
  warning: '<path d="M12 3l10 18H2z" fill="currentColor" fill-opacity=".3"/><path d="M12 10v5"/><circle cx="12" cy="18" r=".8" fill="currentColor"/>',
  fire: '<path d="M12 3c1 4 5 5 5 10a5 5 0 0 1-10 0c0-3 2-4 2-7 1.5 1 2 2.5 2 4 1-2 1-4 1-7z" fill="currentColor" fill-opacity=".3"/>',
  star: '<path d="M12 2l3 7h7l-5.5 4.5 2 7.5L12 16.5 5.5 21l2-7.5L2 9h7z" fill="currentColor" fill-opacity=".4"/>',
  city: '<path d="M3 21V10l5-3v14M8 21V5l6-3v19M14 21V9l7 3v9" fill="currentColor" fill-opacity=".25"/>',
  station: '<circle cx="12" cy="12" r="3"/><circle cx="12" cy="12" r="8"/><path d="M12 4v5M12 15v5M4 12h5M15 12h5"/>',
  infantry: '<path d="M5 13a7 7 0 0 1 14 0v2H5z" fill="currentColor" fill-opacity=".3"/><path d="M3 15h18M9 15v3h6v-3"/>',
  vehicle: '<path d="M2 15V9h12l3 3h5v3z" fill="currentColor" fill-opacity=".3"/><circle cx="6" cy="17" r="2"/><circle cx="17" cy="17" r="2"/>',
  boat: '<path d="M3 14h18l-3 5H6z" fill="currentColor" fill-opacity=".3"/><path d="M8 14V9h6l2 5M11 9V5"/>',
  space: '<path d="M2 12l9-4 11 4-11 4z" fill="currentColor" fill-opacity=".3"/><path d="M6 10.2V7l3 2M6 13.8V17l3-2"/>',
  ftl: '<path d="M4 12l8-5 8 5-8 5z" fill="currentColor" fill-opacity=".3"/><circle cx="12" cy="12" r="9"/>',
  hp: '<path d="M10 3h4v7h7v4h-7v7h-4v-7H3v-4h7z" fill="currentColor" fill-opacity=".4"/>',
  sight: '<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
  cargo: '<rect x="3" y="7" width="18" height="13" rx="1" fill="currentColor" fill-opacity=".25"/><path d="M3 11h18M9 7V4h6v3"/>',
  close: '<path d="M6 6l12 12M18 6 6 18"/>',
  lens: '<circle cx="10" cy="10" r="6"/><path d="M15 15l6 6"/>',
  build: '<path d="M14 6l4 4-9 9H5v-4z" fill="currentColor" fill-opacity=".25"/><path d="M13 7l4 4M3 21h18"/>',
  combat: '<path d="M4 20 16 8M16 8l2-4 2 2-4 2M20 20 8 8M8 8 6 4 4 6l4 2"/>',
  explore: '<circle cx="12" cy="12" r="9"/><path d="M15.5 8.5 13.5 13.5 8.5 15.5 10.5 10.5z" fill="currentColor" fill-opacity=".45"/><path d="M12 3v2M12 19v2M3 12h2M19 12h2"/>',
  engineer: '<path d="M4 20l7-7"/><path d="M14 3a4 4 0 0 0-3 6l-1 1 3 3 1-1a4 4 0 0 0 6-3l-2 1-2-2 1-2z" fill="currentColor" fill-opacity=".3"/><path d="M3 9h6M6 6v6"/>',
  queue: '<circle cx="5" cy="17" r="2"/><circle cx="12" cy="9" r="2"/><circle cx="19" cy="15" r="2"/><path d="M6.5 15.5 10.5 10.5M13.5 10 17.5 13.5" stroke-dasharray="2 2"/>',
  wonder: '<path d="M12 2l3 7h-6zM9 9h6l2 12H7z" fill="currentColor" fill-opacity=".3"/><path d="M5 21h14"/>',
  scout: '<circle cx="11" cy="11" r="6"/><path d="M15.5 15.5 21 21M11 8v6M8 11h6"/>',
  transport: '<rect x="3" y="7" width="18" height="10" rx="1" fill="currentColor" fill-opacity=".25"/><path d="M7 17v3M17 17v3"/>',
  probe: '<circle cx="12" cy="12" r="3"/><path d="M3 9h5M16 9h5M3 15h5M16 15h5M12 3v6"/>',
  colony: '<path d="M4 20c2-6 6-9 8-9s6 3 8 9" fill="currentColor" fill-opacity=".25"/><path d="M12 11V3l5 2-5 2"/>',
  next: '<path d="M8 5l8 7-8 7"/>',
  menu: '<path d="M4 6h16M4 12h16M4 18h16"/>',
};

export function icon(name: string, cls = '', size = 18) {
  const body = P[name] ?? P.objective;
  return `<svg class="ico ${cls}" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
}

export const RES_ICON: Record<string, string> = {
  food: 'food', water: 'water', scrap: 'scrap', ore: 'ore', alloys: 'alloys', rare: 'rare', components: 'components',
  salvage: 'salvage', fuel: 'fuel', exotics: 'exotics', colonists: 'colonists',
};

/** Procedural faction emblem (SVG) from a seed string and color. */
export function emblem(seed: string, color: string, size = 64) {
  let h = 0; for (const ch of seed) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  const shapes = [
    '<path d="M32 6l22 13v26L32 58 10 45V19z"/>', '<circle cx="32" cy="32" r="25"/>', '<path d="M32 5l26 27-26 27L6 32z"/>',
    '<path d="M12 10h40v26c0 12-10 20-20 22-10-2-20-10-20-22z"/>', '<path d="M32 4l8 20h20L44 36l6 22-18-12-18 12 6-22L4 24h20z"/>',
  ];
  const inner = [
    '<circle cx="32" cy="32" r="8"/>', '<path d="M32 16v32M16 32h32"/>', '<path d="M20 44 32 18l12 26z"/>',
    '<path d="M18 26c6 10 22 10 28 0M18 38c6-10 22-10 28 0"/>', '<rect x="24" y="24" width="16" height="16" transform="rotate(45 32 32)"/>',
    '<path d="M32 18a14 14 0 1 0 0 28 9 9 0 1 1 0-28z"/>',
  ];
  const a = shapes[h % shapes.length], b = inner[(h >> 3) % inner.length];
  return `<svg class="emblem" width="${size}" height="${size}" viewBox="0 0 64 64"><g fill="${color}" fill-opacity=".18" stroke="${color}" stroke-width="2.5">${a}</g><g fill="none" stroke="${color}" stroke-width="3" stroke-linecap="round">${b}</g></svg>`;
}
