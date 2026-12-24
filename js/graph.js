/* ---------- what follows from the label map ---------- */
// m.pix: each piece's pixels; m.bx0..by1: the box around them
function derive(m) {
  const { T, lab } = m, start = new Int32Array(T + 1);
  for (let i = 0; i < R * R; i++) start[lab[i] + 1]++;
  for (let t = 0; t < T; t++) start[t + 1] += start[t];
  const all = new Int32Array(R * R), fill = start.slice(0, T);
  const bx0 = new Int16Array(T).fill(R), by0 = new Int16Array(T).fill(R), bx1 = new Int16Array(T), by1 = new Int16Array(T);
  for (let y = 0, i = 0; y < R; y++) for (let x = 0; x < R; x++, i++) {
    const t = lab[i]; all[fill[t]++] = i;
    if (x < bx0[t]) bx0[t] = x; if (x > bx1[t]) bx1[t] = x; if (y < by0[t]) by0[t] = y; if (y > by1[t]) by1[t] = y;
  }
  const pix = Array.from({ length: T }, (_, t) => all.subarray(start[t], start[t + 1]));
  Object.assign(m, { pix, bx0, by0, bx1, by1, adj: null, joints: null, nac: null, vary: null, tap: null, shaded: null });
  joinParts(m);
}
// Seamless: which parts of pieces belong together across the edge, worked out from where they meet, because pieces may have
// been merged since. m.mates: the parts of each piece that has several; m.lead: the largest of them; m.shift: how far each
// part lies from the lead's side of the canvas, so that a piece can be measured as a whole
function joinParts(m) {
  m.lead = m.mates = m.shift = null; if (!m.cross) return;
  const { T, lab, pix, cross } = m, met = new Map(), links = Array.from({ length: T }, () => []);
  const meet = (a, b, dx, dy) => { const k = (a * T + b) * 2 + (dx ? 1 : 0), q = met.get(k); if (q) q.n++; else met.set(k, { a, b, dx, dy, n: 1 }); };
  for (let k = 0; k < R; k++) {
    if (cross.y[k]) meet(lab[k * R + R - 1], lab[k * R], R, 0);
    if (cross.x[k]) meet(lab[R * R - R + k], lab[k], 0, R);
  }
  for (const { a, b, dx, dy, n } of met.values()) { // joints may have shifted by a pixel or two at their very end
    if (n < 3 && n < Math.min(pix[a].length, pix[b].length) / 4) continue;
    links[a].push([b, dx, dy]); links[b].push([a, -dx, -dy]);
  }
  m.lead = Int32Array.from({ length: T }, (_, t) => t); m.mates = new Array(T).fill(null); m.shift = new Array(T).fill(null);
  const seen = new Uint8Array(T);
  for (let t = 0; t < T; t++) {
    if (seen[t] || !links[t].length) continue;
    const group = [t], at = new Map([[t, [0, 0]]]); seen[t] = 1;
    for (let k = 0; k < group.length; k++) for (const [u, dx, dy] of links[group[k]]) if (!seen[u]) { const o = at.get(group[k]); seen[u] = 1; at.set(u, [o[0] + dx, o[1] + dy]); group.push(u); }
    if (group.length < 2) continue;
    const lead = group.reduce((a, b) => pix[b].length > pix[a].length ? b : a), o = at.get(lead);
    for (const u of group) { m.lead[u] = lead; m.mates[u] = group; m.shift[u] = [at.get(u)[0] - o[0], at.get(u)[1] - o[1]]; }
  }
}
// the pixel beside pixel i, one step across or down, going round the edges of a seamless canvas (otherwise i itself there)
const stepX = (i, d) => { const x = (i & R - 1) + d; return x >= 0 && x < R ? i + d : M.cross ? i + d - R * d : i; };
const stepY = (i, d) => { const k = i + R * d; return k >= 0 && k < R * R ? k : M.cross ? k - R * R * d : i; };
// the same for a few changed pixels; was: the labels before
function rederive(changed, was) {
  const { lab, pix, bx0, by0, bx1, by1 } = M, tiles = new Set();
  for (const i of changed) {
    const t = lab[i], x = i % R, y = (i / R) | 0; tiles.add(t); tiles.add(was[i]);
    if (x < bx0[t]) bx0[t] = x; if (x > bx1[t]) bx1[t] = x; if (y < by0[t]) by0[t] = y; if (y > by1[t]) by1[t] = y;
  }
  for (const t of tiles) {
    const own = []; let x0 = R, y0 = R, x1 = 0, y1 = 0;
    for (let y = by0[t]; y <= by1[t]; y++) for (let x = bx0[t]; x <= bx1[t]; x++) {
      if (lab[y * R + x] !== t) continue;
      own.push(y * R + x);
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
    }
    pix[t] = Int32Array.from(own); bx0[t] = x0; by0[t] = y0; bx1[t] = x1; by1[t] = y1;
  }
  M.adj = null;
  return tiles;
}
// which pieces touch which
function neighbours() {
  if (M.adj) return M.adj;
  const { T, lab } = M, adj = Array.from({ length: T }, () => new Set());
  const meet = (a, b) => { if (a !== b) { adj[a].add(b); adj[b].add(a); } };
  for (let y = 0; y < R; y++) for (let x = 0; x < R; x++) {
    const i = y * R + x;
    if (x < R - 1) meet(lab[i], lab[i + 1]);
    if (y < R - 1) meet(lab[i], lab[i + R]);
  }
  if (M.cross) for (let k = 0; k < R; k++) { meet(lab[k * R], lab[k * R + R - 1]); meet(lab[k], lab[R * R - R + k]); }
  return (M.adj = adj);
}

