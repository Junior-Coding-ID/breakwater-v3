# BREAKWATER v3 — Build, Stress & Blast — Coastal Physics Sandbox

[![make.fun · best-physics-sandbox-game-20261129-0300](https://make.fun/badge/best-physics-sandbox-game-20261129-0300.svg)](https://make.fun/bounty/best-physics-sandbox-game-20261129-0300?utm_source=github&utm_medium=readme&utm_campaign=best-physics-sandbox-game-20261129-0300)
[![rank](https://make.fun/badge/best-physics-sandbox-game-20261129-0300/Junior-Coding-ID/breakwater-v3/rank.svg)](https://make.fun/bounty/best-physics-sandbox-game-20261129-0300/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-physics-sandbox-game-20261129-0300)
[![reward](https://make.fun/badge/best-physics-sandbox-game-20261129-0300/Junior-Coding-ID/breakwater-v3/reward.svg)](https://make.fun/bounty/best-physics-sandbox-game-20261129-0300?utm_source=github&utm_medium=readme&utm_campaign=best-physics-sandbox-game-20261129-0300)

A 19th-century coastal harbour physics sandbox at golden hour: build
contraptions from cedar, iron, rope and 2.5-tonne ballast, then test them
against gravity, tide and gunpowder — with live Thermal Stress Glow on
every joint, a Marine Engineering Telemetry HUD, and a Live Grab Hand.
Four contracts plus a free-play Open Cove, all simulated with vendored
Matter.js 0.20.0 at a fixed 120 Hz.

## Contracts

| # | Contract | Par | v3 measured (headless) |
|---|----------|-----|------------------------|
| 01 | **Ballast Fling** — fling the cargo crate from the sea-stack catapult onto the Beacon Barge (ALT 17.0 m) | 1350 Cr / 12.0 s | **GOAL DONE**, ALT 22.4 m, t 5.40 s, score **2,728** |
| 02 | **Tidal Pontoon** — drive the ore cart across the floating pontoon to the East Dock (x > 960) | 1250 Cr / 15.0 s | **GOAL DONE**, t 1.90 s, score **2,663** |
| 03 | **Cliff Vault** — jump the gorge in the 2-wheel skimmer and stop whole on the Mine Depot (x > 890) | 1550 Cr / 12.0 s | **GOAL DONE**, t 0.92 s, score **2,443** |
| 04 | **Kiln Topple** — topple >= 85% of the brick chimney below the Demolition Line (y > 456) | 1300 Cr / 12.0 s | **GOAL DONE**, 92% toppled, t 3.40 s, score **2,268** |
| 05 | **Open Cove** — free play: every preset, Live Grab Hand, gravity and tide controls | — | 0 errors |

Kiln reads 2,268 here (honest playthrough: goal completes at t 3.40 s);
v2's staged shot forced t 3.90 s and reported 2,253 for the same physics.

## v3 changes (from v2, rank #272/5,507, score 624,989)

- **Golden-hour harbour look:** the flat cream sky, oval clouds and
  floating grey silhouettes are gone — deep-blue-to-amber sky, glowing
  sun, lighthouse beam, dock-crane silhouette, 3-layer sea with foam.
- **Thermal Stress Glow:** every beam and joint heats amber → red from
  its real simulated stress, with glowing joint rings at >= 65%.
- **Honest HUD:** one 44 px Dark Slate & Brass row — live STRESS, ALT /
  TOPPLED / PROGRESS and the score the simulation actually holds
  (final score when the goal is done, live progress score mid-run, a
  status word instead of a bare 0). No more CONTRACT COMPLETE modal
  covering the scene.
- **Vector-icon toolbar:** 9 part icons + hotkeys 1–9, Dark Slate dock;
  the old text toolbar (Clear cut off at the edge) is fixed and fits.
- **Staged shots, peak action:** Kiln mid-blast (fireball + 63% toppled),
  Fling at APEX 22.4 m with a gold trajectory, Pontoon at 62% crossing,
  Open Cove with the Live Grab Hand swinging the 2.5T ballast at a
  player-built fort. Cliff Vault stays playable but loses its shot slot.
- **Impact dust:** hard collisions (dv > 3) throw splinters at the real
  impact point; the wrecking ball really collides with the fort
  (blueprint parts share collision group -1, the ball is group 0).

## Play

```sh
node serve.ts            # http://localhost:8080
```

Build with the toolbar (or press Preset), then SIMULATE. `?shot=1..4` runs a
deterministic staged shot (1 kiln, 2 fling, 3 pontoon, 4 cove);
`?contract=fling|pontoon|vault|kiln|cove` loads a contract directly.

## Hand in

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts   # writes out/dossier.json
```

## License

MIT — see `LICENSE`.
