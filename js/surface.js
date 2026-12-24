/* ---------- surface styles ---------- */
// AL: piece coverage (vs joint), SH: multiplicative light, SP: additive highlight,
// GN: joint brightness, GL: how much a piece glows (bloom source: coloured glass, or the lit streaks of nacre)
// Tapestry stitch grid. Every cell is one stitch. Its main piece (cl) is the one at its centre,
// used for picking; it also holds up to TK pieces (ct/cw) sampled from a footprint reaching about
// one stitch into its neighbours, so colours mix where pieces meet. tStart/tCells list,
// for each piece, the stitches it contributes to, so painting a piece repaints just those.
const STITCH = 6, TK = 4, STITCHES = Math.ceil(R / STITCH), MID = STITCH >> 1;
function tapestry() {
  if (M.tap) return M.tap;
  const C = STITCHES, n = C * C;
  const tp = M.tap = { C, cl: new Int32Array(n), ct: new Int32Array(n * TK), cw: new Float32Array(n * TK), cn: new Uint8Array(n), tc: new Float32Array(M.T * 3) };
  for (let c = 0; c < n; c++) sampleStitch(tp, c);
  indexStitches(tp);
  return tp;
}
const REACH = STITCH * 0.95, FOOT = []; // the footprint: offsets from the centre, with weights
for (const v of [-1, -.5, 0, .5, 1]) for (const u of [-1, -.5, 0, .5, 1]) FOOT.push([u * REACH, v * REACH, Math.exp(-(u * u + v * v) * 1.6)]);
function sampleStitch(tp, c) {
  const { lab } = M, ox = c % tp.C * STITCH + MID, oy = Math.floor(c / tp.C) * STITCH + MID, acc = new Map();
  const at = (x, y) => lab[Math.min(R - 1, Math.max(0, Math.round(y))) * R + Math.min(R - 1, Math.max(0, Math.round(x)))];
  tp.cl[c] = at(ox, oy);
  for (const [dx, dy, w] of FOOT) { const t = at(ox + dx, oy + dy); if (t !== M.out) acc.set(t, (acc.get(t) || 0) + w); }
  const top = [...acc].sort((a, b) => b[1] - a[1]).slice(0, TK), sum = top.reduce((s, e) => s + e[1], 0);
  const kept = top.filter(e => e[1] / sum >= 0.06), ks = kept.reduce((s, e) => s + e[1], 0);
  kept.forEach(([t, w], k) => { tp.ct[c * TK + k] = t; tp.cw[c * TK + k] = w / ks; });
  tp.cn[c] = kept.length;
}
// what follows from the samples: outlines, and which stitches each piece is in
function indexStitches(tp) {
  const { C, cl, ct, cn } = tp, { T } = M, { bits } = joints(), seam = new Uint8Array(C * C);
  // an outline is on one side of each boundary only, so it is a single stitch wide (1: ordinary, 2: wave or line)
  const kind = (cx, cy, right) => { // does the way to the next stitch's centre cross a wave or line joint?
    const c = cy * C + cx; if (M.isShape[cl[c]] || M.isShape[cl[right ? c + 1 : c + C]]) return 1; // a shape's own outline
    const i = Math.min(R - 1, cy * STITCH + MID) * R + Math.min(R - 1, cx * STITCH + MID);
    for (let k = 0; k < STITCH; k++) if (right ? bits[i + k] & 1 : bits[i + k * R] & 2) return 2;
    return 1;
  };
  for (let cy = 0; cy < C; cy++) for (let cx = 0; cx < C; cx++) {
    const c = cy * C + cx, l = cl[c];
    if (cx < C - 1 && cl[c + 1] !== l) seam[c] |= kind(cx, cy, true);
    if (cy < C - 1 && cl[c + C] !== l) seam[c] |= kind(cx, cy, false);
  }
  const tStart = new Int32Array(T + 1);
  for (let c = 0; c < C * C; c++) for (let k = 0; k < cn[c]; k++) tStart[ct[c * TK + k] + 1]++;
  for (let t = 0; t < T; t++) tStart[t + 1] += tStart[t];
  const tCells = new Int32Array(tStart[T]), fill = tStart.slice(0, T);
  const bx0 = new Int16Array(T).fill(R), by0 = new Int16Array(T).fill(R), bx1 = new Int16Array(T), by1 = new Int16Array(T);
  for (let c = 0; c < C * C; c++) for (let k = 0; k < cn[c]; k++) {
    const t = ct[c * TK + k], x0 = (c % C) * STITCH, y0 = Math.floor(c / C) * STITCH;
    tCells[fill[t]++] = c;
    bx0[t] = Math.min(bx0[t], x0); by0[t] = Math.min(by0[t], y0);
    bx1[t] = Math.max(bx1[t], Math.min(R - 1, x0 + STITCH - 1)); by1[t] = Math.max(by1[t], Math.min(R - 1, y0 + STITCH - 1));
  }
  Object.assign(tp, { seam, tStart, tCells, bx0, by0, bx1, by1 });
}
// a piece's yarn colour: dyed wool, a little softer than the paint
function setTapColour(tp, t) {
  const c = colAt(t);
  let r, g, b;
  if (c < 0) [r, g, b] = isGrout(c) ? GROUT : BLANK;
  else {
    const [h, s, v] = rgbToHsv(c >> 16 & 255, c >> 8 & 255, c & 255);
    [r, g, b] = hsvToRgb(h, s * 0.84, v * 0.97);
  }
  tp.tc[t * 3] = r; tp.tc[t * 3 + 1] = g; tp.tc[t * 3 + 2] = b;
}
// one stitch: its pieces' yarns twisted together (diagonal ply bands), half blended, half as fibres
function paintCell(tp, c) {
  const d = img.data, { AL, SH, SP, GN } = M, n = tp.cn[c], o4 = c * TK, tc = tp.tc;
  let ar = 0, ag = 0, ab = 0;
  for (let k = 0; k < n; k++) { const t = tp.ct[o4 + k] * 3, w = tp.cw[o4 + k]; ar += tc[t] * w; ag += tc[t + 1] * w; ab += tc[t + 2] * w; }
  const cx = c % tp.C, cy = Math.floor(c / tp.C), x0 = cx * STITCH, y0 = cy * STITCH;
  const seed = ((cx * 73856093 ^ cy * 19349663) >>> 0) % 997 / 997;
  for (let ly = 0; ly < STITCH && y0 + ly < R; ly++) for (let lx = 0; lx < STITCH && x0 + lx < R; lx++) {
    let r = ar, g = ag, b = ab;
    if (n > 1) {
      const u = (seed + (lx * 0.5 + ly) / 3) % 1;
      let k = 0, cum = tp.cw[o4];
      while (k < n - 1 && u > cum) cum += tp.cw[o4 + ++k];
      const t = tp.ct[o4 + k] * 3;
      r = (r + tc[t]) / 2; g = (g + tc[t + 1]) / 2; b = (b + tc[t + 2]) / 2;
    }
    const i = (y0 + ly) * R + x0 + lx, a = AL[i], sh = SH[i], sp = SP[i], gn = GN[i], o = i * 4, ia = 1 - a;
    d[o] = a * Math.min(255, r * sh + sp) + ia * r * gn;
    d[o + 1] = a * Math.min(255, g * sh + sp) + ia * g * gn;
    d[o + 2] = a * Math.min(255, b * sh + sp) + ia * b * gn;
    d[o + 3] = tp.cl[c] === M.out ? 0 : 255; // a round canvas ends on whole stitches
  }
}
// tapestry outlines come in whole stitches: each kind of seam widened to its own number of them
const MOST = { outline: 4, geoOutline: 6 }; // more would darken the whole canvas
const stitches = k => Math.min(MOST[k], Math.round(st[k] / 100));
function wideSeams(tp) {
  const { C, cl, seam } = tp, out = new Uint8Array(C * C), amt = st.outlineVar / 100, u = amt ? vary().u : null;
  for (const [bit, most] of [[1, stitches('outline')], [2, stitches('geoOutline')]]) {
    if (!most) continue;
    for (let cy = 0; cy < C; cy++) for (let cx = 0; cx < C; cx++) {
      if (!(seam[cy * C + cx] & bit)) continue;
      const n = u ? Math.max(1, Math.round(most * (1 + amt * u[(cy * STITCH + MID) * R + cx * STITCH + MID]))) : most, lo = -Math.floor((n - 1) / 2);
      for (let y = Math.max(0, cy + lo); y < Math.min(C, cy + lo + n); y++) for (let x = Math.max(0, cx + lo); x < Math.min(C, cx + lo + n); x++) {
        const c = y * C + x; if (bit === 1 || !M.isShape[cl[c]]) out[c] = 1; // waves and lines pass under shapes
      }
    }
  }
  return out;
}
// Nacre: every piece is cut from its own bit of shell, with its own grain direction. Per pixel, tint is the
// interference colour (3 factors around 1) and lum the silvery streaks (about -1 to 1). Both depend only on the
// pixel and its label.
function nacre() {
  if (M.nac) return M.nac;
  const { T, lab, out } = M, rng = mulberry(hashStr(st.seed + '/nacre')), { lead, shift } = M, n1 = makeNoise(rng), n2 = makeNoise(rng);
  const tint = new Float32Array(R * R * 3), lum = new Float32Array(R * R);
  const ca = new Float32Array(T), sa = new Float32Array(T), ou = new Float32Array(T), ov = new Float32Array(T), ph = new Float32Array(T);
  for (let t = 0; t < T; t++) { const a = rng() * 6.2832; ca[t] = Math.cos(a); sa[t] = Math.sin(a); ou[t] = rng() * 200; ov[t] = rng() * 200; ph[t] = rng(); }
  if (lead) for (let t = 0; t < T; t++) for (const a of [ca, sa, ou, ov, ph]) if (lead[t] !== t) a[t] = a[lead[t]];
  const f = 1 / Math.min(70, Math.max(26, M.s)); // the pattern follows the piece size, within limits
  const grow = i => {
    const t = lab[i]; let x = i % R, y = (i / R) | 0; if (t === out) return;
    if (shift && shift[t]) { x += shift[t][0]; y += shift[t][1]; }
    const u = (x * ca[t] + y * sa[t]) * f + ou[t], v0 = (y * ca[t] - x * sa[t]) * f + ov[t];
    const swell = n1(u * 0.9, v0 * 0.9), v = v0 + swell * 0.42 + n2(u * 2.1, v0 * 2.1) * 0.1; // growth layers bend gently
    const broad = n2(u * 0.35 + 50, v * 2.2), fine = n1(u * 0.7 + 90, v * 8), hair = n2(u * 1.3 + 20, v * 19);
    lum[i] = broad * 0.55 + fine * 0.4 + hair * 0.22;
    // colours drift across the layers and shift a little from streak to streak
    const p = (ph[t] + v * 0.36 + swell * 0.3 + fine * 0.05) * 6.2832, k = 0.075 + 0.045 * broad;
    tint[i * 3] = 1 + k * Math.cos(p); tint[i * 3 + 1] = 1 + k * 0.8 * Math.cos(p - 2.3); tint[i * 3 + 2] = 1 + k * Math.cos(p - 4.2);
  };
  for (let i = 0; i < R * R; i++) grow(i);
  return (M.nac = { tint, lum, grow });
}
// Outline width variance: how much wider or narrower the outline is at each pixel, from -1 to 1, changing smoothly along
// it. Every piece has its own part of the noise, so the two edges of an outline vary independently.
function vary() {
  if (M.vary) return M.vary;
  const { T, lab, lead } = M, rng = mulberry(hashStr(st.seed + '/width')), n1 = canvasNoise(makeNoise(rng), !!M.cross), n2 = canvasNoise(makeNoise(rng), !!M.cross);
  const u = new Float32Array(R * R), ou = new Float32Array(T), ov = new Float32Array(T), f = 1.6 / M.s;
  for (let t = 0; t < T; t++) { ou[t] = rng() * 200; ov[t] = rng() * 200; } // piece by piece, so that more pieces leave these as they are
  const grow = i => {
    const t = lead ? lead[lab[i]] : lab[i], x = i % R, y = (i / R) | 0;
    u[i] = Math.min(1, Math.max(-1, n1(x, y, f, ou[t], ov[t]) * 1.3 + n2(x, y, f * 2.3, ov[t], ou[t]) * 0.4));
  };
  for (let i = 0; i < R * R; i++) grow(i);
  return (M.vary = { u, grow });
}
// Granite: fine light and dark flecks over the whole canvas, about -1 to 1, for ceramic pieces with extra lustre
function granite() {
  if (M.granite) return M.granite;
  const seam = !!M.cross;
  const rng = mulberry(hashStr(st.seed + '/granite')), n1 = canvasNoise(makeNoise(rng), seam), n2 = canvasNoise(makeNoise(rng), seam), out = new Float32Array(R * R);
  for (let y = 0; y < R; y++) for (let x = 0; x < R; x++) {
    const a = n1(x, y, 0.42), b = n2(x, y, 0.7, 31, -12);
    out[y * R + x] = smooth(0.3, 0.6, a) - smooth(0.25, 0.6, -b) + b * 0.25;
  }
  return (M.granite = out);
}