/* ---------- distance to the joints ---------- */
// A stretch of pixels per row, from lo to hi; empty where hi < 0
const spans = full => ({ lo: new Int16Array(R).fill(full ? 0 : R), hi: new Int16Array(R).fill(full ? R - 1 : -1) });
const widen = (sp, x, y) => { if (x < sp.lo[y]) sp.lo[y] = x; if (x > sp.hi[y]) sp.hi[y] = x; };
// One of the two sweeps that spread distances over the canvas: from the top left (s = 1) or the bottom right (s = -1).
// Starts from the pixels in todo and goes on only as far as values change, which gives exactly what a sweep over the
// whole canvas would. Returns the changed pixels.
function sweep(src, dst, s, todo) {
  const Q = 1.4142, out = spans();
  let pa = R, pb = -1; // changed in the row before, counted along the sweep like u
  for (let n = 0; n < R; n++) {
    const y = s > 0 ? n : R - 1 - n, row = y * R + (s > 0 ? 0 : R - 1);
    let a = R, b = -1;
    if (todo.hi[y] >= 0) { a = s > 0 ? todo.lo[y] : R - 1 - todo.hi[y]; b = s > 0 ? todo.hi[y] : R - 1 - todo.lo[y]; }
    if (pb >= 0) { a = Math.min(a, Math.max(0, pa - 1)); b = Math.max(b, Math.min(R - 1, pb + 1)); }
    pa = R; pb = -1;
    for (let u = a; u < R && (u <= b || pb === u - 1); u++) {
      const i = row + s * u; let v = src[i];
      if (u > 0) v = Math.min(v, dst[i - s] + 1);
      if (n > 0) {
        const up = i - s * R;
        v = Math.min(v, dst[up] + 1); if (u > 0) v = Math.min(v, dst[up - s] + Q); if (u < R - 1) v = Math.min(v, dst[up + s] + Q);
      }
      v = Math.fround(v);
      if (v !== dst[i]) { dst[i] = v; if (pa === R) pa = u; pb = u; }
    }
    if (pb >= 0) { out.lo[y] = s > 0 ? pa : R - 1 - pb; out.hi[y] = s > 0 ? pb : R - 1 - pa; }
  }
  return out;
}
// Joints along waves and lines are told apart from the rest, so they can have their own thickness.
// bits: 1 = such a joint is on the pixel's right side, 2 = below it
function lineBits() {
  const { lab } = M, bits = new Uint8Array(R * R);
  const ids = new Set(); if (G) for (const p of M.wavePath || []) if (p) for (const id of p.edges) ids.add(id);
  for (const id of ids) {
    const e = G.E[id]; if (e.dead || isBorderEdge(e) || e.f0 === e.f1) continue;
    // pixel sides near the edge that part its two pieces; under a shape the labels are the shape's, so none match
    const p = e.p, { f0, f1 } = e;
    for (let j = 0; j + 3 < p.length; j += 2) {
      const dx = p[j + 2] - p[j], dy = p[j + 3] - p[j + 1], n = Math.max(1, Math.ceil(Math.hypot(dx, dy)));
      for (let k = 0; k <= n; k++) {
        const cx = Math.floor(p[j] + dx * k / n), cy = Math.floor(p[j + 1] + dy * k / n);
        for (let y = Math.max(0, cy - 2); y <= Math.min(R - 1, cy + 2); y++) for (let x = Math.max(0, cx - 2); x <= Math.min(R - 1, cx + 2); x++) {
          const i = y * R + x, l = lab[i], other = l === f0 ? f1 : l === f1 ? f0 : -1;
          if (other < 0) continue;
          if (x < R - 1 && lab[i + 1] === other) bits[i] |= 1;
          if (y < R - 1 && lab[i + R] === other) bits[i] |= 2;
        }
      }
    }
  }
  return bits;
}
// .5 for a pixel beside a joint of the kind asked for (line: 1 or 0), otherwise far away
function jointSeed(lab, bits, line, i) {
  const x = i & R - 1, y = (i / R) | 0, l = lab[i];
  if (!line && (x === 0 || y === 0 || x === R - 1 || y === R - 1)) {
    if (!M.cross) return .5;
    const own = M.lead[l], parts = k => M.lead[lab[k]] !== own;
    if ((x === 0 && parts(i + R - 1)) || (x === R - 1 && parts(i - R + 1)) || (y === 0 && parts(i + R * R - R)) || (y === R - 1 && parts(i - R * R + R))) return .5;
  }
  return (x < R - 1 && lab[i + 1] !== l && (bits[i] & 1) === line) || (x > 0 && lab[i - 1] !== l && (bits[i - 1] & 1) === line)
    || (y < R - 1 && lab[i + R] !== l && bits[i] >> 1 === line) || (y > 0 && lab[i - R] !== l && bits[i - R] >> 1 === line) ? .5 : 1e9;
}
// { seed, half, D }: the pixels beside a joint, the distances after the first sweep (kept for updates), and the distances
function distanceField(bits, line) {
  const F = () => new Float32Array(R * R), f = { line, seed: F(), half: F(), D: F() };
  for (let i = 0; i < R * R; i++) f.seed[i] = jointSeed(M.lab, bits, line, i);
  sweep(f.half, f.D, -1, sweep(f.seed, f.half, 1, spans(true)));
  if (M.cross) { // once more, letting distances in from the opposite edges
    const { D, seed } = f, was = D.slice(), Q = 1.4142;
    const edge = i => { for (const dx of [-1, 0, 1]) for (const dy of [-1, 0, 1]) if (dx || dy) { const k = dy ? stepY(dx ? stepX(i, dx) : i, dy) : stepX(i, dx), v = was[k] + (dx && dy ? Q : 1); if (v < seed[i]) seed[i] = v; } };
    for (let k = 0; k < R; k++) { edge(k); edge(R * R - R + k); edge(k * R); edge(k * R + R - 1); }
    sweep(f.half, D, -1, sweep(seed, f.half, 1, spans(true)));
  }
  return f;
}
function updateField(f, bits, changed) {
  const todo = spans();
  const check = i => { const v = jointSeed(M.lab, bits, f.line, i); if (v !== f.seed[i]) { f.seed[i] = v; widen(todo, i & R - 1, (i / R) | 0); } };
  for (const i of changed) {
    const x = i & R - 1; check(i);
    if (x > 0) check(i - 1); if (x < R - 1) check(i + 1); if (i >= R) check(i - R); if (i < R * R - R) check(i + R);
  }
  return sweep(f.half, f.D, -1, sweep(f.seed, f.half, 1, todo));
}
// { bits, plain, line }: distance fields of the ordinary joints and of those along waves and lines (null until there are any)
function joints() {
  if (M.joints) return M.joints;
  const bits = lineBits();
  return (M.joints = { bits, plain: distanceField(bits, 0), line: bits.some(b => b) ? distanceField(bits, 1) : null });
}

