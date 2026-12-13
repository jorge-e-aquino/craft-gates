#!/usr/bin/env node
// Craft Gate 06: Slop Tells (MIT License, Jorge Aquino)
// Renders a page in Chrome, splits it into sections, and looks for the 20 default
// patterns that make a 2026 landing page, app screen or PDF read as AI-generated.
// One tell is allowed (restraint can look like a tell). Two tells in one section warn.
// Three or more distinct tells stacked in one section fail the gate.
//
// Usage:
//   node slop-tells.mjs <url|file.html> [more targets] [--width 1440] [--threshold 3]
//                       [--root "main"] [--sections "section,header"] [--strict] [--json]
//
// Exit 0: no section stacks the threshold. Exit 1: a section fails (or warns with --strict).
// Exit 2: usage or render error.
// Requires: puppeteer-core (or PUPPETEER_FROM=/path/to/package.json) and local Chrome
// (CHROME_PATH overrides the macOS default).
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

export const VERSION = '1.0.0';

// id: [slug, short name, min hits in one section before the tell counts, fix]
export const TELLS = {
  T01: ['pills', 'Tags and pills', 3, 'Cut decorative pills. Say the fact in the sentence, or keep one real status badge.'],
  T02: ['italics', 'Inline italic accents', 3, 'Drop the italic accent words. Let one typeface carry the line.'],
  T03: ['instrument-serif', 'Instrument Serif default', 1, 'Pick a display face for this brand by eye instead of the default AI serif.'],
  T04: ['crushed-kerning', 'Crushed negative tracking', 1, 'Loosen tracking: about -0.02em on display type, near 0 under 24px.'],
  T05: ['ui-mockup', 'Over-detailed drawn UI mockup', 1, 'Show a real screenshot, or draw only the parts the section talks about.'],
  T06: ['dividers', 'Overused dividers', 3, 'Use space, not rules, between a heading and its copy. Keep hairlines for real row lists.'],
  T07: ['muddy-opacity', 'Muddy multi-opacity color stack', 1, 'Use two or three solid ink tokens instead of one color at many opacities.'],
  T08: ['bordered-cards', 'Bordered card containers', 3, 'Drop the boxed card grid. Group with space, type and alignment, or show real material.'],
  T09: ['busy-diagram', 'Overly detailed diagram', 1, 'Cut the diagram to the one relationship the section needs.'],
  T10: ['verbose-copy', 'Verbose or redundant text', 1, 'Say it once. Cut filler words and the lead that repeats the heading.'],
  T11: ['code-breadcrumbs', 'Code breadcrumbs (//, </>, ~/)', 1, 'Remove code syntax from marketing labels.'],
  T12: ['numbering', 'Repetitive 01/02/03 numbering', 3, 'Number only real sequences people follow. Drop section index numbers.'],
  T13: ['eyebrow', 'Tiny uppercase eyebrow', 1, 'Let the heading stand alone, or fold the label into it.'],
  T14: ['dithering', 'Gratuitous dithering or grain', 1, 'Remove noise, grain and halftone overlays that carry no meaning.'],
  T15: ['ascii-filler', 'ASCII filler', 1, 'Remove box-drawing and repeated-symbol decoration.'],
  T16: ['squircles', 'Squircle icon tiles', 3, 'Drop the icon-in-a-tile grid. Use real material or plain inline icons.'],
  T17: ['monospace', 'Excessive monospace', 3, 'Keep monospace for code, tabular data and timestamps.'],
  T18: ['caps-subtitle', 'ALL CAPS subtitle', 1, 'Set subtitles in sentence case.'],
  T19: ['gradient-bg', 'Generic gradient background', 1, 'Use a solid ground, a real photo, or a single-hue tonal shift.'],
  T20: ['period-title', 'Period at the end of a short title', 1, 'Drop the period from short headings.'],
};

