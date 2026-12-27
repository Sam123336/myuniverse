# Universal Life Engine: Phase 1, food webs, evolving diets, dashboard, physics, chemistry, planets and star systems

A standalone, deterministic simulation of life on a planet. It has no runtime dependencies and knows
nothing about React, Babylon.js or Three.js.

## Run it

Needs Node 22.18 or newer (it runs TypeScript directly, so there is no build step).

```bash
npm install
npm run demo
npm run demo -- --seed 7
npm run demo:foodweb
npm run demo:diet
npm run demo:physics
npm run demo:planets -- --seed 1 --count 8
npm run demo:system
npm run demo:deeptime -- --seed 2 --years 1000000
npm test
npm run typecheck
```

The demo follows Pyraxis, a hot volcanic planet, for 4,000 cycles: three primitive organisms compete,
the player releases two more, and an eruption destroys the original habitat. Different seeds give
different histories. In some, Pyrolith is outcompeted; in others it escapes to hotter ground.

The food web demo builds a richer version of the planet level by level (producers, decomposers, grazers,
predators), lets them evolve against each other, then removes 98% of the energy. Predators suffer first.

The diet demo evolves the same scavenger twice, with and without grazers already present.

The physics demo grows a silicon ecosystem on Ferron-7 and a machine ecosystem on Cindral, prints each
planet's energy and matter accounts, then dims a star by 90%.

The planets demo generates planets from seeds and shows how life changed each one's air and climate.

The system demo runs a generated star system, then seeds a lifeless planet from its neighbour by meteor and
spacecraft.

## Dashboard

```bash
npm run dashboard
```

Then open http://localhost:4173. The page runs the engine live: watch populations, food webs and species
across six habitats; change a habitat's climate, trigger an eruption, release a designed organism, and
undo any of it. The planet is saved in the browser.

`dashboard/serve.ts` translates the engine to plain JavaScript in `dashboard/engine/` each time it
starts, so restart it after changing `src/`. `dashboard/index.html` holds the layout and `dashboard/app.js`
the interface; neither contains any biology.

## 3D star system (in progress)

```bash
npm install
npm run universe
```

Open http://localhost:4173/universe/. You fly a ship through the star system of seed 3, or another with
`?seed=`. Star, planets, seas, ice, clouds and air are drawn from the simulation, which runs in a worker.
`W`/`S` throttle, arrow keys steer, `Space` brakes, `F` flies to the chosen world, `C` frees the camera.
It needs WebGL 2. Planets do not rotate and have no moons, because the engine has none, and the ship's
faster-than-light speed is a game rule. Not every seed can start life. Performance has not been measured yet.

## Deploy to Vercel

`npm run build` writes both pages into `dist/` as plain files: the dashboard at `/`, the star system at
`/universe/`. `.github/workflows/deploy.yml` tests every push and deploys `main`, once these are set up:

1. Run `npx vercel link` in this folder to create the Vercel project. It writes `.vercel/project.json`.
2. Create a token at https://vercel.com/account/tokens.
3. On GitHub, under Settings, Secrets and variables, Actions, add `VERCEL_TOKEN` (the token),
   `VERCEL_ORG_ID` (`orgId` in that file) and `VERCEL_PROJECT_ID` (`projectId`).

Without them the tests still run and the deployment is skipped with a warning. Do not also connect the
repository inside Vercel, or every push deploys twice.

## Use it

```ts
import { advance, census, createWorld, foodWeb, introduce } from "./src/index.ts";

const world = createWorld(planet, 42);
introduce(world, "Ashmat", genome, "highlands", 200);
advance(world, 500);                    // 500 cycles
census(world);                          // population per species per region
foodWeb(world, "highlands");            // who eats whom, in energy per cycle
world.species; world.events;            // evolutionary history
const saved = JSON.stringify(world);    // a complete save, including the random generator
```

To put it in the game, copy `src/` to the game's `src/simulation/`.

## Architecture

