// Draws every card (dark and light) into cards/ and writes ../README.md.
import { createHash } from 'node:crypto';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import * as icons from 'simple-icons';
import sharp from 'sharp';
import subsetFont from 'subset-font';

const here = (p) => new URL(p, import.meta.url);
const json = async (p) => JSON.parse(await readFile(here(p), 'utf8'));
const data = await json('data/github.json').catch(() => {
  console.error('No data yet: run "npm run fetch" first.');
  process.exit(1);
});
// The font only has Latin letters, so emoji and other symbols are dropped from account text.
const clean = (t) => String(t ?? '').replace(/[^\u0020-\u007e\u00a0-\u00ff\u2013\u2014\u2018\u2019\u201c\u201d\u2026]/g, ' ').replace(/\s+/g, ' ').trim();
const cut = (t, n) => (t.length <= n ? t : `${t.slice(0, n - 3).replace(/[\s,.:;-]+\S*$/, '')}...`);
// First sentence of a description, prefixed with the project name unless it already starts with it.
const headline = (p) => {
  const first = clean(p.description).split(/ - |[.!?](?:\s|$)/)[0].trim();
  return !first ? p.name : first.toLowerCase().startsWith(p.name.toLowerCase()) ? first : `${p.name}: ${first}`;
};
const month = (d) => new Date(d).toLocaleDateString('en-US', { month: 'short', year: 'numeric', timeZone: 'UTC' });
const { theme: themeName, photo = { file: 'avatar.jpg', crop: { x: 0, y: 0, size: 1 } } } = await json('config.json');
const place = [data.company, data.location].map(clean).filter(Boolean).join(', ');
const cfg = {
  theme: themeName,
  photo,
  username: data.login,
  name: clean(data.name),
  role: clean(data.bio) || clean(data.status) || data.login,
  location: place || `github.com/${data.login}`,
  about: [
    ...(clean(data.status) ? [{ message: clean(data.status), date: 'now' }] : []),
    ...data.recent.map((p) => ({ message: headline(p), date: month(p.date) })),
    { message: 'init: joined GitHub', date: month(data.createdAt) },
  ],
  projects: data.projects.map((p) => ({ ...p, description: clean(p.description), tags: p.tags.map(clean).filter(Boolean) })),
  links: data.links.map((l) => ({ ...l, label: clean(l.label) || l.url })),
};

// ---------- colours: sq goes from empty to full ----------
const THEMES = {
  // duo: gradient (left to right) for the emblem, the name and the footer bar
  neon: {
    emblem: 'glitch',
    dark: { card: '#0D0820', border: '#2C1D57', text: '#F7F2FF', dim: '#A99BCB', duo: ['#19E3FF', '#9A5BFF', '#FF2E93'], crown: '#E9FBFF', sq: ['#1B1338', '#432083', '#7430D0', '#B04CFF', '#FF7AD9'] },
    light: { card: '#F8F5FE', border: '#DACFF3', text: '#180B33', dim: '#645682', duo: ['#0089AD', '#7A35D6', '#D1006B'], crown: '#4A1596', sq: ['#E9E2F8', '#CDB8F2', '#A277E6', '#7A35D6', '#4A1596'] },
  },
  blue: {
    dark: { card: '#0A1117', border: '#1B2C39', text: '#F0F8FC', dim: '#8DA3B1', sq: ['#111F29', '#0F3F58', '#14688F', '#23A0D4', '#7AD7FB'] },
    light: { card: '#F2F8FB', border: '#CBDFE9', text: '#0B1A22', dim: '#52697A', sq: ['#DFEBF1', '#B3DBED', '#66B7DA', '#1982B3', '#0B5276'] },
  },
  red: {
    dark: { card: '#140A0B', border: '#2E1A1C', text: '#FBF3EC', dim: '#A98F8B', sq: ['#24100F', '#5A0D12', '#9A1218', '#E1141A', '#FF5A5E'] },
    light: { card: '#FBF3EC', border: '#EAD3CC', text: '#1E0B0C', dim: '#7A5E5A', sq: ['#F1E2DD', '#F7C6BF', '#F08A80', '#E1141A', '#9A0B10'] },
  },
};
const theme = THEMES[cfg.theme] ?? THEMES.blue;