/* ---------- pattern editing ---------- */
// The shard layer (M.base) as a planar graph traced on the pixel-corner lattice: vertices where three
// or more labels meet, edges as polylines between them. An edit changes a few edges and re-rasterises
// only the pieces on either side, so untouched pieces keep their exact pixels and every tile its id.
let G = null;
const GC = 32, GW = Math.ceil(R / GC) + 1; // segment grid for crossing tests
function buildGraph() {
  const W = R + 1, P = W + 1, lab = new Int32Array(P * P).fill(-1); // labels with a rim of -1 around them
  for (let y = 0, i = 0; y < R; y++) for (let x = 0; x < R; x++, i++) if (M.base[i] !== M.out) lab[(y + 1) * P + x + 1] = M.base[i];
  const L = (x, y) => lab[(y + 1) * P + x + 1];
  // hB(X,Y): is there a joint (X,Y)->(X+1,Y), between pixels (X,Y-1) and (X,Y)? vB(X,Y): (X,Y)->(X,Y+1), between (X-1,Y) and (X,Y)?
  const hB = (X, Y) => L(X, Y - 1) !== L(X, Y), vB = (X, Y) => L(X - 1, Y) !== L(X, Y);
  const DX = [1, 0, -1, 0], DY = [0, 1, 0, -1];
  const isB = (X, Y, d) => d === 0 ? hB(X, Y) : d === 1 ? vB(X, Y) : d === 2 ? hB(X - 1, Y) : vB(X, Y - 1);
  const key = (X, Y, d) => d === 0 ? Y * W + X : d === 1 ? W * W + Y * W + X : d === 2 ? Y * W + X - 1 : W * W + (Y - 1) * W + X;
  const seen = new Uint8Array(2 * W * W), vid = new Int32Array(W * W).fill(-1);
  const V = [], E = [];
  const deg = (X, Y) => (isB(X, Y, 0) ? 1 : 0) + (isB(X, Y, 1) ? 1 : 0) + (isB(X, Y, 2) ? 1 : 0) + (isB(X, Y, 3) ? 1 : 0);
  const addV = (X, Y) => { vid[Y * W + X] = V.length; V.push({ x: X, y: Y, e: [], dead: false }); };
  for (let Y = 0; Y <= R; Y++) for (let X = 0; X <= R; X++) {
    const dg = deg(X, Y);
    if (dg >= 3 || (dg === 2 && (X === 0 || X === R) && (Y === 0 || Y === R))) addV(X, Y);
  }
  const trace = (X, Y, d) => {
    const v0 = vid[Y * W + X], p = [X, Y];
    const k0 = key(X, Y, d);
    const f0 = d === 0 ? L(X, Y - 1) : d === 1 ? L(X - 1, Y) : d === 2 ? L(X - 1, Y) : L(X - 1, Y - 1);
    const f1 = d === 0 ? L(X, Y) : d === 1 ? L(X, Y) : d === 2 ? L(X - 1, Y - 1) : L(X, Y - 1);
    seen[k0] = 1;
    let x = X + DX[d], y = Y + DY[d];
    while (vid[y * W + x] < 0) {
      let nd = -1;
      for (let q = 0; q < 4; q++) if (q !== ((d + 2) & 3) && isB(x, y, q) && !seen[key(x, y, q)]) { nd = q; break; }
      if (nd < 0) break;
      if (nd !== d) p.push(x, y);
      d = nd; seen[key(x, y, d)] = 1;
      x += DX[d]; y += DY[d];
    }
    p.push(x, y);
    const id = E.length;
    E.push({ a: v0, b: vid[y * W + x], f0, f1, p: Float64Array.from(p), sm: false, dead: false });
    V[v0].e.push(id); if (vid[y * W + x] !== v0) V[vid[y * W + x]].e.push(id);
  };
  for (let i = 0; i < V.length; i++) {
    const { x, y } = V[i];
    for (let d = 0; d < 4; d++) if (isB(x, y, d) && !seen[key(x, y, d)]) trace(x, y, d);
  }
  // closed loops with no junction (a piece wholly inside another): give each a vertex
  for (let Y = 0; Y <= R; Y++) for (let X = 0; X <= R; X++) for (const d of [0, 1]) {
    if (isB(X, Y, d) && !seen[key(X, Y, d)]) { addV(X, Y); trace(X, Y, d); }
  }
  G = { V, E, FE: Array.from({ length: M.T }, () => new Set()), cells: Array.from({ length: GW * GW }, () => new Set()) };
  E.forEach((e, id) => register(id));
}
const isBorderEdge = e => e.f0 < 0 || e.f1 < 0;
const onBorder = v => v.x === 0 || v.y === 0 || v.x === R || v.y === R;
const isCorner = v => (v.x === 0 || v.x === R) && (v.y === 0 || v.y === R);
function edgeCells(p) {
  const out = new Set();
  for (let i = 0; i + 3 < p.length; i += 2) {
    const c0 = Math.max(0, Math.floor(Math.min(p[i], p[i + 2]) / GC)), c1 = Math.min(GW - 1, Math.floor(Math.max(p[i], p[i + 2]) / GC));
    const r0 = Math.max(0, Math.floor(Math.min(p[i + 1], p[i + 3]) / GC)), r1 = Math.min(GW - 1, Math.floor(Math.max(p[i + 1], p[i + 3]) / GC));
    for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) out.add(r * GW + c);
  }
  return out;
}
function register(id) {
  const e = G.E[id]; if (e.dead) return;
  if (e.f0 >= 0) G.FE[e.f0].add(id); if (e.f1 >= 0) G.FE[e.f1].add(id);
  e.cells = [...edgeCells(e.p)]; for (const c of e.cells) G.cells[c].add(id);
}
function unregister(id) {
  const e = G.E[id]; if (!e || e.dead) return;
  if (e.f0 >= 0) G.FE[e.f0].delete(id); if (e.f1 >= 0) G.FE[e.f1].delete(id);
  for (const c of e.cells || []) G.cells[c].delete(id);
}

