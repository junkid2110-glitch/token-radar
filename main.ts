// Launch Radar: a token-radar-01 entry (Node 22, standard library only).
//
// Reads /input/snapshot.json (or --input), values every farmable pre-token protocol and builds its farm plan
// with dashboard/model.js and dashboard/farm.js (the same files the page runs), and writes:
//   /output/board.json     the ranked board the gate reads
//   /output/data.js        the snapshot and board digest for the page (window.SNAPSHOT, BOARD_CHECK)
//   /output/dashboard/     copied from this repository
//   /output/screenshots/   copied from this repository
//   /output/dossier.json   written last by the vendored make.fun library
//
// Locally: mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input ../token-radar-01-kit/input/snapshot.json

import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { boardIssue, buildBoard, dataScript, loadRadar, parseSnapshot } from './lib/board.ts';
import { buildDossier } from './vendor/makefun-board.ts';

const here = fileURLToPath(new URL('.', import.meta.url));
const IMAGE_NAME = /^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/;

function arg(name: string, fallback: string): string {
  const at = process.argv.indexOf(`--${name}`);
  if (at >= 0 && at + 1 < process.argv.length) return process.argv[at + 1]!;
  const eq = process.argv.find((a) => a.startsWith(`--${name}=`));
  return eq === undefined ? fallback : eq.slice(name.length + 3);
}

function fail(msg: string, code = 1): never {
  process.stderr.write(`launch radar: ${msg}\n`);
  process.exit(code);
}

const inputArg = arg('input', '/input');
const inputFile = inputArg.endsWith('.json') ? inputArg : join(inputArg, 'snapshot.json');
if (!existsSync(inputFile)) fail(`no snapshot at ${inputFile}`, 2);
const out = arg('output', process.env.MAKEFUN_OUTPUT_DIR ?? '/output');

const snapshot = parseSnapshot(readFileSync(inputFile, 'utf8'));
const Radar = loadRadar(join(here, 'dashboard'));
const { board, check } = buildBoard(Radar, snapshot);
const issue = boardIssue(board, snapshot);
if (issue !== null) fail(`board refused by self-check: ${issue}`);

mkdirSync(out, { recursive: true });
writeFileSync(join(out, 'board.json'), `${JSON.stringify({ model: Radar.MODEL.version, as_of: snapshot.as_of, rows: board })}\n`);
writeFileSync(join(out, 'data.js'), dataScript(snapshot, check));

function copyFiles(from: string, to: string): string[] {
  if (!existsSync(from)) return [];
  mkdirSync(to, { recursive: true });
  const copied: string[] = [];
  for (const name of readdirSync(from).sort()) {
    if (name.startsWith('.')) continue;
    const path = join(from, name);
    if (!statSync(path).isFile()) continue;
    copyFileSync(path, join(to, name));
    copied.push(name);
  }
  return copied;
}

const dash = copyFiles(join(here, 'dashboard'), join(out, 'dashboard'));
const shots = copyFiles(join(here, 'screenshots'), join(out, 'screenshots'));
if (shots.length < 3) fail(`screenshots/ holds ${shots.length} images; hand in 3`);
for (const s of shots) if (!IMAGE_NAME.test(s)) fail(`screenshots/${s}: bad name`);

writeFileSync(join(out, 'dossier.json'), buildDossier(out, { text_max_bytes: 65_536, screenshots: { max: 4, max_bytes: 524_288 }, dashboard: { max_files: 400, max_bytes: 4_194_304 } }));

const wl = board.filter((r) => r.watchlist).length;
process.stdout.write(
  `launch radar: ${snapshot.protocols.length} protocols, ${board.length} ranked (${wl}/${snapshot.watchlist.length} watchlist), ` +
    `#1 ${board[0]!.name} at $${(board[0]!.implied_value_usd / 1e6).toFixed(1)}M\n` +
    `launch radar: wrote board.json, data.js, dashboard (${dash.length} files), screenshots (${shots.length}), dossier.json to ${out}\n`,
);