| Module | File | Job |
| --- | --- | --- |
| Environment Engine | `src/environment.ts` | Validate planets, look up regions, change conditions |
| Life Origin Engine | `src/origin.ts` | Natural emergence, environment-based generation, player introduction |
| Organism and Genome | `src/genome.ts` | Survival compatibility, trait costs, mutation, genetic distance |
| Population Simulation | `src/population.ts` | Births, deaths, energy budget |
| Evolution Engine | `src/evolution.ts` | Mutant strains, speciation, extinction, history |
| Ecosystem Engine | `src/ecosystem.ts` | Food webs, competition for energy, recycling, dispersal |
| Physics & Energy Engine | `src/physics.ts` | Heat, fuel, entropy, matter, and the planet's energy account |
| Chemistry Engine | `src/chemistry.ts` | Reactions between air, water, rock and life |
| Planet Generator | `src/generator.ts` | Planets from a seed, and their first life |
| Star System Engine | `src/system.ts` | Orbits, starlight, meteor strikes, and life travelling between planets |
| Deep Time Engine | `src/deeptime.ts` | Skipping thousands to billions of years |

`src/types.ts` holds the shared data model and `Config`, `src/rng.ts` the seeded random generator, and
`src/index.ts` the public API and step order:

```
origin -> births and deaths -> mutation -> dispersal -> merge similar strains -> speciation -> physics -> chemistry -> history
```

**The unit of simulation is the strain**: a head count sharing one genome in one region. A mutation
starts a new strain that competes with its parent for the same food. Nothing in the code picks winners;
strains that convert food into offspring better grow, and the rest shrink. Work per step depends on
the number of strains (at most 12 per species per region), not on the number of organisms.

### Physics and energy

A planet with `physics` gets its climate and its food from physical causes. A planet without it works as
before, with fixed temperature and energy. `examples/speculative.ts` shows two complete planets.

```
starlight -> warm ground -> radiation to space          interior heat -> warm ground
     \-> life (light)                                         \-> chemical fuel -> life
life -> waste heat -> warm ground                       dead matter -> recyclers -> free material
```

- **Nothing is free.** Energy enters only as starlight, leaves only as radiation, and otherwise sits in
  the interior, the ground, fuel, remains or bodies. `energyReport(world)` returns the whole account, and
  `imbalance` must stay at rounding error. Releases and player changes are booked as `imported`.
- **Entropy.** Every heat flow books the entropy it produces. Fuel from inner heat is capped by the
  Carnot limit. A living planet builds order locally while its total entropy still rises each step.
- **Planets age.** The interior cools as it gives off heat, so its chemical fuel fades.
- **Matter limits life.** Bodies are built from carbon, silicon or metal. Material in remains is locked
  until it decays or is eaten, so recyclers matter. `matter(world)` returns the totals.
- **Life domains** (`DOMAINS` in `genome.ts`): organic, silicon and machine life differ in material,
  working temperature, need for water, pace and upkeep. They cannot digest each other. Silicon life can
  arise naturally on hot silicon-rich ground; the first machine must be introduced.
- **Real units.** Per square metre: 1 energy unit = 10 kJ and 1 cycle = 1,000,000 s (11.6 days), so 100
  units per cycle = 1 W/m2. An airless planet with Earth's sunlight settles at the textbook 255 K.
- **Designing a planet**: choose starlight, air, `geothermal` and materials, then call `settleClimate`.
- **`changeRegion`** moves real energy here: an eruption cools off again, and more `light` means more star.

### Chemistry and living air

On planets with `physics`, air pressure and composition change. The reactions are listed at the top of
`src/chemistry.ts`: photosynthesis, chemosynthesis, respiration, fermentation, rusting, weathering,
volcanoes, and the burning and breakup of methane.

- **Life changes its world, and the world answers.** Light-eaters release oxygen, first rusting the iron
  in the ground and only then building up in the air. Oxygen breathers can live only after that. Without
  oxygen, decay makes methane, which warms the planet.
- **A natural thermostat.** Warmth speeds up weathering, which removes CO2 and cools the planet again.
- **Two balances are exact**: carbon (`matter(world).carbon`, now with `air` and `rock`), and the redox
  balance, which links every unit of oxygen to the organic carbon and minerals it came from.
- Only organic life trades gases with the air.

### Generated planets

```ts
const world = createLivingWorld(42);                              // a planet with life on it
const planet = generatePlanet(42, { guaranteeLife: false });      // scientific mode: maybe hopeless
```

The seed picks causes only: star, light, gravity, air, inner heat, water and minerals. Climate, water and
region names follow. Each planet has three surface regions and two underground.

**The life guarantee** works through physics. If nowhere is promising, the hot springs get the inner heat a
habitat needs. Founders are then tried in a copy of the world, and only those that take hold are kept. In a
survey of 400 seeds every planet had life and still had it 2,000 cycles later. About 1 in 6 needed extra heat, 1 in
6 began with silicon life, and 4 in 10 had life only underground. Later extinction is possible.