// --- geometry helpers ---
const smoothed = new WeakMap(); // the points of a side never change in place, so each is smoothed only once
function smoothPts(p) {
  if (!smoothed.has(p)) smoothed.set(p, smoothSide(p));
  return smoothed.get(p);
}
function smoothSide(p) {
  let q = [p[0], p[1]];
  for (let i = 2; i < p.length; i += 2) { // densify to about one point per pixel
    const x0 = p[i - 2], y0 = p[i - 1], x1 = p[i], y1 = p[i + 1], n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0)));
    for (let k = 1; k <= n; k++) q.push(x0 + (x1 - x0) * k / n, y0 + (y1 - y0) * k / n);
  }
  for (let pass = 0; pass < 4; pass++) {
    const r = q.slice();
    for (let i = 2; i < q.length - 2; i += 2) { r[i] = q[i - 2] * .25 + q[i] * .5 + q[i + 2] * .25; r[i + 1] = q[i - 1] * .25 + q[i + 1] * .5 + q[i + 3] * .25; }
    q = r;
  }
  // Douglas-Peucker
  const n = q.length / 2, keep = new Uint8Array(n); keep[0] = keep[n - 1] = 1;
  const st = [[0, n - 1]];
  while (st.length) {
    const [a, b] = st.pop(); let best = -1, bd = 0.6;
    const ax = q[a * 2], ay = q[a * 2 + 1], dx = q[b * 2] - ax, dy = q[b * 2 + 1] - ay, L2 = dx * dx + dy * dy;
    for (let i = a + 1; i < b; i++) {
      const px = q[i * 2] - ax, py = q[i * 2 + 1] - ay;
      const d = L2 ? Math.abs(px * dy - py * dx) / Math.sqrt(L2) : Math.hypot(px, py);
      if (d > bd) { bd = d; best = i; }
    }
    if (best > 0) { keep[best] = 1; st.push([a, best], [best, b]); }
  }
  const out = []; for (let i = 0; i < n; i++) if (keep[i]) out.push(q[i * 2], q[i * 2 + 1]);
  return Float64Array.from(out);
}
// the similarity transform taking an edge's old endpoints to new ones: it turns and stretches, keeping the curve
function mapPts(p, ax, ay, bx, by) {
  const n = p.length, x0 = p[0], y0 = p[1], x1 = p[n - 2], y1 = p[n - 1], out = new Float64Array(n);
  const dx = x1 - x0, dy = y1 - y0, L2 = dx * dx + dy * dy;
  if (L2 < 1e-9) { for (let i = 0; i < n; i += 2) { out[i] = p[i] + ax - x0; out[i + 1] = p[i + 1] + ay - y0; } }
  else {
    const ex = bx - ax, ey = by - ay, kr = (ex * dx + ey * dy) / L2, ki = (ey * dx - ex * dy) / L2;
    for (let i = 0; i < n; i += 2) { const ux = p[i] - x0, uy = p[i + 1] - y0; out[i] = ax + ux * kr - uy * ki; out[i + 1] = ay + ux * ki + uy * kr; }
  }
  out[0] = ax; out[1] = ay; out[n - 2] = bx; out[n - 1] = by;
  return out;
}
const orient = (ax, ay, bx, by, cx, cy) => (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
function polyCross(p, q, same) {
  for (let i = 0; i + 3 < p.length; i += 2) {
    const ax = p[i], ay = p[i + 1], bx = p[i + 2], by = p[i + 3];
    const mnx = Math.min(ax, bx), mxx = Math.max(ax, bx), mny = Math.min(ay, by), mxy = Math.max(ay, by);
    for (let j = same ? i + 4 : 0; j + 3 < q.length; j += 2) {
      const cx = q[j], cy = q[j + 1], dx = q[j + 2], dy = q[j + 3];
      if (Math.max(cx, dx) < mnx || Math.min(cx, dx) > mxx || Math.max(cy, dy) < mny || Math.min(cy, dy) > mxy) continue;
      const o1 = orient(ax, ay, bx, by, cx, cy), o2 = orient(ax, ay, bx, by, dx, dy);
      if (o1 * o2 >= 0) continue;
      const o3 = orient(cx, cy, dx, dy, ax, ay), o4 = orient(cx, cy, dx, dy, bx, by);
      if (o3 * o4 < 0) return true;
    }
  }
  return false;
}
function segDist(px, py, ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay, L2 = dx * dx + dy * dy;
  const t = L2 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / L2)) : 0;
  return Math.hypot(px - ax - t * dx, py - ay - t * dy);
}
// do the proposed edges (id -> points) cross any other edge, each other, or themselves?
function crosses(edges, exclude) {
  const list = [...edges];
  for (const [id, p] of list) {
    if (polyCross(p, p, true)) return true;
    const cand = new Set();
    for (const c of edgeCells(p)) for (const o of G.cells[c]) if (!exclude.has(o) && !edges.has(o)) cand.add(o);
    for (const o of cand) if (polyCross(p, G.E[o].p, false)) return true;
  }
  for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) if (polyCross(list[i][1], list[j][1], false)) return true;
  return false;
}
// keep a dragged vertex from landing on a line it is not part of
function vertexClear(x, y, exclude) {
  const c = Math.min(GW - 1, Math.floor(x / GC)), r = Math.min(GW - 1, Math.floor(y / GC));
  for (let rr = Math.max(0, r - 1); rr <= Math.min(GW - 1, r + 1); rr++) for (let cc = Math.max(0, c - 1); cc <= Math.min(GW - 1, c + 1); cc++)
    for (const o of G.cells[rr * GW + cc]) {
      if (exclude.has(o)) continue;
      const p = G.E[o].p;
      for (let i = 0; i + 3 < p.length; i += 2) if (segDist(x, y, p[i], p[i + 1], p[i + 2], p[i + 3]) < 1.2) return false;
    }
  return true;
}

