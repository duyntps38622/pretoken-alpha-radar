// Token Launch Radar (make.fun token-radar-01) — Node 22 standard library only.
// Deterministic offline pipeline: reads /input/snapshot.json, emits /output/board.json,
// /output/data.js, /output/dashboard/, /output/screenshots/, and /output/dossier.json.

import { chmodSync, copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { boardIssue, buildRadar, dataScript, parseSnapshot } from './lib/model.ts';
import { buildDossier } from './vendor/makefun-board.ts';

process.umask(0o022);

const here = fileURLToPath(new URL('.', import.meta.url));
const TEXT_MAX_BYTES = 65_536;
const SCREENSHOT_CAPS = { max: 4, max_bytes: 524_288 };
const IMAGE_NAME = /^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/;

function arg(name: string, fallback: string): string {
  const at = process.argv.indexOf(`--${name}`);
  if (at >= 0 && at + 1 < process.argv.length) return process.argv[at + 1]!;
  const eq = process.argv.find((a) => a.startsWith(`--${name}=`));
  return eq === undefined ? fallback : eq.slice(name.length + 3);
}

function copyDir(from: string, to: string): string[] {
  if (!existsSync(from)) return [];
  mkdirSync(to, { recursive: true, mode: 0o755 });
  chmodSync(to, 0o755);
  const copied: string[] = [];
  for (const name of readdirSync(from).sort()) {
    if (name.startsWith('.')) continue;
    const src = join(from, name);
    if (!statSync(src).isFile()) continue;
    const dst = join(to, name);
    copyFileSync(src, dst);
    chmodSync(dst, 0o644);
    copied.push(name);
  }
  return copied;
}

const inputArg = arg('input', '/input');
const inputFile = inputArg.endsWith('.json') ? inputArg : join(inputArg, 'snapshot.json');
if (!existsSync(inputFile)) {
  process.stderr.write(`token-radar: missing snapshot at ${inputFile}\n`);
  process.exit(2);
}

const out = arg('output', process.env.MAKEFUN_OUTPUT_DIR ?? '/output');
const prepareUiOnly = process.argv.includes('--prepare-ui');

const snapshot = parseSnapshot(readFileSync(inputFile, 'utf8'));
const { board, radar } = buildRadar(snapshot);
const issue = boardIssue(board, snapshot);
if (issue !== null) {
  process.stderr.write(`token-radar: gate validation failed: ${issue}\n`);
  process.exit(1);
}

mkdirSync(out, { recursive: true, mode: 0o755 });
chmodSync(out, 0o755);

writeFileSync(join(out, 'board.json'), `${JSON.stringify({ rows: board })}\n`, { mode: 0o644 });
chmodSync(join(out, 'board.json'), 0o644);

writeFileSync(join(out, 'data.js'), dataScript(radar), { mode: 0o644 });
chmodSync(join(out, 'data.js'), 0o644);

const dashFiles = copyDir(join(here, 'dashboard'), join(out, 'dashboard'));

if (prepareUiOnly) {
  process.stdout.write(`token-radar: prepared UI data (${board.length} rows, ${dashFiles.length} dashboard files) in ${out}\n`);
  process.exit(0);
}

const shots = copyDir(join(here, 'screenshots'), join(out, 'screenshots'));
if (shots.length < 3 || shots.length > 4) {
  process.stderr.write(`token-radar: screenshots/ holds ${shots.length} images (need 3 or 4)\n`);
  process.exit(1);
}
for (const name of shots) {
  if (!IMAGE_NAME.test(name)) {
    process.stderr.write(`token-radar: invalid screenshot filename ${name}\n`);
    process.exit(1);
  }
}

const dossier = buildDossier(out, {
  text_max_bytes: TEXT_MAX_BYTES,
  screenshots: SCREENSHOT_CAPS,
  dashboard: { max_files: 400, max_bytes: 4_194_304 },
});
writeFileSync(join(out, 'dossier.json'), dossier, { mode: 0o644 });
chmodSync(join(out, 'dossier.json'), 0o644);

process.stdout.write(
  `token-radar: ${snapshot.protocols.length} total, ${snapshot.watchlist.length} watchlist, ${board.length} ranked (${radar.early_size} early, ${radar.live_size} live)\n` +
    `token-radar: wrote board.json, data.js, dashboard (${dashFiles.length} files), screenshots (${shots.length} images), dossier.json (${Buffer.byteLength(dossier)} bytes)\n`
);