New life can keep arising in lifeless regions. Where dead matter lies unused, a first scavenger can arise,
and grazers and hunters may evolve from it.

### Star systems

```ts
const system = generateSystem(42);                 // a star and 2 to 6 living planets
advanceSystem(system, 500, 2);                     // all planets share one clock
system.bodies[0].world;                            // an ordinary World: census, foodWeb, energyReport...
positionOf(system.star, system.bodies[0].orbit, system.time);   // { x, y, distance } in AU
sendLife(system, { from: 0, fromRegion: "middle", speciesId: "sp1", count: 100, to: 1, toRegion: "deep" });
const saved = JSON.stringify(system);              // everything, including life in flight
```

- **Orbits** are exact Kepler ellipses. Years match the real Mars and Jupiter, and sunlight the real Earth.
  Starlight per step is exact however long the step. Long ellipses give a planet seasons.
- **Meteors** heat the ground they hit and may throw rock, with its living passengers, to another planet,
  most often a neighbour. One in five strikes reaches a buried habitat. Launch, landing and radiation
  kill most passengers; the dead arrive as food for scavengers.
- **Spacecraft** (`sendLife`) deliver everyone alive, in the time of a real Hohmann transfer.
- **Whether arrivals live is up to the planet.** A suitable lifeless neighbour gets colonised. Where life
  already exists, newcomers rarely last: in a survey of 48 systems, 2 of 79 arriving species took hold.
- **Arrivals keep their history**: `species.cameFrom` names the planet and species they came from.
- **Nothing is lost in space**: matter and energy leave with the passengers and arrive with them.
- `createSystem` accepts any new planets with `physics`, and takes their `starlight` as the yearly average
  (`meanStarlight` gives the right value for an orbit).

### Deep time

```ts
const moments = skipYears(system, 1_000_000);      // about 40 snapshots: temperatures, air, life
skipYears(system, 1_000_000, { detail: 200 });     // more moments simulated in full: slower, more faithful
```

Time passes in **bursts** of about ten years, simulated in full, and **jumps**, in which only slow things
move: the interior cools, radioactivity fades, the star brightens, iron and oxygen drift. Life keeps its
numbers during a jump. A jump that would warm or cool a region by more than 4 °C is shortened, down to
about 150 years. Energy, carbon and redox stay balanced throughout.

What to trust, from comparisons with full simulation over 3,000 to 20,000 years:

- Temperature, CO2 and numbers of living things came out mostly as close as two full runs do to each other.
- Oxygen lags by up to half in the first few thousand years, then catches up.
- **Evolution is sampled, not summed.** Species change during the bursts only, so a million years holds a
  few centuries of evolution. Which species live is one possible story, not a forecast.
- Seasons, meteors and passing disasters happen only in bursts.

### Food webs

Three heritable digestion skills (0 to 1) say what a consumer can eat: `eatsDetritus`, `eatsProducers`
and `eatsConsumers`. Its role (decomposer, grazer, predator, omnivore) is read from them. Skills name
kinds of food, not species, so links survive when species split.

- **Who can catch whom** (`vulnerability` in `ecosystem.ts`): defence protects any prey. Mobile prey can
  also be too fast or too large. Hunters have full strength at 4 times the prey's size, none at equal size.
- **How much**: effort is appetite times skill. Only part of a prey population is within reach
  (`preyAccess`), eaters get in each other's way, and nobody eats beyond its appetite.
- **Energy**: half of what is eaten is usable (`assimilation`); the rest is waste that feeds decomposers.
  Offspring can never cost more than the parents ate.

Arms races and trophic cascades (predators thin out grazers, so producers recover) follow from these
rules and are covered by tests. Predators need a productive planet: on a poor one they starve.

### Evolving diets

Digestion skills mutate like any other trait, so a species can take up a new food over many
generations. A little skill brings a little extra food, and every skill has an upkeep cost. Combining
plants with flesh costs much more than combining meat with carrion (`maintenance` in `genome.ts`).

- **Vacant niches fill.** Where nobody grazes, scavengers evolve to eat producers as well.
- **Occupied niches stay closed.** Where grazers already live, the extra food does not cover the cost.
- **Species can split where they live** when some members change diet.
- **`world.events` records it**: `diet` events when a species changes role, and roles in speciation messages.

The plant and flesh cost (0.6) sits between what an occupied food source pays per unit of skill (about
0.4) and what an unused one pays (about 1). Lower it and everything becomes an omnivore; raise it
and diets stop changing. In long runs species usually end up as omnivores rather than swapping one
food for another completely, and scavengers take up hunting only as a sideline, because
there is far less meat than plant matter.

