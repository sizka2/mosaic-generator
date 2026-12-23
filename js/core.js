const R = 1024;
const $ = id => document.getElementById(id);
const cv = $('cv'), ctx = cv.getContext('2d');
const PALETTE = ['#1f5fc4','#6fa8dc','#2aa6a1','#5f8f2e','#a6c34a','#f1c232','#d9921b','#e0662a','#b8322a','#8e3b6e','#f4f1ea','#1d1d24'];
const DEF_BLANK = '#f3f0e8', DEF_GROUT = '#a39b8f', DEF_WIRE = '#5a5862';
let BLANK = [243, 240, 232], GROUT = [163, 155, 143], WIRE = [90, 88, 98];

const SIZE_DEF = [0.9, 5.1]; // default shape sizes, in pieces across
/* ---------- seeded randomness ---------- */
function hashStr(str) {
  let h = 1779033703 ^ str.length;
  for (let i = 0; i < str.length; i++) { h = Math.imul(h ^ str.charCodeAt(i), 3432918353); h = h << 13 | h >>> 19; }
  h = Math.imul(h ^ h >>> 16, 2246822507); h = Math.imul(h ^ h >>> 13, 3266489909);
  return (h ^ h >>> 16) >>> 0;
}
function mulberry(a) {
  return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
}
function makeNoise(rng) {
  const P = new Uint16Array(512), V = new Float32Array(256);
  for (let i = 0; i < 256; i++) { P[i] = i; V[i] = rng() * 2 - 1; }
  for (let i = 255; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); const t = P[i]; P[i] = P[j]; P[j] = t; }
  for (let i = 0; i < 256; i++) P[i + 256] = P[i];
  return (x, y) => {
    const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi, X = xi & 255, Y = yi & 255;
    const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
    const a = V[P[P[X] + Y]], b = V[P[P[X + 1] + Y]], c = V[P[P[X] + Y + 1]], d = V[P[P[X + 1] + Y + 1]];
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
  };
}
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

let M = null;       
let cols = null;     // Int32Array per tile: packed rgb, with the piece's lustre above it (see lustreOf), or -1
let img = null;

// Waves: smooth curves from one edge of the canvas to another through three inner points.
// Control points per wave: [[x, y] x 5], first and last on the edge (or the rim of a round canvas).
// Lines are drawn by hand and share the waves' list (M.waveCtl, after the generated waves) and all their
// machinery. A straight line has just two points, its ends, which may be anywhere on the canvas. A free line has
// free: true, any number of points, closed: true for a loop, and corners: the points where it turns sharply.
const drawn = w => !!w.free || w.pts.length === 2;

const cloneWaves = w => w.map(q => ({ pts: q.pts.map(p => p.slice()), alive: q.alive, ...(q.free ? { free: true, closed: !!q.closed, corners: [...(q.corners || [])] } : {}) }));

/* ---------- colour ---------- */
function hexToRgb(h) { const n = parseInt(h.slice(1), 16); return [n >> 16 & 255, n >> 8 & 255, n & 255]; }
function rgbToHsv(r, g, b) {
  r /= 255; g /= 255; b /= 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
  let h = 0;
  if (d) { if (mx === r) h = ((g - b) / d) % 6; else if (mx === g) h = (b - r) / d + 2; else h = (r - g) / d + 4; h *= 60; if (h < 0) h += 360; }
  return [h, mx ? d / mx : 0, mx];
}
function hsvToRgb(h, s, v) {
  const f = n => { const k = (n + h / 60) % 6; return v - v * s * Math.max(0, Math.min(k, 4 - k, 1)); };
  return [Math.round(f(5) * 255), Math.round(f(3) * 255), Math.round(f(1) * 255)];
}
const clamp01 = x => Math.min(1, Math.max(0, x));
function variedColour(base) {
  const [h0, s0, v0] = rgbToHsv(...hexToRgb(base || st.col));
  const j = () => Math.random() * 2 - 1;
  const h = ((h0 + j() * st.hv) % 360 + 360) % 360, s = clamp01(s0 + j() * st.sv / 100), v = clamp01(v0 + j() * st.vv / 100);
  const [r, g, b] = hsvToRgb(h, s, v);
  return r << 16 | g << 8 | b;
}
// A painted piece's lustre, 0 to 100, sits in bits 24-30 of its colour as lustre + 1, so it is undone, saved and merged
// along with it. 0 there (colours saved before lustre, or painted in tapestry, which has none) means the usual 50.
const lustreOf = c => c < 0 || !(c >> 24) ? 50 : Math.min(100, (c >> 24) - 1);
const variedLustre = () => Math.round(Math.min(100, Math.max(0, st.lustre + (Math.random() * 2 - 1) * st.lv)));
const paintColour = () => variedColour() | (st.style === 'tapestry' ? 0 : variedLustre() + 1 << 24);
const toHex = c => '#' + (c >>> 0 & 0xffffff).toString(16).padStart(6, '0');

/* ---------- state ---------- */
const st = {
  seed: 'trencadis', n: 700, shape: 'organic', canvas: 'square', fillGaps: true,
  circles: 0, crescents: 0, squares: 0, triangles: 0, waves: 0, breaks: 0, sizes: null, squareUpright: false, overlap: false, overlapAmt: 50,
  tool: 'brush', size: 0, col: '#1f5fc4', lustre: 50, lv: 0, hv: 8, sv: 10, vv: 12,
  style: 'ceramic', blank: DEF_BLANK, grout: DEF_GROUT, wire: DEF_WIRE, bloom: 45, irid: 50, gleam: 40, outline: 100, geoOutline: 100,
  hideVerts: false, hideLineVerts: false, hideOutlines: false, snap: true
};
const SIZE_KINDS = ['circle', 'crescent', 'square', 'triangle'];
const defSizes = () => Object.fromEntries(SIZE_KINDS.map(k => [k, SIZE_DEF.slice()]));
const SHAPES = ['circles', 'crescents', 'squares', 'triangles', 'waves', 'breaks'];
let undoS = [], redoS = [];
let edits = []; // applied pattern edits, replayed after generating so they survive a reload
const KEY = 'mosaic-generator-v1';

const TIPS = {
  brush: 'Click or drag to colour pieces',
  bucket: 'Click an uncoloured piece to fill its region',
  erase: 'Click or drag to remove colour',
  edit: 'Drag dots to reshape pieces · rings move shapes · squares bend waves and lines · Shift-drag resizes free lines and shapes',
  move: 'Drag a wave, line or shape by its outline',
  line: 'Drag from one end of the line to the other',
  free: 'Draw a line of any shape · end near the start to close it',
  ellipse: 'Drag from corner to corner · snaps to a circle',
  rect: 'Drag from corner to corner · snaps to a square',
  merge: 'Click a region enclosed by lines to make it one piece'
};
const BOX = { ellipse: 'Circle', rect: 'Square' }; // tools dragged from corner to corner, and what each snaps to
// the Geometry view is simply where these tools live; everything else belongs to the Canvas view
const isGeo = () => ['edit', 'move', 'line', 'free', 'ellipse', 'rect', 'merge'].includes(st.tool);
