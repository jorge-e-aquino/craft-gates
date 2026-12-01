// Craft Gate 01: Mobile Fit Check (MIT License — Jorge Aquino)
// Finds what clips or scrolls sideways on a phone: checks the page AND every visible
// bottom sheet, card, grid, and scroll container at 320px and 390px.
//
// Usage:
//   node fit-check.mjs <url> [--widths 320,390] [--selectors ".sheet,.card"] [--open "button selector"] [--shots dir]
//
// Exit 0 when everything fits, Exit 1 when anything overflows.
// Requires: puppeteer-core (or PUPPETEER_FROM=/path/to/package.json) and local Chrome/Chromium (CHROME_PATH overrides macOS default).
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2);
const url = args.find((a) => /^(https?|file):/.test(a));
const opt = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
if (!url) {
  console.error('usage: fit-check.mjs <url> [--widths 320,390] [--selectors ".sheet,.card"] [--open "selector"] [--shots dir]');
  process.exit(2);
}

const widths = opt('--widths', '320,390').split(',').map(Number);
const selectors = opt('--selectors', '.sheet, .sheet *, .card, [class*="card"], [class*="grid"]');
const open = opt('--open', '');
const shots = opt('--shots', '');
const require = createRequire(process.env.PUPPETEER_FROM || path.join(process.cwd(), 'package.json'));
const puppeteer = require('puppeteer-core');
const chrome = process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

const b = await puppeteer.launch({ executablePath: chrome, headless: true });
let failures = 0;

for (const w of widths) {
  const p = await b.newPage();
  await p.setViewport({ width: w, height: Math.round(w * 2.16), deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  await p.goto(url, { waitUntil: 'networkidle2', timeout: 30000 });
  if (open) {
    await p.click(open).catch(() => {});
    await new Promise((r) => setTimeout(r, 800));
  }

  const res = await p.evaluate((sel) => {
    const vw = innerWidth;
    const out = [];
    const doc = document.documentElement.scrollWidth - vw;
    const name = (e) => (e.className && typeof e.className === 'string'
      ? '.' + e.className.trim().split(/\s+/).slice(0, 2).join('.')
      : e.tagName.toLowerCase());

    for (const e of document.querySelectorAll(sel)) {
      const r = e.getBoundingClientRect();
      const cs = getComputedStyle(e);
      if (!r.width || !r.height || cs.visibility === 'hidden' || cs.display === 'none') continue;
      const past = Math.round(r.right - vw);
      const scrollsX = /(auto|scroll)/.test(cs.overflowX) && e.scrollWidth > e.clientWidth + 1;
      if (past > 1 || scrollsX) {
        out.push(`${name(e)} right+${Math.max(0, past)} scrollX+${Math.max(0, e.scrollWidth - e.clientWidth)}`);
      }
    }
    return { doc, offenders: [...new Set(out)].slice(0, 12) };
  }, selectors);

  const bad = res.doc > 0 || res.offenders.length > 0;
  if (bad) failures++;
  console.log(`${bad ? 'FAIL' : 'ok  '} ${w}px  page overflow ${res.doc}px${res.offenders.length ? '  offenders: ' + res.offenders.join(' | ') : ''}`);
  if (shots) {
    fs.mkdirSync(shots, { recursive: true });
    await p.screenshot({ path: path.join(shots, `fit-${w}.png`) });
  }
  await p.close();
}

await b.close();
process.exit(failures ? 1 : 0);
