// GANG SEMPIT: 22.47 - hand-in program for the make.fun maze
// bounty (Node 22, standard library only). The game is game/ beside this file:
// static files a desktop browser plays offline, no build step, no network.
// Jam 22.47, Bu Tini locks the kos gate at 23.00, the spare key is at the pos
// ronda and the rain is flooding the gang: fetch the key, pass the gate, reach
// warung Bu Lastri. Three procedural kampung mazes, fog minimap, timed run.
// This program copies game/ and screenshots/ to /output, writes dossier.json
// with the vendored make.fun library, then verifies its own work: every copied
// file is compared by size and sha256, and a manifest.json (no timestamp, so
// reruns are byte-identical) lists what was handed in. dossier.json is left
// exactly as buildDossier writes it; the gate rebuilds and compares it.
// Outside the grader, MAKEFUN_OUTPUT_DIR stands in for /output.

import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier, DossierError, type DossierCaps } from './vendor/makefun-game.ts';

const here = fileURLToPath(new URL('.', import.meta.url));
const out = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

function fail(message: string): never {
  console.error(`main.ts: ${message}`);
  process.exit(1);
}

function listFiles(root: string, rel = ''): string[] {
  const found: string[] = [];
  for (const entry of readdirSync(rel === '' ? root : join(root, rel), { withFileTypes: true })) {
    const path = rel === '' ? entry.name : `${rel}/${entry.name}`;
    if (entry.isDirectory()) found.push(...listFiles(root, path));
    else if (entry.isFile()) found.push(path);
    else fail(`${path} is not a plain file`);
  }
  return found.sort();
}

for (const needed of ['game/index.html', 'screenshots']) {
  if (!existsSync(join(here, needed))) fail(`${needed} is missing beside main.ts`);
}
const shots = listFiles(join(here, 'screenshots'));
if (shots.length < 3 || shots.length > 4) fail(`screenshots/ holds ${shots.length} files, the bounty wants 3 or 4`);

mkdirSync(out, { recursive: true });
cpSync(join(here, 'game'), join(out, 'game'), { recursive: true });
cpSync(join(here, 'screenshots'), join(out, 'screenshots'), { recursive: true });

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
  if (err instanceof DossierError) fail(`buildDossier refused this entry: ${err.message}`);
  throw err;
}

const sha256 = (path: string) => createHash('sha256').update(readFileSync(path)).digest('hex');
const manifest: { path: string; bytes: number; sha256: string }[] = [];
for (const tree of ['game', 'screenshots']) {
  for (const rel of listFiles(join(here, tree))) {
    const source = join(here, tree, rel);
    const copy = join(out, tree, rel);
    const bytes = readFileSync(source).length;
    if (!existsSync(copy) || sha256(copy) !== sha256(source)) fail(`copy of ${tree}/${rel} does not match its source`);
    manifest.push({ path: `${tree}/${rel}`, bytes, sha256: sha256(source) });
  }
}
writeFileSync(join(out, 'manifest.json'), JSON.stringify({ game: 'gang-sempit-pulang-sebelum-hujan', files: manifest }, null, 2) + '\n');
console.log(`gang-sempit: handed in ${manifest.length} files (${shots.length} screenshots), dossier + manifest written to ${out}`);
