/* ---------- adding dots and sides ---------- */
// A drawn path runs from a dot or side of the pattern to another, bending where the user clicked, or closes on itself. It is
// cut wherever it crosses a side, and each part then divides the one piece it lies in. New dots, sides and pieces get ids
// that are part of the command, so that later edits find the same ones when everything is replayed.
const TINY = 12; // pixels: a piece smaller than this could hardly be seen
const cmdRange = (at, now) => edits.reduce((m, c) => c[0] === 'a' ? Math.max(m, c[at] + c[at + 1]) : m, now);
// make room for pieces up to id n - 1, some spare ones at a time, as having more of them means redrawing everything once
function growPieces(n) {
  if (n <= M.T) return;
  const T0 = M.T, T = M.T0 + Math.ceil((n - M.T0) / 64) * 64;
  const longer = (a, fill) => { const b = new a.constructor(T); b.set(a); for (let t = T0; t < T; t++) b[t] = fill(t); return b; };
  M.sheen = longer(M.sheen, t => (mulberry(hashStr(M.seed + '/sheen' + t))() - .5) * 0.08);
  if (M.sheen0) M.sheen0 = longer(M.sheen0, t => M.sheen[t]);
  M.isShape = longer(M.isShape, () => 0);
  if (M.pix) {
    while (M.pix.length < T) M.pix.push(new Int32Array(0));
    M.bx0 = longer(M.bx0, () => R); M.by0 = longer(M.by0, () => R); M.bx1 = longer(M.bx1, () => 0); M.by1 = longer(M.by1, () => 0);
  }
  if (M.lead) { M.lead = longer(M.lead, t => t); while (M.mates.length < T) { M.mates.push(null); M.shift.push(null); } }
  if (cols && cols.length < T) cols = longer(cols, () => -1);
  M.T = T; padFaces();
  M.adj = M.nac = M.vary = M.tap = M.shaded = null;
}
function padFaces() { if (G) while (G.FE.length < M.T) G.FE.push(new Set()); }

const isStraight = p => { const n = p.length; for (let i = 2; i < n - 2; i += 2) if (segDist(p[i], p[i + 1], p[0], p[1], p[n - 2], p[n - 1]) > 0.3) return false; return true; };
// nearest point on a polyline: { d, i: segment, x, y }
function nearestOn(p, x, y) {
  let best = { d: Infinity };
  for (let i = 0; i + 3 < p.length; i += 2) {
    const dx = p[i + 2] - p[i], dy = p[i + 3] - p[i + 1], L2 = dx * dx + dy * dy, t = L2 ? clamp01(((x - p[i]) * dx + (y - p[i + 1]) * dy) / L2) : 0;
    const qx = p[i] + dx * t, qy = p[i + 1] + dy * t, d = Math.hypot(qx - x, qy - y);
    if (d < best.d) best = { d, i, x: qx, y: qy };
  }
  return best;
}
const areaOf = p => { let a = 0; for (let i = 0, n = p.length; i < n; i += 2) { const j = (i + 2) % n; a += p[i] * p[j + 1] - p[j] * p[i + 1]; } return a / 2; };
function inPolys(x, y, polys, closed) { // even-odd, over open polylines that together close up, or closed polygons
  let odd = false;
  for (const p of polys) for (let i = 0, n = p.length; i < (closed ? n : n - 2); i += 2) {
    const j = (i + 2) % n, ya = p[i + 1], yb = p[j + 1];
    if ((ya > y) !== (yb > y) && x < p[i] + (y - ya) * (p[j] - p[i]) / (yb - ya)) odd = !odd;
  }
  return odd;
}

