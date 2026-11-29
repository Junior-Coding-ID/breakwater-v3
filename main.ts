// BREAKWATER — hand-in program (Node 22, standard library only).
//
// What it does, in order:
//   1. finds this repository's root (the folder beside this file),
//   2. empties the output folder's *contents* (never the folder itself — in
//      the grader it is a bind-mount and deleting it errors),
//   3. copies game/ and screenshots/ into it,
//   4. writes dossier.json there with buildDossier from the kit's vendored
//      library (vendor/makefun-game.ts, unchanged from the kit).
//
// Run it locally with:
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
// In the grader MAKEFUN_OUTPUT_DIR is unset and the output folder is /output.
// Two runs must write byte-identical output; nothing here uses the clock,
// randomness, or the environment beyond the output folder's location.

import { cpSync, existsSync, mkdirSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier, DossierError } from './vendor/makefun-game.ts';

const repoRoot = fileURLToPath(new URL('.', import.meta.url));
const outDir = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

// The scorer's caps for this competition: the dossier text cap, the
// screenshot count and size, and the game/ tree caps (files, bytes, path).
const caps = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
};

function fail(message) {
  console.error(`main.ts: ${message}`);
  process.exitCode = 1;
}

/** Remove every entry inside a folder, leaving the folder itself in place. */
function emptyFolder(folder) {
  for (const name of readdirSync(folder)) {
    rmSync(join(folder, name), { recursive: true, force: true });
  }
}

/** Count plain files under a folder, recursively. */
function countFiles(folder) {
  let total = 0;
  for (const entry of readdirSync(folder, { withFileTypes: true })) {
    const path = join(folder, entry.name);
    total += entry.isDirectory() ? countFiles(path) : 1;
  }
  return total;
}

const gameDir = join(repoRoot, 'game');
const shotsDir = join(repoRoot, 'screenshots');
if (!existsSync(join(gameDir, 'index.html'))) {
  fail('game/index.html is missing — nothing to hand in.');
} else if (!existsSync(shotsDir)) {
  fail('screenshots/ is missing — the entry needs 3 or 4 screenshots.');
} else {
  mkdirSync(outDir, { recursive: true });
  emptyFolder(outDir);
  cpSync(gameDir, join(outDir, 'game'), { recursive: true });
  cpSync(shotsDir, join(outDir, 'screenshots'), { recursive: true });

  const shotNames = readdirSync(shotsDir)
    .filter((name) => !name.startsWith('.') && statSync(join(shotsDir, name)).isFile())
    .sort();
  try {
    const dossier = buildDossier(outDir, caps);
    writeFileSync(join(outDir, 'dossier.json'), dossier);
    console.log(
      `BREAKWATER handed in: ${countFiles(join(outDir, 'game'))} game files, ` +
        `${shotNames.length} screenshots (${shotNames.join(', ')}), ` +
        `dossier.json ${Buffer.byteLength(dossier)} bytes -> ${outDir}`,
    );
  } catch (err) {
    if (err instanceof DossierError) {
      fail(`no dossier.json written: buildDossier refuses this entry: ${err.message}`);
    } else {
      throw err;
    }
  }
}