// ---------------------------------------------------------------------------
// Browser side. Runs inside the page, so it must stay self-contained.
// ---------------------------------------------------------------------------
function inspect(opts) {
  const MIN = opts.min;
  const SLUGS = opts.slugs;
  const vw = innerWidth, vh = innerHeight;
  const scope = (opts.root && document.querySelector(opts.root)) || document.body;
  const SECTION_SEL = opts.sections ||
    'section,header,footer,aside,article,[data-section],[role="region"],[role="banner"],[role="contentinfo"]';
  const CODE = 'code,pre,kbd,samp,textarea,input,select,script,style,noscript,template';
  const INTERACTIVE = 'a,button,input,select,textarea,label,summary,[role="button"],[role="tab"],[role="option"],[role="switch"],[role="radio"],[role="checkbox"],[role="menuitem"],[role="link"]';
  const TABULAR = 'table,dl,[role="table"],[role="grid"]';

  const cache = new Map();
  const css = (el) => { let c = cache.get(el); if (!c) { c = getComputedStyle(el); cache.set(el, c); } return c; };
  const box = (el) => el.getBoundingClientRect();
  const shown = (el) => {
    const r = box(el);
    // Skip zero-size and screen-reader-only boxes, but keep 1px hairlines and rules.
    if (r.width < 1 || r.height < 0.5 || (r.width <= 2 && r.height <= 2)) return false;
    const c = css(el);
    return c.display !== 'none' && c.visibility !== 'hidden';
  };
  const px = (v) => { const n = parseFloat(v); return Number.isFinite(n) ? n : 0; };
  const ownText = (el) => {
    let t = '';
    for (const n of el.childNodes) if (n.nodeType === 3) t += n.nodeValue;
    return t.replace(/\s+/g, ' ').trim();
  };
  const words = (t) => (t.match(/[\p{L}\p{N}][\p{L}\p{N}'’*-]*/gu) || []);
  const clip = (t, n = 40) => { t = (t || '').replace(/\s+/g, ' ').trim(); return t.length > n ? t.slice(0, n - 1) + '…' : t; };
  const family = (el) => css(el).fontFamily.split(',')[0].replace(/["']/g, '').trim();
  const isMono = (el) => /(^|\s)(mono|monospace|ui-monospace)\b|code|courier|consolas|menlo|monaco|jetbrains|sf mono|fira code|plex mono|space mono|geist mono|roboto mono|source code|ibm plex mono|dm mono|berkeley/i.test(family(el)) || family(el) === 'monospace';
  const tag = (el) => el.tagName.toLowerCase();
  const isHeading = (el) => /^h[1-6]$/.test(tag(el)) || el.getAttribute('role') === 'heading';

  // Colors: exact for rgb()/rgba(), canvas fallback for oklch(), color() and others.
  const cv = document.createElement('canvas'); cv.width = cv.height = 1;
  const cx = cv.getContext('2d', { willReadFrequently: true });
  const colorCache = new Map();
  function rgba(str) {
    if (!str) return null;
    if (colorCache.has(str)) return colorCache.get(str);
    let out = null;
    const m = str.match(/^rgba?\(\s*([\d.]+)[ ,]+([\d.]+)[ ,]+([\d.]+)(?:\s*[,/]\s*([\d.]+%?))?\s*\)$/);
    if (m) {
      let a = m[4] === undefined ? 1 : m[4].endsWith('%') ? parseFloat(m[4]) / 100 : +m[4];
      out = [+m[1], +m[2], +m[3], a];
    } else if (str !== 'transparent' && str !== 'none') {
      cx.clearRect(0, 0, 1, 1); cx.fillStyle = 'rgba(0,0,0,0)'; cx.fillStyle = str; cx.fillRect(0, 0, 1, 1);
      const d = cx.getImageData(0, 0, 1, 1).data;
      out = [d[0], d[1], d[2], d[3] / 255];
    } else out = [0, 0, 0, 0];
    colorCache.set(str, out);
    return out;
  }
  function hsl([r, g, b]) {
    r /= 255; g /= 255; b /= 255;
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2;
    if (mx === mn) return { h: 0, s: 0, l };
    const d = mx - mn;
    const s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn);
    let h = mx === r ? (g - b) / d + (g < b ? 6 : 0) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
    return { h: h * 60, s, l };
  }
  const colorsIn = (s) => (s.match(/(rgba?\([^)]*\)|oklch\([^)]*\)|oklab\([^)]*\)|lab\([^)]*\)|lch\([^)]*\)|color\([^)]*\)|hsla?\([^)]*\)|#[0-9a-f]{3,8}\b)/gi) || []).map(rgba).filter(Boolean);
  function hueSpread(hues) {
    if (hues.length < 2) return 0;
    const s = [...hues].sort((a, b) => a - b);
    let gap = 360 - s[s.length - 1] + s[0];
    for (let i = 1; i < s.length; i++) gap = Math.max(gap, s[i] - s[i - 1]);
    return Math.round(360 - gap);
  }
  function genericGradient(bg) {
    if (!/gradient\(/.test(bg)) return null;
    if (/conic-gradient\(/.test(bg)) return 'conic gradient';
    const radials = (bg.match(/radial-gradient\(/g) || []).length;
    const sat = colorsIn(bg).filter((c) => c[3] >= 0.12).map(hsl).filter((h) => h.s >= 0.3 && h.l > 0.12 && h.l < 0.9);
    const spread = hueSpread(sat.map((h) => h.h));
    if (sat.length >= 2 && spread >= 35) return `multi-hue gradient (${spread}° hue spread)`;
    if (radials >= 2 && sat.length >= 1) return `${radials} stacked radial color blobs`;
    return null;
  }

  // Sections: the outermost landmark blocks inside the scope.
  let sections = [...scope.querySelectorAll(SECTION_SEL)].filter(shown).filter((el) => {
    const up = el.parentElement && el.parentElement.closest(SECTION_SEL);
    return !up || !scope.contains(up) || up === scope;
  });
  if (!sections.length) sections = [...scope.children].filter(shown);
  if (!sections.length) sections = [scope];
  const owner = new Map();
  sections.forEach((s, i) => { owner.set(s, i); for (const el of s.querySelectorAll('*')) owner.set(el, i); });
  const PAGE = sections.length; // bucket for content outside every section
  const label = (s) => {
    if (s === null) return '(outside sections)';
    const h = s.querySelector('h1,h2,h3,[role="heading"]');
    const name = s.id ? '#' + s.id : tag(s) + (typeof s.className === 'string' && s.className.trim() ? '.' + s.className.trim().split(/\s+/)[0] : '');
    return h ? `${name} "${clip(h.innerText, 36)}"` : name;
  };

  // Allowances: data-slop-allow="T17 eyebrow" plus data-slop-reason="why" on the element or an ancestor.
  const norm = (t) => {
    t = t.trim().toLowerCase();
    const m = t.match(/^t(\d{2})/);
    if (m) return 'T' + m[1];
    for (const [id, slug] of Object.entries(SLUGS)) if (slug === t) return id;
    return null;
  };
  const badAllow = new Set();
  const allowCache = new Map();
  function allowed(el) {
    if (allowCache.has(el)) return allowCache.get(el);
    const ids = new Set();
    for (let a = el.closest('[data-slop-allow]'); a; a = a.parentElement && a.parentElement.closest('[data-slop-allow]')) {
      const reason = (a.getAttribute('data-slop-reason') || '').trim();
      const toks = a.getAttribute('data-slop-allow').split(/[\s,]+/).filter(Boolean);
      if (reason.length >= 12) toks.forEach((t) => { const id = norm(t); if (id) ids.add(id); });
      else badAllow.add(`${label(a)} data-slop-allow="${toks.join(' ')}" has no data-slop-reason (12+ chars), so it is ignored`);
    }
    allowCache.set(el, ids);
    return ids;
  }

  // Drawn product UI (a specimen of an app screen) is judged as a mockup (T05, T09, T14, T15, T19),
  // not as page typography. Marked with data-art="ui", or detected when median type is 15px or less
  // and the block is either dense (12+ text nodes, 2.5+ per 100x100px, 2+ drawn chips) or framed
  // (a 12px+ rounded panel with its own ground holding 3+ drawn rows or chips).
  const all = [...scope.querySelectorAll('*')].filter(shown);
  const DRAWN_KEEP = new Set(['T05', 'T09', 'T14', 'T15', 'T19']);
  const drawn = new Set(all.filter((el) => el.matches('[data-art="ui"]')));
  for (const el of all) {
    if (drawn.has(el) || sections.includes(el)) continue;
    const r = box(el);
    const area = r.width * r.height;
    if (area < 30000 || [...drawn].some((d) => d.contains(el))) continue;
    const texts = [...el.querySelectorAll('*')].filter((d) => ownText(d) && shown(d));
    if (texts.length < 8) continue;
    const sizes = texts.map((d) => px(css(d).fontSize)).sort((a, b) => a - b);
    if (sizes[Math.floor(sizes.length / 2)] > 15) continue;
    const chips = [...el.querySelectorAll('span,div,b,i,small,p,li')].filter((d) => {
      if (d.matches(INTERACTIVE) || !shown(d)) return false;
      const b = box(d), c = css(d);
      const filled = rgba(c.backgroundColor)[3] > 0.02 || (c.borderTopStyle !== 'none' && px(c.borderTopWidth) > 0 && c.borderLeftStyle !== 'none');
      const txt = d.innerText.trim();
      return filled && b.height <= 64 && px(c.borderTopLeftRadius) >= 3 && txt.length >= 1 && txt.length <= 60;
    }).length;
    const c0 = css(el);
    // Dense: many small text nodes packed together. Framed: a rounded panel with its own ground.
    const dense = texts.length >= 12 && texts.length / (area / 10000) >= 2.5 && chips >= 2;
    const framed = px(c0.borderTopLeftRadius) >= 12 && area >= 60000 && chips >= 3 &&
      (rgba(c0.backgroundColor)[3] >= 0.6 || c0.backgroundImage !== 'none');
    if (dense || framed) drawn.add(el);
  }
  const drawnCache = new Map();
  const inDrawn = (el) => {
    if (drawnCache.has(el)) return drawnCache.get(el);
    let v = false;
    for (const d of drawn) if (d === el || d.contains(el)) { v = true; break; }
    drawnCache.set(el, v);
    return v;
  };

  const raw = Array.from({ length: PAGE + 1 }, () => ({}));
  const allowedRaw = Array.from({ length: PAGE + 1 }, () => ({}));
  const reasons = Array.from({ length: PAGE + 1 }, () => ({}));
  function hit(el, id, ev, n = 1) {
    if (!DRAWN_KEEP.has(id) && inDrawn(el)) return;
    const i = owner.has(el) ? owner.get(el) : PAGE;
    const bucket = allowed(el).has(id) ? allowedRaw : raw;
    const t = bucket[i][id] || (bucket[i][id] = { n: 0, ev: [] });
    t.n += n;
    if (t.ev.length < 4) t.ev.push(ev);
    if (bucket === allowedRaw) {
      const a = el.closest('[data-slop-allow]');
      if (a) reasons[i][id] = a.getAttribute('data-slop-reason').trim();
    }
  }

  const secText = Array.from({ length: PAGE + 1 }, () => ({ chars: 0, mono: 0 }));
  const colorStacks = Array.from({ length: PAGE + 1 }, () => new Map());
  const veils = Array.from({ length: PAGE + 1 }, () => 0);
  const pillSeen = new Set(), cardSeen = new Set();
  const markers = Array.from({ length: PAGE + 1 }, () => []);
  const smallText = new Set();

  for (const el of all) {
    const c = css(el);
    const r = box(el);
    const t = ownText(el);
    const inCode = !!el.closest('code,pre,kbd,samp');
    const fs = px(c.fontSize);
    const i = owner.has(el) ? owner.get(el) : PAGE;
    const radius = c.borderTopLeftRadius.endsWith('%') ? (parseFloat(c.borderTopLeftRadius) / 100) * Math.min(r.width, r.height) : px(c.borderTopLeftRadius);
    const bgc = rgba(c.backgroundColor);
    const hasBg = bgc[3] > 0.03 || c.backgroundImage !== 'none';
    const borderW = ['Top', 'Right', 'Bottom', 'Left'].map((s) => (c[`border${s}Style`] !== 'none' ? px(c[`border${s}Width`]) : 0));
    const borderA = ['Top', 'Right', 'Bottom', 'Left'].map((s) => rgba(c[`border${s}Color`])[3]);
    const sides = borderW.map((w, k) => w >= 0.5 && borderA[k] >= 0.05);
    const interactive = el.matches(INTERACTIVE) || !!el.closest('a,button,[role="tablist"],[role="radiogroup"],[role="toolbar"],form,nav');

    if (t && !inCode) {
      secText[i].chars += t.length;
      if (fs <= 11) smallText.add(el);
    }

    // T01 pills: short non-interactive capsules.
    if (!interactive && !el.closest(TABULAR) && r.height >= 14 && r.height <= 40 && r.width <= 280 && radius >= r.height / 2 - 1 && (hasBg || sides.every(Boolean))) {
      const txt = el.innerText.trim();
      if (txt.length >= 1 && txt.length <= 32 && !(el.parentElement && pillSeen.has(el.parentElement))) {
        pillSeen.add(el);
        hit(el, 'T01', `"${clip(txt, 20)}"`);
      }
    }

    // T02 italics: partial italic runs inside a block, and accent words in another face.
    if (t && !inCode && /italic|oblique/.test(c.fontStyle) && c.display.startsWith('inline') && words(t).length) {
      const parent = el.parentElement;
      const block = parent && parent.closest('p,h1,h2,h3,h4,h5,h6,li,dd,blockquote,figcaption,[role="heading"],div');
      if (block && !/italic|oblique/.test(css(block).fontStyle) && !el.closest('cite,q,blockquote')) {
        const head = block.closest('h1,h2,h3,h4,[role="heading"]');
        if (head && family(el) !== family(head)) hit(el, 'T02', `accent "${clip(t, 18)}" in ${family(el)} inside a heading set in ${family(head)}`, 3);
        else if (!el.closest('article,[data-prose]')) hit(el, 'T02', `italic run "${clip(t, 18)}"`);
      }
    }

    // T03 Instrument Serif.
    if (t && /instrument serif/i.test(family(el))) hit(el, 'T03', `"${clip(t, 24)}" set in Instrument Serif`);

    // T04 crushed tracking, judged by size.
    if (t && fs > 0 && c.letterSpacing !== 'normal') {
      const ratio = px(c.letterSpacing) / fs;
      const floor = fs >= 24 ? -0.045 : -0.03;
      if (ratio < floor - 0.0005) hit(el, 'T04', `${(ratio).toFixed(3)}em at ${Math.round(fs)}px on "${clip(t, 20)}"`);
    }

    // T05a window chrome dots: three small equal circles in a row.
    const kids = [...el.children].filter(shown);
    for (let k = 0; k + 2 < kids.length; k++) {
      const trio = kids.slice(k, k + 3).map((e) => [e, box(e), css(e)]);
      if (trio.every(([e, b, s]) => b.width >= 6 && b.width <= 16 && Math.abs(b.width - b.height) <= 1 &&
        px(s.borderTopLeftRadius) >= b.width / 2 - 0.5 && rgba(s.backgroundColor)[3] > 0.2 && !ownText(e))) {
        hit(el, 'T05', 'fake window chrome (three traffic-light dots)');
        break;
      }
    }

    // T06 dividers that are not row separators in a real list or table.
    const sec = sections[i];
    const secW = sec ? box(sec).width : vw;
    const oneSide = sides.filter(Boolean).length === 1 && (sides[0] || sides[2]);
    const thinRule = r.height <= 3 && !el.children.length && !t && bgc[3] > 0.05;
    if ((tag(el) === 'hr' || oneSide || thinRule) && r.width >= Math.max(120, secW * 0.4) && el !== sec) {
      const rowish = el.matches('li,tr,td,th,dt,dd,thead,tbody,summary,details') || el.closest(TABULAR) ||
        (t || el.children.length) && el.parentElement && [...el.parentElement.children].filter((s) => s.tagName === el.tagName && s.className === el.className).length >= 3;
      if (!rowish) hit(el, 'T06', tag(el) === 'hr' ? '<hr>' : `${oneSide ? 'single-side border' : 'thin rule'} on ${tag(el)}`);
    }

    // T07 collect translucent colors (text, fills, real borders, element opacity).
    if (!allowed(el).has('T07') && !inDrawn(el)) {
      // Text tones: one ink at many opacities. Fills and hairlines are judged as veils below.
      const add = (col) => {
        if (!col || col[3] <= 0.02 || col[3] >= 0.98) return;
        const key = col.slice(0, 3).map((v) => Math.round(v / 8)).join(',');
        const m = colorStacks[i];
        if (!m.has(key)) m.set(key, new Set());
        m.get(key).add(Math.round(col[3] * 100) / 100);
      };
      const op = +c.opacity;
      const col = rgba(c.color);
      if (t && words(t).length) add(op >= 0.15 && op <= 0.95 && !el.getAnimations().length ? [col[0], col[1], col[2], op * col[3]] : col);
      // Veils: a translucent fill sitting on another translucent fill (glass on glass).
      if (bgc[3] > 0.02 && bgc[3] < 0.6 && r.width >= 60 && r.height >= 24) {
        for (let a = el.parentElement; a && a !== document.body; a = a.parentElement) {
          const ab = rgba(css(a).backgroundColor);
          if (ab[3] >= 0.6) break;
          if (ab[3] > 0.02) { veils[i]++; break; }
        }
      }
    }

    // T08 bordered rounded card containers.
    if (sides.every(Boolean) && radius >= 6 && r.width >= 140 && r.height >= 80 && !el.matches('input,textarea,select,button,table,pre,iframe,img,video,fieldset') &&
      el.innerText.trim().length >= 20 && el !== sec) {
      let a = el.parentElement, nested = false;
      while (a) { if (cardSeen.has(a)) { nested = true; break; } a = a.parentElement; }
      if (!nested) { cardSeen.add(el); hit(el, 'T08', `bordered ${Math.round(radius)}px-radius box "${clip(el.innerText, 22)}"`); }
    }

    // T09 busy diagrams: big inline SVG with many labels, unless it is a real data chart.
    if (tag(el) === 'svg' && r.width >= 160 && r.height >= 120 && !el.closest('[data-art="chart"],button,a')) {
      const texts = el.querySelectorAll('text').length;
      const shapes = el.querySelectorAll('path,rect,circle,ellipse,line,polyline,polygon').length;
      if (texts >= 10 || (texts >= 5 && shapes >= 40)) hit(el, 'T09', `inline diagram with ${texts} labels and ${shapes} shapes`);
    }

    // T11 code breadcrumbs on marketing text.
    if (t && !inCode && /^(\/\/|\/\*|<\/?\s*>|<\/?[A-Za-z][\w.]*\s*\/?>|\$\s+\w|>_|~\/|\{\s*\}|=>\s|#\s+\p{L})/u.test(t)) hit(el, 'T11', `"${clip(t, 24)}"`);

    // T12 zero-padded section numbers, outside real tables.
    if (t && !inCode && !el.closest(TABULAR + ',time') &&
      (/^(\(?0[1-9]\)?[.):]?|\[0[1-9]\]|0[1-9]\s?[\u2013\u2014-]|no\.?\s?0[1-9]|§\s?0?[1-9])$/i.test(t) ||
       (/^0[1-9][.)\s]\s?\p{L}/u.test(t) && t.length <= 40))) {
      markers[i].push(el);
      hit(el, 'T12', `"${clip(t, 20)}"`);
    }

    // T13 tiny uppercase eyebrow sitting above a heading.
    if (t && !inCode && fs <= 14 && t.length >= 2 && t.length <= 40 && words(t).length <= 5 && /\p{L}{2}/u.test(t) &&
      (c.textTransform === 'uppercase' || (t === t.toUpperCase() && /\p{Lu}{3}/u.test(t))) && !isHeading(el) && !interactive) {
      let next = el.nextElementSibling, steps = 0;
      if (!next && el.parentElement && !el.parentElement.matches(SECTION_SEL)) { next = el.parentElement.nextElementSibling; }
      while (next && steps < 2 && !shown(next)) { next = next.nextElementSibling; steps++; }
      const head = next && (isHeading(next) ? next : next.querySelector(':scope > h1, :scope > h2, :scope > h3'));
      if (head && px(css(head).fontSize) >= fs * 1.5) hit(el, 'T13', `"${clip(t, 24)}" above ${tag(head)}`);
    }

    // T14 dithering, grain, halftone.
    const bgi = c.backgroundImage;
    if (bgi !== 'none' && (/feTurbulence|noise|grain|dither|bayer|halftone/i.test(bgi) ||
      (/gradient\(/.test(bgi) && /^\s*[0-4](\.\d+)?px/.test(c.backgroundSize) && c.backgroundRepeat !== 'no-repeat' && r.width >= 24 && r.height >= 24))) {
      hit(el, 'T14', /gradient\(/.test(bgi) && !/noise|grain|dither|turbulence/i.test(bgi) ? `tiny ${c.backgroundSize} repeating pattern` : 'noise or grain texture');
    } else if ((el.matches('img,canvas') && /pixelated|crisp-edges/.test(c.imageRendering)) ||
      (el.matches('canvas,svg,div') && /dither|bayer|grain|noise|halftone/i.test((el.id || '') + ' ' + (typeof el.className === 'string' ? el.className : ''))) ||
      (tag(el) === 'svg' && el.querySelector('feTurbulence') && r.width * r.height > 20000)) {
      hit(el, 'T14', 'dither or noise layer');
    }

    // T15 ASCII filler.
    if (t && !el.closest('code,kbd,samp') && (/[─-▟⠀-⣿]{3,}/.test(t) || /([=_*~+#|/\\<>^-])\1{4,}/.test(t) || /\+[-=]{3,}\+/.test(t))) hit(el, 'T15', `"${clip(t, 24)}"`);

    // T16 squircle icon tiles (and CSS corner-shape).
    const squircle = /squircle|superellipse/.test(c.getPropertyValue('corner-shape') || '') && radius >= r.width * 0.12;
    if (r.width >= 28 && r.width <= 96 && Math.abs(r.width - r.height) <= r.width * 0.12 && (squircle || (radius >= r.width * 0.18 && radius <= r.width * 0.42)) && hasBg && !interactive &&
      (el.querySelector('svg,img,i') || (el.innerText.trim().length > 0 && el.innerText.trim().length <= 2))) hit(el, 'T16', `${Math.round(r.width)}px icon tile, ${Math.round(radius)}px radius`);

    // T17 monospace outside code, tables, timestamps and figures.
    if (t && !inCode && isMono(el)) {
      const tabular = el.closest(TABULAR + ',time,td,th') || /^[\d\s.,:;/$€£%+()#×x-]+(am|pm|ms|s|px|k|m)?$/i.test(t);
      if (!tabular) { secText[i].mono += t.length; hit(el, 'T17', `"${clip(t, 20)}" in ${family(el)}`); }
    }

    // T18 ALL CAPS subtitle or body line (display h1/h2 in caps are allowed).
    if (t && !inCode && !/^h[12]$/.test(tag(el)) && (words(t).length >= 6 || t.length >= 41)) {
      const letters = t.replace(/[^\p{L}]/gu, '');
      if (letters.length >= 12 && (c.textTransform === 'uppercase' || letters === letters.toUpperCase())) hit(el, 'T18', `"${clip(t, 30)}"`);
    }

    // T19 generic gradient backgrounds, blurred blobs, gradient text.
    if (bgi !== 'none' && /gradient\(/.test(bgi)) {
      const g = genericGradient(bgi);
      const secArea = sec ? box(sec).width * box(sec).height : vw * vh;
      const area = r.width * r.height;
      if (g && c.backgroundClip === 'text') hit(el, 'T19', `gradient headline text (${g})`);
      else if (g && (area >= 0.2 * vw * vh || area >= 0.4 * secArea || el === sec)) hit(el, 'T19', g);
    }
    const blur = (c.filter.match(/blur\(([\d.]+)px\)/) || [])[1];
    if (blur && +blur >= 30 && r.width >= 120 && r.height >= 120 && !el.innerText.trim()) {
      const fill = bgc[3] > 0.1 ? hsl(bgc) : null;
      if ((fill && fill.s >= 0.3) || genericGradient(bgi)) hit(el, 'T19', `blurred color blob (${blur}px blur)`);
    }

    // T20 period at the end of a short title.
    if (isHeading(el) || (fs >= 28 && px(c.fontWeight) >= 500 && !c.display.startsWith('inline') && el.matches('p,div,span,strong'))) {
      const full = el.innerText.trim();
      const w = words(full).length;
      if (w >= 1 && w <= 6 && /[^.]\.$/.test(full) && !/\b(inc|co|ltd|llc|st|dr|jr|sr|vs|etc|u\.s)\.$/i.test(full) && !el.parentElement.closest('h1,h2,h3,h4,h5,h6')) {
        hit(el, 'T20', `"${clip(full, 30)}"`);
      }
    }
  }

  // T05b dense miniature UI: a big block holding many tiny text nodes (a drawn screen).
  const coveredMini = new Set();
  for (const el of all) {
    if (coveredMini.has(el) || el.matches(TABULAR + ',nav,footer,pre,form,ul,ol') || sections.includes(el)) continue;
    const r = box(el);
    if (r.width * r.height < 60000) continue;
    let n = 0;
    for (const d of el.querySelectorAll('*')) if (smallText.has(d)) n++;
    if (n >= 25) {
      hit(el, 'T05', `drawn UI block with ${n} tiny text elements`);
      for (const d of el.querySelectorAll('*')) coveredMini.add(d);
    }
  }

  // T10 verbose and redundant copy, per section.
  const FILLER = /\b(seamless(ly)?|elevate[sd]?|unlock(s|ing)?|empower(s|ing)?|leverag(e|es|ing)|cutting[- ]edge|game[- ]chang(er|ing)|next[- ]level|revolutioni[sz]e|supercharge[sd]?|effortless(ly)?|streamline[sd]?|unleash|harness the power|in today'?s (fast[- ]paced|digital)|whether you'?re|look no further|delve|tapestry|it'?s not just|more than just|designed to help|take your .{1,30} to the next level|world[- ]class|best[- ]in[- ]class|state[- ]of[- ]the[- ]art)\b/gi;
  const STOP = new Set('a an and are as at be but by for from has have how in into is it its of on or our so that the their this to we what when where who why will with you your can more than just all get make every'.split(' '));
  const seq = (t) => words(t.toLowerCase()).map((w) => w.replace(/(ing|ed|es|s|ly)$/, '')).filter((w) => w.length >= 4 && !STOP.has(w));
  const content = (t) => new Set(seq(t));
  const pairs = (t) => t.split(/[.!?;:]+/).flatMap((part) => { const a = seq(part); return a.slice(1).map((w, k) => a[k] + ' ' + w); });
  sections.forEach((s, i) => {
    if (allowed(s).has('T10')) return;
    const text = s.innerText || '';
    const filler = [...new Set((text.match(FILLER) || []).map((f) => f.toLowerCase()))];
    if (filler.length >= 2) hit(s, 'T10', `filler words: ${filler.slice(0, 4).join(', ')}`);
    const prose = s.matches('article,[data-prose]') || s.querySelector('[data-prose]');
    if (prose) return;
    for (const h of s.querySelectorAll('h1,h2,h3')) {
      let lead = h.nextElementSibling;
      if (!lead || tag(lead) !== 'p') lead = h.parentElement && [...h.parentElement.querySelectorAll(':scope > p')].find((p) => p.compareDocumentPosition(h) & Node.DOCUMENT_POSITION_PRECEDING);
      if (!lead) continue;
      // A restating lead restates at once, so only its first sentence is compared.
      const first = (lead.innerText.match(/^[^.!?]*[.!?]?/) || [''])[0];
      const hw = content(h.innerText), lw = content(first);
      const hp = pairs(h.innerText), lp = new Set(pairs(first));
      if (hw.size >= 3 && hp.length) {
        const echo = [...hw].filter((w) => lw.has(w)).length / hw.size;
        const pairEcho = hp.filter((x) => lp.has(x)).length / hp.length;
        if (echo >= 0.6 && pairEcho >= 0.5) { hit(s, 'T10', `lead repeats the heading "${clip(h.innerText, 28)}"`); break; }
      }
    }
    const paras = [...s.querySelectorAll('p')].filter((p) => shown(p) && !p.closest('nav,li,table,figcaption,' + CODE) && !inDrawn(p));
    const n = paras.reduce((a, p) => a + words(p.innerText).length, 0);
    if (paras.length >= 4 && n >= 150 && n / paras.length < 45) hit(s, 'T10', `${n} words across ${paras.length} short paragraphs`);
  });

  // T07 decide. A clean ramp (Apple's label colors: 1, .6, .3) passes. Mud is one ink at four or
  // more text opacities, three where two sit 0.05 or less apart, or three glass-on-glass veils.
  colorStacks.forEach((m, i) => {
    let why = '';
    for (const set of m.values()) {
      const a = [...set].sort((x, y) => x - y);
      const near = a.some((v, k) => k && Math.round((v - a[k - 1]) * 100) <= 5);
      if (a.length >= 4 || (a.length === 3 && near)) { why = `one ink at ${a.length} text opacities (${a.join(', ')})`; break; }
    }
    if (!why && veils[i] >= 3) why = `${veils[i]} translucent fills stacked on translucent fills`;
    if (why) { const t = raw[i].T07 || (raw[i].T07 = { n: 0, ev: [] }); t.n += 1; t.ev.push(why); }
  });

  // T12 page pattern: numbered sections across the page count even when each has one marker.
  const numbered = markers.map((m) => m.length).filter((n) => n > 0).length;
  if (numbered >= 3) markers.forEach((m, i) => { if (m.length && raw[i].T12 && raw[i].T12.n < MIN.T12) { raw[i].T12.n = MIN.T12; raw[i].T12.ev.push(`page numbers ${numbered} sections`); } });

  // T17 share: monospace above 30% of a section's text also counts.
  secText.forEach((s, i) => { if (raw[i].T17 && s.chars > 0 && s.mono / s.chars > 0.3 && raw[i].T17.n >= 2) raw[i].T17.n = Math.max(raw[i].T17.n, MIN.T17); });

  // T19 page background: a generic gradient on html or body shows through transparent sections.
  for (const el of [document.documentElement, document.body]) {
    const g = genericGradient(css(el).backgroundImage);
    if (!g) continue;
    sections.forEach((s, i) => {
      const sc = css(s);
      if (rgba(sc.backgroundColor)[3] < 0.5 && sc.backgroundImage === 'none') hit(s, 'T19', `page background: ${g}`);
    });
  }

  const out = sections.map((s, i) => ({ label: label(s), raw: raw[i], allowed: allowedRaw[i], reasons: reasons[i] }));
  if (Object.keys(raw[PAGE]).length || Object.keys(allowedRaw[PAGE]).length) out.push({ label: label(null), raw: raw[PAGE], allowed: allowedRaw[PAGE], reasons: reasons[PAGE] });
  return { width: vw, scanned: all.length, sections: out, notes: [...badAllow] };
}

// ---------------------------------------------------------------------------
// Node side.
// ---------------------------------------------------------------------------
export function score(res, { threshold = 3 } = {}) {
  const sections = res.sections.map((s) => {
    const fired = Object.keys(TELLS).filter((id) => s.raw[id] && s.raw[id].n >= TELLS[id][2]);
    const allowed = Object.keys(TELLS).filter((id) => s.allowed[id] && s.allowed[id].n >= TELLS[id][2] && !fired.includes(id));
    const status = fired.length >= threshold ? 'FAIL' : fired.length === threshold - 1 ? 'WARN' : 'ok';
    return {
      label: s.label, status, tells: fired,
      evidence: Object.fromEntries(fired.map((id) => [id, s.raw[id].ev])),
      allowed: Object.fromEntries(allowed.map((id) => [id, s.reasons[id] || ''])),
    };
  });
  const pageTells = [...new Set(sections.flatMap((s) => s.tells))].sort();
  const fails = sections.filter((s) => s.status === 'FAIL').length;
  const warns = sections.filter((s) => s.status === 'WARN').length;
  const spread = pageTells.length >= 6;
  const verdict = fails ? 'FAIL' : warns || spread ? 'WARN' : 'PASS';
  return { verdict, threshold, fails, warns, spread, pageTells, sections, notes: res.notes, scanned: res.scanned, width: res.width };
}

export function toUrl(target) {
  if (/^(https?|file):/.test(target)) return target;
  const p = path.resolve(target);
  if (!fs.existsSync(p)) throw new Error(`not found: ${target}`);
  return pathToFileURL(p).href;
}

export async function launch() {
  const require = createRequire(process.env.PUPPETEER_FROM || path.join(process.cwd(), 'package.json'));
  const puppeteer = require('puppeteer-core');
  return puppeteer.launch({
    executablePath: process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    headless: true,
    args: ['--no-first-run', '--disable-background-networking', '--disable-sync'],
  });
}

export async function check(browser, target, opts = {}) {
  const url = toUrl(target);
  const width = opts.width || 1440;
  const page = await browser.newPage();
  try {
    await page.setViewport({ width, height: 900, deviceScaleFactor: 1 });
    // Reduced motion settles scroll reveals, so text is judged at rest.
    await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]);
    await page.goto(url, { waitUntil: 'networkidle2', timeout: 45000 });
    await page.evaluate(async () => {
      for (let y = 0; y < document.documentElement.scrollHeight; y += innerHeight * 0.8) { scrollTo(0, y); await new Promise((r) => setTimeout(r, 60)); }
      scrollTo(0, 0);
    });
    await new Promise((r) => setTimeout(r, 400));
    const res = await page.evaluate(inspect, {
      root: opts.root || '', sections: opts.sections || '',
      min: Object.fromEntries(Object.entries(TELLS).map(([id, t]) => [id, t[2]])),
      slugs: Object.fromEntries(Object.entries(TELLS).map(([id, t]) => [id, t[0]])),
    });
    return { target, url, ...score(res, opts) };
  } finally {
    await page.close();
  }
}

export function format(r) {
  const lines = [`slop-tells ${VERSION}  ${r.target}  ${r.width}px  threshold ${r.threshold}  (${r.scanned} elements)`];
  for (const s of r.sections) {
    const names = s.tells.map((id) => `${id} ${TELLS[id][0]}`).join(', ');
    lines.push(`${s.status === 'ok' ? 'ok  ' : s.status}  ${s.label}  ${s.tells.length} tell${s.tells.length === 1 ? '' : 's'}${names ? ': ' + names : ''}`);
    if (s.status !== 'ok') for (const id of s.tells) lines.push(`        ${id} ${TELLS[id][1]}: ${s.evidence[id].join(' | ')}`);
    for (const [id, why] of Object.entries(s.allowed)) lines.push(`        ${id} ${TELLS[id][0]} allowed: ${why}`);
  }
  for (const n of r.notes) lines.push(`note  ${n}`);
  const fixes = [...new Set(r.sections.filter((s) => s.status !== 'ok').flatMap((s) => s.tells))];
  for (const id of fixes) lines.push(`fix   ${id} ${TELLS[id][0]}: ${TELLS[id][3]}`);
  lines.push(`VERDICT ${r.verdict}  ${r.fails} failing, ${r.warns} warning of ${r.sections.length} sections; page tells (${r.pageTells.length}): ${r.pageTells.join(' ') || 'none'}${r.spread ? '  (6+ distinct tells across the page)' : ''}`);
  return lines.join('\n');
}

async function main() {
  const args = process.argv.slice(2);
  const flags = new Set(['--strict', '--json', '--help', '-h']);
  const valued = ['--width', '--threshold', '--root', '--sections'];
  const opt = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
  const targets = args.filter((a, i) => !a.startsWith('--') && !flags.has(a) && !valued.includes(args[i - 1]));
  if (!targets.length || args.includes('--help') || args.includes('-h')) {
    console.error('usage: slop-tells.mjs <url|file.html> [...] [--width 1440] [--threshold 3] [--root sel] [--sections sel] [--strict] [--json]');
    process.exit(2);
  }
  const opts = { width: +opt('--width', 1440), threshold: +opt('--threshold', 3), root: opt('--root', ''), sections: opt('--sections', '') };
  let browser;
  try {
    browser = await launch();
    const results = await Promise.all(targets.map((t) => check(browser, t, opts)));
    if (args.includes('--json')) console.log(JSON.stringify(results.length === 1 ? results[0] : results, null, 2));
    else console.log(results.map(format).join('\n\n'));
    const bad = results.some((r) => r.verdict === 'FAIL' || (args.includes('--strict') && r.verdict === 'WARN'));
    process.exitCode = bad ? 1 : 0;
  } catch (e) {
    console.error(`slop-tells: ${e.message}`);
    process.exitCode = 2;
  } finally {
    await browser?.close();
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