class Refused extends Error {}
const refuse = why => { throw new Refused(why); };
const TOO_CLOSE = 'Too close to another side to fit one here';
// nodes: ['v', id] a dot, ['e', id, x, y] a point on a side, or [x, y] a point inside a piece.
// Returns { before, after, cmd, split, inside } or { err }. split: [new piece, the piece it was cut from], in order;
// inside: the pieces a closed path was drawn around.
function opAddPath(nodes, closed, ids) {
  const [vb, nv, eb, ne, tb, nt] = ids || [cmdRange(3, G.V.length), Infinity, cmdRange(5, G.E.length), Infinity, cmdRange(7, M.T0), Infinity];
  if (vb < 0 || eb < 0 || tb < M.T0) return { err: 'Nothing to add here' };
  while (G.V.length < vb) G.V.push({ x: 0, y: 0, e: [], dead: true });
  const noSide = () => ({ a: 0, b: 0, f0: -1, f1: -1, p: new Float64Array(0), sm: true, dead: true });
  while (G.E.length < eb) G.E.push(noSide());
  const V0 = new Map(), E0 = new Map(), parts = new Map(), lineSide = new Set(), split = [], drawnSides = new Set();
  let vn = 0, en = 0, tn = 0;
  const setV = (id, rec) => { if (!V0.has(id)) V0.set(id, G.V[id] ? { ...G.V[id], e: G.V[id].e.slice() } : { x: 0, y: 0, e: [], dead: true }); G.V[id] = rec; };
  const setE = (id, rec) => { if (!E0.has(id)) E0.set(id, G.E[id] ? { ...G.E[id] } : noSide()); unregister(id); G.E[id] = rec; register(id); };
  const link = (v, change) => { const q = G.V[v]; setV(v, { ...q, e: [...new Set(change(q.e))] }); };
  const newV = (x, y, e) => { if (vn >= nv) refuse('It no longer fits'); const id = vb + vn++; setV(id, { x, y, e, dead: false }); return id; };
  const newE = rec => { if (en >= ne) refuse('It no longer fits'); const id = eb + en++; setE(id, { sm: true, dead: false, ...rec }); return id; };
  const newT = () => { if (tn >= nt) refuse('It no longer fits'); const id = tb + tn++; if (id >= 65535) refuse('There are too many pieces'); growPieces(id + 1); return id; };
  const at = v => [G.V[v].x, G.V[v].y];
  const smoothOut = id => { // a side as generated is a staircase of pixels; a path has to meet the smooth line it stands for
    const e = G.E[id]; if (e.sm || isBorderEdge(e) || G.waveE.has(id)) return false;
    const p = smoothPts(e.p); if (crosses(new Map([[id, p]]), new Set([id]))) return false;
    setE(id, { ...e, p, sm: true }); return true;
  };
  // put a new vertex on a side at the point nearest to x, y, or take the side's own end if that is where it is
  const cutSide = (id, x, y) => {
    const e = G.E[id], q = nearestOn(e.p, x, y), n = e.p.length;
    for (const [v, k] of [[e.a, 0], [e.b, n - 2]]) if (Math.hypot(e.p[k] - q.x, e.p[k + 1] - q.y) < 1.2) return v;
    if (isBorderEdge(e)) {
      if (M.seamless) refuse(EDGE_STAYS);
      if (M.round) { // the rim is a staircase too: use its nearest inner corner, which nothing in the way can hide
        let best = null; for (let i = 2; i < n - 2; i += 2) { const d = Math.hypot(e.p[i] - x, e.p[i + 1] - y); if (d < 9 && (!best || d + Math.hypot(e.p[i] - R / 2, e.p[i + 1] - R / 2) * 2 < best.c)) best = { i, c: d + Math.hypot(e.p[i] - R / 2, e.p[i + 1] - R / 2) * 2 }; }
        if (best) Object.assign(q, { x: e.p[best.i], y: e.p[best.i + 1], i: best.i });
      }
    }
    const w = newV(q.x, q.y, []), same = (i) => Math.hypot(e.p[i] - q.x, e.p[i + 1] - q.y) < 1e-6;
    const one = [...e.p.slice(0, q.i + 2)], two = [...e.p.slice(q.i + 2)];
    if (same(q.i) && one.length > 2) one.splice(-2); if (same(q.i + 2) && two.length > 2) two.splice(0, 2);
    const id2 = newE({ ...e, a: w, p: Float64Array.from([q.x, q.y, ...two]) });
    setE(id, { ...e, b: w, p: Float64Array.from([...one, q.x, q.y]) });
    link(e.b, L => e.a === e.b ? [...L, id2] : L.map(i => i === id ? id2 : i)); link(w, () => [id, id2]);
    parts.set(id, [...(parts.get(id) || []), id2]); if (drawnSides.has(id)) drawnSides.add(id2);
    M.wavePath.forEach((p, k) => { // saved layouts share these, so they are replaced rather than changed
      if (!p || !p.edges.includes(id)) return;
      M.wavePath[k] = { ...p, edges: [...p.edges, id2] };
      if (G.waveE.has(id)) { G.waveE.set(id2, G.waveE.get(id)); G.waveV.set(w, G.waveE.get(id)); }
    });
    return w;
  };
  // the first thing in the way from one point to another: { v } a vertex, or { id, x, y } a side
  const firstHit = (from, fv, to, tv) => {
    const dx = to[0] - from[0], dy = to[1] - from[1], L = Math.hypot(dx, dy); if (L < 0.01) return null;
    let best = null, bt = Infinity; const near = new Set(), cells = edgeCells([Math.min(from[0], to[0]) - 2, Math.min(from[1], to[1]) - 2, Math.max(from[0], to[0]) + 2, Math.max(from[1], to[1]) + 2]);
    for (const c of cells) for (const id of G.cells[c]) near.add(id);
    const tried = new Set();
    for (const id of near) {
      const e = G.E[id], p = e.p;
      for (const v of [e.a, e.b]) {
        if (v === fv || v === tv || tried.has(v)) continue; tried.add(v);
        const [x, y] = at(v), t = ((x - from[0]) * dx + (y - from[1]) * dy) / L; // along the way, in pixels
        if (t > 0 && t < L && Math.abs((x - from[0]) * dy - (y - from[1]) * dx) / L < 1.2 && t < bt) { bt = t; best = { v }; }
      }
      for (let i = 0; i + 3 < p.length; i += 2) {
        const ux = p[i + 2] - p[i], uy = p[i + 3] - p[i + 1], d = dx * uy - dy * ux; if (Math.abs(d) < 1e-12) continue;
        const cx = p[i] - from[0], cy = p[i + 1] - from[1], t = (cx * uy - cy * ux) / d * L, q = (cx * dy - cy * dx) / d;
        if (q < 0 || q > 1 || t < 0.01 || t > L - 0.01) continue;
        if (t < bt - 1.2 || (t < bt && !(best && best.v !== undefined))) { bt = t; best = { id, x: from[0] + dx * t / L, y: from[1] + dy * t / L, t, L }; }
      }
    }
    return best;
  };
  // the sides and corners along one face, starting along side id from its a (dir 1) or b (dir -1)
  const walk = (id0, dir0) => {
    const outs = v => {
      const L = [];
      for (const id of G.V[v].e) {
        const { a, b, p } = G.E[id], n = p.length, ang = (i, s) => { let j = i + s; while (j > 0 && j < n - 2 && Math.hypot(p[j] - p[i], p[j + 1] - p[i + 1]) < 1e-6) j += s; return Math.atan2(p[j + 1] - p[i + 1], p[j] - p[i]); };
        if (a === v) L.push({ id, dir: 1, g: ang(0, 2) }); if (b === v) L.push({ id, dir: -1, g: ang(n - 2, -2) });
      }
      return L.sort((p, q) => p.g - q.g);
    };
    const steps = [], pts = []; let id = id0, dir = dir0;
    do {
      const e = G.E[id], p = e.p, n = p.length; steps.push([id, dir]);
      for (let i = 0; i < n - 2; i += 2) { const j = dir > 0 ? i : n - 2 - i; pts.push(p[j], p[j + 1]); }
      const L = outs(dir > 0 ? e.b : e.a), k = L.findIndex(o => o.id === id && o.dir === -dir), o = L[(k + 1) % L.length];
      for (const [q, r] of [[k, (k + 1) % L.length]]) if (L.length > 1 && Math.abs(Math.sin((L[q].g - L[r].g) / 2)) < 0.004) refuse(TOO_CLOSE);
      id = o.id; dir = o.dir;
    } while ((id !== id0 || dir !== dir0) && steps.length < 1e5);
    return { steps, pts, area: areaOf(pts), ids: new Set(steps.map(q => q[0])) };
  };
  const faceAt = (x, y, F) => [...F].find(f => f >= 0 && f !== M.out && inPolys(x, y, [...G.FE[f]].map(id => G.E[id].p)));
  // a new side with bends from one vertex to another, or a closed one by itself (a < 0), dividing the piece it lies in
  const divide = (a, bends, b) => {
    const pts = [...(a >= 0 ? [at(a)] : []), ...bends, b >= 0 ? at(b) : bends[0]];
    if (a >= 0 && a === b && bends.length < 2) refuse('An outline needs at least three points');
    if (a >= 0 && !bends.length && G.V[a].e.some(id => { const e = G.E[id]; return (e.a === b || e.b === b) && e.a !== e.b && isStraight(e.p); })) {
      for (const id of G.V[a].e) { const e = G.E[id]; if ((e.a === b || e.b === b) && isStraight(e.p)) lineSide.add(id); } // there is a side already
      return;
    }
    let far = 0; for (let i = 1; i < pts.length; i++) if (Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]) > Math.hypot(pts[far + 1][0] - pts[far][0], pts[far + 1][1] - pts[far][1])) far = i - 1;
    const mx = (pts[far][0] + pts[far + 1][0]) / 2, my = (pts[far][1] + pts[far + 1][1]) / 2;
    let F;
    if (a >= 0) { const around = v => new Set(G.V[v].e.flatMap(id => [G.E[id].f0, G.E[id].f1])), B = around(b); F = [...around(a)].filter(f => B.has(f)); }
    else { const x = Math.floor(mx), y = Math.floor(my); F = new Set(); for (let q = -2; q <= 2; q++) for (let p = -2; p <= 2; p++) if (x + p >= 0 && y + q >= 0 && x + p < R && y + q < R) F.add(M.base[(y + q) * R + x + p]); for (const [g, f] of split) if (F.has(f)) F.add(g); }
    const f = faceAt(mx, my, F); if (f === undefined) refuse(TOO_CLOSE);
    const own = [...G.FE[f]], vs = [], sides = [];
    const mid = a >= 0 ? bends : bends.slice(1), first = a >= 0 ? a : newV(...bends[0], []);
    vs.push(first); for (const q of mid) vs.push(newV(q[0], q[1], [])); vs.push(b >= 0 ? b : first);
    const plan = new Map();
    for (let i = 0; i + 1 < vs.length; i++) { const p = Float64Array.from([...at(vs[i]), ...at(vs[i + 1])]); sides.push(newE({ a: vs[i], b: vs[i + 1], f0: f, f1: f, p })); plan.set(sides[i], p); }
    if (crosses(plan, new Set(sides))) refuse(TOO_CLOSE);
    sides.forEach((id, i) => { drawnSides.add(id); for (const v of [vs[i], vs[i + 1]]) link(v, L => [...L, id]); });
    const X = walk(sides[0], 1), Y = walk(sides[0], -1);
    if (X.steps.some(([id, d]) => id === sides[0] && d < 0)) refuse('This would not divide the piece');
    // walked this way round, the area is negative for the inside of a loop
    const small = X.area < 0 && (Y.area >= 0 || X.area > Y.area) ? X : Y, g = newT(), border = id => G.E[id].f0 < 0 || G.E[id].f1 < 0;
    const mine = own.filter(id => small.ids.has(id) || (!X.ids.has(id) && !Y.ids.has(id) && inPolys(G.E[id].p[0], G.E[id].p[1], [small.pts], true)));
    if (M.seamless && mine.some(border) && own.some(id => border(id) && !mine.includes(id))) refuse('This piece carries on across the edge, so it cannot be divided there');
    for (const id of mine) { const e = G.E[id]; setE(id, { ...e, f0: e.f0 === f ? g : e.f0, f1: e.f1 === f ? g : e.f1 }); }
    for (const id of sides) setE(id, { ...G.E[id], f1: g });
    split.push([g, f]);
  };
  const facesOf = () => { const F = new Set(); for (const [id, o] of E0) for (const e of [o, G.E[id]]) { F.add(e.f0); F.add(e.f1); } F.delete(-1); return [...F]; };
  const undoAll = () => applyState({ V: [...V0], E: [...E0], S: [] });
  const absorb = r => { for (const [id, rec] of r.before.V) if (!V0.has(id)) V0.set(id, rec); for (const [id, rec] of r.before.E) if (!E0.has(id)) E0.set(id, rec); };
  try {
    const find = n => { // the vertex for a node on the pattern
      if (n[0] === 'v') { const v = G.V[n[1]]; if (!v || v.dead) refuse('That point is gone'); for (const id of v.e) smoothOut(id); return n[1]; }
      const all = [n[1]]; for (let i = 0; i < all.length; i++) all.push(...(parts.get(all[i]) || []));
      const live = all.filter(id => G.E[id] && !G.E[id].dead); if (!live.length) refuse('That side is gone');
      if (nodes.length > 1) for (const id of live) smoothOut(id);
      const v = cutSide(live.reduce((a, b) => nearestOn(G.E[b].p, n[2], n[3]).d < nearestOn(G.E[a].p, n[2], n[3]).d ? b : a), n[2], n[3]);
      if (nodes.length > 1) for (const id of G.V[v].e) smoothOut(id);
      return v;
    };
    const onPattern = n => typeof n[0] === 'string', trace = [];
    let cur, curV = -1, run, prefix = null;
    if (onPattern(nodes[0])) { curV = find(nodes[0]); cur = at(curV); run = { v: curV, pts: [] }; }
    else { cur = nodes[0]; run = { v: -1, pts: [cur] }; }
    trace.push(...cur);
    const startV = curV, arrive = v => {
      if (run.v < 0) prefix = { pts: run.pts, v }; else if (run.pts.length || run.v !== v) divide(run.v, run.pts, v);
      run = { v, pts: [] }; cur = at(v); curV = v; trace.push(...cur);
    };
    const todo = closed ? [...nodes.slice(1), nodes[0]] : nodes.slice(1);
    todo.forEach((n, i) => {
      const last = closed && i === todo.length - 1, tv = last ? startV : onPattern(n) ? find(n) : -1, to = tv >= 0 ? at(tv) : n;
      let goal = { p: to, v: tv };
      for (let guard = 0; ; guard++) {
        if (guard > 500) refuse(TOO_CLOSE);
        const h = firstHit(cur, curV, goal.p, goal.v);
        if (!h) {
          if (goal.v >= 0) arrive(goal.v); else if (!last) { run.pts.push(goal.p); cur = goal.p; curV = -1; trace.push(...cur); }
          if (goal.p === to) break;
          goal = { p: to, v: tv }; if (goal.v === curV && curV >= 0) break;
          continue;
        }
        if (h.v !== undefined) { goal = { p: at(h.v), v: h.v }; continue; }
        if (smoothOut(h.id)) continue;
        const e = G.E[h.id];
        if (isBorderEdge(e)) refuse('Sides have to stay on the canvas');
        if (curV >= 0 && h.t < 1.2 || goal.v >= 0 && h.L - h.t < 1.2) refuse(TOO_CLOSE);
        const w = cutSide(h.id, h.x, h.y); if (w === curV) refuse(TOO_CLOSE);
        goal = { p: at(w), v: w };
      }
    });
    if (closed && startV < 0) {
      if (prefix) divide(run.v, [...run.pts, ...prefix.pts], prefix.v);
      else { if (run.pts.length < 3) refuse('An outline needs at least three points'); divide(-1, run.pts, -1); }
    }
    if (nodes.length > 1 && !split.length && !(closed && lineSide.size)) refuse('There is already a side here');
    let count = rasterFaces(facesOf()), inside = null;
    const sizes = () => { const n = new Uint32Array(M.T); for (let i = 0; i < R * R; i++) n[M.base[i]]++; return n; };
    if (closed) { // everything inside becomes one piece
      const all = sizes(), inn = new Uint32Array(M.T), F = new Set(); let x0 = R, y0 = R, x1 = 0, y1 = 0;
      for (let i = 0; i < trace.length; i += 2) { x0 = Math.min(x0, trace[i]); x1 = Math.max(x1, trace[i]); y0 = Math.min(y0, trace[i + 1]); y1 = Math.max(y1, trace[i + 1]); }
      for (let y = Math.max(0, Math.floor(y0)); y < Math.min(R, y1); y++) for (let x = Math.max(0, Math.floor(x0)); x < Math.min(R, x1); x++) if (inPolys(x + .5, y + .5, [trace], true)) inn[M.base[y * R + x]]++;
      for (let f = 0; f < M.T; f++) if (f !== M.out && inn[f] * 2 > all[f]) F.add(f);
      if (!F.size) refuse('This outline is too small');
      const r = opRemoveSides(insideSides(F)); if (r) absorb(r);
      inside = [...F].filter(f => G.FE[f].size);
      count = new Map(sizes().entries());
    }
    // a path passing close to a corner leaves a sliver: give it to a neighbour, but never across the path itself
    const cut = new Set(split.flat()), walls = lineSides();
    for (const f of cut) {
      if (!G.FE[f].size || count.get(f) >= TINY) continue;
      const free = [...G.FE[f]].filter(id => !drawnSides.has(id) && !walls.has(id) && !isBorderEdge(G.E[id])).sort((a, b) => strokeLenOf(G.E[b].p) - strokeLenOf(G.E[a].p) || a - b);
      const r = free.reduce((got, id) => got || opRemoveSides([id]), null);
      if (!r) refuse('That would leave a sliver too small to see');
      absorb(r); if (inside) inside = inside.filter(q => G.FE[q].size);
    }
    if (closed && !inside.length) refuse('This outline is too small');
    const left = sizes(); for (const f of cut) if (G.FE[f].size && left[f] < TINY) refuse('That would leave a sliver too small to see');
    if (nodes.length > 1 && !split.some(([g]) => [...drawnSides].some(id => !G.E[id].dead)) && !closed) refuse('That would leave a sliver too small to see');
    if (nodes.length === 1 && !vn) refuse('There is already a dot here');
    const after = grab([...V0.keys()], [...E0.keys()], []);
    return { before: { V: [...V0], E: [...E0], S: [] }, after, split, inside, dot: curV, cmd: ['a', nodes, closed ? 1 : 0, vb, vn, eb, en, tb, tn] };
  } catch (e) {
    undoAll(); if (!(e instanceof Refused)) throw e;
    return { err: e.message };
  }
}
// take away a dot that joins just two sides: they become one, straight if both were
function opJoinSides(v) {
  const V0 = G.V[v]; if (!V0 || V0.dead || V0.e.length !== 2 || isCorner(V0) || fixedVert(V0) || G.waveV.has(v)) return null;
  const [i1, i2] = V0.e, e1 = G.E[i1], e2 = G.E[i2]; if (e1.a === e1.b || e2.a === e2.b) return null;
  const rev = p => { const q = new Float64Array(p.length); for (let i = 0; i < p.length; i += 2) { q[i] = p[p.length - 2 - i]; q[i + 1] = p[p.length - 1 - i]; } return q; };
  const p1 = e1.b === v ? e1.p : rev(e1.p), p2 = e2.a === v ? e2.p : rev(e2.p), a = e1.b === v ? e1.a : e1.b, b = e2.a === v ? e2.b : e2.a;
  const bent = Float64Array.from([...p1, ...p2.slice(2)]), direct = Float64Array.from([G.V[a].x, G.V[a].y, G.V[b].x, G.V[b].y]), own = new Set([i1, i2]);
  const tidy = a !== b && !isBorderEdge(e1) && isStraight(p1) && isStraight(p2) && !crosses(new Map([[i1, direct]]), own)
    && !G.V.some((q, i) => !q.dead && i !== v && i !== a && i !== b && segDist(q.x, q.y, ...direct) < 1.2);
  for (const p of tidy ? [direct, bent] : [bent]) {
    const before = grab([...new Set([v, a, b])], [i1, i2], []), after = grab([...new Set([v, a, b])], [i1, i2], []);
    for (const [id, rec] of after.V) if (id === v) { rec.dead = true; rec.e = []; } else rec.e = [...new Set(rec.e.map(i => i === i2 ? i1 : i))];
    Object.assign(after.E[0][1], { a, b, p, sm: e1.sm || e2.sm }); after.E[1][1].dead = true;
    const n = applyState(after);
    if (p === direct && [e1.f0, e1.f1].some(f => !(n.get(f) >= TINY))) { applyState(before); continue; }
    return { before, after, cmd: ['j', v] };
  }
  return null;
}
