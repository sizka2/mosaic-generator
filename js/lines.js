function clampIn(x, y, round, m) {
  if (round) {
    const RC = R / 2 - 2, dx = x - R / 2, dy = y - R / 2, d = Math.hypot(dx, dy), lim = RC - m;
    return d > lim ? [R / 2 + dx / d * lim, R / 2 + dy / d * lim] : [x, y];
  }
  return [Math.max(m, Math.min(R - m, x)), Math.max(m, Math.min(R - m, y))];
}
// nearest point on the canvas edge (square border or round rim)
function toEdge(x, y, round) {
  if (round) { const RC = R / 2 - 2, a = Math.atan2(y - R / 2, x - R / 2); return [R / 2 + RC * Math.cos(a), R / 2 + RC * Math.sin(a)]; }
  x = Math.max(0, Math.min(R, x)); y = Math.max(0, Math.min(R, y));
  const d = [y, R - x, R - y, x], s = d.indexOf(Math.min(...d));
  return s === 0 ? [x, 0] : s === 1 ? [R, y] : s === 2 ? [x, R] : [0, y];
}
const onEdge = (p, round) => { const e = toEdge(p[0], p[1], round); return Math.hypot(e[0] - p[0], e[1] - p[1]) < 0.01; };
// where the end of a line goes: onto the canvas edge when close to it, on either side, otherwise right there
function lineEnd(x, y, round, s) {
  const e = toEdge(x, y, round);
  return Math.hypot(e[0] - x, e[1] - y) < s * 0.3 ? e : inReach(x, y);
}
// waves and lines may leave the canvas; their points can be put anywhere in the margin around it
const MARGIN = R / 8;
const inReach = (x, y) => [Math.max(6 - MARGIN, Math.min(R + MARGIN - 6, x)), Math.max(6 - MARGIN, Math.min(R + MARGIN - 6, y))];
// how far a point lies outside the canvas (0 or less: inside)
const beyond = (x, y, round) => round ? Math.hypot(x - R / 2, y - R / 2) - (R / 2 - 2) : Math.max(-x, -y, x - R, y - R);
// Does this wave or line leave the canvas (by more than rounding, as rim corners sit on whole pixels), or, for a wave,
// end inside it? Then it is taken as it is and laid only where it is on the canvas; otherwise it is kept on the canvas.
function isLoose(w, pts, round) {
  const far = p => beyond(p[0], p[1], round) > 2.5;
  if (pts.some(far)) return true;
  if (!drawn(w)) return [pts[0], pts[pts.length - 1]].some(p => beyond(p[0], p[1], round) < -2.5);
  if (!w.free) return false;
  const { p } = waveCurve(pts, round, w, true);
  for (let i = 0; i < p.length; i += 2) if (beyond(p[i], p[i + 1], round) > 2.5) return true;
  return false;
}
const curveOf = (w, pts) => waveCurve(pts, M.round, w, isLoose(w, pts, M.round));
// centripetal Catmull-Rom through the control points (a straight segment when there are only two), sampled about every pixel, with arc lengths
function waveCurve(pts, round, w, loose) {
  const z = pts.length - 1, closed = !!(w && w.closed), corner = i => !!(w && w.corners && w.corners.includes(i)), knots = [0];
  const out = [pts[0][0], pts[0][1]];
  const kt = (a, b) => Math.max(1e-4, Math.sqrt(Math.hypot(b[0] - a[0], b[1] - a[1])));
  for (let i = 0; i < (closed ? z + 1 : z); i++) {
    const e = (i + 1) % (z + 1), p1 = pts[i], p2 = pts[e], ext = (a, b) => [2 * a[0] - b[0], 2 * a[1] - b[1]];
    const p0 = (i === 0 && !closed) || corner(i) ? ext(p1, p2) : pts[(i + z) % (z + 1)];
    const p3 = (i === z - 1 && !closed) || corner(e) ? ext(p2, p1) : pts[(e + 1) % (z + 1)];
    const t0 = 0, t1 = t0 + kt(p0, p1), t2 = t1 + kt(p1, p2), t3 = t2 + kt(p2, p3);
    const n = Math.max(2, Math.ceil(Math.hypot(p2[0] - p1[0], p2[1] - p1[1]) * 1.2));
    for (let j = 1; j <= n; j++) {
      const t = t1 + (t2 - t1) * j / n, L = (a, b, ta, tb) => [(tb - t) / (tb - ta) * a[0] + (t - ta) / (tb - ta) * b[0], (tb - t) / (tb - ta) * a[1] + (t - ta) / (tb - ta) * b[1]];
      const A1 = L(p0, p1, t0, t1), A2 = L(p1, p2, t1, t2), A3 = L(p2, p3, t2, t3);
      const B1 = L(A1, A2, t0, t2), B2 = L(A2, A3, t1, t3), C = L(B1, B2, t1, t2);
      const q = j === n && (w && w.free || i === z - 1) ? p2 : loose ? C : clampIn(C[0], C[1], round, 0.5);
      out.push(q[0], q[1]);
    }
    knots.push(out.length / 2 - 1);
  }
  return Object.assign(polyCurve(out), { knots });
}
// a polyline with arc lengths and a segment grid for nearest-point queries
function polyCurve(out) {
  const p = Float64Array.from(out), n = p.length / 2, cl = new Float64Array(n);
  for (let i = 1; i < n; i++) cl[i] = cl[i - 1] + Math.hypot(p[2 * i] - p[2 * i - 2], p[2 * i + 1] - p[2 * i - 1]);
  const cells = new Map(), C = 32;
  for (let i = 0; i < n - 1; i++) {
    const c0 = Math.floor(Math.min(p[2 * i], p[2 * i + 2]) / C), c1 = Math.floor(Math.max(p[2 * i], p[2 * i + 2]) / C);
    const r0 = Math.floor(Math.min(p[2 * i + 1], p[2 * i + 3]) / C), r1 = Math.floor(Math.max(p[2 * i + 1], p[2 * i + 3]) / C);
    for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) { const k = r * 1000 + c; if (!cells.has(k)) cells.set(k, []); cells.get(k).push(i); }
  }
  return { p, n, cl, len: cl[n - 1], cells, C, seen: new Uint32Array(n), query: 0 };
}
// nearest point on a wave within reach: { d, s (arc length), x, y } or null
function waveNear(W, x, y, reach) {
  const { C, p, cl, seen, cells } = W, query = ++W.query; // seen: the last query that looked at each segment, as one may be in several cells
  const c0 = Math.floor((x - reach) / C), c1 = Math.floor((x + reach) / C), r0 = Math.floor((y - reach) / C), r1 = Math.floor((y + reach) / C);
  let bi = -1, bt = 0, bd = reach;
  for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) {
    const L = cells.get(r * 1000 + c); if (!L) continue;
    for (const i of L) {
      if (seen[i] === query) continue; seen[i] = query;
      const ax = p[2 * i], ay = p[2 * i + 1], bx = p[2 * i + 2], by = p[2 * i + 3], far = bd + 1e-6;
      if ((ax - x > far && bx - x > far) || (x - ax > far && x - bx > far) || (ay - y > far && by - y > far) || (y - ay > far && y - by > far)) continue;
      const dx = bx - ax, dy = by - ay, L2 = dx * dx + dy * dy;
      const t = L2 ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / L2)) : 0, d = Math.hypot(x - (ax + t * dx), y - (ay + t * dy));
      if (d < bd) { bd = d; bi = i; bt = t; }
    }
  }
  if (bi < 0) return null;
  const ax = p[2 * bi], ay = p[2 * bi + 1];
  return { d: bd, s: cl[bi] + bt * (cl[bi + 1] - cl[bi]), x: ax + bt * (p[2 * bi + 2] - ax), y: ay + bt * (p[2 * bi + 3] - ay) };
}
function waveAt(W, s) {
  s = Math.max(0, Math.min(W.len, s));
  let lo = 0, hi = W.n - 1; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (W.cl[m] <= s) lo = m; else hi = m; }
  const f = W.cl[hi] > W.cl[lo] ? (s - W.cl[lo]) / (W.cl[hi] - W.cl[lo]) : 0;
  return { i: lo, x: W.p[2 * lo] + (W.p[2 * hi] - W.p[2 * lo]) * f, y: W.p[2 * lo + 1] + (W.p[2 * hi + 1] - W.p[2 * lo + 1]) * f };
}
// the stretch of a wave between two arc lengths, as a polyline
function waveSub(W, sa, sb) {
  const a = waveAt(W, sa), b = waveAt(W, sb), out = [a.x, a.y];
  for (let i = a.i + 1; i <= b.i; i++) out.push(W.p[2 * i], W.p[2 * i + 1]);
  out.push(b.x, b.y);
  return Float64Array.from(out);
}

