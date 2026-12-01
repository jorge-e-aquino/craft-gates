# 01 · Fit Check (`fit-check.mjs`)

## What bug this catches
Most automated mobile checks only test `documentElement.scrollWidth`. That misses one of the most common mobile UI bugs: a bottom sheet, modal, or 2-column card whose inner toggle or label silently overflows off the right edge even while the page itself reports `0px` overflow.

`fit-check.mjs` opens your app at **320px** (small phone) and **390px** (standard iPhone), optionally clicks a trigger to open a sheet/modal, and checks **every visible child element** for sideways scroll or right-edge spill. It exits `1` if anything leaks.

![Left: the page check sees 0px of overflow. Right: fit-check finds an English | Español toggle 49px past its card edge.](media/diagram.jpg)

## Where it came from
A QA suite on a cooking app passed 437 checks. On a real iPhone, the Kitchen tools bottom sheet still slid sideways: a full-width English | Español toggle inside a two-column chef card ran past the card edge, while `documentElement.scrollWidth` reported no overflow. The same pre-fix build, re-run with this check's logic in Chrome:

```text
FAIL 390px  page overflow 0px  offenders: .tools-body right+0 scrollX+49 | .chef-langs.seg right+33 scrollX+0 | button right+30 scrollX+0
FAIL 320px  page overflow 0px  offenders: .tools-body right+0 scrollX+84 | .chef-langs.seg right+68 scrollX+0 | button right+65 scrollX+0
```

After the fix (language and play on one row inside each card):

```text
ok   390px  page overflow 0px
ok   320px  page overflow 0px
```

## Quick start (1 command)

Requires Node 18+, `puppeteer-core` (`npm i -D puppeteer-core`), and local Google Chrome.

```bash
# Check your local dev server or preview URL
node 01-fit-check/fit-check.mjs http://localhost:3000 --widths 320,390

# Open a bottom sheet or modal before checking, and save screenshots
node 01-fit-check/fit-check.mjs http://localhost:3000 --open "[data-testid='open-tools']" --shots /tmp/fit-shots
```

> **Windows / Linux note:** Set `CHROME_PATH` if Chrome is not at `/Applications/Google Chrome.app/Contents/MacOS/Google Chrome`.

## Copy-paste prompt for starter AI designers (Claude Code / Cursor / Codex)

Drop `fit-check.mjs` into your project's `scripts/qa/` folder and paste this into your AI coding agent:

```text
Wire scripts/qa/fit-check.mjs into this repo so we can run it with `npm run qa:fit` against our local build. Install puppeteer-core as a dev dependency if it isn't already installed, adjust the default `--selectors` if our sheets or cards use different class names, run it at 320px and 390px across our main screen and any open modal/sheet, and fix every reported overflow until it exits 0.
```
