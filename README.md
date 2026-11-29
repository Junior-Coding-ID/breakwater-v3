# BREAKWATER — Build, Stress & Blast

[![make.fun competition](https://make.fun/badge/best-physics-sandbox-game-20261129-0300.svg)](https://make.fun/c/best-physics-sandbox-game-20261129-0300)
[![make.fun rank](https://make.fun/badge/best-physics-sandbox-game-20261129-0300/Junior-Coding-ID/breakwater-v3/rank.svg)](https://make.fun/c/best-physics-sandbox-game-20261129-0300)
[![make.fun reward](https://make.fun/badge/best-physics-sandbox-game-20261129-0300/Junior-Coding-ID/breakwater-v3/reward.svg)](https://make.fun/c/best-physics-sandbox-game-20261129-0300)

A coastal physics sandbox set in a 19th-century harbour at golden hour.
Build structures from timber, iron, brick and pontoons, stress them until
their joints glow, then blast them apart — or fling, float and vault your way
through four scored contracts.

## Play

- **Build** (keys `1`–`9` pick a part, click to place, mouse wheel rotates the ghost)
- **Simulate** (`Space`) — run the physics, watch the Marine Telemetry bar
- **Detonate** (`X`) — fire every blast charge you placed
- **Reset** (`R`) — rebuild the contract from scratch

Four contracts, each with its own scored goal, plus an open cove for free
building with a live wrecking-ball crane:

| Contract | Goal |
| --- | --- |
| **KILN** | Blast the brick tower from inside; topple bricks past the demolition line |
| **FLING** | Launch a crate to a 21.5 m apex and land it on the waiting barge |
| **PONTOON** | Drive the cart across a floating bridge that sags and glows under load |
| **VAULT** | Jump the quarry gap from the ramp and land on the mining depot |
| **COVE** | Free build — swing the 2.5 t ball at your own X-braced fort |

## Run it

```sh
node serve.ts        # then open http://localhost:8080
```

The game is plain static files under `game/` (Matter.js 0.20.0 vendored in
`game/vendor/`), plays fully offline, and needs no build step. Staged
screenshots come from `game/index.html?shot=kiln|fling|pontoon|cove` — each
one freezes the simulation at its peak moment, deterministically.

## Hand it in

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
```

`main.ts` (Node 22, standard library only) copies `game/` and `screenshots/`
to the output folder and writes `dossier.json` with the kit's
`vendor/makefun-game.ts`.

## License

MIT — see [LICENSE](LICENSE).
