// BotArena entry program (Node 22, standard library only).
// Copies game/ (static sealed-bid duel arena with fork lab, no build step,
// no network) and screenshots/ to /output and writes dossier.json with the
// vendored make.fun game library, unchanged. Serve locally: node serve.ts
// Outside the grader: mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts

import { cpSync, existsSync, mkdirSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier, DossierError, type DossierCaps } from './vendor/makefun-game.ts';

const here = fileURLToPath(new URL('.', import.meta.url));
const out = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

mkdirSync(out, { recursive: true });
cpSync(join(here, 'game'), join(out, 'game'), { recursive: true });
mkdirSync(join(out, 'screenshots'), { recursive: true });
if (existsSync(join(here, 'screenshots'))) {
  cpSync(join(here, 'screenshots'), join(out, 'screenshots'), { recursive: true });
}

// The scorer's own caps (reference/gate.json): only text_max_bytes shapes the
// bytes; the others refuse an entry the scorer would refuse (more than 4
// screenshots or one over 256 KiB; more than 993 files in game/ or 48 MiB of
// game files, in all, or a path under game/ over 1000 bytes).
const caps: DossierCaps = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
};

try {
  writeFileSync(join(out, 'dossier.json'), buildDossier(out, caps));
} catch (err) {
  if (!(err instanceof DossierError)) throw err;
  // buildDossier stops at its first refusal; print the obvious local causes
  // (screenshot count/sizes, game size) plus its own words, then exit 1.
  // The grader keeps a run's output from you, so a local run (above) is
  // where you read this before you submit.
  const shotsDir = join(out, 'screenshots');
  const shots = existsSync(shotsDir) ? readdirSync(shotsDir).sort() : [];
  console.error(`main.ts: no dossier.json written: ${err.message}`);
  console.error(`screenshots/: ${shots.length} file(s) (max 4, each max 262144 bytes)`);
  for (const name of shots) {
    console.error(`  ${name}: ${statSync(join(shotsDir, name)).size} bytes`);
  }
  process.exitCode = 1;
}
