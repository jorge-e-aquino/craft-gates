# 06 · Slop Tells (`slop-tells.mjs`)

## What this catches
AI agents reach for the same 20 patterns when nobody tells them otherwise: a tiny uppercase eyebrow over a headline with one italic serif word, a row of pills, a purple-to-pink gradient, three bordered cards numbered 01, 02, 03 with icons in rounded tiles. Each one alone can be a real design choice. Stacked, they read as a template in under a second.

`slop-tells.mjs` renders your page in Chrome, splits it into sections (`section`, `header`, `footer`, `article`, `aside`, `[data-section]`), and scores each section for the 20 tells below. It is a stacking check, not a ban:

| Tells in one section | Status | Exit |
| :--- | :--- | :--- |
| 0 or 1 | `ok` | 0 |
| 2 | `WARN` (advisory) | 0, or 1 with `--strict` |
| 3 or more | `FAIL` | 1 |

The page verdict is `FAIL` when any section fails. Six or more distinct tells spread across a page also warn, because a page can be a template even when no single section stacks three.

## The 20 tells and how each is judged

Most tells need a count inside one section before they register, so a single pill or one numbered step never counts. Each tell also has a context rule so deliberate editorial work does not trip it.

| Id | Tell | Registers when | Does not count |
| :--- | :--- | :--- | :--- |
| T01 | Tags and pills | 3+ short non-interactive capsules (radius at least half the height) | Buttons, links, filter chips, tabs, status badges inside tables |
| T02 | Inline italic accents | 3+ partial italic runs, or one accent word in a different typeface inside a heading | Whole italic quotes, `cite`, ordinary emphasis inside `article` or `[data-prose]` |
| T03 | Instrument Serif default | Any text set in Instrument Serif | Allowed with a reason when a brand kit names it |
| T04 | Crushed negative tracking | Tighter than -0.045em at 24px and up, or -0.03em below 24px | About -0.02em to -0.04em on display type (Swiss and Apple-style tracking) |
| T05 | Over-detailed drawn UI mockup | Fake window chrome (three traffic-light dots), or one block holding 25+ text nodes at 11px or smaller | Real screenshots (`img`), tables, navigation |
| T06 | Overused dividers | 3+ rules or single-side borders that are not row separators | Hairlines between rows of a list, table or repeated items; a border on the section itself |
| T07 | Muddy multi-opacity color stack | One ink at 4+ text opacities, 3 where two sit 0.05 or less apart, or 3+ translucent fills on translucent fills | A clean ramp such as 1, 0.6, 0.3; graded opacity inside a chart |
| T08 | Bordered card containers | 3+ boxes with a border on all four sides, 6px+ radius and text inside | Form fields, buttons, tables, square-cornered editorial blocks |
| T09 | Overly detailed diagram | Inline SVG of 160x120px or more with 10+ labels, or 5+ labels and 40+ shapes | Data charts marked `data-art="chart"`, icons |
| T10 | Verbose or redundant text | 2+ filler words (seamless, elevate, unlock...), a lead whose first sentence repeats the heading's word pairs, or 150+ words in 4+ short paragraphs | `article` and `[data-prose]` long-form writing |
| T11 | Code breadcrumbs | Visible marketing text that starts with `//`, `/*`, `</>`, `<Tag />`, `~/`, `$ ` or `>_` | Anything inside `code`, `pre`, `kbd`, `samp` |
| T12 | Repetitive 01/02/03 numbering | 3+ zero-padded markers in a section, or numbered markers in 3+ sections | Index columns inside tables, step counters such as `01 / 03` |
| T13 | Tiny uppercase eyebrow | Uppercase text of 14px or less and 5 words or fewer directly above a heading at least 1.5x its size | Labels that do not sit over a heading |
| T14 | Gratuitous dithering or grain | Noise, grain, halftone or Bayer textures, `feTurbulence` layers, pixelated canvases, repeating patterns with tiles of 4px or less | Dotted rules thinner than 24px |
| T15 | ASCII filler | Box-drawing, block or braille runs, `+----+` frames, a symbol repeated 5+ times | Dot leaders in price lists, text inside `code` |
| T16 | Squircle icon tiles | 3+ square filled tiles of 28 to 96px with an 18 to 42% radius (or `corner-shape: squircle`) holding an icon | Global `corner-shape` on buttons and cards, app icons as images |
| T17 | Excessive monospace | 3+ monospace text elements, or monospace over 30% of a section's text | Code, tables, `time`, figures and timestamps |
| T18 | ALL CAPS subtitle | A caps line of 6+ words or 41+ characters that is not an h1 or h2 | Display headlines in caps, short labels and acronyms |
| T19 | Generic gradient background | A large gradient with 2+ saturated stops 35 degrees or more apart in hue, 2+ stacked radial blobs, a conic gradient, a blurred color blob, or gradient headline text | Black or white scrims over photos, single-hue tonal shifts |
| T20 | Period at the end of a short title | A heading of 6 words or fewer that ends with a period | Abbreviations (Inc., St.), ellipses |

