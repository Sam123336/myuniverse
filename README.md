# myuniverse

**A star system you can fly through, where life, climate and planets are simulated instead of drawn by hand.**

![The ship above Silothor, an ocean world, as the game begins](docs/images/start.jpg)

This repository holds three things that build on each other:

| Part | What it is | Where |
| --- | --- | --- |
| **3D star system** | Fly a spaceship between a star and its planets, on a computer or a phone | `universe/`, at `/universe/` |
| **Life dashboard** | Watch and steer the evolution of life on one volcanic planet, with charts | `dashboard/`, at `/` |
| **Life engine** | The simulation behind both: physics, chemistry, evolution, orbits, deep time | `src/` |

There are no 3D models, texture files or planet pictures in the project. Every star, cloud, mountain and
rivet is computed by code while you play, from a number called the *seed* and from what the simulation says.

## Contents

- [Quick start](#quick-start)
- [How to play](#how-to-play): [computer](#on-a-computer), [phone or tablet](#on-a-phone-or-tablet), [time](#time), [graphics settings](#graphics-settings)
- [What is out there](#what-is-out-there): [star](#the-star), [Pheo](#pheo-the-desert), [Silothor](#silothor-the-ocean), [Nexusli](#nexusli-the-ice-world), [deep space](#deep-space), [ship](#the-ship)
- [All assets](#all-assets)
- [How it works](#how-the-3d-world-works)
- [Files](#files)
- [Limits of the 3D world](#limits-of-the-3d-world)
- [Deploy to Vercel](#deploy-to-vercel)
- [Life dashboard](#life-dashboard)
- [Life engine](#life-engine)

## Quick start

You need [Node.js](https://nodejs.org) 22.18 or newer and a browser with WebGL 2.

```bash
git clone https://github.com/Sam123336/myuniverse.git
cd myuniverse
npm install
npm run universe
```

Then open:

- http://localhost:4173/universe/ for the 3D star system
- http://localhost:4173/ for the life dashboard

**To play on your phone** while the game runs on your computer, put both on the same Wi-Fi, start it like
this, and open `http://<your computer's IP address>:4173/universe/` on the phone:

```bash
HOST=0.0.0.0 npm run universe
```

Everyone on that network can open the page while it runs.

All commands:

| Command | What it does |
| --- | --- |
| `npm run universe` | Serve both pages on your computer |
| `npm run dashboard` | The same server under its older name |
| `npm run build` | Write both pages into `dist/` as plain files for any web host |
| `npm test` | Run every test |
| `npm run typecheck` | Check all types |
| `npm run demo` and `demo:...` | Text demos of the engine, see [Run the demos](#run-the-demos) |

## How to play

You start beside the most sea-covered world. Fly by hand, or choose a world and press **Fly there**: the
ship steers around obstacles, slows down and stops at a good viewpoint. Any steering takes control back.

Speed adapts to where you are. Near the ground you crawl; far from everything you cross the system in
well under a minute. There are no loading screens: you can go from deep space to a few hundred metres
above a mountain in one movement.

### On a computer

| Key | Action |
| --- | --- |
| `W` / `S` | Throttle up / down. Below zero the ship reverses |
| `↑` `↓` or mouse drag in the free camera | Nose down / up |
| `←` `→` or `A` `D` | Turn left / right |
| `Q` / `E` | Roll |
| `Space` | Brake |
| Mouse drag | Look around the ship |
| Mouse wheel | Move the camera closer or back |
| `1` to `9` | Choose a planet |
| `F` | Fly to the chosen world |
| `C` | Switch between ship camera and free camera |
| `H` | Hide or show all panels, for clean pictures |

The free camera flies with the same keys while the ship stays where it is.

### On a phone or tablet

| Upright | Sideways |
| --- | --- |
| <img src="docs/images/phone-upright.jpg" alt="The game on an upright phone: steering stick at the bottom left, throttle buttons at the bottom right" width="260"> | <img src="docs/images/phone-sideways.jpg" alt="The game on a phone held sideways" width="520"> |

Touch controls appear by themselves on touch screens. Add `?touch` to the address to see them elsewhere.

| Control | Action |
| --- | --- |
| **Stick**, bottom left | Steer. Left and right turn, down lifts the nose. Push further to turn faster |
| **Faster** | Hold to open the throttle. It stays where you leave it |
| **Slower** | Hold to close the throttle, and further to reverse |
| **Brake** | Hold to stop |
| Drag on space | Look around |
| Pinch | Move the camera closer or back |
| Tap a world at the top, then **Fly there** | Autopilot |
| **Facts** | Temperature, gravity, air and life of the chosen world |
| **Menu** | Time, camera, skipping ahead, graphics |

Steering and throttle work together with two thumbs. On an upright screen the camera steps back and widens
so that the whole ship fits. Phones begin with the Performance setting; raise it under Menu, Graphics.

### Time

The simulation keeps running while you fly. Choose real time, 1 hour, 1 day or 10 days a second, or stop
time. **Skip through time** jumps 1,000, 1 million or 100 million years ahead. The engine computes that in a
separate thread, so you can keep flying, and the planets then change to their new climate.

### Graphics settings

| Setting | Performance | Balanced | Cinematic |
| --- | --- | --- | --- |
| Pixels per screen pixel, at most (half as many again on touch screens) | 1 | 1.5 | 2 |
| Edge smoothing samples | none | 4 | 4 |
| Stars | 15,000 | 40,000 | 90,000 |
| Layers of terrain detail | 13 | 16 | 17 |
| Steps through the air per pixel | 7 | 10 | 16 |
| Layers of cloud detail | 4 | 6 | 7 |
| Side of each sky picture, pixels | 512 | 1024 | 2048 |

Computers begin with Balanced. **Lower the resolution when slow** lets the game trade sharpness for speed on
its own. **Exposure** and **Glow** change the look. Settings are remembered in the browser.

### Other star systems

Add a seed to the address, for example `/universe/?seed=5`. The same seed always gives the same star,
planets and sky. Not every seed can start life; the page says so when one cannot.

## What is out there

Everything below is seed 3, the standard system, about six years after life began. The numbers come from
the engine. Your own visit will drift away from them as time passes.

| | Pheo | Silothor | Nexusli |
| --- | --- | --- | --- |
| Kind | Hot desert | Ocean world | Ice world |
| Distance from the star | 0.77 AU | 1.29 AU | 2.01 AU |
| Length of a year | 0.57 Earth years | 1.24 | 2.42 |
| Radius | 7,450 km | 3,850 km | 3,760 km |
| Gravity | 1.30 g | 0.43 g | 0.41 g |
| Air pressure | 0.06 atm | 0.85 atm | 0.08 atm |
| Main gases | 41% CO₂, 37% nitrogen, 19% methane | 90% nitrogen, 5% CO₂ | 63% CO₂, 19% nitrogen, 15% methane |
| Equator | 123 °C | 67 °C | −28 °C |
| Middle latitudes | 88 °C | 33 °C | −47 °C |
| Poles | 19 °C | −22 °C | −84 °C |
| Water | None | Nearly everywhere | About a quarter of the surface, frozen |
| Clouds | None | About 60% cover | Hardly any |
| Life | About 19,900, underground | About 30,500, underground | About 29,700, underground |

AU is the distance from the Earth to the Sun. Nothing lives on the surfaces yet: in this system life
began in hot springs below the ground, so you cannot see it from the ship.

### The star

![The star with its corona, dark spots and red prominences](docs/images/star.jpg)

A white-yellow star, hotter and larger than the Sun: 1.38 times its mass, 3.1 times its light, 1.3 times
its radius (902,000 km), and 6,730 K at the surface. It is 2 billion years old and has about 2.4 billion left.

- **Surface**: gas rises in bright cells and sinks along dark edges, constantly changing.
- **Spots**: cooler, darker places, more of them on young and cool stars.
- **Edge**: the rim is dimmer and warmer in colour, as on the real Sun.
- **Corona**: a thin glowing halo with rays.
- **Prominences**: red loops of gas standing on the rim.
- **From afar** it is a dazzling point with a soft glare that hides behind planets.

Its size follows from its light and temperature, its colour from its temperature. Its light is the only
sunlight in the system and grows weaker with distance, as in nature. As it ages it brightens.

### Pheo, the desert

![Pheo from space, a pale airless-looking desert](docs/images/pheo.jpg)

The innermost planet, closest to the star. It is the largest and heaviest of the three, which keeps its mountains low, at most a few
kilometres. The air is too thin for clouds or seas, so craters survive. A little frost lies near the
poles.

![Low over Pheo, with a thin blue line of air on the horizon](docs/images/pheo-low.jpg)

From five kilometres up, the thin air is only a blue line on the horizon, and the sky is nearly black in daytime.

### Silothor, the ocean

![Silothor from space, blue seas under white clouds with red islands](docs/images/silothor.jpg)

Almost all water, with rust-red islands and polar ice. Clouds stream in belts and curl between them, and cast shadows
on the sea. The bright spot on the water is the star's reflection. Under the clouds the sky turns greenish
because methane in the air swallows blue light.

![The edge of Silothor's air from orbit](docs/images/silothor-air.jpg)

The blue rim is sunlight scattered by the air. It reddens near the line between day and night, where
light crosses more air.

### Nexusli, the ice world

![Nexusli from space, with a frozen sea and rough frosted highlands](docs/images/nexusli.jpg)

Frost covers brown rock, and bare patches show through. The smooth grey plain is a frozen sea, with blue
cracks between plates of ice. Low gravity allows mountains far higher than Earth's.

![Low over Nexusli, with the galaxy behind thin air](docs/images/nexusli-low.jpg)

The air is thin enough to see the galaxy during the day.

### Deep space

![The bright heart of the galaxy with dark dust clouds and a distant planet](docs/images/galaxy.jpg)

- **Stars**: a catalogue with a place, temperature and brightness for each. Hot ones are blue, cool ones
  red. Their numbers follow real proportions: many small ones that are visible only nearby, and few giants seen from afar.
- **The galaxy**: a band of light with a warm bright centre, a cooler outer part, and dark dust in front.
- **Other galaxies**: 70 tiny spirals, tilted at random.
- **Dust in the system**: motes drift past the ship so that you can feel speed.

![A red cloud of glowing hydrogen next to the band of the galaxy](docs/images/nebula.jpg)

- **Nebulae**: six glowing clouds: red ones of hydrogen, teal ones of oxygen, and blue dust that mirrors starlight.

When a bright planet fills the view, the stars fade, as they do for eyes and cameras.

### The ship

![The ship from the side: hull, two engine pods, wings and fins](docs/images/ship.jpg)

About 23 metres long and 16 wide, with a slim hull, a dark glass canopy, two engine pods, swept wings and
two fins. The plating has seams, bolts, odd-coloured panels and stains. Red lamps blink at the wing tips.

![The ship seen from behind with its four engines burning](docs/images/engines.jpg)

Four engines glow and grow flames with the throttle. The ship banks into turns, throws shadows on itself, darkens in the
shadow of a planet, catches light mirrored by nearby worlds, and reflects the sky.

## All assets

The project ships **no art files for the game**. This is where everything comes from:

| Asset | Made in | How |
| --- | --- | --- |
| Star surface, spots, corona, prominences, glare | `universe/star.ts` | Moving noise in shaders, coloured by temperature |
| Land shapes, mountains, craters | `universe/terrain.ts`, `universe/shaders.ts` | 17 layers of noise, each about half the size of the last, plus four sizes of crater |
| Ground colour | `universe/appearance.ts` | The planet's carbon, silicon, metal, rust and sulphur |
| Sea, ice, frost, lava, plants | `universe/planet.ts` | Temperature, water, heat from inside and living mass at each place |
| Clouds | `universe/shaders.ts` | Noise bent by winds; cover follows from water, warmth and pressure |
| Air and sky colour | `universe/shaders.ts` | Light scattered by the gases the planet really has |
| Starfield | `universe/sky.ts` | A catalogue drawn from the seed |
| Galaxy, nebulae, distant galaxies | `universe/sky.ts` | Painted once onto six pictures around you when the game starts |
| Ship | `universe/ship.ts` | Skins stretched over ribs, in code |
| Ship plating | `universe/ship.ts` | Two pictures of 1024 × 1024 drawn in the browser: colour and height |
| Engine flames, dust | `universe/ship.ts`, `universe/main.ts` | Small shaders |
| Typeface | [Barlow](https://fonts.google.com/specimen/Barlow) | Loaded from Google Fonts, the only thing fetched from elsewhere |

The pictures in this file are screenshots of the game, kept in `docs/images/`:

| File | Shows |
| --- | --- |
| `start.jpg` | The first view of the game |
| `star.jpg` | The star up close |
| `pheo.jpg`, `pheo-low.jpg` | Pheo from space and from 5 km |
| `silothor.jpg`, `silothor-air.jpg` | Silothor from space and the edge of its air |
| `nexusli.jpg`, `nexusli-low.jpg` | Nexusli from space and from 12 km |
| `galaxy.jpg`, `nebula.jpg` | Deep space |
| `ship.jpg`, `engines.jpg` | The ship |
| `phone-upright.jpg`, `phone-sideways.jpg` | Touch controls |
| `dashboard.jpg` | The life dashboard |

## How the 3D world works

```
 worker thread                         page
 ┌─────────────────┐   orders    ┌──────────────────────────────┐
 │ life engine     │ <────────── │ input: keys, mouse, touch    │
 │ star, orbits,   │             │ flight and cameras           │
 │ climate, life   │ ──────────> │ appearance -> planets, star  │
 └─────────────────┘  one view   │ layers -> glow -> screen     │
                                 └──────────────────────────────┘
```

**The simulation decides, the renderer shows.** The engine runs in its own thread and knows nothing about
graphics. The page receives numbers and turns them into looks.

### From numbers to looks

| You see | It comes from |
| --- | --- |
| Where a planet is | Its orbit, by Kepler's laws |
| Planet size | Gravity: radius = 6,371 km × g^0.59 |
| Height of mountains | Gravity: weak gravity allows high ones |
| Sea level | The water in the simulation, found by sampling 6,000 points of land |
| Craters | Thin air and little water |
| Sky colour and thickness | Pressure, temperature, gravity and gas mixture |
| Haze | Moisture, dust and methane |
| Ice and snow | Temperature by latitude and height, and how much water there is |
| Plants | Photosynthetic life on the surface. Its colour suits the star: green by a white one, dark by a red one |
| Lava | Heat flowing out of the interior |

### Distances without shaking

Graphics cards count with about seven digits, too few for a ship of 23 metres in a system of 300 million
kilometres. So positions are kept in three levels with full precision:

1. **Universe**, in light years, for other stars.
2. **System**, in kilometres from the star, for planets.
3. **Local**, in kilometres from the nearest world, for ship and camera.

Before drawing, everything is measured from the camera, which is always at zero. When you leave one world
for another, your position is rewritten from the new one without anything moving on screen.

### Planets that sharpen as you approach

1. **A point of light**, when smaller than a few pixels.
2. **A sphere** with land, sea, clouds and air.
3. **Tiles**: the globe is a cube blown up to a sphere. Each side splits in four, up to 14 times, near you.
4. **Small detail**: at the deepest level, points on the ground are around ten metres apart, and the shader adds stones and stains.

New tiles grow out of their parent's shape over 0.6 seconds, so land does not jump. Tiles beyond the horizon are
skipped, unused ones are thrown away after 8 seconds, and building them is limited to a few milliseconds a frame.

### Drawing a frame

1. Sky, then star and planets from far to near, then dust, then the ship. Each gets its own depth range.
2. Everything is drawn in high dynamic range, so the star really is far brighter than a planet.
3. Bright parts glow (bloom), and a faint lens flare, darker corners and fine grain are added.
4. Exposure adapts to how much starlight there is, as eyes do. ACES tone mapping fits the result to the screen.

### Flight

- Top speed is 0.4 times your height above the nearest surface per second, at least 0.25 km/s and at most
  0.12 AU a second, about 60 times the speed of light. That is a game rule, not physics.
- The ship cannot enter the ground: it stops 250 metres above it.
- It moves along with the nearest world, so planets do not race away when time runs fast.

## Files

| File | Job |
| --- | --- |
| `universe/index.html` | Page, panels, touch controls and layout |
| `universe/main.ts` | Ties everything together: input, cameras, light, frame loop, panels |
| `universe/simulation.ts` | The engine in a worker, and what it tells the page |
| `universe/appearance.ts` | From simulation numbers to looks |
| `universe/coordinates.ts` | Places, distances and changing the origin |
| `universe/flight.ts` | Ship movement and autopilot |
| `universe/planet.ts` | One planet: tiles, surface, air |
| `universe/terrain.ts` | Shape of the land, and which tiles to draw |
| `universe/shaders.ts` | Shared shader code: noise, land, air, clouds |
| `universe/star.ts`, `sky.ts`, `ship.ts` | Star, deep space, ship |
| `universe/pipeline.ts`, `quality.ts` | From scenes to screen; the three quality levels |
| `universe/universe.test.ts` | Tests: sky, sizes, origin changes, flight between all worlds, tiles, clean-up |
| `dashboard/index.html`, `app.js` | The life dashboard |
| `dashboard/serve.ts`, `build.ts` | Local server, and the build for web hosts |
| `src/` | The life engine, see [Architecture](#architecture) |
| `test/` | Tests of the engine |
| `examples/` | Text demos and example planets |
| `vercel.json`, `.github/workflows/deploy.yml` | Deployment |

3D drawing uses [Three.js](https://threejs.org) 0.188.0, the only dependency at run time. There is no
bundler: types are stripped from the TypeScript files and the browser loads them as they are.

## Limits of the 3D world

- **Performance has not been measured**, on computers or phones. If it stutters, choose Performance.
- **Touch controls were tried in an emulated phone in Chrome, not yet on a real phone or in Safari.**
- You can fly low but not land or walk.
- Life is not visible as creatures or trees, only as colour on the ground where it grows there.
- One star system at a time. The other stars are real places in the catalogue, but have no planets.
- Planets do not rotate and have no moons or rings, because the engine has none.
- Mountains do not cast shadows on the land around them.
- There is no sound.

## Deploy to Vercel

`npm run build` writes both pages into `dist/` as plain files. `.github/workflows/deploy.yml` tests every
push and pull request, and deploys `main`, once these are set up:

1. Run `npx vercel link` in this folder to create the Vercel project. It writes `.vercel/project.json`.
2. Create a token at https://vercel.com/account/tokens.
3. On GitHub, under Settings, Secrets and variables, Actions, add `VERCEL_TOKEN` (the token),
   `VERCEL_ORG_ID` (`orgId` in that file) and `VERCEL_PROJECT_ID` (`projectId`).

Without them the tests still run and the deployment is skipped with a warning. Do not also connect the
repository inside Vercel, or every push deploys twice.

## Life dashboard

![The life dashboard: six habitats of a volcanic planet with charts of who is alive](docs/images/dashboard.jpg)

Pyraxis is a hot volcanic planet with six habitats, from polar highlands to lava fields. The page runs the
engine live: watch populations, food webs and species; change a habitat's climate, trigger an eruption,
release an organism you designed, and undo any of it. The planet is saved in the browser.

`dashboard/serve.ts` translates the engine to plain JavaScript in `dashboard/engine/` each time it
starts, so restart it after changing `src/`. `dashboard/index.html` holds the layout and `dashboard/app.js`
the interface; neither contains any biology.

## Life engine

A deterministic simulation of life on planets and in star systems. It has no dependencies and knows
nothing about graphics, so it can be used on its own.

### Run the demos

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

### Use it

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

### Architecture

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

#### Physics and energy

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

#### Chemistry and living air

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

#### Generated planets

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

#### Star systems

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

#### Deep time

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

#### Food webs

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

#### Evolving diets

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

#### Where this differs from the design document

- **Survival score is a weighted product, not a weighted sum.** With a sum, perfect gravity can
  compensate for lethal heat. With a product, any fatal factor is fatal.
- **Energy is not part of that score.** Food depends on competitors, so it is computed per region.
- **Every advantage has an upkeep cost** (`maintenance` in `genome.ts`). Otherwise every trait would
  evolve to its maximum.
- **Tolerances are flat** (`temperatureMin`, `temperatureMax`), so one loop handles all traits.
- **Minimal dispersal is included**, although migration is a Stage 3 item. Without it no organism can
  reach a new habitat.

### Science and game mechanics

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

### Limits to know about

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
  eating (or the reverse), sexual reproduction. The dashboard does not show
  physics planets yet, and `examples/worlds.ts` (an ice and an ocean planet) is an untested draft.