const hex = (c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
const mix = (a, b, t) => '#' + hex(a).map((v, i) => Math.round(v + (hex(b)[i] - v) * t).toString(16).padStart(2, '0')).join('');
const ramp = (c, t) => {
  const p = Math.min(Math.max(t, 0), 1) * 4;
  const i = Math.min(Math.floor(p), 3);
  return mix(c.sq[i], c.sq[i + 1], p - i);
};
const blend = ([a, b, d], t) => (t < 0.5 ? mix(a, b, t * 2) : mix(b, d, t * 2 - 1));
const luma = (c) => hex(c).reduce((s, v, i) => s + (v / 255) ** 2.2 * [0.2126, 0.7152, 0.0722][i], 0);
const contrast = (a, b) => (Math.max(luma(a), luma(b)) + 0.05) / (Math.min(luma(a), luma(b)) + 0.05);

// ---------- helpers ----------
const esc = (s) => String(s).replace(/[&<>"']/g, (m) => `&#${m.charCodeAt(0)};`);
const r1 = (n) => Math.round(n * 10) / 10;
const fmt = (n) => n.toLocaleString('en-US');
function random(seed) {
  let a = createHash('sha256').update(seed).digest().readUInt32LE(0);
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const FONTS = {};
for (const w of [400, 700]) {
  FONTS[w] = await readFile(here(`node_modules/@fontsource/jetbrains-mono/files/jetbrains-mono-latin-${w}-normal.woff2`));
}

// One SVG card. Elements rest in their finished state; animation only hides and
// rebuilds them, so the card is complete wherever motion is off.
class Card {
  constructor(w, h, c, { loop = 12, title, frame = true }) {
    Object.assign(this, { w, h, c, loop, title, frame, out: [], css: new Map(), chars: { 400: new Set(), 700: new Set() }, defs: '' });
  }
  add(...s) { this.out.push(...s); return this; }
  // kind: how it arrives. at: seconds into the loop.
  anim(kind, at, dur = 0.35) {
    const pct = (s) => r1((s / this.loop) * 100);
    const start = pct(at), end = pct(at + dur), key = `${kind}${Math.round(start * 10)}`;
    if (!this.css.has(key)) {
      const hidden = { f: '', p: 'transform:scale(.2);', d: 'transform:translateY(-70px);', x: 'transform:scaleX(0);', l: 'transform:translateX(-14px);' }[kind];
      const shown = hidden ? 'transform:none;' : '';
      this.css.set(key, `@keyframes ${key}{0%,${start}%{opacity:0;${hidden}}${end}%,94%{opacity:1;${shown}}97%,100%{opacity:0;${shown}}}.${key}{animation:${key} ${this.loop}s ease-out infinite}`);
    }
    return key;
  }
  raw(name, frames, extra = '') {
    this.css.set(name, `@keyframes ${name}{${frames}}.${name}{animation:${name} ${this.loop}s ease-out infinite;${extra}}`);
    return name;
  }
  text(x, y, s, { size = 22, bold = false, fill = this.c.text, anchor = '', cls = '' } = {}) {
    const w = bold ? 700 : 400;
    for (const ch of String(s)) this.chars[w].add(ch);
    return `<text x="${r1(x)}" y="${r1(y)}" font-size="${size}"${bold ? ' font-weight="700"' : ''} fill="${fill}"${anchor && ` text-anchor="${anchor}"`}${cls && ` class="${cls}"`}>${esc(s)}</text>`;
  }
  heading(name, cmd) {
    this.add(`<rect x="40" y="36" width="16" height="16" rx="4" fill="${this.c.sq[3]}"/>`, this.text(70, 52, name, { bold: true, size: 24 }), this.text(70 + name.length * 14.4 + 18, 52, cmd, { size: 20, fill: this.c.dim }));
  }
  async svg() {
    let faces = '';
    for (const w of [400, 700]) {
      if (!this.chars[w].size) continue;
      const font = await subsetFont(FONTS[w], [...this.chars[w]].sort().join(''), { targetFormat: 'woff2' });
      faces += `@font-face{font-family:JBM;font-weight:${w};src:url(data:font/woff2;base64,${font.toString('base64')}) format('woff2')}`;
    }
    const { w, h, c } = this;
    const frame = this.frame ? `<rect x="1" y="1" width="${w - 2}" height="${h - 2}" rx="16" fill="${c.card}" stroke="${c.border}" stroke-width="2"/>` : '';
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" role="img" aria-label="${esc(this.title)}"><title>${esc(this.title)}</title><style>${faces}text{font-family:JBM,ui-monospace,Menlo,Consolas,monospace;font-variant-ligatures:none;white-space:pre}[class]{transform-box:fill-box;transform-origin:center}${[...this.css.values()].join('')}@media(prefers-reduced-motion:reduce){*{animation:none!important}}</style><defs>${this.defs}</defs>${frame}${this.out.join('')}</svg>\n`;
  }
}

// ---------- header ----------
const PIXEL = {
  A: '01110100011000111111100011000110001', B: '11110100011000111110100011000111110', C: '01110100011000010000100001000101110',
  D: '11110100011000110001100011000111110', E: '11111100001000011110100001000011111', F: '1111110000100001111010000100001000 0'.replace(' ', ''),
  G: '01110100011000010111100011000101110', H: '10001100011000111111100011000110001', I: '1111100100001000010000100001001 1111'.replace(' ', ''),
  J: '0011100010000100001000010100100110 0'.replace(' ', ''), K: '1000110010101001100010100100101000 1'.replace(' ', ''), L: '1000010000100001000010000100001111 1'.replace(' ', ''),
  M: '1000111011101011010110001100011000 1'.replace(' ', ''), N: '1000111001101011001110001100011000 1'.replace(' ', ''), O: '0111010001100011000110001100010111 0'.replace(' ', ''),
  P: '1111010001100011111010000100001000 0'.replace(' ', ''), Q: '0111010001100011000110101100100110 1'.replace(' ', ''), R: '1111010001100011111010100100101000 1'.replace(' ', ''),
  S: '0111110000100000111000001000011111 0'.replace(' ', ''), T: '1111100100001000010000100001000010 0'.replace(' ', ''), U: '1000110001100011000110001100010111 0'.replace(' ', ''),
  V: '1000110001100011000110001010100010 0'.replace(' ', ''), W: '1000110001100011010110101110111000 1'.replace(' ', ''), X: '1000110001010100010001010100011000 1'.replace(' ', ''),
  Y: '1000110001010100010000100001000010 0'.replace(' ', ''), Z: '1111100001000100010001000100001111 1'.replace(' ', ''),
  0: '0111010001100111010111001100010111 0'.replace(' ', ''), 1: '0010001100001000010000100001000111 0'.replace(' ', ''), 2: '0111010001000010001000100010001111 1'.replace(' ', ''),
  3: '1111100010001000001000001100010111 0'.replace(' ', ''), 4: '0001000110010101001011111000100001 0'.replace(' ', ''), 5: '1111110000111100000100001100010111 0'.replace(' ', ''),
  6: '0011001000100001111010001100010111 0'.replace(' ', ''), 7: '1111100001000100010001000010000100 0'.replace(' ', ''), 8: '0111010001100010111010001100010111 0'.replace(' ', ''),
  9: '0111010001100010111100001000100110 0'.replace(' ', ''), '-': '0000000000000001111100000000000000 0'.replace(' ', ''), ' ': '0'.repeat(35),
};

// Original emblem: </> in a glitching neon ring, under a small crown. Tones above 1 are the crown.
function glitch(N) {
  const rnd = random('glitch');
  const seg = (x, y, [x1, y1, x2, y2]) => {
    const t = Math.min(1, Math.max(0, ((x - x1) * (x2 - x1) + (y - y1) * (y2 - y1)) / ((x2 - x1) ** 2 + (y2 - y1) ** 2)));
    return Math.hypot(x - x1 - t * (x2 - x1), y - y1 - t * (y2 - y1));
  };
  const sign = [[12.5, 17, 7, 22.5], [7, 22.5, 12.5, 28], [21.8, 15, 17.2, 30], [26.5, 17, 32, 22.5], [32, 22.5, 26.5, 28]];
  const pts = [[12, 7], [10, 1], [15, 4], [19.5, 0], [24, 4], [29, 1], [27, 7], [12, 7]];
  const crown = pts.slice(1).map((p, i) => [...pts[i], ...p]);
  // some rows of the ring slip sideways
  const slip = Array(N).fill(0);
  for (const [y, n, d] of [[12, 1, -2], [15, 2, 2], [20, 1, 3], [24, 2, -3], [29, 1, 2], [32, 2, -2]]) for (let j = 0; j < n; j++) slip[y + j] = d;
  const tones = Array.from({ length: N * N }, (_, i) => {
    const x = i % N, y = Math.floor(i / N);
    if (Math.min(...crown.map((l) => seg(x, y, l))) < 0.62) return 2;
    const s = Math.min(...sign.map((l) => seg(x, y, l)));
    if (s < 1.15) return 1;
    const nearCrown = y < 10 && x > 8 && x < 31;
    const ring = nearCrown ? 9 : Math.abs(Math.hypot(x - slip[y] - 19.5, y - 22.5) - 15.6);
    if (ring < 0.95) return 0.84;
    const glow = 0.42 * Math.exp(-Math.min(s - 1.15, ring - 0.5) / 1.3) + (rnd() - 0.5) * 0.08;
    return glow > 0.1 ? glow : 0;
  });
  for (const [x, y, n] of [[0, 14, 3], [1, 25, 2], [36, 13, 4], [37, 21, 3], [35, 30, 4], [1, 33, 4], [33, 8, 3], [3, 9, 3]]) for (let j = 0; j < n; j++) tones[y * N + x + j] = 0.7;
  return { dark: tones, light: tones };
}

// 40x40 tones, 0 (background) to 1. Uses profile/avatar.jpg if it is there,
// otherwise draws the </> sign from the GitHub avatar.
async function portrait() {
  const N = 40;
  const file = await readFile(here(cfg.photo.file)).catch(() => null);
  if (!file && theme.emblem === 'glitch') return glitch(N);
  if (!file) {
    const seg = (x, y, [x1, y1, x2, y2]) => {
      const t = Math.min(1, Math.max(0, ((x - x1) * (x2 - x1) + (y - y1) * (y2 - y1)) / ((x2 - x1) ** 2 + (y2 - y1) ** 2)));
      return Math.hypot(x - x1 - t * (x2 - x1), y - y1 - t * (y2 - y1));
    };
    const lines = [[10, 12.5, 3, 19.5], [3, 19.5, 10, 26.5], [22, 9, 17, 30], [29, 12.5, 36, 19.5], [36, 19.5, 29, 26.5]];
    const rnd = random('emblem');
    const tones = Array.from({ length: N * N }, (_, i) => {
      const x = i % N, y = Math.floor(i / N), d = Math.min(...lines.map((l) => seg(x, y, l)));
      if (d < 1.45) return 1 - ((y - 8) / 23) * 0.36;
      const glow = 0.5 * Math.exp(-(d - 1.45) / 1.9) + (rnd() - 0.5) * 0.12;
      return glow > 0.1 ? glow : 0;
    });
    return { dark: tones, light: tones };
  }
  const img = sharp(file).rotate();
  const { width, height, orientation } = await sharp(file).metadata();
  const [W, H] = orientation >= 5 ? [height, width] : [width, height];
  const side = Math.floor(Math.min(W, H) * cfg.photo.crop.size);
  const left = Math.min(W - side, Math.round(W * cfg.photo.crop.x)), top = Math.min(H - side, Math.round(H * cfg.photo.crop.y));
  const px = await img.extract({ left, top, width: side, height: side }).resize(N, N).removeAlpha().toColourspace('srgb').raw().toBuffer();
  const at = (i) => [px[i * 3], px[i * 3 + 1], px[i * 3 + 2]];
  const bg = [at(0), at(N - 1)].reduce((a, p) => a.map((v, k) => v + p[k] / 2), [0, 0, 0]);
  const lum = Array.from({ length: N * N }, (_, i) => at(i)[0] * 0.3 + at(i)[1] * 0.59 + at(i)[2] * 0.11);
  const sorted = [...lum].sort((a, b) => a - b), lo = sorted[N * N * 0.03 | 0], hi = sorted[N * N * 0.97 | 0];
  const tone = (flip) => lum.map((l, i) => {
    if (Math.hypot(...at(i).map((v, k) => v - bg[k])) < 26) return 0;
    const t = Math.min(1, Math.max(0, (l - lo) / (hi - lo || 1)));
    return 0.16 + 0.84 * (flip ? 1 - t : t);
  });
  return { dark: tone(false), light: tone(true) };
}
const face = await portrait();

function header(c, mode) {
  const k = new Card(1280, 420, c, { loop: 13, title: `${cfg.name}. ${cfg.role}. ${cfg.location}` });
  // portrait
  const N = 40, P = 9;
  k.defs = '<rect id="s" width="7.4" height="7.4" rx="2"/>';
  const groups = new Map();
  let empty = '';
  face[mode].forEach((t, i) => {
    const x = i % N, y = Math.floor(i / N), use = `<use href="#s" x="${30 + x * P}" y="${30 + y * P}"/>`;
    const shade = t > 1 ? 7 : Math.round(t * 6), band = c.duo ? Math.floor(x / 4) : 0;
    if (!shade) { empty += use; return; }
    const wave = Math.floor((x + y) / 4), id = `${wave}|${shade}|${band}`;
    groups.set(id, (groups.get(id) ?? '') + use);
  });
  k.add(`<g fill="${c.sq[0]}">${empty}</g>`);
  for (const [id, uses] of groups) {
    const [wave, shade, band] = id.split('|').map(Number);
    const fill = !c.duo ? ramp(c, shade / 6) : shade === 7 ? c.crown : mix(c.sq[0], blend(c.duo, band / 9), shade / 6);
    k.add(`<g fill="${fill}" class="${k.anim('f', 0.2 + wave * 0.1)}">${uses}</g>`);
  }
  // name
  const letters = [...cfg.name.normalize('NFD').toUpperCase().replace(/[^A-Z0-9 -]/g, '')].slice(0, 8).map((ch) => PIXEL[ch] ?? PIXEL[' ']);
  const cols = letters.length * 6 - 1 + 4, rows = 11;
  const pitch = Math.min(24, 820 / cols), size = r1(pitch * 0.82), rx = r1(pitch * 0.2);
  const x0 = 430, y0 = 30, wide = Math.floor(820 / pitch), pad = Math.floor((wide - cols) / 2) + 2;
  const cell = (x, y, fill, cls = '') => `<rect x="${r1(x0 + x * pitch)}" y="${r1(y0 + y * pitch)}" width="${size}" height="${size}" rx="${rx}" fill="${fill}"${cls && ` class="${cls}"`}/>`;
  const rnd = random(cfg.username);
  const noise = ['', '', ''];
  k.raw('n0', '0%{opacity:0}3%,7%{opacity:1}13%,100%{opacity:0}', 'opacity:0');
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < wide; x++) {
      k.add(cell(x, y, c.sq[0]));
      if (rnd() < 0.42) noise[0] += cell(x, y, c.sq[1 + Math.floor(rnd() ** 1.6 * 4)]);
    }
  }
  k.add(`<g class="n0">${noise[0]}</g>`);
  let shine = '';
  letters.forEach((bits, n) => [...bits].forEach((b, i) => {
    if (b !== '1') return;
    const x = pad + n * 6 + (i % 5), y = 2 + Math.floor(i / 5);
    k.add(cell(x, y, c.duo ? blend(c.duo, (x - pad) / (cols - 5)) : c.sq[3], k.anim('p', 1.3 + (x - pad) * 0.07 + (y - 2) * 0.02, 0.4)));
    const s = r1(((4.6 + (x - pad) * 0.045 + (y - 2) * 0.03) / 13) * 100), id = `s${Math.round(s * 10)}`;
    if (!k.css.has(id)) k.raw(id, `0%,${s}%{opacity:0}${r1(s + 1.6)}%{opacity:1}${r1(s + 6)}%,100%{opacity:0}`, 'opacity:0');
    shine += cell(x, y, mode === 'dark' ? mix(c.sq[4], '#FFFFFF', 0.45) : c.sq[4], id);
  }));
  k.add(shine);
  const ty = y0 + rows * pitch + 46;
  k.add(k.text(x0, ty, cut(cfg.role, 68), { bold: true, size: Math.min(26, Math.floor(820 / (Math.min(cfg.role.length, 68) * 0.6))), cls: k.anim('l', 3.2, 0.5) }));
  k.add(`<g class="${k.anim('l', 3.5, 0.5)}"><rect x="${x0}" y="${ty + 24}" width="14" height="14" rx="4" fill="${c.sq[3]}"/>${k.text(x0 + 26, ty + 38, cut(cfg.location, 60), { size: 21, fill: c.dim })}</g>`);
  return k;
}

// ---------- about ----------
function about(c) {
  const row = 48, n = cfg.about.length, k = new Card(1280, 96 + n * row + 12, c, { title: `About: ${cfg.about.map((a) => `${a.message} (${a.date})`).join('; ')}` });
  k.heading('about', 'git log --graph');
  const y = (i) => 108 + i * row, gap = 0.42;
  for (let i = 0; i < n - 1; i++) k.add(`<rect x="46.5" y="${y(i)}" width="3" height="${row}" fill="${c.sq[2]}" class="${k.anim('f', 0.5 + i * gap)}"/>`);
  cfg.about.forEach((a, i) => {
    const hash = createHash('sha1').update(a.message).digest('hex').slice(0, 7), t = 0.3 + i * gap;
    k.add(i ? `<rect x="40" y="${y(i) - 8}" width="16" height="16" rx="4" fill="${c.sq[3]}" class="${k.anim('p', t)}"/>`
      : `<rect x="39.5" y="${y(0) - 8.5}" width="17" height="17" rx="5" fill="${c.card}" stroke="${c.sq[3]}" stroke-width="4" class="${k.anim('p', t)}"/>`);
    let x = 78, line = k.text(x, y(i) + 7, hash, { size: 21, fill: c.dim });
    x += 8 * 12.6;
    if (!i) { line += k.text(x, y(0) + 7, '(HEAD -> main)', { size: 21, bold: true, fill: c.sq[c === theme.light ? 3 : 4] }); x += 15 * 12.6; }
    line += k.text(x, y(i) + 7, cut(a.message, i ? 72 : 57), { size: 21 }) + k.text(1240, y(i) + 7, a.date, { size: 19, fill: c.dim, anchor: 'end' });
    k.add(`<g class="${k.anim('l', t + 0.08, 0.4)}">${line}</g>`);
  });
  return k;
}

// ---------- icons ----------
const LINE = {
  code: 'M8 7l-5 5 5 5M16 7l5 5-5 5',
  globe: 'M12 3a9 9 0 100 18 9 9 0 000-18zM3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18',
};
function icon(name, x, y, size, c, bg, colour) {
  const si = icons[`si${name[0].toUpperCase()}${name.slice(1)}`], s = r1(size / 24 * 100) / 100;
  if (!si) return `<path transform="translate(${x} ${y}) scale(${s})" d="${LINE[name] ?? LINE.code}" fill="none" stroke="${colour ?? c.sq[3]}" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>`;
  let fill = colour ?? `#${si.hex}`;
  // brand colours that would vanish on the tile are pulled towards the text colour
  for (let t = 0; contrast(fill, bg) < (name === 'javascript' ? 1.2 : luma(bg) > 0.4 ? 2 : 2.6) && t < 1; t += 0.1) fill = mix(`#${si.hex}`, c.text, t);
  return `<path transform="translate(${x} ${y}) scale(${s})" d="${si.path}" fill="${fill}"/>`;
}

// ---------- stack ----------
function stack(c) {
  const list = data.stack.filter((t) => icons[`si${t.icon[0].toUpperCase()}${t.icon.slice(1)}`]).slice(0, 16), rows = Math.ceil(list.length / 8), W = 138, G = 13.7;
  const k = new Card(1280, 88 + rows * (W + G) + 22, c, { title: `Stack: ${list.map((s) => s.name).join(', ')}` });
  k.heading('stack', `ls ~/stack | wc -l  ${list.length}`);
  const tile = mix(c.card, c.sq[0], 0.75);
  list.forEach((s, i) => {
    const x = r1(40 + (i % 8) * (W + G)), y = r1(84 + Math.floor(i / 8) * (W + G));
    k.add(`<g class="${k.anim('x', 0.3 + i * 0.16, 0.4)}"><rect x="${x}" y="${y}" width="${W}" height="${W}" rx="14" fill="${tile}" stroke="${c.border}" stroke-width="1.5"/>${icon(s.icon, x + 45, y + 28, 48, c, tile)}${k.text(x + W / 2, y + 112, s.name, { size: s.name.length > 10 ? 17 : 19, bold: true, anchor: 'middle' })}</g>`);
  });
  return k;
}

// ---------- stats ----------
function stats(c) {
  const items = [['contribs', data.contributions], ['PRs', data.pullRequests], ['issues', data.issues], ['stars', data.stars], ['repos', data.repos]];
  const k = new Card(630, 440, c, { title: `Stats: ${fmt(items[0][1])} contributions in the last year, ${items.slice(1).map(([n, v]) => `${fmt(v)} ${n}`).join(', ')}` });
  k.heading('stats', 'git shortlog -s');
  const max = Math.log10(Math.max(...items.map((i) => i[1])) + 1) || 1, BW = 86, BH = 22, base = 382;
  items.forEach(([name, v], i) => {
    const x = r1(40 + i * 116), n = v > 0 ? Math.max(1, Math.round((Math.log10(v + 1) / max) * 10)) : 0;
    k.add(`<rect x="${x}" y="${base - BH + 2}" width="${BW}" height="18" rx="5" fill="${c.sq[0]}"/>`);
    for (let b = 0; b < n; b++) k.add(`<rect x="${x}" y="${base - (b + 1) * BH + 2}" width="${BW}" height="18" rx="5" fill="${ramp(c, 0.35 + (b / 9) * 0.6)}" class="${k.anim('d', 0.3 + i * 0.25 + b * 0.14, 0.35)}"/>`);
    k.add(k.text(x + BW / 2, base - Math.max(n, 1) * BH - 12, fmt(v), { size: 25, bold: true, anchor: 'middle', cls: k.anim('f', 0.5 + i * 0.25 + n * 0.14) }));
    k.add(k.text(x + BW / 2, base + 30, name, { size: 19, fill: c.dim, anchor: 'middle' }));
  });
  return k;
}

// ---------- languages ----------
function languages(c) {
  const total = Object.values(data.languages).reduce((a, b) => a + b, 0) || 1;
  const all = Object.entries(data.languages).sort((a, b) => b[1] - a[1]).map(([name, v]) => ({ name, p: (v / total) * 100 }));
  const top = all.filter((l) => l.p >= 1).slice(0, 6), rest = 100 - top.reduce((a, l) => a + l.p, 0);
  if (rest >= 0.5) top.push({ name: 'Other', p: rest });
  top.forEach((l) => { l.n = Math.floor(l.p); });
  for (const l of [...top].sort((a, b) => (b.p % 1) - (a.p % 1)).slice(0, Math.max(0, 100 - top.reduce((a, l) => a + l.n, 0)))) l.n++;
  const k = new Card(630, 440, c, { title: `Languages: ${top.map((l) => `${l.name} ${l.n}%`).join(', ')}` });
  k.heading('languages', '1 square = 1%');
  const colour = (i) => ramp(c, 0.97 - (i / Math.max(top.length - 1, 1)) * 0.74), P = 32;
  let q = 0;
  top.forEach((l, i) => {
    for (let j = 0; j < l.n; j++, q++) {
      const x = 40 + (q % 10) * P, y = 88 + Math.floor(q / 10) * P;
      k.add(`<rect x="${x}" y="${y}" width="27" height="27" rx="6" fill="${c.sq[0]}"/><rect x="${x}" y="${y}" width="27" height="27" rx="6" fill="${colour(i)}" class="${k.anim('p', 0.3 + q * 0.03)}"/>`);
    }
    const y = 102 + i * 44;
    k.add(`<g class="${k.anim('f', 0.4 + q * 0.03)}"><rect x="388" y="${y - 14}" width="18" height="18" rx="5" fill="${colour(i)}"/>${k.text(418, y + 2, l.name.slice(0, 10), { size: 20 })}${k.text(590, y + 2, `${l.n}%`, { size: 20, bold: true, anchor: 'end' })}</g>`);
  });
  return k;
}

// ---------- streak ----------
function streak(c) {
  const day = (i) => new Date(Date.parse(`${data.firstDay}T00:00:00Z`) + i * 864e5), lv = [...data.levels].map(Number);
  let best = [0, 0], run = 0;
  lv.forEach((l, i) => { run = l ? run + 1 : 0; if (run > best[1]) best = [i - run + 1, run]; });
  let cur = 0, e = lv.length - 1;
  if (!lv[e]) e--; // today may still be empty
  for (; e >= 0 && lv[e]; e--) cur++;
  const short = (i) => day(i).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
  const range = best[1] ? `${short(best[0])} - ${short(best[0] + best[1] - 1)}` : '-';
  const k = new Card(1280, 300, c, { loop: 13, title: `${fmt(data.contributions)} contributions in the last year. Longest streak ${best[1]} days (${range}). Current streak ${cur} days` });
  k.heading('streak', 'git log --since="1 year ago"');
  const P = 17, off = day(0).getUTCDay(), weeks = Math.ceil((lv.length + off) / 7), X = 40, Y = 112;
  const pos = (i) => [X + Math.floor((i + off) / 7) * P, Y + ((i + off) % 7) * P];
  let month = -1, lastX = -99;
  lv.forEach((_, i) => {
    const d = day(i), [x] = pos(i);
    if (d.getUTCMonth() !== month && d.getUTCDate() <= 7) {
      month = d.getUTCMonth();
      if (x - lastX > 44) { k.add(k.text(x, 98, d.toLocaleDateString('en-US', { month: 'short', timeZone: 'UTC' }), { size: 17, fill: c.dim })); lastX = x; }
    }
  });
  const inBest = (i) => i >= best[0] && i < best[0] + best[1];
  let empty = '';
  const col = Array.from({ length: weeks }, () => ['', '', '', '', '']);
  let lit = '';
  lv.forEach((l, i) => {
    const [x, y] = pos(i), sq = (a) => `<rect x="${x}" y="${y}" width="14" height="14" rx="3.5"${a}/>`;
    empty += sq('');
    if (l) col[Math.floor((i + off) / 7)][l] += sq('');
    if (inBest(i)) lit += `<rect x="${x - 0.5}" y="${y - 0.5}" width="15" height="15" rx="4" fill="${c.sq[4]}" stroke="${c.text}" stroke-width="2" class="${k.anim('p', 3 + (i - best[0]) * Math.min(0.2, 3 / best[1]), 0.4)}"/>`;
  });
  k.add(`<g fill="${c.sq[0]}">${empty}</g>`);
  col.forEach((lvls, w) => {
    const g = lvls.map((s, l) => s && `<g fill="${c.sq[l]}">${s}</g>`).join('');
    if (g) k.add(`<g class="${k.anim('f', 0.3 + w * 0.045)}">${g}</g>`);
  });
  k.add(lit);
  k.add(`<rect x="${X}" y="250" width="14" height="14" rx="3.5" fill="${c.sq[4]}" stroke="${c.text}" stroke-width="2"/>`, k.text(X + 26, 263, `longest streak, ${range}`, { size: 18, fill: c.dim }));
  [[fmt(data.contributions), 'contributions'], [`${best[1]} days`, 'longest streak'], [`${cur} ${cur === 1 ? 'day' : 'days'}`, 'current streak']].forEach(([v, n], i) => {
    const y = 118 + i * 62;
    k.add(`<g class="${k.anim('l', 2.4 + i * 0.3, 0.45)}">${k.text(990, y, v, { size: 30, bold: true })}${k.text(990, y + 24, n, { size: 18, fill: c.dim })}</g>`);
  });
  return k;
}

// ---------- projects ----------
function projectsHead(c) {
  const k = new Card(1280, 88, c, { title: 'Projects' });
  k.heading('projects', 'ls -t ~/code | head -4');
  for (let i = 0; i < 14; i++) k.add(`<rect x="${1000 + i * 17.4}" y="37" width="14" height="14" rx="3.5" fill="${ramp(c, 0.15 + (i / 13) * 0.8)}" class="${k.anim('p', 0.3 + i * 0.1)}"/>`);
  return k;
}
const wrap = (s, n) => s.split(' ').reduce((l, w) => { if ((l.at(-1) + ' ' + w).trim().length <= n) l[l.length - 1] = `${l.at(-1)} ${w}`.trim(); else l.push(w); return l; }, ['']);
const LANG = { JavaScript: '#F1E05A', TypeScript: '#3178C6', 'C++': '#F34B7D', Python: '#3572A5', Astro: '#FF5A03', HTML: '#E34C26', CSS: '#663399', Vue: '#41B883', Go: '#00ADD8', Rust: '#DEA584' };
function project(p, i) {
  return (c) => {
    const k = new Card(630, 264, c, { title: `${p.name}: ${p.description} ${p.language}` });
    const size = Math.min(27, Math.floor(520 / (p.name.length * 0.6)));
    k.add(`<rect x="36" y="38" width="18" height="18" rx="5" fill="${c.sq[3]}" class="${k.anim('p', 0.2 + i * 0.2)}"/>`);
    k.add(k.text(68, 56, p.name, { size, bold: true, cls: k.anim('l', 0.3 + i * 0.2, 0.45) }));
    wrap(cut(p.description, 118), 43).slice(0, 3).forEach((l, j) => k.add(k.text(36, 100 + j * 31, l, { size: 21, fill: c.dim, cls: k.anim('l', 0.6 + i * 0.2 + j * 0.2, 0.45) })));
    let x = 36;
    const y = 226;
    if (p.language) k.add(`<g class="${k.anim('f', 1.2 + i * 0.2)}"><circle cx="${x + 8}" cy="${y - 6}" r="8" fill="${LANG[p.language] ?? c.sq[3]}"/>${k.text(x + 26, y, p.language, { size: 19 })}</g>`);
    if (p.language) x += 26 + p.language.length * 11.4 + 24;
    p.tags.forEach((t, j) => {
      const w = t.length * 10.8 + 24;
      if (x + w > 600) return;
      k.add(`<g class="${k.anim('p', 1.4 + i * 0.2 + j * 0.15)}"><rect x="${r1(x)}" y="${y - 25}" width="${r1(w)}" height="36" rx="9" fill="${c.sq[0]}"/>${k.text(x + w / 2, y - 1, t, { size: 18, anchor: 'middle' })}</g>`);
      x += w + 10;
    });
    return k;
  };
}

// ---------- links, footer ----------
function link(l, i) {
  return (c) => {
    const k = new Card(300, 84, c, { title: `${l.label}: ${l.url}` });
    const size = Math.min(22, Math.floor(196 / (l.label.length * 0.6)));
    k.add(`<g class="${k.anim('p', 0.2 + i * 0.25)}">${icon(l.icon, 28, 27, 30, c, c.card, l.icon === 'github' || l.icon === 'x' ? c.text : undefined)}</g>`, k.text(74, 42 + size * 0.36, l.label, { size, bold: true, cls: k.anim('l', 0.4 + i * 0.25, 0.45) }));
    return k;
  };
}
function footer(c) {
  const k = new Card(1280, 176, c, { loop: 11, title: 'git push origin main. Everything up-to-date' });
  k.add(k.text(40, 56, '$', { size: 23, bold: true, fill: c.sq[3] }), k.text(68, 56, 'git push origin main', { size: 23, bold: true, cls: k.anim('f', 0.1) }));
  for (let i = 0; i < 50; i++) {
    const x = 40 + i * 24.1;
    k.add(`<rect x="${r1(x)}" y="78" width="19" height="19" rx="5" fill="${c.sq[0]}"/><rect x="${r1(x)}" y="78" width="19" height="19" rx="5" fill="${c.duo ? blend(c.duo, i / 49) : ramp(c, 0.3 + (i / 49) * 0.65)}" class="${k.anim('p', 0.6 + i * 0.05)}"/>`);
  }
  k.add(k.text(40, 140, 'Everything up-to-date', { size: 23, cls: k.anim('f', 3.4) }));
  return k;
}

// ---------- write ----------
const full = [['header', header], ['about', about], ['stack', stack], ['stats', stats], ['languages', languages], ['streak', streak], ['projects', projectsHead]];
const cards = [...full, ...cfg.projects.slice(0, 4).map((p, i) => [`project-${i + 1}`, project(p, i)]), ...cfg.links.slice(0, 4).map((l, i) => [`link-${i + 1}`, link(l, i)]), ['footer', footer]];
await rm(here('cards/'), { recursive: true, force: true });
await mkdir(here('cards/'), { recursive: true });
const alt = {};
for (const [name, draw] of cards) {
  for (const mode of ['dark', 'light']) {
    const card = draw(theme[mode], mode);
    alt[name] = card.title;
    await writeFile(here(`cards/${name}-${mode}.svg`), await card.svg());
  }
}
const pic = (name, width) => `<picture><source media="(prefers-color-scheme: dark)" srcset="profile/cards/${name}-dark.svg"><img src="profile/cards/${name}-light.svg" width="${width}" alt="${esc(alt[name])}"></picture>`;
const a = (url, inner) => `<a href="${esc(url)}">${inner}</a>`;
const p = (...items) => `<p align="center">\n${items.map((i) => `  ${i}`).join('\n')}\n</p>\n`;
const pr = cfg.projects.slice(0, 4).map((x, i) => a(x.url, pic(`project-${i + 1}`, '49%')));
await writeFile(here('../README.md'), [
  '<!-- Generated by profile/render.mjs. Everything comes from the GitHub account; profile/config.json only sets the colours. -->\n',
  p(pic('header', '100%')), p(pic('about', '100%')), p(pic('stack', '100%')),
  p(pic('stats', '49%'), pic('languages', '49%')), p(pic('streak', '100%')), p(pic('projects', '100%')),
  ...Array.from({ length: Math.ceil(pr.length / 2) }, (_, i) => p(...pr.slice(i * 2, i * 2 + 2))),
  p(...cfg.links.slice(0, 4).map((l, i) => a(l.url, pic(`link-${i + 1}`, '23%')))), p(pic('footer', '100%')),
].join('\n'));
console.log(`Drew ${cards.length * 2} cards for ${data.login}.`);