// --- rasterising ---
// re-fill pieces F from their edges (even-odd scanlines at pixel centres), only over their own pixels
function rasterFaces(F) {
  const base = M.base, inF = new Uint8Array(M.T), cnt = new Map();
  let x0 = R, y0 = R, x1 = 0, y1 = 0;
  for (const f of F) {
    inF[f] = 1; cnt.set(f, 0);
    for (const id of G.FE[f]) { const p = G.E[id].p; for (let i = 0; i < p.length; i += 2) { x0 = Math.min(x0, p[i]); x1 = Math.max(x1, p[i]); y0 = Math.min(y0, p[i + 1]); y1 = Math.max(y1, p[i + 1]); } }
  }
  x0 = Math.max(0, Math.floor(x0) - 1); y0 = Math.max(0, Math.floor(y0) - 1); x1 = Math.min(R - 1, Math.ceil(x1) + 1); y1 = Math.min(R - 1, Math.ceil(y1) + 1);
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) { const i = y * R + x; if (base[i] >= 0 && inF[base[i]]) base[i] = -2; }
  const xs = [];
  for (const f of F) {
    let fy0 = R, fy1 = 0; const segs = [];
    for (const id of G.FE[f]) { const p = G.E[id].p; for (let i = 0; i + 3 < p.length; i += 2) { segs.push(p[i], p[i + 1], p[i + 2], p[i + 3]); fy0 = Math.min(fy0, p[i + 1], p[i + 3]); fy1 = Math.max(fy1, p[i + 1], p[i + 3]); } }
    for (let y = Math.max(0, Math.floor(fy0)); y <= Math.min(R - 1, Math.ceil(fy1)); y++) {
      const yc = y + .5; xs.length = 0;
      for (let k = 0; k < segs.length; k += 4) {
        const ya = segs[k + 1], yb = segs[k + 3];
        if ((ya > yc) !== (yb > yc)) xs.push(segs[k] + (yc - ya) * (segs[k + 2] - segs[k]) / (yb - ya));
      }
      xs.sort((a, b) => a - b);
      for (let k = 0; k + 1 < xs.length; k += 2) {
        const pa = Math.max(0, Math.ceil(xs[k] - .5)), pb = Math.min(R - 1, Math.ceil(xs[k + 1] - .5) - 1);
        for (let x = pa; x <= pb; x++) { const i = y * R + x; if (base[i] === -2) { base[i] = f; cnt.set(f, cnt.get(f) + 1); } }
      }
    }
  }
  // (spans are half-open, so a pixel centre exactly on a shared line always goes to the piece on its right)
  // anything left over (it should not happen) joins a neighbouring piece
  for (let pass = 0, left = true; left && pass < 8; pass++) {
    left = false;
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const i = y * R + x; if (base[i] !== -2) continue;
      const nb = [x > 0 ? base[i - 1] : -1, x < R - 1 ? base[i + 1] : -1, y > 0 ? base[i - R] : -1, y < R - 1 ? base[i + R] : -1].find(l => l >= 0 && inF[l]);
      if (nb !== undefined) { base[i] = nb; cnt.set(nb, cnt.get(nb) + 1); } else left = true;
    }
  }
  return cnt;
}
// the visible labels: shards, then the live shapes stamped on top
const zOf = (q, k) => q.sp.z === undefined ? k : q.sp.z;
const topZ = () => M.shapes.reduce((m, q, k) => Math.max(m, zOf(q, k)), -1);
function restamp() {
  M.lab.set(M.base);
  const order = M.shapes.map((q, k) => k).sort((a, b) => zOf(M.shapes[a], a) - zOf(M.shapes[b], b)); // back to front
  for (const k of order) {
    const q = M.shapes[k];
    if (!q.alive) continue;
    const c = q.g;
    for (let y = Math.max(0, Math.floor(c.y - c.r)); y <= Math.min(R - 1, Math.ceil(c.y + c.r)); y++)
      for (let x = Math.max(0, Math.floor(c.x - c.r)); x <= Math.min(R - 1, Math.ceil(c.x + c.r)); x++)
        if (c.sd(x + .5, y + .5) < 0) M.lab[y * R + x] = q.tile;
  }
}