/* ---------- shading ---------- */
// half the width of ordinary joints (w1) and of those along waves and lines (w2); -0.2: no joint at all
function jointWidths(style) {
  const full = style === 'glass' ? Math.max(1.05, M.gwid * 0.68) : M.gwid, wide = pct => pct ? full * (pct / 100) : -0.2;
  return [wide(st.outline), wide(st.geoOutline)];
}
// M.near: distance to the nearest joint, shifted by how much wider or narrower than w1 that joint is there, so that every
// joint ends at w1. M.wire: the way across that joint, 0 in its middle and 1 at its edge. Looks at the pixels in rows;
// touched(i) is called for each one that changed.
function fitDistances([w1, w2], rows, touched) {
  const { lab, isShape, near, wire } = M, { plain, line } = joints(), amt = st.outlineVar / 100, u = amt ? vary().u : null;
  // the half width at pixel i: never less than a hairline, and on wide joints varying by a part of a piece at most
  const swing = w => amt * Math.min(w, M.s * 0.15), s1 = swing(w1), s2 = swing(w2), least = 0.75;
  const at = (w, s, i) => u && w > 0 ? Math.max(Math.min(w, least), w + s * u[i]) : w;
  for (let y = 0; y < R; y++) for (let i = y * R + rows.lo[y], end = y * R + rows.hi[y]; i <= end; i++) {
    let d = plain.D[i], w = at(w1, s1, i), v = Math.fround(d + (w1 - w));
    if (line && !isShape[lab[i]]) { const h = at(w2, s2, i), q = Math.fround(line.D[i] + (w1 - h)); if (q < v) { v = q; d = line.D[i]; w = h; } } // waves and lines pass under shapes
    const g = Math.fround(Math.max(0, d - 0.5) / Math.max(0.01, w));
    if (v === near[i] && g === wire[i]) continue;
    near[i] = v; wire[i] = g; if (touched) touched(i);
  }
}
const deepest = t => { const { near } = M; let v = 0; for (const u of matesOf(t)) for (const i of M.pix[u]) if (near[i] > v) v = near[i]; return v; };
// where the light through a piece of glass stops growing: over a narrow band near the frame, not the whole piece
const glassBand = (t, w1) => Math.min(Math.max(deepest(t), w1 + 3), w1 + 2 + M.bev * 0.9);
// one function per style: lights pixel i, at distance d from the nearest joint; dot: how far its bevel faces the light
const LIGHT = {
  ceramic([w1]) {
    const { lab, grain, sheen, bev, AL, SH, SP, GN, GL } = M;
    return (i, d, dot) => {
      const rim = 1 - smooth(w1, w1 + bev, d);
      AL[i] = smooth(w1 - .65, w1 + .65, d);
      SH[i] = 1 - 0.1 * rim + 0.09 * rim * dot + sheen[lab[i]] + grain[i];
      SP[i] = Math.max(0, dot) * rim * rim * 42;
      GN[i] = 0.93 + grain[i] * 2.5;
      GL[i] = 0;
    };
  },
  nacre([w1]) {
    const { lab, grain, sheen, bev, AL, SH, SP, GN, GL } = M, { lum } = nacre();
    return (i, d, dot) => {
      const rim = 1 - smooth(w1, w1 + bev, d), l = lum[i];
      AL[i] = smooth(w1 - .65, w1 + .65, d);
      SH[i] = 0.83 + 0.2 * l - 0.08 * rim + 0.1 * rim * dot + sheen[lab[i]] * 0.6 + grain[i] * 0.5;
      SP[i] = 14 + 62 * smooth(0, 0.75, l) + Math.max(0, dot) * rim * rim * 40; // silver light caught by the streaks
      GN[i] = 0.93 + grain[i] * 2.5;
      GL[i] = AL[i] * smooth(-0.05, 0.45, l);
    };
  },
  glass([w1]) {
    const { lab, grain, tex, sheen, bev, wire, band, AL, SH, SP, GN, GL } = M;
    return (i, d, dot) => {
      const g = smooth(w1, band[lab[i]], d), rim = 1 - smooth(w1, w1 + bev * 0.4, d);
      const edge = Math.exp(-(((d - w1 - 1.5) / 1.1) ** 2)); // refracted bright line inside the frame
      AL[i] = smooth(w1 - .55, w1 + .55, d);
      SH[i] = 0.84 + 0.24 * Math.sqrt(g) - 0.05 * rim + tex[i] * 0.08 + sheen[lab[i]] * 0.7;
      SP[i] = edge * (0.3 + 0.7 * Math.max(0, dot)) * 75 + Math.max(0, dot) * rim * 28 + Math.max(0, tex[i] - 0.25) * 60 * g;
      GN[i] = 0.45 + 0.75 * Math.exp(-((wire[i] / 0.45) ** 2)) + grain[i] * 2; // rounded metal wire with a lit spine
      GL[i] = AL[i] * (0.3 + 0.7 * g);
    };
  }
};
function shadeBox(light, x0, y0, x1, y1) {
  const D = M.near;
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
    const i = y * R + x, d = D[i];
    const inner = x > 0 && y > 0 && x < R - 1 && y < R - 1;
    const gx = inner ? D[i + 1] - D[i - 1] : D[stepX(i, 1)] - D[stepX(i, -1)], gy = inner ? D[i + R] - D[i - R] : D[stepY(i, 1)] - D[stepY(i, -1)];
    light(i, d, (gx + gy) * 0.7071 / (Math.hypot(gx, gy) || 1));
  }
}
// Vertical plain weave: every stitch is a vertical warp thread; on alternate (checkerboard) cells
// the warp dips under the weft, so it sits a little lower with a weft line peeking across.
function shadeStitch(tp, c) {
  const { grain, sheen, AL, SH, SP, GN, GL } = M, cx = c % tp.C, cy = Math.floor(c / tp.C), under = (cx + cy) & 1;
  const yarn = (((cx * 73856093 ^ cy * 19349663) >>> 0) % 255 / 255 - .5) * 0.07;
  for (let ly = 0, y = cy * STITCH; ly < STITCH && y < R; ly++, y++) for (let lx = 0, x = cx * STITCH; lx < STITCH && x < R; lx++, x++) {
    const i = y * R + x, fx = (lx + .5) / STITCH, fy = (ly + .5) / STITCH;
    const prof = Math.sin(Math.PI * fx), ends = Math.sin(Math.PI * fy) ** 0.35; // rounded thread; tucked ends separate the stitches
    const weft = under ? Math.exp(-(((fy - .5) / .12) ** 2)) : 0;
    const w = (0.7 + 0.3 * prof) * (0.84 + 0.16 * ends) * (under ? 0.95 : 1) - weft * 0.07 + yarn + grain[i] * 2 + sheen[tp.cl[c]] * 0.4;
    AL[i] = tp.wide[c] ? 0 : 1; // whole-stitch outline, no blending
    SH[i] = w;
    SP[i] = prof ** 8 * ends * 8;
    GN[i] = w * 0.94; // outline stitch: barely darker than the piece
    GL[i] = 0;
  }
}
const lookKey = () => [st.style, st.outline, st.geoOutline, st.outlineVar].join();
function shade(style) {
  M.shaded = lookKey();
  if (style === 'tapestry') {
    const tp = tapestry(); tp.wide = wideSeams(tp);
    for (let c = 0; c < tp.C * tp.C; c++) shadeStitch(tp, c);
    return;
  }
  if (M.lead) { M.sheen0 = M.sheen0 || M.sheen.slice(); for (let t = 0; t < M.T; t++) M.sheen[t] = M.sheen0[M.lead[t]]; }
  const w = jointWidths(style);
  M.near = M.near || new Float32Array(R * R); M.wire = M.wire || new Float32Array(R * R);
  fitDistances(w, spans(true));
  if (style === 'glass') M.band = Float64Array.from({ length: M.T }, (_, t) => glassBand(t, w[0]));
  shadeBox(LIGHT[style](w), 0, 0, R - 1, R - 1);
}
function repaint() { shade(st.style); paintAll(); dirty = [0, 0, R - 1, R - 1]; flush(); }