### Where this differs from the design document

- **Survival score is a weighted product, not a weighted sum.** With a sum, perfect gravity can
  compensate for lethal heat. With a product, any fatal factor is fatal.
- **Energy is not part of that score.** Food depends on competitors, so it is computed per region.
- **Every advantage has an upkeep cost** (`maintenance` in `genome.ts`). Otherwise every trait would
  evolve to its maximum.
- **Tolerances are flat** (`temperatureMin`, `temperatureMax`), so one loop handles all traits.
- **Minimal dispersal is included**, although migration is a Stage 3 item. Without it no organism can
  reach a new habitat.

## Science and game mechanics

| Topic | Grounded in | Simplified or invented |
| --- | --- | --- |
| Selection | Differential reproduction with inheritance | Mutation blends into at most 12 strains per population |
| Growth | Exponential growth limited by resources; energy is conserved | Constant rates within a step |
| Feeding | Eaters interfere with each other (Beddington-DeAngelis); energy is lost at each level | Size, speed and defence formulas are invented |
| Diet | Niche shifts into unused resources; digestive trade-offs | Three skills on a 0 to 1 scale, invented costs |
| Competition | Whoever survives on the least food wins (competitive exclusion) | Food is shared in proportion to demand |
| Body size | Metabolism scales roughly with mass^0.75 | Applied directly to `bodySize`; size matters only between hunter and mobile prey |
| Small populations | Random births and deaths can end them | Poisson draws, no inbreeding effects |
| Mutation | Mostly neutral or harmful once adapted | Emerges from trade-offs; one mutant strain per parent per step |
| Speciation | Isolated populations diverge | A distance threshold. No sex, gene flow or reproductive isolation |
| Radiation | Causes damage and raises mutation rate | 0 to 1 scale, invented coefficients |
| Origin of life | Unsolved | Entirely fictional probability |
| Heat | Stefan-Boltzmann radiation, conduction, grey atmosphere | Gas absorption strengths are invented; no weather, seasons, day or night |
| Energy and entropy | First and second law, Carnot limit | Biomass, fuel and captured light count as entropy-free |
| Orbits | Kepler's laws, inverse-square light, main-sequence stars | Planets do not pull on each other; no moons, axis tilt, or death of stars |
| Deep time | Radioactive heat, cooling interiors, stars that brighten with age, volcanoes that keep oxygen in check | Rock and air react far faster than in nature; interior heat stores and iron supply are invented; a planet whose interior has gone cold can build up 10 atmospheres of oxygen |
| Life in space | Rock and microbes might travel between planets (panspermia, unproven) | Impact rates, survival and travel times of meteors are invented |
| Air and rock | Real net reactions; carbon and redox are conserved | All rates invented and sped up enormously; water is unlimited; reactions other than methane's carry no heat |
| Matter | Conserved; a scarce material limits growth | One material per body; material does not move between regions except in bodies |
| Silicon and machine life | None: nobody knows whether it can exist | Entirely fictional |
| Time | Real length on planets with physics | Evolution runs far faster than in nature; elsewhere a cycle has no fixed length |

All coefficients are game tuning values, not measurements. Results are not predictions about real life.

## Limits to know about

- **Time step**: 0 to 4 cycles. Food competition always runs at 1 cycle or finer, so population sizes
  agree across step sizes, but individual histories differ. Use the same `dt` to reproduce a world.
- **Reproducibility**: exact on the same JavaScript engine. `Math.exp`, `log` and `cos` may differ in the
  last digit between engines, so in multiplayer let the server own the simulation and send results.
- **Small predator populations** can die out by chance, as in nature. Reintroduce them or enrich the planet.
- **Species do not eat their own kind**, even when body sizes diverge.
- **Domains are fixed**: silicon life cannot evolve into machine life, or anything into another domain.
- **Mixed-domain planets** share one store of dead energy, split by the material in it (an approximation).
- **Machine food webs are fragile**: on Cindral, the top hunters usually dwindle and can die out.
- **Not included yet**: launch windows and fuel for spacecraft, trade and settlements, several stars, gas giants with floating life, water that freezes or boils away as the climate
  changes (it is set when a planet is generated), parasites, producers that start
  eating (or the reverse), sexual reproduction, background workers in the engine itself. The dashboard does not show
  physics planets yet, and `examples/worlds.ts` (an ice and an ocean planet) is an untested draft.
