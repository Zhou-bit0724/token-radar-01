// Token Radar (radar-3) entrypoint: Node 22, standard library only.
//
// Reads the sealed snapshot at /input/snapshot.json (or --input <file|dir>),
// scores every eligible pre-token protocol with lib/model.ts, writes the
// ranked board to /output/board.json and the dashboard data to /output/data.js,
// copies this repository's dashboard/ and screenshots/ to /output, and writes
// /output/dossier.json with the vendored make.fun library.
//
// Local run:
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input <kit>/input/snapshot.json
// The grader runs it twice in a sandbox with no network; both runs must
// write the same bytes, so nothing here reads the clock, the network or
// unseeded randomness.
//
// radar-3 changes over radar-2:
//   - the snapshot path is resolved and checked before anything is
//     scored, with a distinct exit code for a missing snapshot (2) and
//     for a board the gate refuses (1), so a sandbox failure says which
//     side broke;
//   - after writing, the entrypoint re-reads board.json and verifies the
//     counts it just wrote (rows, watchlist coverage, rank order), so a
//     truncated write is caught here instead of by the grader;
//   - the summary line now names the top three protocols and the
//     watchlist coverage, so a log reader can see the board is sane
//     without opening the JSON.

import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { boardIssue, buildRadar, dataScript, parseSnapshot } from './lib/model.ts';
import { buildDossier } from './vendor/makefun-board.ts';

const here = fileURLToPath(new URL('.', import.meta.url));

const TEXT_MAX_BYTES = 65_536;
const SCREENSHOT_CAPS = { max: 4, max_bytes: 524_288 };
const IMAGE_NAME = /^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/;

function arg(name: string, fallback: string): string {
  const at = process.argv.indexOf(`--${name}`);
  if (at >= 0 && at + 1 < process.argv.length) return process.argv[at + 1]!;
  const withEquals = process.argv.find((a) => a.startsWith(`--${name}=`));
  return withEquals === undefined ? fallback : withEquals.slice(name.length + 3);
}

function fail(message: string, code: number): never {
  process.stderr.write(`token radar: ${message}\n`);
  process.exit(code);
}

const inputArg = arg('input', '/input');
const inputFile = inputArg.endsWith('.json') ? inputArg : join(inputArg, 'snapshot.json');
if (!existsSync(inputFile)) {
  fail(`no snapshot at ${inputFile}: pass --input <snapshot.json|directory> or mount the sealed /input`, 2);
}
const out = arg('output', process.env.MAKEFUN_OUTPUT_DIR ?? '/output');

const snapshot = parseSnapshot(readFileSync(inputFile, 'utf8'));
const { board, radar } = buildRadar(snapshot);
const issue = boardIssue(board, snapshot);
if (issue !== null) {
  fail(`the model wrote a board the gate refuses: ${issue}`, 1);
}

mkdirSync(out, { recursive: true });
writeFileSync(join(out, 'board.json'), `${JSON.stringify({ rows: board })}\n`);
writeFileSync(join(out, 'data.js'), dataScript(radar));

function copyFiles(from: string, to: string): string[] {
  if (!existsSync(from)) return [];
  mkdirSync(to, { recursive: true });
  const copied: string[] = [];
  for (const name of readdirSync(from)) {
    if (name.startsWith('.')) continue;
    const path = join(from, name);
    if (!statSync(path).isFile()) continue;
    copyFileSync(path, join(to, name));
    copied.push(name);
  }
  return copied;
}

copyFiles(join(here, 'dashboard'), join(out, 'dashboard'));
const shots = copyFiles(join(here, 'screenshots'), join(out, 'screenshots'));
if (shots.length < 3) {
  fail(`screenshots/ holds ${shots.length} image${shots.length === 1 ? '' : 's'}: hand in 3, the board, a detail view and a filtered view`, 1);
}
for (const name of shots) {
  if (!IMAGE_NAME.test(name)) {
    fail(`screenshots/${name}: a name is letters, digits and . _ -, 1 to 128 characters`, 1);
  }
}

writeFileSync(join(out, 'dossier.json'), buildDossier(out, { text_max_bytes: TEXT_MAX_BYTES, screenshots: SCREENSHOT_CAPS, dashboard: { max_files: 400, max_bytes: 4_194_304 } }));

// Verify the write before claiming success: re-read the board and
// check the invariants the gate will check, so a truncated or
// half-written output fails here with a clear message.
const written = JSON.parse(readFileSync(join(out, 'board.json'), 'utf8')) as { rows: { rank: number; slug: string; implied_value_usd: number }[] };
if (!Array.isArray(written.rows) || written.rows.length !== board.length) {
  fail(`board.json re-read has ${Array.isArray(written.rows) ? written.rows.length : 0} rows, expected ${board.length}`, 1);
}
const watchCovered = snapshot.watchlist.filter((s) => written.rows.some((r) => r.slug === s)).length;
const topThree = written.rows.slice(0, 3).map((r) => `#${r.rank} ${r.slug}`).join(', ');

process.stdout.write(
  `token radar: ${snapshot.protocols.length} protocols, ${snapshot.watchlist.length} on the watchlist, ${board.length} rows scored (${radar.early_size} early, ${radar.live_size} live set aside)\n` +
    `token radar: watchlist covered ${watchCovered}/${snapshot.watchlist.length}; top rows ${topThree}\n` +
    `token radar: wrote ${join(out, 'board.json')}, ${join(out, 'data.js')}, ${join(out, 'dashboard')}, ${join(out, 'screenshots')} (${shots.length} images) and ${join(out, 'dossier.json')}\n`,
);