/* ---------- repainting after an edit ---------- */
// Bring everything up to date with the pieces as they are now, touching only what changed since the last time.
// The result is the same, to the last bit, as derive() and repaint().
function updateSurface() {
  if (M.shaded !== lookKey() || M.cross) { // the shortcuts below stop at the edge of the canvas
    restamp(); derive(M); repaint(); return; }
  const { lab } = M, was = lab.slice(), J = joints(), oldBits = J.bits;
  restamp();
  const bits = J.bits = lineBits();
  const moved = [], changed = []; // pixels with another label; those and the ones with another joint beside them
  for (let i = 0; i < R * R; i++) {
    if (lab[i] !== was[i]) { moved.push(i); changed.push(i); } else if (bits[i] !== oldBits[i]) changed.push(i);
  }
  if (!changed.length) return;
  const tiles = rederive(moved, was);
  const rows = [updateField(J.plain, bits, changed)];
  if (J.line) rows.push(updateField(J.line, bits, changed));
  else if (bits.some(b => b)) { J.line = distanceField(bits, 1); rows.push(spans(true)); }
  for (const p of [M.nac, M.vary]) if (p) for (const i of moved) p.grow(i);
  if (st.style === 'tapestry') updateStitches(moved); else { M.tap = null; updatePixels(moved, tiles, rows); }
  flush();
}
const BLOCK = 32, BLOCKS = R / BLOCK;
function updatePixels(moved, tiles, rows) {
  const { lab, bx0, by0, bx1, by1 } = M, w = jointWidths(st.style), blocks = new Uint8Array(BLOCKS * BLOCKS);
  const mark = (x, y) => { blocks[((y / BLOCK) | 0) * BLOCKS + ((x / BLOCK) | 0)] = 1; };
  const around = i => { // a pixel's light follows from its neighbours' distances too
    const x = i % R, y = (i / R) | 0; tiles.add(lab[i]); mark(x, y);
    mark(Math.max(0, x - 1), y); mark(Math.min(R - 1, x + 1), y); mark(x, Math.max(0, y - 1)); mark(x, Math.min(R - 1, y + 1));
  };
  for (const i of moved) { around(i); for (const sp of rows) widen(sp, i % R, (i / R) | 0); }
  for (const sp of rows) fitDistances(w, sp, around);
  if (st.style === 'glass') for (const t of tiles) {
    const b = glassBand(t, w[0]); if (b === M.band[t]) continue;
    M.band[t] = b;
    for (let y = by0[t]; y <= by1[t] + BLOCK; y += BLOCK) for (let x = bx0[t]; x <= bx1[t] + BLOCK; x += BLOCK) mark(Math.min(x, bx1[t]), Math.min(y, by1[t]));
  }
  const light = LIGHT[st.style](w), repaintTiles = new Set(tiles);
  for (let b = 0; b < blocks.length; b++) {
    if (!blocks[b]) continue;
    const x0 = b % BLOCKS * BLOCK, y0 = Math.floor(b / BLOCKS) * BLOCK;
    shadeBox(light, x0, y0, x0 + BLOCK - 1, y0 + BLOCK - 1);
    let last = -1;
    for (let y = y0; y < y0 + BLOCK; y++) for (let x = x0; x < x0 + BLOCK; x++) { const t = lab[y * R + x]; if (t !== last) repaintTiles.add(last = t); }
  }
  for (const t of repaintTiles) paintTile(t);
}
function updateStitches(moved) {
  const tp = tapestry(), { C } = tp, redo = new Uint8Array(C * C), wide = tp.wide;
  const first = v => Math.max(0, Math.ceil((v - MID - REACH - 1) / STITCH)), last = v => Math.min(C - 1, Math.floor((v - MID + REACH + 1) / STITCH));
  for (const i of moved) {
    const x = i % R, y = (i / R) | 0;
    for (let cy = first(y); cy <= last(y); cy++) for (let cx = first(x); cx <= last(x); cx++) redo[cy * C + cx] = 1;
  }
  for (let c = 0; c < C * C; c++) if (redo[c]) sampleStitch(tp, c);
  indexStitches(tp); tp.wide = wideSeams(tp);
  for (let c = 0; c < C * C; c++) if (redo[c] || tp.wide[c] !== wide[c]) { shadeStitch(tp, c); paintCell(tp, c); }
  dirty = [0, 0, R - 1, R - 1];
}

