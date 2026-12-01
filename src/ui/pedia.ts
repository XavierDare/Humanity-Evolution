// Civilopedia: every unit, building, technology, civilization and terrain, plus articles on how each system works.
// Left: search box, category tabs and the entry list (filtered in place by main.ts); right: the open article.
import { UNITS, UNIT_MAP, type UnitDef } from '../data/units';
import { BUILDINGS, BUILDING_MAP, type BuildingDef } from '../data/buildings';
import { TECHS, TECH_MAP, BRANCH_INFO } from '../data/techs';
import { FACTIONS, FACTION_MAP } from '../data/factions';
import { PATHS } from '../data/progression';
import { TERRAIN, yieldText, type Terrain } from '../world/terrain';
import { icon } from './icons';
import { unitPortrait, buildingPortrait } from './portraits';
import { bLine, costText } from './hud';   // used inside functions only (hud imports this module too)

const esc = (t: unknown) => String(t ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
/** The open entry, "category:id" (kept here so the screen survives re-renders). */
export let pediaSel = 'concept:basics';
export const setPedia = (sel: string) => { pediaSel = sel; };

export type PediaCat = 'concept' | 'unit' | 'building' | 'tech' | 'civ' | 'terrain';
const CATS: { id: PediaCat; name: string; ic: string }[] = [
  { id: 'concept', name: 'How it works', ic: 'help' }, { id: 'unit', name: 'Units', ic: 'attack' }, { id: 'building', name: 'Buildings', ic: 'build' },
  { id: 'tech', name: 'Technology', ic: 'tech' }, { id: 'civ', name: 'Civilizations', ic: 'diplomacy' }, { id: 'terrain', name: 'Terrain', ic: 'move' },
];

/** Articles on the game's systems. Links to other entries use <a data-act="pedia" data-id="cat:id">. */
const L = (cat: PediaCat, id: string, text: string) => `<a class="pd-link" data-act="pedia" data-id="${cat}:${id}">${text}</a>`;
export const CONCEPTS: { id: string; title: string; body: string }[] = [
  { id: 'basics', title: 'Getting started', body: `<p>The Vharr burned Terra. From your first settlement, scout the wasteland, reverse-engineer alien wrecks, climb to orbit, settle the Sol system, fold space and face the fifteen civilizations beyond.</p>
    <p>Your first turns: move the <b>Settler Convoy</b> to a good site (water, ruins to scavenge, defensible ground) and press <b>F</b> to found the capital. Choose a research project (<b>T</b>), queue units and buildings in the city, and send scouts out to explore. Follow the <b>Objectives</b> panel on the left for a path through the early game.</p>` },
  { id: 'turns', title: 'Turns', body: `<p>Give orders, then press the <b>End Turn</b> button (Enter). If something needs your attention the button shows it: <b>Choose research</b> or <b>Unit needs orders</b>. Click it to jump there, or press Shift+Enter to end the turn anyway. Fortify (H) units you don't want to be asked about. After your turn, every faction, raider band and creature moves, then the world updates.</p>` },
  { id: 'maps', title: 'Maps and camera', body: `<p>Switch between <b>Galaxy, System, Orbit and Surface</b> with the buttons above the minimap. Left-drag pans, right-drag rotates, mouse wheel zooms, and WASD or the arrow keys also pan. Lenses show resources and supply routes. On a phone: one finger pans, two fingers zoom and rotate.</p>` },
  { id: 'orders', title: 'Moving and orders', body: `<p>Select a unit and click (or right-click) a hex to move. Far targets become standing orders carried out over several turns; the gold path shows the route and a number marks where each turn ends. <b>Shift+click</b> adds a waypoint. Scouts can <b>Auto-explore</b> (E): they head into unexplored ground, prefer expedition sites and avoid known hostiles. When a unit has no moves left, clicking selects again instead of moving.</p>` },
  { id: 'settlements', title: 'Settlements', body: `<p>Click a city banner to open its management screen. Most buildings are part of the city itself and share the settlement tile; how many fit grows with population. Only <b>defenses</b> and <b>wonders</b> take a hex of their own inside the footprint. Each settlement has its own stockpile, power and workforce, and its resource breakdown sits in a fold-out panel.</p>
    <p><b>Tile yields</b>: the city hex counts double, a hex with an improvement counts in full, and the rest of the footprint counts a quarter. An improvement on matching ground (a mine on hills, an orchard on grassland) gives +25%.</p>` },
  { id: 'engineers', title: 'Engineers and improvements', body: `<p>Mines, salvage yards, derricks, wells, orchards, solar fields and roads are <b>tile improvements</b>. Train an ${L('unit', 'engineer', 'Engineer Crew')}, move it onto a deposit inside a footprint and choose what to build; the crew stays until it is finished. Engineers also dig <b>field entrenchments</b> and build small <b>auto-turrets</b>, salvage fallen satellites, and carry out terraforming jobs.</p>` },
  { id: 'logistics', title: 'Logistics and supply routes', body: `<p>Link settlements with a supply route and, while its convoy is on the road, they share <b>one stockpile and one power grid</b>. The origin pays for the trucks, barges or ships, which drive the route on their own. Raiders and beasts ambush convoys; if a convoy is destroyed the link is cut until the origin rebuilds it. Trade routes to alien civilizations keep buy and sell lists.</p>` },
  { id: 'upkeep', title: 'Upkeep', body: `<p>Soldiers eat food and drink water, vehicles and military buildings need spare parts, aircraft and ships burn fuel, and robots draw power from the capital's grid. Army upkeep is paid by the capital's network; shortages wear units down.</p>` },
  { id: 'fallout', title: 'Fallout', body: `<p>Clouds of radioactive fallout drift across the wasteland. Units without protection take damage each turn inside them; settlements shelter their garrison. Hazmat squads, APCs, helicopters and robots are immune, and research protects the rest. A ${L('unit', 'sat_weather', 'weather satellite')} makes fallout harmless beneath it.</p>` },
  { id: 'combat', title: 'Combat and veterancy', body: `<p>Attack strength is kinetic plus energy damage; <b>shields</b> resist kinetic fire. A unit can attack once per turn. Units with <b>range</b> (snipers 2, mortars 2, howitzers 4) fire from a distance, and the target cannot shoot back unless it reaches that far.</p>
    <p>Units gain experience: +1 per fight, +2 per kill. At 3 they become <b>Veteran</b> and at 6 <b>Elite</b>, each rank adding +10% attack and defense (shown as chevrons). Units heal a little each turn; ${L('unit', 'medic', 'Field Medics')} heal everything on and next to their hex.</p>` },
  { id: 'fortify', title: 'Fortify, overwatch and entrenchments', body: `<p><b>Fortify</b> (H) digs a unit in behind sandbags: +25% defense and +1 healing per turn. Fortified units with range keep <b>overwatch</b> and fire at hostiles that come within reach during the enemy's turn. Engineers build <b>field entrenchments</b> (a defense bonus for whoever holds the hex) and small <b>auto-turrets</b> that shoot on their own.</p>` },
  { id: 'satellites', title: 'Satellites', body: `<p>Cities launch satellites once you research orbital thrusters. A satellite stays over the world it was launched from: click a hex to park it, and move it later for 2 fuel. It burns <b>1 fuel per turn</b>; when the tank is empty it falls on the hex beneath, damaging units and the settlement there and leaving a wreck an Engineer Crew can salvage for about half its cost.</p>
    <p>${L('unit', 'sat_solar', 'Solar')}: +6 energy for settlements beneath. ${L('unit', 'sat_comms', 'Communications')}: +15% research, credits and faster convoys. ${L('unit', 'sat_weather', 'Weather')}: fallout harmless, +15% food and water. ${L('unit', 'sat_spy', 'Reconnaissance')}: full vision of the area. ${L('unit', 'sat_nav', 'Navigation')}: +1 movement for ground units beneath.</p>` },
  { id: 'expeditions', title: 'Expeditions, artifacts and events', body: `<p>Expedition sites mark wrecks, vaults and anomalies. A scout or infantry unit standing on one can <b>Excavate</b> (X) for research, resources or an <b>artifact</b>; artifacts unlock special technologies. Random events offer choices with lasting effects, so read the options before picking one.</p>` },
  { id: 'leader', title: 'Your leader', body: `<p>You create a leader at the start: a background with one strong bonus and two traits that cut both ways. The leader gains experience from founding cities, research, victories and objectives, and every level offers a choice of <b>perks</b>. See the Leader screen (J).</p>` },
  { id: 'paths', title: "Humanity's path", body: `<p>Three futures compete for humanity: ${Object.values(PATHS).map(p => `<b style="color:${p.color}">${esc(p.name)}</b> (${esc(p.desc)})`).join('; ')}.</p>
    <p>Technologies, doctrines and choices add affinity to a path. Each level brings bonuses, unlocks doctrines and the path's own unit (${L('unit', 'sentinel', 'Sentinel')}, ${L('unit', 'symbiont', 'Symbiont Rangers')}, ${L('unit', 'ravager', 'Xeno Ravager')}), and changes how your people look.</p>` },
  { id: 'terraforming', title: 'Terraforming', body: `<p>The terraforming branch of research lets Engineer Crews change the ground itself: clear ash, cool glass, green the desert, drain toxic marsh. When a crew finishes, the hex becomes the new terrain with its better yields. Five ${L('building', 'terraformer', 'Atmospheric Terraformers')} on Terra restore the planet and win the game.</p>` },
  { id: 'diplomacy', title: 'Diplomacy and alliances', body: `<p>You meet alien civilizations once you leave Terra. <b>Envoys</b> and trade raise relations. At 60 you can sign an <b>Accord</b> (they share their technology); at 80, an <b>Alliance</b>: allies join your wars, share scouting, add research, send aid every 12 turns, lend ${L('unit', 'x_aux', 'Xeno Auxiliaries')} and let you recruit their <b>unique unit</b>.</p>
    <p>Wars end in peace (pay reparations) or submission: beat a civilization in war and demand it become your <b>vassal</b>. Breaking an accord, alliance or treaty by declaring war is <b>betrayal</b>: -100 relations with them and -25 with everyone else. A civilization's technology can only be traded for, taken by conquering its capital, or surrendered by a vassal.</p>` },
  { id: 'treaties', title: 'Treaties and proposals', body: `<p><b>Research Agreement</b>: 20 turns, 80 credits, +8% research (relations 20+). <b>Trade Agreement</b>: 30 turns, +3 credits a turn and slowly rising relations (30+). <b>Non-Aggression Pact</b>: 30 turns; they will not declare war on you (-10+).</p>
    <p>Every few turns a civilization sends a <b>proposal</b>: peace, a call to arms from an ally, an alliance or accord, a treaty, or a tribute demand. Turning one down costs relations: -15 for refusing an ally's call to arms, -20 for refusing tribute (an aggressive civilization may declare war), -4 otherwise.</p>` },
  { id: 'space', title: 'Space battles and bombardment', body: `<p>Whenever armed ships of two hostile sides share an orbit, they fight there at the end of the turn, exchanging up to six volleys. ${L('unit', 'carrier', 'Fold Carriers')} hit harder in these battles.</p>
    <p>Warships such as the ${L('unit', 'gunship', 'Torch Gunship')}, ${L('unit', 'missilecruiser', 'Missile Cruiser')} and ${L('unit', 'defplatform', 'Orbital Defense Platform')} can <b>Bombard</b> a hex on the world below: units there take damage and a settlement's defenses are worn down. Alien warships do the same to your worlds.</p>` },
  { id: 'stability', title: 'Stability', body: `<p>Every settlement has a stability score from 0 to 100, shown in its city screen and (as an average) in the top bar; hover it for the reasons. It drifts toward its target a few points a turn.</p>
    <p><b>Lowers it:</b> city size, the number of settlements, distance from the capital, overcrowding, hunger, power shortages, fallout, wars (other than against the Vharr), unhappy factions, crises and recently changed civics. <b>Raises it:</b> the capital, recreation buildings (${L('building', 'commons', 'Commons Hall')}, ${L('building', 'holoplex', 'Holoplex')}), troops garrisoned in or next to the city, trade agreements (alien luxuries), civics, pleased factions and megaprojects.</p>
    <p><b>70+</b> content: +10% output and faster growth. <b>40-70</b> stable. <b>25-40</b> unrest: -15% output. <b>Under 25</b> strikes: -40% output and riots that wreck buildings. <b>Under 10 for 4 turns</b>: an uprising. Rebels take to the streets, and any settlement but the capital breaks away. Retake it by force or offer amnesty on the Civics screen.</p>` },
  { id: 'civics', title: 'Civics', body: `<p>The Civics screen (K) holds humanity's policies: one Government, one Labour and one Society civic, and a free slot once you can fold space. Each helps and hurts and pleases some of humanity's factions while angering others. New civics unlock with research; some belong to one humanity path. Changing a civic costs credits and causes 5 turns of unrest while the colonies adjust.</p>` },
  { id: 'factions', title: "Humanity's factions", body: `<p>Three movements compete inside humanity: the <b>Purists</b>, <b>Hybridists</b> and <b>Transcendents</b>. How much of humanity each speaks for follows the affinity each path has earned. Their approval depends on your chosen path, your civics and how you answer their demands and crises.</p>
    <p>A faction that speaks for at least a quarter of humanity and approves at 70+ grants a bonus. Approval moves every settlement's stability up or down. Under 30, a sizeable faction makes demands: give in, promise reforms, or refuse and face riots.</p>` },
  { id: 'crises', title: 'Crises', body: `<p>From around turn 90, a crisis breaks out every 30-40 turns: plague, a general strike, a rogue AI in the networks, a Vharr spy ring, a separatist movement or a continental dust storm. Each offers choices: pay to end it fast, take a harsher measure with side effects, or wait it out.</p>` },
  { id: 'megaprojects', title: 'Megaprojects', body: `<p>Long builds with empire-wide effects, one each per empire: the ${L('building', 'arcology', 'Arcology')}, ${L('building', 'seedvault', 'Genesis Seed Vault')}, ${L('building', 'deeparray', 'Deep Space Array')}, ${L('building', 'unity', 'Unity Spire')} and ${L('building', 'shieldgrid', 'Planetary Shield Grid')}. They are placed on a hex in a settlement's footprint and take 18-24 turns.</p>` },
  { id: 'shipyards', title: 'Building spacecraft', body: `<p>A <b>Launch Complex</b> in a surface settlement builds probes, landers, corvettes and orbital defense platforms. Bigger ships need yards on an orbital station: found a station from a city with a Launch Complex, then add an <b>Orbital Shipyard</b> (gunships, missile cruisers) and later a <b>Fold Drive Yard</b> (fold scouts, frigates, dreadnoughts, colony ships, carriers). Ships can be ordered from the station or from the city below it, and appear in orbit.</p>` },
  { id: 'victory', title: 'Victory', body: `<p><b>Liberation</b>: capture the Vharr Throne. <b>The Grand Concord</b>: sign Accords with five star-faring powers. <b>Terra Reborn</b>: build five Atmospheric Terraformers on Terra. You lose if your last settlement falls.</p>` },
  { id: 'saving', title: 'Saving', body: `<p>Saves are kept in this browser. There are three save slots (slot 1 is the quick-save button) and the game autosaves every 5 turns, keeping the last three autosaves. Continue on the main menu loads the newest one.</p>` },
  { id: 'sound', title: 'Sound', body: `<p>Each map and world type has its own soundscape. The music switches to a combat track when fighting breaks out near you. Volume sliders are on the Sound button in the left bar; M mutes.</p>` },
];

const FACILITY_NAME = (f: string) => f === 'none' ? 'any settlement' : BUILDINGS.find(b => b.facility === f)?.name ?? f;
const shownUnits = () => UNITS.filter(u => u.human || u.faction || u.id.startsWith('x_') && u.id !== 'x_trader' || u.id === 'x_trader');
const terrainIds = () => Object.keys(TERRAIN) as Terrain[];

function entries(cat: PediaCat): { id: string; name: string; sub?: string }[] {
  switch (cat) {
    case 'concept': return CONCEPTS.map(c => ({ id: c.id, name: c.title }));
    case 'unit': return shownUnits().map(u => ({ id: u.id, name: u.name, sub: u.faction ? FACTION_MAP[u.faction].name : u.human ? undefined : 'alien' }));
    case 'building': return BUILDINGS.map(b => ({ id: b.id, name: b.name }));
    case 'tech': return TECHS.map(t => ({ id: t.id, name: t.name, sub: t.faction ? 'xeno' : t.artifact ? 'artifact' : undefined }));
    case 'civ': return FACTIONS.map(f => ({ id: f.id, name: f.name }));
    case 'terrain': return terrainIds().map(t => ({ id: t, name: TERRAIN[t].name }));
  }
}

const row = (k: string, v: string) => `<tr><td>${k}</td><td>${v}</td></tr>`;
const techLink = (id?: string) => id && TECH_MAP[id] ? L('tech', id, esc(TECH_MAP[id].name)) : 'none';

function unitArticle(u: UnitDef) {
  const img = unitPortrait(u.model, '#4fb3ff');
  const special = [u.range && u.range > 1 ? `range ${u.range}` : '', u.medic ? `heals ${u.medic}` : '', u.amphib ? 'amphibious' : '', u.air ? 'flies' : '', u.radProof ? 'immune to fallout' : '',
    u.robot ? 'robot' : '', u.bombard ? 'can bombard' : '', u.cargo ? `carries ${u.cargo}` : '', u.survey ? 'surveys worlds' : '', u.lands ? 'can land' : ''].filter(Boolean).join(', ');
  return `<div class="pd-art"><img class="pd-img" src="${img}" alt=""><div><h2>${esc(u.name)}</h2><p>${esc(u.desc)}</p>
    <table class="pd-tab">${row('Type', `${u.cat}, ${u.role}`)}${row('Attack', `${u.atk} kinetic, ${u.nrg} energy`)}${row('Defense', `${u.def}${u.shield ? `, shield ${Math.round(u.shield * 100)}%` : ''}`)}
    ${row('Movement / sight', `${u.mp} / ${u.sight}`)}${special ? row('Special', special) : ''}
    ${u.human || u.faction ? row('Cost', `${costText(u.cost)} · ${u.turns} turns`) + row('Built at', FACILITY_NAME(u.facility)) + row('Requires', u.faction ? `${L('civ', u.faction, esc(FACTION_MAP[u.faction].name))} as ally, vassal or conquered` : u.needsAlly ? 'an alien ally or vassal' : techLink(u.tech)) : row('Fielded by', 'alien civilizations')}
    </table></div></div>`;
}
function buildingArticle(b: BuildingDef) {
  const img = buildingPortrait(b.model, '#4fb3ff');
  const unlocks = UNITS.filter(u => u.human && u.facility === b.facility && b.facility);
  return `<div class="pd-art"><img class="pd-img" src="${img}" alt=""><div><h2>${esc(b.name)}</h2><p>${esc(b.desc)}</p>
    <table class="pd-tab">${row('Kind', b.kind === 'improvement' ? 'tile improvement (built by engineers)' : b.kind === 'special' ? 'defense or wonder (own hex)' : 'city building')}${row('Where', b.where)}
    ${b.buildable === false ? '' : row('Cost', `${costText(b.cost)} · ${b.turns} turns`)}${bLine(b) ? row('Effect', esc(bLine(b))) : ''}${row('Requires', techLink(b.tech))}
    ${unlocks.length ? row('Trains', unlocks.map(u => L('unit', u.id, esc(u.name))).join(', ')) : ''}</table></div></div>`;
}
function techArticle(id: string) {
  const t = TECH_MAP[id];
  const leadsTo = TECHS.filter(x => x.prereqs.includes(id));
  const units = UNITS.filter(u => u.tech === id && u.human), blds = BUILDINGS.filter(b => b.tech === id);
  return `<div class="pd-art"><div><h2 style="color:${BRANCH_INFO[t.branch].color}">${esc(t.name)}</h2><p>${esc(t.desc)}</p>
    <table class="pd-tab">${row('Branch', esc(BRANCH_INFO[t.branch].name))}${row('Cost', `${t.cost} research${t.resCost ? ` + ${costText(t.resCost)}` : ''}`)}
    ${row('Needs', t.prereqs.length ? t.prereqs.map(p => techLink(p)).join(', ') : 'nothing')}${leadsTo.length ? row('Leads to', leadsTo.map(x => techLink(x.id)).join(', ')) : ''}
    ${units.length ? row('Units', units.map(u => L('unit', u.id, esc(u.name))).join(', ')) : ''}${blds.length ? row('Buildings', blds.map(b => L('building', b.id, esc(b.name))).join(', ')) : ''}
    ${t.faction ? row('Source', `only from ${L('civ', t.faction, esc(FACTION_MAP[t.faction].name))}: trade, conquest or vassalage`) : ''}${t.artifact ? row('Source', 'needs a recovered artifact') : ''}</table></div></div>`;
}
function civArticle(id: string) {
  const f = FACTION_MAP[id], uu = UNIT_MAP['u_' + id];
  return `<div class="pd-art">${uu ? `<img class="pd-img" src="${unitPortrait(uu.model, f.color)}" alt="">` : ''}<div><h2 style="color:${f.color}">${esc(f.name)}</h2><p><i>${esc(f.species)}</i></p><p>${esc(f.desc)}</p>
    <table class="pd-tab">${row('Temperament', f.temperament)}${row('Reach', f.starfaring ? 'star-faring' : 'bound to their world')}
    ${row('Technology', `<b>${esc(f.tech.name)}</b>: ${esc(f.tech.desc)}`)}${uu ? row('Unique unit', L('unit', uu.id, esc(uu.name))) : ''}</table></div></div>`;
}
function terrainArticle(t: Terrain) {
  const T = TERRAIN[t];
  return `<div class="pd-art"><div class="pd-swatch" style="background:${T.color}"></div><div><h2>${esc(T.name)}</h2><p>${esc(T.desc)}</p>
    <table class="pd-tab">${row('Movement cost', isFinite(T.cost) ? String(T.cost) : 'impassable on foot')}${row('Yield', esc(yieldText(t) || 'nothing'))}</table></div></div>`;
}

export function pediaArticle(sel: string) {
  const [cat, id] = sel.split(':') as [PediaCat, string];
  switch (cat) {
    case 'unit': if (UNIT_MAP[id]) return unitArticle(UNIT_MAP[id]); break;
    case 'building': if (BUILDING_MAP[id]) return buildingArticle(BUILDING_MAP[id]); break;
    case 'tech': if (TECH_MAP[id]) return techArticle(id); break;
    case 'civ': if (FACTION_MAP[id]) return civArticle(id); break;
    case 'terrain': if (TERRAIN[id as Terrain]) return terrainArticle(id as Terrain); break;
    case 'concept': { const c = CONCEPTS.find(x => x.id === id); if (c) return `<div class="pd-art"><div><h2>${esc(c.title)}</h2>${c.body}</div></div>`; }
  }
  return '<p class="dim">Pick an entry on the left.</p>';
}

/** The whole Civilopedia screen body. `sel` is "category:id". */
export function pediaHtml(sel: string) {
  const cat = sel.split(':')[0] as PediaCat;
  const tabs = CATS.map(c => `<button class="pd-tab-btn${c.id === cat ? ' on' : ''}" data-act="pedia" data-id="${c.id}:${entries(c.id)[0].id}">${icon(c.ic, '', 14)} ${c.name}</button>`).join('');
  // every entry is listed (hidden unless in the current category) so the search box can filter across all of them
  const list = CATS.map(c => entries(c.id).map(e => `<button class="pd-item${`${c.id}:${e.id}` === sel ? ' on' : ''}" data-act="pedia" data-id="${c.id}:${e.id}" data-cat="${c.id}" data-k="${esc((e.name + ' ' + (e.sub ?? '')).toLowerCase())}"${c.id === cat ? '' : ' hidden'}>${esc(e.name)}${e.sub ? `<small>${esc(e.sub)}</small>` : ''}</button>`).join('')).join('');
  return `<div class="pd"><div class="pd-side"><input id="pedia-q" class="mm-input" placeholder="Search everything..." autocomplete="off"><div class="pd-tabs">${tabs}</div><div class="pd-list" data-cat="${cat}">${list}</div></div>
    <div class="pd-main">${pediaArticle(sel)}</div></div>`;
}
