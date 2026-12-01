// The large model libraries load as separate files (the game is too big for one): boot.ts awaits loadAssets()
// before the game starts, and models.ts reads these live bindings, which are filled in by then.
export let VEHICLES: typeof import('./vehicles').VEHICLES = {};
export let PROPS: typeof import('./props').PROPS = {};
export let SKETCHFAB: typeof import('./sketchfab').SKETCHFAB = {};
export let WORLD: typeof import('./world').WORLD = {};
export let ALIENS: typeof import('./aliens').ALIENS = {};

export async function loadAssets(progress?: (done: number, total: number) => void) {
  const jobs = [
    import('./vehicles').then(m => { VEHICLES = m.VEHICLES; }),
    import('./props').then(m => { PROPS = m.PROPS; }),
    import('./sketchfab').then(m => { SKETCHFAB = m.SKETCHFAB; }),
    import('./world').then(m => { WORLD = m.WORLD; }),
    import('./aliens').then(m => { ALIENS = m.ALIENS; }),
  ];
  let done = 0;
  for (const j of jobs) j.then(() => progress?.(++done, jobs.length));
  await Promise.all(jobs);
}