/* ---------- rendering ---------- */
const base = document.createElement('canvas'), bctx = base.getContext('2d');
const glowC = document.createElement('canvas'), gctx = glowC.getContext('2d');
const b1 = document.createElement('canvas'), b1x = b1.getContext('2d');
const b2 = document.createElement('canvas'), b2x = b2.getContext('2d');
base.width = base.height = glowC.width = glowC.height = R;
b1.width = b1.height = 256; b2.width = b2.height = 64;
let glowImg = null;
function paintTile(t) {
  if (st.hideOutlines || isGeo()) geoLayer.stale = true; // even for a piece too small to own a stitch
  if (st.style === 'tapestry') {
    const tp = tapestry(); setTapColour(tp, t);
    for (let k = tp.tStart[t]; k < tp.tStart[t + 1]; k++) paintCell(tp, tp.tCells[k]);
    grow(t); return;
  }
  const c = colAt(t), d = img.data, glass = st.style === 'glass';
  let r, g, b;
  if (c < 0) [r, g, b] = BLANK; else { r = c >> 16 & 255; g = c >> 8 & 255; b = c & 255; }
  if (glass) { // light through glass: a touch more saturated and brighter
    const [h, s, v] = rgbToHsv(r, g, b);
    [r, g, b] = hsvToRgb(h, Math.min(1, s * 1.15), Math.min(1, v * 1.1 + 0.03));
  }
  const m = lustreOf(c) / 50, dull = Math.min(1, m), film = Math.max(0, m - 1); // 50: the style's own look; below it duller; above it glass glows more under an iridescent film, and ceramic gets a faint white shine and granite flecks
  if (st.style === 'nacre') { paintNacre(t, r, g, b, m); grow(t); return; }
  const tint = film && glass ? nacre().tint : null, stone = film && !glass ? granite() : null, { tex } = M;
  const J = glass ? WIRE : GROUT;
  const { AL, SH, SP, GN, GL, alpha } = M, gd = glowImg.data, out = t === M.out, bare = out || isGrout(c);
  const plate = glass && isGrout(c), { grain } = M; // a piece turned to metal is flat, without the wires' lit spine
  for (const i of M.pix[t]) {
    const a = bare ? 0 : AL[i], sh = SH[i], sp = SP[i] * dull, gn = plate ? 0.6 + grain[i] * 2 : GN[i], o = i * 4, ia = 1 - a;
    let pr = r * sh + sp, pg = g * sh + sp, pb = b * sh + sp;
    if (tint) { // the film tints the piece and lays a little coloured light on it, which is what shows on dark pieces
      const k = film * 2.2, tr = tint[i * 3] - 1, tg = tint[i * 3 + 1] - 1, tb = tint[i * 3 + 2] - 1;
      pr = pr * (1 + k * tr) + film * (14 + 170 * tr); pg = pg * (1 + k * tg) + film * (14 + 170 * tg); pb = pb * (1 + k * tb) + film * (14 + 170 * tb);
    }
    if (stone) { const w = film * (stone[i] * 9 + 5 + 13 * smooth(-0.1, 0.5, tex[i]) + sp * 0.5); pr += w; pg += w; pb += w; }
    d[o] = a * Math.min(255, Math.max(0, pr)) + ia * J[0] * gn;
    d[o + 1] = a * Math.min(255, Math.max(0, pg)) + ia * J[1] * gn;
    d[o + 2] = a * Math.min(255, Math.max(0, pb)) + ia * J[2] * gn;
    d[o + 3] = alpha ? alpha[i] : 255;
    if (glass) { const gl = c < 0 || out ? 0 : GL[i] * m; gd[o] = r * gl; gd[o + 1] = g * gl; gd[o + 2] = b * gl; gd[o + 3] = 255; }
  }
  grow(t);
}
// the colour lies under a silvery film: slightly greyed, tinted by the interference colours, which show most in the light
function paintNacre(t, r, g, b, lustre) {
  const { AL, SH, SP, GN, GL, alpha } = M, { tint } = nacre(), d = img.data, gd = glowImg.data, out = t === M.out || isGrout(colAt(t));
  const q = st.irid / 50 * lustre, dull = 0.4 + 0.6 * Math.min(1, lustre); // 50%: the tint as it comes
  const y = (r * 0.3 + g * 0.59 + b * 0.11) * 0.9 + 22, m = 0.16;
  r += (y - r) * m; g += (y - g) * m; b += (y - b) * m;
  for (const i of M.pix[t]) {
    const a = out ? 0 : AL[i], sh = SH[i], sp = SP[i] * dull, gn = GN[i], o = i * 4, ia = 1 - a;
    const tr = 1 + q * (tint[i * 3] - 1), tg = 1 + q * (tint[i * 3 + 1] - 1), tb = 1 + q * (tint[i * 3 + 2] - 1), gl = out ? 0 : GL[i] * lustre;
    // screen the light on, so pale pieces keep their streaks and colours instead of clipping to white
    const R1 = Math.min(255, r * sh * tr), G1 = Math.min(255, g * sh * tg), B1 = Math.min(255, b * sh * tb);
    d[o] = a * (R1 + (255 - R1) * Math.min(1, sp * tr ** 4 / 255)) + ia * GROUT[0] * gn;
    d[o + 1] = a * (G1 + (255 - G1) * Math.min(1, sp * tg ** 4 / 255)) + ia * GROUT[1] * gn;
    d[o + 2] = a * (B1 + (255 - B1) * Math.min(1, sp * tb ** 4 / 255)) + ia * GROUT[2] * gn;
    d[o + 3] = alpha ? alpha[i] : 255;
    gd[o] = (d[o] * 0.7 + 76) * gl; gd[o + 1] = (d[o + 1] * 0.7 + 76) * gl; gd[o + 2] = (d[o + 2] * 0.7 + 76) * gl; gd[o + 3] = 255; // the gleam is part silver
  }
}
// The vividness of each piece from grey to amber, instead of the mosaic; only to look at, never saved
let showVivid = false;
function vividMap() {
  const c = document.createElement('canvas'); c.width = c.height = R;
  const x = c.getContext('2d'), im = x.createImageData(R, R), px = new Uint32Array(im.data.buffer), { lab, AL, alpha } = M;
  const of = Array.from({ length: M.T }, (_, t) => { const v = colAt(t), k = vividOf(v) / 100; return v < 0 ? null : [92 + 163 * k, 98 + 86 * k, 110 - 78 * k]; });
  for (let i = 0; i < R * R; i++) {
    const t = lab[i], q = t === M.out ? null : of[t], a = AL ? AL[i] : 1, d = q ? [0, 1, 2].map(j => 26 + (q[j] - 26) * a) : [44, 46, 54];
    px[i] = ((alpha ? alpha[i] : 255) << 24 | d[2] << 16 | d[1] << 8 | d[0]) >>> 0;
  }
  x.putImageData(im, 0, 0); return c;
}
const bloomPct = () => st.style === 'glass' ? st.bloom : st.style === 'nacre' ? st.gleam : 0;
function compose(plain) {
  ctx.globalCompositeOperation = 'copy'; ctx.globalAlpha = 1;
  if (showVivid && !plain && st.style !== 'tapestry') { ctx.drawImage(vividMap(), 0, 0); ctx.globalCompositeOperation = 'source-over'; return; }
  ctx.drawImage(base, 0, 0);
  if (bloomPct() > 0) {
    // bloom: shrink the light coming off the pieces, then spread it back over the canvas
    const k = bloomPct() / 100, near = st.style === 'nacre' ? 0.95 : 0.45, far = st.style === 'nacre' ? 0.75 : 0.6; // only streaks shine on nacre, so they need more
    b1x.globalCompositeOperation = 'copy'; b1x.imageSmoothingQuality = 'high'; b1x.drawImage(glowC, 0, 0, 256, 256);
    b2x.globalCompositeOperation = 'copy'; b2x.imageSmoothingQuality = 'high'; b2x.drawImage(b1, 0, 0, 64, 64);
    ctx.imageSmoothingQuality = 'high';
    ctx.globalCompositeOperation = 'screen';
    const spread = c => { // seamless: the light also spreads across the edges
      if (!M.cross) { ctx.drawImage(c, 0, 0, R, R); return; }
      const n = c.width, w = document.createElement('canvas'); w.width = w.height = n + 8;
      const x = w.getContext('2d'); for (const dy of [-n, 0, n]) for (const dx of [-n, 0, n]) x.drawImage(c, dx + 4, dy + 4);
      ctx.drawImage(w, 4, 4, n, n, 0, 0, R, R);
    };
    ctx.globalAlpha = near * k; spread(b1);
    ctx.globalAlpha = far * k; spread(b2);
    // the light layers are opaque: keep them off the clear corners of a round canvas
    if (M.round) { ctx.globalCompositeOperation = 'destination-in'; ctx.globalAlpha = 1; ctx.drawImage(base, 0, 0); }
  }
  ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1;
}
let dirty = null, raf = 0;
function grow(t) {
  const B = st.style === 'tapestry' ? tapestry() : M;
  const x0 = B.bx0[t], y0 = B.by0[t], x1 = B.bx1[t], y1 = B.by1[t];
  if (x1 < x0) return; // piece too small to own a stitch
  if (!dirty) dirty = [x0, y0, x1, y1];
  else { dirty[0] = Math.min(dirty[0], x0); dirty[1] = Math.min(dirty[1], y0); dirty[2] = Math.max(dirty[2], x1); dirty[3] = Math.max(dirty[3], y1); }
  if (!raf) raf = requestAnimationFrame(flush);
}
function flush() {
  raf = 0; if (!dirty) return;
  const [x0, y0, x1, y1] = dirty; dirty = null;
  bctx.putImageData(img, 0, 0, x0, y0, x1 - x0 + 1, y1 - y0 + 1);
  if (st.style === 'glass' || st.style === 'nacre') gctx.putImageData(glowImg, 0, 0, x0, y0, x1 - x0 + 1, y1 - y0 + 1);
  compose();
  if (st.hideOutlines || isGeo()) { geoLayer.stale = true; if (isGeo()) drawOverlay(); } // its flat colours follow, also when painting in the Canvas view
}
function paintAll() {
  if (st.style === 'tapestry') { // every stitch once, after all yarn colours are known
    const tp = tapestry();
    for (let t = 0; t < M.T; t++) setTapColour(tp, t);
    for (let c = 0; c < tp.C * tp.C; c++) paintCell(tp, c);
    dirty = [0, 0, R - 1, R - 1]; if (!raf) raf = requestAnimationFrame(flush);
    return;
  }
  for (let t = 0; t < M.T; t++) paintTile(t);
}