// --- edit state snapshots (for undo) ---
function grab(vids, eids, sids) {
  return {
    V: vids.map(id => [id, { ...G.V[id], e: G.V[id].e.slice() }]),
    E: eids.map(id => [id, { ...G.E[id] }]),
    S: sids.map(k => [k, { sp: { ...M.shapes[k].sp }, alive: M.shapes[k].alive }])
  };
}
function applyState(s) {
  const faces = new Set();
  for (const [id, rec] of s.E) {
    const old = G.E[id]; unregister(id); faces.add(old.f0); faces.add(old.f1);
    G.E[id] = { ...rec }; register(id); faces.add(rec.f0); faces.add(rec.f1);
  }
  for (const [id, rec] of s.V) G.V[id] = { ...rec, e: rec.e.slice() };
  for (const [k, rec] of s.S) { const q = M.shapes[k]; q.sp = { ...rec.sp }; q.g = buildShape(q.sp); q.alive = rec.alive; }
  faces.delete(-1);
  return faces.size ? rasterFaces([...faces]) : new Map();
}

// --- operations ---
function planMove(v, x, y) {
  const V0 = G.V[v];
  if (!V0 || V0.dead || isCorner(V0)) return null; // gone, or never made because the step that added it no longer fits
  if (M.round && V0.e.some(id => isBorderEdge(G.E[id]))) return null; // points on the rim of a round canvas stay put
  if (M.seamless && onBorder(V0)) return null; // so do those on the edge of a seamless one, or it would no longer join up
  if (G.waveV && G.waveV.has(v)) return null; // corners on a wave follow the wave
  if (onBorder(V0)) { // slide along the border, between the neighbouring border vertices
    const vert = V0.x === 0 || V0.x === R, at = vert ? V0.y : V0.x;
    let lo = 0, hi = R;
    for (const id of V0.e) { const e = G.E[id]; if (!isBorderEdge(e)) continue; const o = G.V[e.a === v ? e.b : e.a], w = vert ? o.y : o.x; if (w < at) lo = Math.max(lo, w); else hi = Math.min(hi, w); }
    const w = Math.max(lo + 2, Math.min(hi - 2, vert ? y : x));
    if (vert) { x = V0.x; y = w; } else { y = V0.y; x = w; }
  } else { x = Math.max(1, Math.min(R - 1, x)); y = Math.max(1, Math.min(R - 1, y)); }
  const exclude = new Set(V0.e);
  let shown = null; // the smoothed attempt, drawn in red when the move is not allowed
  for (const smooth of [true, false]) {
    const edges = new Map();
    for (const id of V0.e) {
      const e = G.E[id], src = e.sm || isBorderEdge(e) || !smooth ? e.p : smoothPts(e.p);
      const A = e.a === v ? [x, y] : [G.V[e.a].x, G.V[e.a].y], B = e.b === v ? [x, y] : [G.V[e.b].x, G.V[e.b].y];
      edges.set(id, mapPts(src, A[0], A[1], B[0], B[1]));
    }
    if (!crosses(edges, exclude) && vertexClear(x, y, exclude)) return { ok: true, x, y, edges };
    shown = shown || edges;
  }
  return { ok: false, x, y, edges: shown };
}
function opMoveVertex(v, x, y) {
  const pl = planMove(v, x, y); if (!pl || !pl.ok) return null;
  const before = grab([v], G.V[v].e, []);
  const after = grab([v], G.V[v].e, []);
  after.V[0][1].x = pl.x; after.V[0][1].y = pl.y;
  for (const [id, rec] of after.E) { rec.p = pl.edges.get(id); rec.sm = true; }
  applyState(after);
  return { before, after, cmd: ['v', v, pl.x, pl.y] };
}
// delete a vertex: its sides go, and every piece that met there becomes one piece (the largest keeps its id
// and colour). Corners left joining just two sides are dissolved, so the new piece has clean edges.
function opMerge(v) {
  const V0 = G.V[v];
  if (!V0 || V0.dead) return { err: 'That point is gone' };
  if (isCorner(V0)) return { err: 'The corners of the square stay put' };
  if (G.waveV && G.waveV.has(v)) { const n = riderName(v); return { err: `This corner follows a ${n} — drag or delete the ${n}’s squares instead` }; }
  const inner = V0.e.filter(id => !isBorderEdge(G.E[id]));
  const F = new Set(); for (const id of inner) { F.add(G.E[id].f0); F.add(G.E[id].f1); }
  if (F.size < 2) return { err: 'Nothing to merge here' };
  return joinPieces([F], v, ['vd', v]);
}
// remove sides, joining the pieces on either side of each. Waves, lines and the canvas edge stay, and so does a side
// without which a line would have the same piece all round it and vanish.
function opRemoveSides(ids) {
  const group = new Map(), of = f => group.get(f) || new Set([f]), onLine = id => !!G.waveE && G.waveE.has(id);
  for (const id of ids) {
    const e = G.E[id]; if (!e || e.dead || isBorderEdge(e) || onLine(id)) continue;
    let A = of(e.f0), B = of(e.f1); if (A.has(e.f1)) continue;
    if (A.size > B.size) [A, B] = [B, A];
    if ([...A].some(f => [...G.FE[f]].some(i => onLine(i) && (B.has(G.E[i].f0) || B.has(G.E[i].f1))))) continue;
    for (const f of A) B.add(f);
    for (const f of B) group.set(f, B);
  }
  const groups = [...new Set(group.values())]; if (!groups.length) return null;
  const res = joinPieces(groups, -1, ['m', ...ids]); return res.err ? null : res;
}
const EDGE_STAYS = 'Joints that reach the edge stay, so that the mosaic still joins up';
// make each group of pieces one piece; v: a vertex going with them, or -1
function joinPieces(groups, v, cmd) {
  const E2 = new Map(), V2 = new Map();
  const getE = id => { if (!E2.has(id)) E2.set(id, { ...G.E[id] }); return E2.get(id); };
  const getV = id => { if (!V2.has(id)) V2.set(id, { ...G.V[id], e: G.V[id].e.slice() }); return V2.get(id); };
  if (v >= 0) getV(v);
  for (const F of groups) {
    const keep = largest(F);
    for (const f of F) if (f !== keep) for (const id of G.FE[f]) { const r = getE(id); if (r.f0 === f) r.f0 = keep; if (r.f1 === f) r.f1 = keep; }
  }
  if (M.seamless) for (const r of E2.values()) if (!r.dead && r.f0 === r.f1 && (onBorder(G.V[r.a]) || onBorder(G.V[r.b]))) return { err: EDGE_STAYS };
  if (G.waveE) for (const [id, r] of E2) if (r.f0 === r.f1 && G.waveE.has(id)) return { err: 'That would break a wave or line' };
  for (const [id, r] of E2) if (r.f0 === r.f1 && !r.dead) { // now inside the merged piece
    r.dead = true;
    for (const w of [r.a, r.b]) { const vr = getV(w); vr.e = vr.e.filter(x => x !== id); }
  }
  for (const w of [...V2.keys()]) {
    const vr = V2.get(w); if (vr.dead) continue;
    if (!vr.e.length) { vr.dead = true; continue; }
    if (vr.e.length !== 2 || isCorner(vr) || (G.waveV && G.waveV.has(w))) continue;
    const i1 = vr.e[0], i2 = vr.e[1], e1 = getE(i1), e2 = getE(i2);
    if (e1.a === e1.b || e2.a === e2.b || Math.min(e1.f0, e1.f1) !== Math.min(e2.f0, e2.f1) || Math.max(e1.f0, e1.f1) !== Math.max(e2.f0, e2.f1)) continue;
    const rev = p => { const q = new Float64Array(p.length); for (let i = 0; i < p.length; i += 2) { q[i] = p[p.length - 2 - i]; q[i + 1] = p[p.length - 1 - i]; } return q; };
    const p1 = e1.b === w ? e1.p : rev(e1.p), p2 = e2.a === w ? e2.p : rev(e2.p);
    const na = e1.b === w ? e1.a : e1.b, nb = e2.a === w ? e2.b : e2.a;
    const p = new Float64Array(p1.length + p2.length - 2); p.set(p1); p.set(p2.subarray(2), p1.length);
    Object.assign(e1, { p, a: na, b: nb, sm: e1.sm || e2.sm }); e2.dead = true;
    const vb = getV(nb); vb.e = [...new Set(vb.e.map(x => x === i2 ? i1 : x))];
    vr.dead = true; vr.e = [];
  }
  const vids = [...V2.keys()], eids = [...E2.keys()];
  const before = grab(vids, eids, []);
  const after = { V: vids.map(id => [id, V2.get(id)]), E: eids.map(id => [id, E2.get(id)]), S: [] };
  applyState(after);
  return { before, after, cmd };
}
function largest(F) {
  const area = new Map([...F].map(f => [f, 0]));
  let bx0 = R, by0 = R, bx1 = 0, by1 = 0;
  for (const f of F) for (const id of G.FE[f]) { const p = G.E[id].p; for (let i = 0; i < p.length; i += 2) { bx0 = Math.min(bx0, p[i]); bx1 = Math.max(bx1, p[i]); by0 = Math.min(by0, p[i + 1]); by1 = Math.max(by1, p[i + 1]); } }
  for (let y = Math.max(0, Math.floor(by0)); y < Math.min(R, Math.ceil(by1)); y++) for (let x = Math.max(0, Math.floor(bx0)); x < Math.min(R, Math.ceil(bx1)); x++) { const l = M.base[y * R + x]; if (area.has(l)) area.set(l, area.get(l) + 1); }
  let keep = -1; for (const [f, a] of area) if (keep < 0 || a > area.get(keep)) keep = f;
  return keep;
}
function shapeFits(k, x, y) {
  const q = M.shapes[k], r = q.g.r;
  if (x - r < 3 || y - r < 3 || x + r > R - 3 || y + r > R - 3) return false;
  return !(M.round && Math.hypot(x - R / 2, y - R / 2) + r > M.rc - 3);
}
function opMoveShape(k, x, y) {
  if (!M.shapes[k].alive || !shapeFits(k, x, y)) return null;
  const before = grab([], [], [k]), after = grab([], [], [k]);
  after.S[0][1].sp.x = x; after.S[0][1].sp.y = y; after.S[0][1].sp.z = topZ() + 1;
  applyState(after);
  return { before, after, cmd: ['s', k, x, y] };
}
function opDeleteShape(k) {
  if (!M.shapes[k].alive) return null;
  const before = grab([], [], [k]), after = grab([], [], [k]);
  after.S[0][1].alive = false;
  applyState(after);
  return { before, after, cmd: ['sd', k] };
}
function runCmd(c) {
  if (c[0] === 'v') return opMoveVertex(c[1], c[2], c[3]);
  if (c[0] === 'vd') { const r = opMerge(c[1]); return r && !r.err ? r : null; }
  if (c[0] === 'a') { const r = opAddPath(c[1], !!c[2], c.slice(3)); return r.err ? null : r; }
  if (c[0] === 'j') return opJoinSides(c[1]);
  if (c[0] === 'm') return opRemoveSides(c.slice(1));
  if (c[0] === 's') return opMoveShape(c[1], c[2], c[3]);
  if (c[0] === 'sd') return opDeleteShape(c[1]);
  return null;
}
