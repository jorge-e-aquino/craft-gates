#!/usr/bin/env node
// Regression suite for Craft Gate 06. Renders every fixture in parallel in one Chrome,
// compares each verdict with fixtures/expected.json, checks that the slop fixtures cover
// all 20 tells, and checks CLI exit codes. Optional: --live <base url> [paths] runs clean
// reference pages that must PASS (no section with 2+ tells).
//
//   node 06-slop-tells/test.mjs
//   node 06-slop-tells/test.mjs --live http://127.0.0.1:3311 / /mission /start /whitepaper /r5
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { TELLS, launch, check, format } from './slop-tells.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const expected = JSON.parse(fs.readFileSync(path.join(here, 'fixtures/expected.json'), 'utf8'));
const args = process.argv.slice(2);
const li = args.indexOf('--live');
const live = li >= 0 ? (() => { const base = args[li + 1]; const paths = args.slice(li + 2).filter((a) => !a.startsWith('--')); return (paths.length ? paths : ['/']).map((p) => base.replace(/\/$/, '') + p); })() : [];
const verbose = args.includes('--verbose');

let failed = 0;
const ok = (cond, msg) => { console.log(`${cond ? 'pass' : 'FAIL'}  ${msg}`); if (!cond) failed++; };
const same = (a, b) => JSON.stringify([...a].sort()) === JSON.stringify([...b].sort());

const browser = await launch();
try {
  const names = Object.keys(expected);
  const t0 = Date.now();
  const results = await Promise.all([
    ...names.map((n) => check(browser, path.join(here, 'fixtures', n))),
    ...live.map((u) => check(browser, u)),
  ]);
  console.log(`rendered ${results.length} pages in parallel in ${((Date.now() - t0) / 1000).toFixed(1)}s\n`);

  names.forEach((n, k) => {
    const r = results[k], e = expected[n];
    const counts = r.sections.map((s) => s.tells.length);
    const exit = r.verdict === 'FAIL' ? 1 : 0;
    const parts = [`${r.verdict}`, `${r.fails} failing`, `tells ${r.pageTells.join(' ') || 'none'}`];
    let good = r.verdict === e.verdict && exit === e.exit && r.fails === e.failingSections;
    if (e.mustInclude) good &&= e.mustInclude.every((id) => r.pageTells.includes(id));
    if (e.exactly) good &&= same(r.pageTells, e.exactly);
    if (e.maxPerSection !== undefined) good &&= Math.max(0, ...counts) <= e.maxPerSection;
    if (e.allowed) good &&= same(r.sections.flatMap((s) => Object.keys(s.allowed)), e.allowed);
    if (e.note) good &&= r.notes.length > 0;
    ok(good, `${n.padEnd(30)} expect ${e.verdict} exit ${e.exit}  got ${parts.join(', ')}`);
    if (!good || verbose) console.log(format(r).replace(/^/gm, '      '));
  });

  const covered = new Set(names.filter((n) => n.startsWith('slop/')).flatMap((n, k) => results[names.indexOf(n)].pageTells));
  const missing = Object.keys(TELLS).filter((id) => !covered.has(id));
  ok(!missing.length, `slop fixtures cover all ${Object.keys(TELLS).length} tells${missing.length ? ' (missing ' + missing.join(' ') + ')' : ''}`);

  const cleanNoise = names.filter((n) => n.startsWith('clean/')).map((n) => results[names.indexOf(n)]).filter((r) => r.verdict !== 'PASS');
  ok(!cleanNoise.length, `clean fixtures: zero WARN or FAIL sections`);

  live.forEach((u, k) => {
    const r = results[names.length + k];
    const max = Math.max(0, ...r.sections.map((s) => s.tells.length));
    ok(r.verdict === 'PASS', `live ${u.padEnd(40)} got ${r.verdict}, max ${max} tell per section, tells ${r.pageTells.join(' ') || 'none'}`);
    if (r.verdict !== 'PASS' || verbose) console.log(format(r).replace(/^/gm, '      '));
  });
} finally {
  await browser.close();
}

// CLI contract: exit 1 on a failing page, 0 on a clean page, 2 on bad usage.
const cli = path.join(here, 'slop-tells.mjs');
const run = (...a) => spawnSync(process.execPath, [cli, ...a], { encoding: 'utf8', env: process.env });
ok(run(path.join(here, 'fixtures/slop/pdf-onepager.html')).status === 1, 'cli exits 1 on a failing page');
ok(run(path.join(here, 'fixtures/clean/swiss-editorial.html')).status === 0, 'cli exits 0 on a clean page');
ok(run(path.join(here, 'fixtures/edge/two-tells.html')).status === 0, 'cli exits 0 on a warning page');
ok(run(path.join(here, 'fixtures/edge/two-tells.html'), '--strict').status === 1, 'cli exits 1 on a warning page with --strict');
ok(run().status === 2, 'cli exits 2 with no target');
const json = run(path.join(here, 'fixtures/edge/two-tells.html'), '--json');
ok((() => { try { return JSON.parse(json.stdout).verdict === 'WARN'; } catch { return false; } })(), 'cli --json prints a parseable report');

console.log(`\n${failed ? 'FAILED' : 'ALL PASSED'}  ${failed} failing check${failed === 1 ? '' : 's'}`);
process.exit(failed ? 1 : 0);