### Drawn product UI is judged as a mockup
A drawn app screen, editor or chat inside a section is product UI, not page typography. Its chips, translucent rows and small type are judged only by T05, T09, T14, T15 and T19. The checker finds these frames automatically (a dense block of small UI text with drawn chips, or a rounded panel with its own ground holding UI rows), or you can mark one with `data-art="ui"`.

### Declaring a deliberate choice
When a tell is a real brand decision, say so in the markup with a reason a reviewer can check:

```html
<section data-slop-allow="T17" data-slop-reason="Client brand kit sets Geist Mono for all metadata labels">
```

Tokens can be ids (`T17`) or slugs (`monospace`). The reason must be at least 12 characters. An allowance without a reason is ignored and reported as a note. An allowed tell is listed as `allowed` with its reason and does not count toward the section.

## Quick start (1 command)

Requires Node 18+, `puppeteer-core` (`npm i -D puppeteer-core`, or point `PUPPETEER_FROM` at any `package.json` that has it) and local Google Chrome (`CHROME_PATH` to override).

```bash
# A dev server, preview URL or a local HTML file (several targets run in parallel)
node 06-slop-tells/slop-tells.mjs http://localhost:3000 dist/index.html

# Phone width, warnings fail too, machine-readable report
node 06-slop-tells/slop-tells.mjs http://localhost:3000/pricing --width 390 --strict --json

# Only check one part of the page, or define sections yourself
node 06-slop-tells/slop-tells.mjs http://localhost:3000 --root "main" --sections ".band"
```

PDFs: run the checker on the HTML you print from, before export. Figma frames and finished PDFs have no DOM, so judge those by hand against the table above.

## Example output

A synthetic AI landing page (`fixtures/slop/saas-landing.html`):

```text
FAIL  section.hero "Ship faster with AI."  9 tells: T01 pills, T02 italics, T03 instrument-serif, T04 crushed-kerning, T07 muddy-opacity, T13 eyebrow, T18 caps-subtitle, T19 gradient-bg, T20 period-title
        T04 Crushed negative tracking: -0.060em at 80px on "Ship with AI."
        T07 Muddy multi-opacity color stack: one ink at 4 text opacities (0.4, 0.5, 0.7, 0.9)
        T19 Generic gradient background: multi-hue gradient (87° hue spread)
FAIL  section.features "Everything you need to scale"  5 tells: T08 bordered-cards, T11 code-breadcrumbs, T12 numbering, T16 squircles, T17 monospace
ok    footer  0 tells
VERDICT FAIL  2 failing, 0 warning of 3 sections
```

A Swiss editorial page with a small label, hairline rows, a mono index column, a photo scrim and a data chart (`fixtures/clean/swiss-editorial.html`):

```text
ok    #hero "Brands and websites for local busin…"  1 tell: T13 eyebrow
ok    #services "Services"  0 tells
ok    #numbers "Page weight"  0 tells
VERDICT PASS  0 failing, 0 warning of 8 sections; page tells (1): T13
```

## Regression suite

```bash
node 06-slop-tells/test.mjs
node 06-slop-tells/test.mjs --live http://localhost:3000 / /about /pricing   # your own clean pages must PASS
```

It renders every fixture in parallel and compares the verdict, failing section count and tell ids with `fixtures/expected.json`:

- `fixtures/slop/` holds three pages that must fail and together cover all 20 tells.
- `fixtures/edge/` holds the calibration cases: two tells only warn, an allowance without a reason is ignored, an allowance with a reason is honored, a drawn product UI passes, and one tell in each of six sections warns as spread.
- `fixtures/clean/` holds a Swiss editorial page, a print proposal and an admin dashboard. They must pass with no warnings.

The suite also checks the CLI exit codes. When the gate wrongly passes or fails a real page, add the case to the fixtures before changing a rule.

## Limits
This is a heuristic gate over computed styles. It cannot see images as images (a generated gradient baked into a JPG passes), judge whether copy is true, or tell a good eyebrow from a lazy one. It is a floor that stops the default stack, not a taste score. Scroll-reveal content is judged with reduced motion on, at rest.

## Copy-paste prompt for AI designers (Claude Code / Cursor / Codex)

```text
Copy 06-slop-tells/slop-tells.mjs into scripts/qa/ and wire it as `npm run qa:slop` against our local build at 1440px and 390px. Install puppeteer-core as a dev dependency if it is missing. Run it on every page and every section you changed, fix each failing section until no section stacks three tells, and treat warnings as a prompt to cut one more default. If a tell is a deliberate brand choice, add data-slop-allow with a data-slop-reason that names the source (brand kit, client approval) instead of deleting the check.
```