// what a corner in G.waveV rides on
const ridesLine = v => { const w = M.waveCtl[G.waveV.get(v)]; return !!w && drawn(w); };
const riderName = v => ridesLine(v) ? 'line' : 'wave';
function ensureGraph() { if (!G) layPattern(); }
// vertex breaks: a share of the inner corners, picked at random from the seed, are deleted as if by hand,
// merging the pieces around each into one larger piece. Applied after the waves, before the user's edits.
function applyBreaks() {
  const pct = M.breaks || 0; if (!pct) return;
  const rng = mulberry(hashStr(M.seed + '/breaks'));
  const pool = [];
  const atEdge = i => { const v = G.V[i]; return v.e.some(id => fixedVert(G.V[G.E[id].a]) || fixedVert(G.V[G.E[id].b])); }; // their joints reach the edge of a seamless mosaic
  G.V.forEach((v, i) => { if (!v.dead && !v.e.some(id => isBorderEdge(G.E[id])) && !atEdge(i) && !(G.waveV && G.waveV.has(i) && !ridesLine(i))) pool.push(i); });
  for (let i = pool.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [pool[i], pool[j]] = [pool[j], pool[i]]; }
  const K = Math.round(pool.length * pct / 100);
  for (let i = 0, made = 0; i < pool.length && made < K; i++) {
    const v = pool[i]; if (G.V[v].dead) continue;
    if (G.waveV && G.waveV.has(v)) { made++; continue; } // on a line: spared, without shifting the breaks elsewhere
    const r = opMerge(v); if (!r.err) made++;
  }
}
// --- waves and lines on the graph ---
// For each live wave or line: the chain of joints that best follows it (Dijkstra in a band around the curve),
// then each corner on the chain slides onto the curve and the chain's sides take the curve's shape.
// Only positions and shapes change, never ids, so user edits replay on top unchanged.
function layWave(w, k) {
  M.wavePath[k] = null; M.waveEff[k] = null; M.waveCurves[k] = null;
  if (!w.alive) return;
  // the ends snap to the nearest vertex on the canvas edge
  const edgeV = [];
  G.V.forEach((v, i) => { if (!v.dead && v.e.some(id => isBorderEdge(G.E[id]))) edgeV.push(i); });
  if (isLoose(w, w.pts, M.round)) { layLoose(w, k, edgeV); return; }
  if (w.free) { layFree(w, k, edgeV); return; }
  const nearestEdgeV = ([x, y]) => { let b = -1, bd = Infinity; for (const i of edgeV) { const d = Math.hypot(G.V[i].x - x, G.V[i].y - y); if (d < bd) { bd = d; b = i; } } return b; };
  const pts = w.pts.map(p => p.slice()), z = pts.length - 1;
  let va, vb, freeA = false, freeB = false;
  if (drawn(w)) {
    const a = lineEndV(pts[0], edgeV, -1), b = lineEndV(pts[1], edgeV, a.v);
    va = a.v; vb = b.v; freeA = a.free; freeB = b.free; pts[0] = a.at; pts[1] = b.at;
    if (va < 0 || vb < 0) return;
  } else {
    va = nearestEdgeV(pts[0]); vb = nearestEdgeV(pts[z]);
    if (va < 0 || vb < 0 || va === vb) return;
    pts[0] = [G.V[va].x, G.V[va].y]; pts[z] = [G.V[vb].x, G.V[vb].y];
  }
  const W = waveCurve(pts, M.round);
  M.waveEff[k] = pts; M.waveCurves[k] = W;
  M.wavePath[k] = layCurve(W, k, va, vb, freeA, freeB);
}
// Laying a line is slow, and what comes out depends only on the lines laid before it. So the pattern is saved after
// each one, and laying resumes from the last saved state that still holds. Vertices and sides are replaced when they
// change, never altered, so saved states can share them.
const SAVES = 8; // each takes about 5 MB
const saveLayout = () => ({
  base: M.base.slice(), V: G.V.slice(), E: G.E.slice(), FE: G.FE.map(s => new Set(s)), cells: G.cells.map(s => new Set(s)),
  waveV: new Map(G.waveV), waveE: new Map(G.waveE), arc: cloneArcs(G.arc),
  path: M.wavePath.slice(), eff: M.waveEff.slice(), curves: M.waveCurves.slice()
});
const cloneArcs = arc => new Map([...arc].map(([id, a]) => [id, { ...a }])); // these do get altered
function loadLayout(s) {
  M.base.set(s.base);
  G = { V: s.V.slice(), E: s.E.slice(), FE: s.FE.map(q => new Set(q)), cells: s.cells.map(q => new Set(q)), waveV: new Map(s.waveV), waveE: new Map(s.waveE), arc: cloneArcs(s.arc) };
  M.wavePath = s.path.slice(); M.waveEff = s.eff.slice(); M.waveCurves = s.curves.slice();
  padFaces(); // pieces may have been added since
}
// for each line, everything that decides the layout up to and including it
function layoutKeys() {
  let key = '';
  return M.waveCtl.map(w => key += JSON.stringify(w.alive ? [w.pts, !!w.free, !!w.closed, w.corners || []] : 0));
}
// how many of the lines are laid already in a saved state
function linesLaid(keys = layoutKeys()) {
  let k = keys.length; while (k && !(M.saves && M.saves.has(keys[k - 1]))) k--;
  return k;
}
// the generated pieces with the waves, the lines and then the breaks applied
function layPattern() {
  const keys = layoutKeys(), done = linesLaid(keys);
  M.saves = M.saves || new Map();
  if (done) {
    const key = keys[done - 1], s = M.saves.get(key);
    loadLayout(s); M.saves.delete(key); M.saves.set(key, s); // the latest used go last
  } else if (M.bare) loadLayout(M.bare);
  else {
    M.base.set(M.base0); buildGraph();
    Object.assign(G, { waveV: new Map(), waveE: new Map(), arc: new Map() }); M.wavePath = []; M.waveEff = []; M.waveCurves = [];
    M.bare = saveLayout();
  }
  for (let k = done; k < keys.length; k++) {
    layWave(M.waveCtl[k], k);
    if (!M.waveCtl[k].alive) continue;
    M.saves.set(keys[k], saveLayout());
    if (M.saves.size > SAVES) M.saves.delete(M.saves.keys().next().value);
  }
  applyBreaks();
}
// lay one curve between two vertices and lock what ends up on it
function layCurve(W, k, va, vb, freeA, freeB, bands = [1.5, 3]) {
  let path = null;
  for (const band of bands) { path = wavePath(W, va, vb, M.s * band); if (path) break; }
  if (!path) return null;
  path.freeA = freeA; path.freeB = freeB;
  snapChain(W, path, k);
  tidyCrossings(W, path);
  const on = new Set(path.on); // only corners really on the curve follow it (and are locked)
  for (const v of on) if (!G.waveV.has(v)) G.waveV.set(v, k);
  path.edges.forEach((e, i) => {
    const E = G.E[e]; if (G.waveE.has(e) || !G.waveV.has(E.a) || !G.waveV.has(E.b)) return;
    G.waveE.set(e, k); G.arc.set(e, { W, u: path.verts[i], v: path.verts[i + 1], su: path.s[i], sv: path.s[i + 1] });
  });
  return path;
}
// A free line may loop and cross itself, where the cheapest chain between its ends would take a shortcut. So it is
// laid in sections that each turn by no more than about a right angle, every one starting where the last one ended.
function layFree(w, k, edgeV) {
  const pts = w.pts.map(p => p.slice()), z = pts.length - 1;
  const mid = (p, skip) => lineEndV(p, edgeV, skip, true);
  const A = w.closed ? mid(pts[0], -1) : lineEndV(pts[0], edgeV, -1);
  const B = w.closed ? A : lineEndV(pts[z], edgeV, A.v);
  if (A.v < 0 || B.v < 0) return;
  pts[0] = A.at.slice(); if (!w.closed) pts[z] = B.at.slice();
  const W = waveCurve(pts, M.round, w);
  M.waveEff[k] = pts; M.waveCurves[k] = W;
  const all = laySections(W, (w.corners || []).map(i => W.cl[W.knots[i]]), A, B, k, edgeV, w.closed);
  if (all.edges.length) M.wavePath[k] = all;
}
// Something that leaves the canvas: each stretch on the canvas is laid by itself, from edge to edge or to a real end.
function layLoose(w, k, edgeV) {
  const pts = w.pts.map(p => p.slice()), z = pts.length - 1, ends = [null, null];
  if (!w.closed) [0, z].forEach((i, j) => { // ends on the canvas are placed like those of any line
    if (beyond(pts[i][0], pts[i][1], M.round) > 2.5) return;
    ends[j] = lineEndV(pts[i], edgeV, j && ends[0] ? ends[0].v : -1); pts[i] = ends[j].at.slice();
  });
  const W = waveCurve(pts, M.round, w, true), sharp = (w.corners || []).map(i => W.cl[W.knots[i]]);
  M.waveEff[k] = pts; M.waveCurves[k] = W;
  const all = { verts: [], edges: [], on: [] };
  for (const run of insideRuns(W, w.closed)) {
    let p = waveSub(W, run.a, Math.min(run.b, W.len));
    if (run.b > W.len) p = Float64Array.from([...p, ...waveSub(W, 0, run.b - W.len)]); // round past the start of a closed line
    let C = polyCurve(p); if (C.len < M.s * 0.5) continue;
    const place = (end, i, skip) => {
      if (end) return end;
      const at = toEdge(p[i], p[i + 1], M.round), e = lineEndV(at, edgeV, skip);
      return e.v >= 0 && opMoveVertex(e.v, at[0], at[1]) ? { ...e, at: [G.V[e.v].x, G.V[e.v].y] } : e; // slide the edge's vertex to where the line leaves
    };
    const A = place(run.a === 0 && !w.closed ? ends[0] : null, 0, ends[1] ? ends[1].v : -1), B = place(run.b === W.len && !w.closed ? ends[1] : null, p.length - 2, A.v);
    if (A.v < 0 || B.v < 0 || A.v === B.v) continue;
    // bend just the last bit towards a vertex that could not come all the way
    const reach = Math.min(M.s * 1.5, C.len / 2), n = p.length;
    const da = [A.at[0] - p[0], A.at[1] - p[1]], db = [B.at[0] - p[n - 2], B.at[1] - p[n - 1]], q = p.slice();
    for (let i = 0; i < n; i += 2) {
      const f = 1 - smooth(0, reach, C.cl[i / 2]), g = 1 - smooth(0, reach, C.len - C.cl[i / 2]);
      q[i] += da[0] * f + db[0] * g; q[i + 1] += da[1] * f + db[1] * g;
    }
    C = polyCurve(q);
    const corners = [...sharp, ...sharp.map(c => c + W.len)].filter(c => c > run.a && c < run.b).map(c => c - run.a);
    const got = laySections(C, corners, A, B, k, edgeV, false);
    for (const key of ['verts', 'edges', 'on']) all[key].push(...got[key]);
  }
  if (all.edges.length) M.wavePath[k] = all;
}
// the stretches of a curve on the canvas, as arc lengths { a, b }; on a closed curve b may run on past its full length
function insideRuns(W, closed) {
  const out = i => beyond(W.p[2 * i], W.p[2 * i + 1], M.round) > 0, runs = [];
  const crossing = i => { // between samples i and i + 1
    let lo = 0, hi = 1; const was = out(i), x = t => W.p[2 * i] + (W.p[2 * i + 2] - W.p[2 * i]) * t, y = t => W.p[2 * i + 1] + (W.p[2 * i + 3] - W.p[2 * i + 1]) * t;
    for (let k = 0; k < 20; k++) { const m = (lo + hi) / 2; if ((beyond(x(m), y(m), M.round) > 0) === was) lo = m; else hi = m; }
    return W.cl[i] + (W.cl[i + 1] - W.cl[i]) * lo;
  };
  let a = out(0) ? null : 0;
  for (let i = 0; i < W.n - 1; i++) {
    if (out(i) === out(i + 1)) continue;
    if (a === null) a = crossing(i); else { runs.push({ a, b: crossing(i) }); a = null; }
  }
  if (a !== null) runs.push({ a, b: W.len });
  if (closed && runs.length > 1 && runs[0].a === 0 && runs[runs.length - 1].b === W.len) { const first = runs.shift(); runs[runs.length - 1].b = W.len + first.b; }
  return runs;
}
// lay a curve from A to B (as given by lineEndV) in sections; sharp: arc lengths of its corners
function laySections(W, sharp, A, B, k, edgeV, closed) {
  const mid = (p, skip) => lineEndV(p, edgeV, skip, true);
  // where the sections meet
  const least = Math.min(M.s * 0.9, W.len / 3), cuts = [0];
  const stops = [...new Set(sharp)].sort((a, b) => a - b), step = 4;
  let head = null, turn = 0, lo = 0, hi = 0;
  const cut = at => { if (at - cuts[cuts.length - 1] >= least && W.len - at >= least) cuts.push(at); head = null; turn = lo = hi = 0; };
  for (let at = 0; at + step <= W.len; at += step) {
    while (stops.length && stops[0] <= at + step / 2) { const c = stops.shift(); if (c > 0) cut(c); }
    const a = waveAt(W, at), b = waveAt(W, at + step), h = Math.atan2(b.y - a.y, b.x - a.x);
    if (head !== null) { turn += Math.atan2(Math.sin(h - head), Math.cos(h - head)); lo = Math.min(lo, turn); hi = Math.max(hi, turn); }
    head = h;
    if (hi - lo > 1.65 && at - cuts[cuts.length - 1] >= least) cut(at);
  }
  if (closed && cuts.length < 3) cuts.splice(1, cuts.length, W.len / 3, W.len * 2 / 3);
  cuts.push(W.len);
  const all = { verts: [], edges: [], on: [] };
  let from = A, last = 0, failed = 0;
  for (let i = 1; i < cuts.length; i++) {
    const end = i === cuts.length - 1, q = waveAt(W, cuts[i]), to = end ? B : mid([q.x, q.y], from.v);
    if (to.v < 0 || to.v === from.v) continue; // nothing to lay here: the next section starts from the same corner
    const C = polyCurve(mapPts(waveSub(W, last, cuts[i]), from.at[0], from.at[1], to.at[0], to.at[1]));
    const path = layCurve(C, k, from.v, to.v, from.free && !G.waveV.has(from.v), to.free && !G.waveV.has(to.v), [1.5, 3, 6]);
    if (!path && !end && ++failed < 2) continue; // try again together with the next section; if that fails too, go on from there
    failed = 0;
    if (path) { for (const key of ['verts', 'edges', 'on']) all[key].push(...path[key]); }
    from = to; last = cuts[i];
  }
  return all;
}
// the stretch of a curve between two arc lengths in either direction, fitted to the given ends
function fitSub(W, sa, sb, A, B) {
  let p = waveSub(W, Math.min(sa, sb), Math.max(sa, sb));
  if (sa > sb) { const q = new Float64Array(p.length); for (let i = 0; i < p.length; i += 2) { q[i] = p[p.length - 2 - i]; q[i + 1] = p[p.length - 1 - i]; } p = q; }
  return mapPts(p, A[0], A[1], B[0], B[1]);
}
// where two curves cross, as arc lengths on the second, within the given stretches
function curveCross(W, a0, a1, W0, b0, b1) {
  const i0 = waveAt(W, a0).i, i1 = waveAt(W, a1).i, j0 = waveAt(W0, b0).i, j1 = waveAt(W0, b1).i, P = W.p, Q = W0.p, out = [];
  for (let i = i0; i <= i1 && i < W.n - 1; i++) for (let j = j0; j <= j1 && j < W0.n - 1; j++) {
    const ax = P[2 * i], ay = P[2 * i + 1], ux = P[2 * i + 2] - ax, uy = P[2 * i + 3] - ay, cx = Q[2 * j], cy = Q[2 * j + 1], vx = Q[2 * j + 2] - cx, vy = Q[2 * j + 3] - cy;
    const d = ux * vy - uy * vx; if (Math.abs(d) < 1e-12) continue;
    const t = ((cx - ax) * vy - (cy - ay) * vx) / d, q = ((cx - ax) * uy - (cy - ay) * ux) / d;
    if (t >= 0 && t <= 1 && q >= 0 && q <= 1) out.push(W0.cl[j] + q * (W0.cl[j + 1] - W0.cl[j]));
  }
  return out;
}
// Most corners join only three sides, so a curve crossing an earlier one has to run along it for a side or more, which
// shows as a jog. Slide the corners of that shared stretch along the earlier curve, close together where the two cross.
function tidyCrossings(W, path) {
  const { verts, edges, s } = path, m = edges.length, onPath = new Map(edges.map((id, i) => [id, i]));
  for (let a = 1; a < m; a++) {
    const first = G.arc.get(edges[a]); if (!first || G.arc.has(edges[a - 1])) continue;
    let b = a; while (b < m && G.arc.has(edges[b]) && G.arc.get(edges[b]).W === first.W) b++;
    if (b >= m || G.arc.has(edges[b])) continue; // ends on the other curve, or meets a third one
    const W0 = first.W, run = verts.slice(a, b + 1), at = new Map();
    for (let i = a; i < b; i++) { const c = G.arc.get(edges[i]); at.set(c.u, c.su); at.set(c.v, c.sv); }
    // the corners may only follow this one curve, between its next corners on either side
    let low = Infinity, high = -Infinity, ok = true;
    for (const v of run) {
      const q = at.get(v); low = Math.min(low, q); high = Math.max(high, q);
      if (onBorder(G.V[v]) || G.V[v].e.some(id => isBorderEdge(G.E[id]))) ok = false;
      let own = 0;
      for (const id of G.V[v].e) { const c = G.arc.get(id); if (!c) continue; own++; if (c.W !== W0 || Math.abs((c.u === v ? c.su : c.sv) - q) > 0.01) ok = false; }
      if (own !== 2) ok = false;
    }
    if (!ok) { a = b; continue; }
    let lo = low, hi = high;
    for (const v of run) for (const id of G.V[v].e) { const c = G.arc.get(id); if (c) { lo = Math.min(lo, c.su, c.sv); hi = Math.max(hi, c.su, c.sv); } }
    const pad = M.s * 1.5, X = curveCross(W, s[a] - pad, s[b] + pad, W0, low - pad, high + pad);
    if (!X.length) { a = b; continue; } // they only touch
    const centre = (low + high) / 2, x = X.reduce((p, q) => Math.abs(q - centre) < Math.abs(p - centre) ? q : p);
    const order = [...run].sort((p, q) => at.get(p) - at.get(q)), n = order.length;
    const ids = new Set(); for (const v of run) for (const id of G.V[v].e) ids.add(id);
    const attempt = (t, gap, chord) => {
      const half = gap * (n - 1) / 2, c = Math.max(lo + 2 + half, Math.min(hi - 2 - half, x)); if (lo + 2 + half > hi - 2 - half) return false;
      const q = new Map(order.map((v, i) => [v, at.get(v) + (c - half + i * gap - at.get(v)) * t]));
      const pos = v => { if (!q.has(v)) return [G.V[v].x, G.V[v].y]; const p = waveAt(W0, q.get(v)); return [p.x, p.y]; };
      const along = new Map(); for (let i = a; i <= b; i++) { const p = pos(verts[i]), w = waveNear(W, p[0], p[1], M.s * 4); along.set(i, w ? w.s : s[i]); }
      const em = new Map();
      for (const id of ids) {
        const e = G.E[id], A = pos(e.a), B = pos(e.b), arc = G.arc.get(id), i = onPath.get(id);
        if (arc) { const sOf = v => q.has(v) ? q.get(v) : v === arc.u ? arc.su : arc.sv; em.set(id, fitSub(W0, sOf(e.a), sOf(e.b), A, B)); }
        else if (i !== undefined) { const sOf = v => { const j = v === verts[i] ? i : i + 1; return along.has(j) ? along.get(j) : s[j]; }; em.set(id, fitSub(W, sOf(e.a), sOf(e.b), A, B)); }
        else em.set(id, chord ? Float64Array.from([...A, ...B]) : mapPts(e.sm ? e.p : smoothPts(e.p), A[0], A[1], B[0], B[1]));
      }
      if (crosses(em, ids) || run.some(v => { const p = pos(v); return !vertexClear(p[0], p[1], ids); })) return false;
      const after = grab(run, [...ids], []);
      for (const [v, rec] of after.V) [rec.x, rec.y] = pos(v);
      for (const [id, rec] of after.E) { rec.p = em.get(id); rec.sm = true; }
      applyState(after);
      for (const id of ids) { const arc = G.arc.get(id); if (!arc) continue; if (q.has(arc.u)) arc.su = q.get(arc.u); if (q.has(arc.v)) arc.sv = q.get(arc.v); }
      for (const [v, w] of q) at.set(v, w);
      for (const [i, w] of along) s[i] = w;
      return true;
    };
    for (let pass = 0; pass < 3; pass++) {
      let done = 0;
      search: for (const t of [1, 0.75, 0.5, 0.25]) for (const gap of [1.5, 2.5, 4]) for (const chord of [false, true]) if (attempt(t, gap, chord)) { done = t; break search; }
      if (!done || done === 1) break;
    }
    a = b;
  }
}
// the vertex that ends a line at p: { v, at, free }. On the canvas edge the line goes to the vertex, as waves do.
// Elsewhere the vertex is free to come to the line's end, unless one already on a wave or line is right there to join.
// With within set, p is a point along a free line rather than its end, and the canvas edge has no pull on it.
function lineEndV(p, edgeV, skip, within) {
  if (!within) p = lineEnd(p[0], p[1], M.round, M.s);
  const near = (ids, reach) => { let b = -1, bd = reach; for (const i of ids) { if (i === skip) continue; const d = Math.hypot(G.V[i].x - p[0], G.V[i].y - p[1]); if (d < bd) { bd = d; b = i; } } return b; };
  const at = v => v < 0 ? p : [G.V[v].x, G.V[v].y];
  if (!within && onEdge(p, M.round)) { const v = near(edgeV.filter(i => !isCorner(G.V[i])), Infinity); return { v, at: at(v), free: false }; }
  const j = near(G.waveV.keys(), M.s * 0.35);
  if (j >= 0) return { v: j, at: at(j), free: false };
  if (!within) for (const [k, pts] of M.waveEff.entries()) { // right on a node of a line laid before: join it at its nearest corner, so there is no leak
    if (!pts || !M.wavePath[k] || !pts.some(q => Math.hypot(q[0] - p[0], q[1] - p[1]) < 1)) continue;
    const c = near(M.wavePath[k].verts.filter(i => G.waveV.has(i)), M.s * 1.5); if (c >= 0) return { v: c, at: at(c), free: false };
  }
  const edge = new Set(edgeV), inner = [];
  G.V.forEach((v, i) => { if (!v.dead && !edge.has(i) && !G.waveV.has(i)) inner.push(i); });
  // the nearest vertex that can get there without lines crossing; failing that, the nearest, moved as far as it goes
  const d2 = i => (G.V[i].x - p[0]) ** 2 + (G.V[i].y - p[1]) ** 2;
  const close = inner.filter(i => i !== skip).sort((a, b) => d2(a) - d2(b)).slice(0, 8);
  const v = close.find(i => opMoveVertex(i, p[0], p[1]));
  return { v: v === undefined ? (close.length ? close[0] : -1) : v, at: p, free: true };
}
function wavePath(W, va, vb, band) {
  const dist = new Map(); // vertex -> distance to the curve, for vertices in the band
  G.V.forEach((v, i) => { if (v.dead) return; const q = waveNear(W, v.x, v.y, band); if (q) dist.set(i, q); });
  dist.set(va, { d: 0, s: 0 }); dist.set(vb, { d: 0, s: W.len });
  const sc = M.s * 0.2;
  const costs = new Map();
  const cost = id => {
    if (costs.has(id)) return costs.get(id);
    const p = G.E[id].p, shared = G.waveE.has(id); let c = 0; // running along an earlier wave costs more: leave it soon
    for (let i = 0; i + 3 < p.length; i += 2) {
      const mx = (p[i] + p[i + 2]) / 2, my = (p[i + 1] + p[i + 3]) / 2, q = waveNear(W, mx, my, band * 1.5);
      const d = q ? q.d : band * 1.5;
      c += Math.hypot(p[i + 2] - p[i], p[i + 3] - p[i + 1]) * (1 + (d / sc) ** 2) * (shared ? 4 : 1);
    }
    costs.set(id, c); return c;
  };
  const best = new Map([[va, 0]]), prev = new Map(), done = new Set();
  const heap = [[0, va]];
  const push = (c, v) => { heap.push([c, v]); let i = heap.length - 1; while (i) { const j = (i - 1) >> 1; if (heap[j][0] <= heap[i][0]) break; [heap[i], heap[j]] = [heap[j], heap[i]]; i = j; } };
  const pop = () => {
    const top = heap[0], last = heap.pop(); if (!heap.length) return top;
    heap[0] = last;
    for (let i = 0; ;) {
      const l = 2 * i + 1, r = l + 1; let m = i;
      if (l < heap.length && heap[l][0] < heap[m][0]) m = l; if (r < heap.length && heap[r][0] < heap[m][0]) m = r;
      if (m === i) return top;
      [heap[i], heap[m]] = [heap[m], heap[i]]; i = m;
    }
  };
  while (heap.length) {
    const [c, v] = pop();
    if (done.has(v)) continue; done.add(v);
    if (v === vb) break;
    for (const id of G.V[v].e) {
      const e = G.E[id]; if (e.dead || isBorderEdge(e) || e.a === e.b) continue; // may run along an earlier wave to cross it
      const u = e.a === v ? e.b : e.a; if (!dist.has(u) || done.has(u)) continue;
      const nc = c + cost(id);
      if (nc < (best.has(u) ? best.get(u) : Infinity)) { best.set(u, nc); prev.set(u, [v, id]); push(nc, u); }
    }
  }
  if (!done.has(vb)) return null;
  const verts = [vb], edges = [];
  for (let v = vb; v !== va;) { const [p, id] = prev.get(v); verts.push(p); edges.push(id); v = p; }
  verts.reverse(); edges.reverse();
  return { verts, edges };
}
function snapChain(W, path, k) {
  const { verts, edges } = path, m = verts.length - 1;
  // arc length of each corner along the wave, kept strictly increasing
  const s = verts.map((v, i) => i === 0 ? 0 : i === m ? W.len : (waveNear(W, G.V[v].x, G.V[v].y, M.s * 4) || { s: W.len * i / m }).s);
  const pinned = i => (i === 0 && !path.freeA) || (i === m && !path.freeB) || G.waveV.has(verts[i]);
  // neighbouring corners at least a few pixels apart along the curve, or they crowd each other off it
  const sp = Math.min(5, W.len / (m + 1) * 0.6);
  for (let i = 1; i < m; i++) s[i] = Math.max(s[i], s[i - 1] + sp);
  for (let i = m - 1; i > 0; i--) s[i] = Math.min(s[i], s[i + 1] - sp);
  for (let i = 1; i < m; i++) if (pinned(i)) s[i] = (waveNear(W, G.V[verts[i]].x, G.V[verts[i]].y, M.s * 4) || { s: s[i] }).s;
  const onPath = new Set(verts);
  const pathEdge = new Map(edges.map((id, i) => [id, i])); // edge -> index (between verts i and i+1)
  const curveEdge = (id, pos) => { // the wave's stretch for a chain edge, fitted to its actual ends
    const i = pathEdge.get(id), e = G.E[id];
    let sub = waveSub(W, s[i], s[i + 1]);
    const A = pos(verts[i]), B = pos(verts[i + 1]);
    if (e.a !== verts[i]) { // stored the other way round
      const r = new Float64Array(sub.length); for (let j = 0; j < sub.length; j += 2) { r[j] = sub[sub.length - 2 - j]; r[j + 1] = sub[sub.length - 1 - j]; } sub = r;
      return mapPts(sub, B[0], B[1], A[0], A[1]);
    }
    return mapPts(sub, A[0], A[1], B[0], B[1]);
  };
  const commit = (vid, x, y, edgesMap) => {
    const after = grab([vid], [...edgesMap.keys()], []);
    after.V[0][1].x = x; after.V[0][1].y = y;
    for (const [id, rec] of after.E) { rec.p = edgesMap.get(id); rec.sm = true; }
    applyState(after);
  };
  // try to put corner i at fraction f of the way to its spot on the curve
  const trySnap = (i, f, curved) => {
    const v = verts[i], V0 = G.V[v], T = waveAt(W, s[i]), exclude = new Set(V0.e);
    const x = V0.x + (T.x - V0.x) * f, y = V0.y + (T.y - V0.y) * f;
    const pos = u => u === v ? [x, y] : [G.V[u].x, G.V[u].y];
    const em = new Map();
    for (const id of V0.e) {
      const e = G.E[id];
      if (curved && pathEdge.has(id) && !G.waveE.has(id)) em.set(id, curveEdge(id, pos));
      else { const src = e.sm || isBorderEdge(e) ? e.p : smoothPts(e.p); const A = pos(e.a), B = pos(e.b); em.set(id, mapPts(src, A[0], A[1], B[0], B[1])); }
    }
    if (crosses(em, exclude) || (f > 0 && !vertexClear(x, y, exclude))) return false;
    commit(v, x, y, em); return true;
  };
  const gap = i => { const T = waveAt(W, s[i]), V0 = G.V[verts[i]]; return Math.hypot(T.x - V0.x, T.y - V0.y); };
  // push the corners crowding corner i's spot on the curve out of the way, away from the curve
  const nudge = i => {
    const T = waveAt(W, s[i]), reach = Math.max(M.s * 0.7, gap(i) + 6);
    let moved = false;
    G.V.forEach((u, j) => {
      if (u.dead || onPath.has(j) || isCorner(u) || (G.waveV && G.waveV.has(j))) return;
      if (Math.hypot(u.x - T.x, u.y - T.y) > reach) return;
      const q = waveNear(W, u.x, u.y, reach * 2); if (!q || q.d < 0.01) return;
      const nx = (u.x - q.x) / q.d, ny = (u.y - q.y) / q.d, want = Math.max(q.d + 4, M.s * 0.35);
      for (const t of [1, 0.6, 0.3]) {
        const d = q.d + (want - q.d) * t, op = opMoveVertex(j, q.x + nx * d, q.y + ny * d);
        if (op) { moved = true; break; }
      }
    });
    return moved;
  };
  // several passes: a corner blocked early may get through once its neighbours have moved
  for (let pass = 0; pass < 5; pass++) {
    let changed = false;
    for (let i = 0; i <= m; i++) {
      if (pinned(i) || gap(i) < 0.5) continue;
      let ok = trySnap(i, 1, true) || trySnap(i, 1, false);
      if (!ok && pass > 0 && nudge(i)) { changed = true; ok = trySnap(i, 1, true) || trySnap(i, 1, false); }
      if (!ok) ok = trySnap(i, 0.5, true) || trySnap(i, 0.25, true);
      if (ok) changed = true;
    }
    if (!changed) break;
  }
  for (let i = 0; i <= m; i++) if (!pinned(i) && gap(i) >= 0.5) trySnap(i, 0, true); // at least bend its sides
  // a last pass so every side of the chain follows the curve
  for (const id of edges) {
    if (G.waveE.has(id)) continue; // shared with an earlier wave where the two cross: that one shapes it
    const pos = u => [G.V[u].x, G.V[u].y], p = curveEdge(id, pos), em = new Map([[id, p]]);
    if (!crosses(em, new Set([id]))) { const after = grab([], [id], []); after.E[0][1].p = p; after.E[0][1].sm = true; applyState(after); }
  }
  // the corners really on the curve (ends and crossing points included)
  path.s = s;
  path.on = verts.filter((v, i) => pinned(i) || gap(i) < 0.75);
}
// rebuild the whole pattern from the generated pieces: waves and lines first, then the user's edits on top
function rebuildPattern() {
  M.shapes.forEach((q, k) => { const o = M.shapes0[k]; q.sp = { ...o.sp }; q.g = buildShape(q.sp); q.alive = true; });
  layPattern();
  for (const c of edits) runCmd(c); // a command that no longer fits is skipped but kept, so undo stays in step
  for (const st2 of [undoS, redoS]) for (const op of st2) if (op.geo) op.replay = true;
}
