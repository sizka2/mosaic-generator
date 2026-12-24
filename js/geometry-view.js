/* ---------- geometry view ---------- */
const ov = $('ov'), octx = ov.getContext('2d');
let sel = null, drag = null, dragRaf = 0;
// --- the scrolling frame ---
const pane = $('pane'), paneAt = { x: 0, y: 0, w: 0 }; // scroll position as a share of the sheet, whose width was w
const sheetW = () => $('sheet').getBoundingClientRect().width;
function notePane() { const w = sheetW(); Object.assign(paneAt, { x: pane.scrollLeft / w, y: pane.scrollTop / w, w }); }
function fitBars() { $('wrap').style.setProperty('--bar', pane.offsetWidth - pane.clientWidth + 'px'); }
function centrePane() {
  fitBars();
  const c = cv.getBoundingClientRect(), p = $('wrap').getBoundingClientRect();
  pane.scrollLeft += c.left - p.left; pane.scrollTop += c.top - p.top; notePane();
}
pane.addEventListener('scroll', () => {
  if (!isGeo() || Math.abs(sheetW() - paneAt.w) > 0.5) return; // a resize: sizeOverlay puts the position back
  notePane(); followScroll();
});
// the pointer stays still on the screen while the sheet moves under it
let ptr = null, edgeRaf = 0, edgeT = 0;
const trackPtr = e => { ptr = { clientX: e.clientX, clientY: e.clientY, shiftKey: e.shiftKey }; };
function followScroll() {
  if (!drag || !ptr) return;
  const [x, y] = canvasPt(ptr);
  if (drag.type === 'freeline') drag.raw.push([x, y]);
  editMove(x, y, ptr.shiftKey);
}
// dragging past the edge of the frame scrolls it, faster the further out
function edgeScroll(now) {
  if (now === undefined) { if (!edgeRaf) { edgeT = 0; edgeRaf = requestAnimationFrame(edgeScroll); } return; }
  edgeRaf = 0; if (!drag || !ptr) return;
  const q = pane.getBoundingClientRect(), r = { left: q.left, top: q.top, right: q.left + pane.clientWidth, bottom: q.top + pane.clientHeight }, past = (v, lo, hi) => v < lo ? v - lo : v > hi ? v - hi : 0;
  const dx = past(ptr.clientX, r.left, r.right), dy = past(ptr.clientY, r.top, r.bottom); if (!dx && !dy) return;
  const dt = edgeT ? Math.min(50, now - edgeT) : 16, step = d => d && Math.sign(d) * Math.max(1, Math.min(1.2, 0.1 + Math.abs(d) * 0.01) * dt);
  const x0 = pane.scrollLeft, y0 = pane.scrollTop;
  pane.scrollLeft += step(dx); pane.scrollTop += step(dy); edgeT = now;
  if (pane.scrollLeft === x0 && pane.scrollTop === y0) return; // the end of the margin
  followScroll(); edgeRaf = requestAnimationFrame(edgeScroll);
}
// two fingers scroll; whatever the first one had begun is dropped
const fingers = new Map(); let panning = null;
const midpoint = () => { const f = [...fingers.values()], n = f.length; return n < 2 ? null : { n, x: f.reduce((s, p) => s + p[0], 0) / n, y: f.reduce((s, p) => s + p[1], 0) / n }; };
// measured from where the fingers last changed: scroll positions are rounded, and small steps would lose distance
const startPan = () => { panning = { at: midpoint(), x: pane.scrollLeft, y: pane.scrollTop }; };
function fingerDown(e) {
  if (e.pointerType !== 'touch') return false;
  fingers.set(e.pointerId, [e.clientX, e.clientY]);
  if (fingers.size < 2) return false;
  if (drag) dropDrag();
  dropStroke();
  startPan(); return true;
}
function fingerMove(e) {
  if (!fingers.has(e.pointerId)) return false;
  fingers.set(e.pointerId, [e.clientX, e.clientY]);
  if (!panning) return false;
  const m = midpoint();
  if (m && panning.at) { pane.scrollLeft = panning.x - (m.x - panning.at.x); pane.scrollTop = panning.y - (m.y - panning.at.y); }
  return true;
}
function fingerUp(e) {
  fingers.delete(e.pointerId); if (!panning) return false;
  if (fingers.size) startPan(); else panning = null; // edit again once all fingers are up
  return true;
}
function sizeOverlay() {
  if (!isGeo()) return;
  fitBars();
  if (paneAt.w && Math.abs(sheetW() - paneAt.w) > 0.5) { const w = sheetW(); pane.scrollLeft = paneAt.x * w; pane.scrollTop = paneAt.y * w; paneAt.w = w; }
  const w = Math.max(1, Math.round($('sheet').getBoundingClientRect().width * (devicePixelRatio || 1)));
  if (ov.width !== w) ov.width = ov.height = w;
  drawOverlay();
}
if (window.ResizeObserver) new ResizeObserver(sizeOverlay).observe($('sheet'));
const underShape = (x, y) => M.shapes.some(q => q.alive && q.g.sd(x, y) < 0);
function shapePath(c, g) {
  const { kind, x, y, size, t } = g.sp || g;
  c.beginPath();
  if (kind === 'circle') c.arc(x, y, size, 0, 6.2832);
  else if (kind === 'crescent') {
    const d = size * 0.5, ir = size * 0.78, a = (d * d + size * size - ir * ir) / (2 * d), al = Math.acos(a / size);
    const ox = x + d * Math.cos(t), oy = y + d * Math.sin(t);
    const pm = [x + size * Math.cos(t - al), y + size * Math.sin(t - al)], pp = [x + size * Math.cos(t + al), y + size * Math.sin(t + al)];
    c.arc(x, y, size, t + al, t - al + 6.2832);
    c.arc(ox, oy, ir, Math.atan2(pm[1] - oy, pm[0] - ox), Math.atan2(pp[1] - oy, pp[0] - ox), true);
    c.closePath();
  } else {
    const m = kind === 'square' ? 4 : 3, rr = size / Math.cos(Math.PI / m);
    for (let k = 0; k < m; k++) { const a = t + (k + .5) * 6.2832 / m; c.lineTo(x + rr * Math.cos(a), y + rr * Math.sin(a)); }
    c.closePath();
  }
}
// joints and shape outlines, kept on their own canvas so that dragging only redraws the handles
const geoLayer = { cv: document.createElement('canvas'), G: null, ink: '', stale: true };
function drawGeoLayer(k, px) {
  const c = geoLayer.cv, ink = getComputedStyle(document.body).color;
  if (!geoLayer.stale && geoLayer.G === G && geoLayer.ink === ink && c.width === ov.width) return;
  Object.assign(geoLayer, { G, ink, stale: false });
  c.width = c.height = ov.width; // also clears it
  const g = c.getContext('2d'); g.setTransform(k, 0, 0, k, MARGIN * k, MARGIN * k); g.lineJoin = g.lineCap = 'round'; g.strokeStyle = ink;
  g.beginPath(); if (M.round) g.arc(R / 2, R / 2, M.rc, 0, 6.2832); else g.rect(0, 0, R, R);
  g.lineWidth = 1.6 * px; g.stroke();
  g.beginPath();
  if (!st.hideOutlines) for (const e of G.E) { if (e.dead || isBorderEdge(e)) continue; const p = e.p; g.moveTo(p[0], p[1]); for (let i = 2; i < p.length; i += 2) g.lineTo(p[i], p[i + 1]); }
  g.lineWidth = 1.1 * px; g.stroke();
  // back to front, each shape hides what lies under it
  M.shapes.map((q, i) => [zOf(q, i), q]).filter(([, q]) => q.alive).sort((a, b) => a[0] - b[0]).forEach(([, q]) => {
    shapePath(g, q.sp);
    g.globalCompositeOperation = 'destination-out'; g.fill(); g.globalCompositeOperation = 'source-over';
    g.lineWidth = 1.6 * px; g.stroke();
  });
  if (cols && cols.some(isGrout)) { g.globalCompositeOperation = 'destination-over'; g.drawImage(groutHatch(ink), 0, 0, R, R); }
  if (st.hideOutlines) { // the pieces in plain colour, without joints, as faint as the mosaic they stand in for
    g.globalCompositeOperation = 'destination-over'; g.globalAlpha = 0.4;
    g.drawImage(flatPieces(), 0, 0, R, R);
  }
}
// stripes over the grout, to show where pieces can be brought back
function groutHatch(ink) {
  const c = document.createElement('canvas'); c.width = c.height = R;
  const x = c.getContext('2d'), im = x.createImageData(R, R), px = new Uint32Array(im.data.buffer), bare = Array.from(cols, (_, t) => t !== M.out && isGrout(colAt(t)));
  for (let i = 0; i < R * R; i++) if (bare[M.lab[i]]) px[i] = ((i & R - 1) + (i >> 10)) % 14 < 3 ? 0x90000000 : 0x38000000;
  x.globalCompositeOperation = 'copy'; x.putImageData(im, 0, 0);
  x.globalCompositeOperation = 'source-in'; x.fillStyle = ink; x.fillRect(0, 0, R, R); return c;
}
function flatPieces() {
  const c = document.createElement('canvas'); c.width = c.height = R;
  const x = c.getContext('2d'), im = x.createImageData(R, R), px = new Uint32Array(im.data.buffer), pack = (r, g, b) => (255 << 24 | b << 16 | g << 8 | r) >>> 0;
  const of = Array.from(cols, (_, t) => colAt(t)).map((v, t) => t === M.out ? 0 : v < 0 ? pack(...(isGrout(v) ? GROUT : BLANK)) : pack(v >> 16 & 255, v >> 8 & 255, v & 255));
  for (let i = 0; i < R * R; i++) px[i] = of[M.lab[i]];
  x.putImageData(im, 0, 0); return c;
}
const redrawTheme = () => { if (M && isGeo()) drawOverlay(); };
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', redrawTheme);
new MutationObserver(redrawTheme).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
function drawOverlay() {
  octx.setTransform(1, 0, 0, 1, 0, 0); octx.clearRect(0, 0, ov.width, ov.height);
  if (!isGeo() || !M || !G) return;
  const k = ov.width / (R + 2 * MARGIN), px = (devicePixelRatio || 1) / k; // px: one CSS pixel in mosaic units
  drawGeoLayer(k, px); octx.drawImage(geoLayer.cv, 0, 0);
  octx.setTransform(k, 0, 0, k, MARGIN * k, MARGIN * k); octx.lineJoin = 'round'; octx.lineCap = 'round';
  const stroke = (col, w) => { octx.strokeStyle = 'rgba(10,14,24,.75)'; octx.lineWidth = (w + 2) * px; octx.stroke(); octx.strokeStyle = col; octx.lineWidth = w * px; octx.stroke(); };
  if (hover && hover.region && !drag) octx.drawImage(regionTint(hover.region), 0, 0, R, R);
  if (drag && drag.type === 'v' && drag.plan && drag.plan.edges) {
    octx.beginPath();
    for (const p of drag.plan.edges.values()) { octx.moveTo(p[0], p[1]); for (let i = 2; i < p.length; i += 2) octx.lineTo(p[i], p[i + 1]); }
    stroke(drag.plan.ok ? '#fff' : '#ff5a4a', 1.6);
  }
  if (drag && drag.type === 's' && drag.cur) {
    const q = M.shapes[drag.id];
    shapePath(octx, { ...q.sp, x: drag.cur[0], y: drag.cur[1] });
    stroke(drag.ok ? '#fff' : '#ff5a4a', 1.6);
  }
  if (sel && sel.type === 'e' && G.E[sel.id] && !G.E[sel.id].dead) {
    const p = G.E[sel.id].p; octx.beginPath(); for (let i = 0; i < p.length; i += 2) octx.lineTo(p[i], p[i + 1]);
    stroke('#ffd23f', 3);
  }
  // waves and lines: the curve, under everything else
  const WC = '#2ec4b6', LC = '#d264e8';
  (M.waveCtl || []).forEach((w, k) => {
    if (!w.alive) return;
    const pts = drag && drag.type === 'w' && drag.id === k && drag.cur ? dragPts(drag) : (M.waveEff[k] || w.pts);
    const W = drag && drag.type === 'w' && drag.id === k ? curveOf(w, pts) : (M.waveCurves[k] || curveOf(w, pts));
    octx.beginPath(); octx.moveTo(W.p[0], W.p[1]); for (let i = 2; i < W.p.length; i += 2) octx.lineTo(W.p[i], W.p[i + 1]);
    stroke(drawn(w) ? LC : WC, 2);
  });
  if (drag && drag.type === 'newline' && drag.cur) { octx.beginPath(); octx.moveTo(...drag.a); octx.lineTo(...drag.cur); stroke(LC, 2); }
  if (drag && drag.type === 'freeline') { octx.beginPath(); drag.raw.forEach(p => octx.lineTo(p[0], p[1])); stroke(LC, 2); }
  if (drag && drag.type === 'box' && drag.cur) {
    const w = boxLine(drag.kind, drag.a, drag.cur), W = curveOf(w, w.pts);
    octx.beginPath(); for (let i = 0; i < W.p.length; i += 2) octx.lineTo(W.p[i], W.p[i + 1]);
    stroke(drag.even ? '#ffd23f' : LC, drag.even ? 2.6 : 2); // yellow: snapped to a circle or square
  }
  const r = 3.2 * px;
  octx.beginPath();
  const adding = st.tool === 'side'; // it can start from any dot, so all of them show
  if (!st.hideVerts || adding) G.V.forEach((v, i) => {
    if (v.dead || isCorner(v) || fixedVert(v) || (sel && sel.type === 'v' && sel.id === i) || underShape(v.x, v.y) || (G.waveV && G.waveV.has(i))) return;
    if (drag && drag.type === 'v' && drag.id === i) return;
    octx.moveTo(v.x + r, v.y); octx.arc(v.x, v.y, r, 0, 6.2832);
  });
  octx.fillStyle = 'rgba(255,255,255,.92)'; octx.fill(); octx.strokeStyle = 'rgba(10,14,24,.7)'; octx.lineWidth = px; octx.stroke();
  if ((!st.hideLineVerts || adding) && G.waveV && G.waveV.size) for (const line of [false, true]) { // corners riding a wave or a line
    octx.beginPath();
    for (const i of G.waveV.keys()) { const v = G.V[i]; if (v.dead || (bareVert(i) && !adding) || ridesLine(i) !== line || underShape(v.x, v.y)) continue; octx.moveTo(v.x + r, v.y); octx.arc(v.x, v.y, r, 0, 6.2832); }
    octx.fillStyle = line ? LC : WC; octx.fill(); octx.strokeStyle = 'rgba(10,14,24,.7)'; octx.lineWidth = px; octx.stroke();
  }
  const square = (x, y, h, col) => { octx.beginPath(); octx.rect(x - h, y - h, 2 * h, 2 * h); octx.fillStyle = col; octx.fill(); octx.strokeStyle = 'rgba(10,14,24,.85)'; octx.lineWidth = 1.3 * px; octx.stroke(); };
  (M.waveCtl || []).forEach((w, k) => {
    if (!w.alive) return;
    const pts = drag && drag.type === 'w' && drag.id === k && drag.cur ? dragPts(drag) : (M.waveEff[k] || w.pts);
    pts.forEach(([x, y], i) => {
      const on = sel && sel.type === 'w' && sel.id === k && (sel.i === i || !drag), h = (on && sel.i === i ? 5.5 : 4.5) * px;
      square(x, y, h, on && sel.i === i ? '#ffd23f' : on ? (drawn(w) ? LC : WC) : '#fff');
    });
  });
  if (drag && drag.type === 'freeline') { const on = !drag.snap && closesLoop(drag.raw); square(...drag.raw[0], (on ? 7 : 4.5) * px, on ? '#ffd23f' : '#fff'); }
  if (drag && drag.type === 'newline') { square(...drag.a, 4.5 * px, '#fff'); if (drag.cur) square(...drag.cur, 5.5 * px, '#ffd23f'); }
  const snap = drag ? drag.snap : hover && hover.snap; if (snap) square(...snap.at, 7 * px, '#ffd23f'); // where the end will snap
  M.shapes.forEach((q, i) => {
    if (!q.alive) return;
    const [x, y] = drag && drag.type === 's' && drag.id === i && drag.cur ? drag.cur : [q.g.x, q.g.y];
    const on = sel && sel.type === 's' && sel.id === i;
    octx.beginPath(); octx.arc(x, y, 7 * px, 0, 6.2832); stroke(on ? '#ffd23f' : '#fff', on ? 2.6 : 2);
    octx.beginPath(); octx.arc(x, y, 1.8 * px, 0, 6.2832); octx.fillStyle = on ? '#ffd23f' : '#fff'; octx.fill();
  });
  if (adding) drawTrail(px, stroke);
  let sv = null;
  if (drag && drag.type === 'v') sv = drag.plan ? [drag.plan.x, drag.plan.y, drag.plan.ok] : [G.V[drag.id].x, G.V[drag.id].y, true];
  else if (sel && sel.type === 'v' && !G.V[sel.id].dead) sv = [G.V[sel.id].x, G.V[sel.id].y, true];
  if (sv) {
    octx.beginPath(); octx.arc(sv[0], sv[1], 5 * px, 0, 6.2832);
    octx.fillStyle = sv[2] ? '#ffd23f' : '#ff5a4a'; octx.fill(); octx.strokeStyle = 'rgba(10,14,24,.8)'; octx.lineWidth = 1.4 * px; octx.stroke();
  }
}
// a wave's or line's control points with one of them moved (a wave's ends stay on the edge or outside it)
function wavePts(k, i, [x, y]) {
  const pts = (M.waveEff[k] || M.waveCtl[k].pts).map(p => p.slice());
  const w = M.waveCtl[k];
  if (w.free && (w.closed || (i > 0 && i < pts.length - 1))) { pts[i] = inReach(x, y); return pts; }
  pts[i] = drawn(w) || ((i === 0 || i === 4) && beyond(x, y, M.round) > 0) ? lineEnd(x, y, M.round, M.s) : i === 0 || i === 4 ? toEdge(x, y, M.round) : inReach(x, y);
  return pts;
}
// --- snapping line ends to the nodes (squares) of lines and waves ---
let hover = null; // under the pointer with no button down: { snap } for the line tools, { region } for Merge inside
// the node within reach: { w, id, i, at } or null. own: a line being reshaped, of which only the other end counts; not: a node to pass over
function snapTarget(x, y, own, ownI, not) {
  if (!st.snap) return null;
  let best = null, bd = 12 * R / cv.getBoundingClientRect().width;
  M.waveCtl.forEach((w, id) => {
    if (!w.alive) return;
    const pts = M.waveEff[id] || w.pts, z = pts.length - 1;
    pts.forEach((p, i) => {
      if (w === own && !(z >= 3 && i === z - ownI)) return;
      if (not && not.w === w && not.i === i) return;
      const d = Math.hypot(p[0] - x, p[1] - y); if (d < bd) { bd = d; best = { w, id, i, at: p.slice() }; }
    });
  });
  return best;
}
const isEnd = (w, i) => drawn(w) && !w.closed && (i === 0 || i === w.pts.length - 1);
const reversed = w => { const z = w.pts.length - 1; return { ...w, pts: w.pts.slice().reverse(), corners: (w.corners || []).map(c => z - c).sort((a, b) => a - b) }; };
// does the way from the end of A into the start of B turn sharply? Straight lines always meet in a corner
function sharpJoin(A, B) {
  if (A.pts.length === 2 || B.pts.length === 2 || (A.corners || []).includes(A.pts.length - 1) || (B.corners || []).includes(0)) return true;
  const p = curveOf(A, A.pts).p, q = curveOf(B, B.pts).p, n = p.length, a = Math.min(n - 2, 20), b = Math.min(q.length - 2, 20);
  const t = Math.atan2(q[b + 1] - q[1], q[b] - q[0]) - Math.atan2(p[n - 1] - p[n - 1 - a], p[n - 2] - p[n - 2 - a]);
  return Math.abs(Math.atan2(Math.sin(t), Math.cos(t))) > 1.05;
}
// join the end of line own lying at a point with another line's end there, or its own other end. Returns the joined line or null
function joinLines(own, at) {
  const L = M.waveCtl, ends = [];
  for (const w of L) if (w.alive && drawn(w) && !w.closed) for (const i of [0, w.pts.length - 1]) if (Math.hypot(w.pts[i][0] - at[0], w.pts[i][1] - at[1]) < 0.5) ends.push({ w, i });
  const a = ends.find(e => e.w === own), b = ends.find(e => e !== a); if (!a || !b) return null;
  if (a.w === b.w) {
    if (own.pts.length < 4) return null;
    const z = own.pts.length - 1, sharp = sharpJoin(own, own), c = (own.corners || []).filter(i => i > 0 && i < z);
    own.pts.pop(); return Object.assign(own, { free: true, closed: true, corners: sharp ? [0, ...c] : c });
  }
  const A = a.i ? a.w : reversed(a.w), B = b.i ? reversed(b.w) : b.w, z = A.pts.length - 1, sharp = sharpJoin(A, B);
  const corners = [...(A.corners || []).filter(c => c < z), ...(sharp ? [z] : []), ...(B.corners || []).filter(c => c > 0).map(c => c + z)];
  const [keep, gone] = L.indexOf(a.w) < L.indexOf(b.w) ? [a.w, b.w] : [b.w, a.w];
  Object.assign(keep, { pts: [...A.pts, ...B.pts.slice(1)].map(p => p.slice()), free: true, closed: false, corners });
  L.splice(L.indexOf(gone), 1);
  return keep;
}
// settle a line whose ends were dropped on nodes: ends meeting ends are joined; elsewhere it only touches, and is laid after what it touches
function attach(own, snaps) {
  const L = M.waveCtl, ends = snaps.map(q => isEnd(q.w, q.i)); // as they are now: joining the first changes the lines
  for (const q of snaps) if (q.w !== own) { const e = M.waveEff[L.indexOf(q.w)]; if (e) q.w.pts = e.map(p => p.slice()); }
  for (const [n, q] of snaps.entries()) {
    const got = ends[n] ? joinLines(own, q.at) : null;
    if (got) own = got;
    else if (L.indexOf(q.w) > L.indexOf(own)) { L.splice(L.indexOf(own), 1); L.push(own); }
  }
  return L.indexOf(own);
}

// --- regions: pieces that can be reached from one another without crossing a wave or line ---
let regionCache = null;
// every side a wave or line runs along, also where a corner could not come onto it and the side is not locked to it (G.waveE)
const lineSides = () => new Set([...G.waveE.keys(), ...M.wavePath.flatMap(p => p ? p.edges : [])]);
function regions() {
  if (regionCache && regionCache.G === G) return regionCache;
  const area = new Uint32Array(M.T), of = new Map(), list = [], walls = lineSides(); let total = 0;
  for (let i = 0; i < R * R; i++) if (M.base[i] !== M.out) { area[M.base[i]]++; total++; }
  for (let f = 0; f < M.T; f++) {
    if (!area[f] || of.has(f) || !G.FE[f]) continue;
    const r = { F: new Set([f]), area: 0, edge: false }, todo = [f]; of.set(f, r); list.push(r);
    while (todo.length) {
      const g = todo.pop(); r.area += area[g];
      for (const id of G.FE[g]) {
        const e = G.E[id]; if (e.dead) continue;
        if (isBorderEdge(e)) { r.edge = true; continue; }
        if (walls.has(id)) continue;
        const h = e.f0 === g ? e.f1 : e.f0; if (!of.has(h)) { of.set(h, r); r.F.add(h); todo.push(h); }
      }
    }
  }
  // the canvas edge bounds a region too, but what is left of the canvas around everything is not inside anything
  for (const r of list) r.open = r.edge && r.area > total / 2;
  return (regionCache = { G, of, loops: null });
}
// the enclosed region a piece belongs to, as { F }, or null
function regionOf(f) {
  const c = regions(), r = c.of.get(f); if (!r) return null;
  if (!r.open) return r;
  // a closed line that could not be laid all the way round still counts, by the pieces lying mostly inside it
  if (!c.loops) c.loops = M.waveCtl.map((w, k) => w.alive && w.closed ? { F: piecesInside(k) } : null).filter(Boolean);
  return c.loops.find(q => q.F.has(f)) || null;
}
function regionAt(x, y) {
  if (x < 0 || y < 0 || x >= R || y >= R) return null;
  return regionOf(M.base[(y | 0) * R + (x | 0)]);
}
function regionTint(r) {
  if (r.tint) return r.tint;
  const c = document.createElement('canvas'); c.width = c.height = R;
  const g = c.getContext('2d'), im = g.createImageData(R, R), px = new Uint32Array(im.data.buffer);
  for (let i = 0; i < R * R; i++) if (r.F.has(M.base[i])) px[i] = 0x8c3fd2ff; // yellow, about half opaque
  g.putImageData(im, 0, 0); return (r.tint = c);
}
function mergeRegion(x, y) {
  const r = regionAt(x, y);
  if (!r) { flashTip('Not enclosed — there is a gap in the lines around this, or no line'); return; }
  const op = opRemoveSides(insideSides(r.F)); hover = null;
  if (op) commitGeo(op); else flashTip(M.seamless && insideSides(r.F).some(id => fixedVert(G.V[G.E[id].a]) || fixedVert(G.V[G.E[id].b])) ? EDGE_STAYS : 'Nothing left to merge in this region');
}
// --- free lines: from the pointer's path to a few points on a smooth curve ---
const strokeLen = p => { let L = 0; for (let i = 1; i < p.length; i++) L += Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]); return L; };
function closesLoop(raw) {
  if (!st.snap) return false;
  const a = raw[0], b = raw[raw.length - 1], near = Math.min(40, Math.max(14, M.s * 0.9));
  return Math.hypot(a[0] - b[0], a[1] - b[1]) < near && strokeLen(raw) > Math.max(near * 4, M.s * 3);
}
function resample(p, step) {
  const L = strokeLen(p), n = Math.max(2, Math.round(L / step)), out = [p[0].slice()];
  let i = 1, walked = 0;
  for (let k = 1; k < n; k++) {
    const want = L * k / n;
    for (;;) {
      const d = Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]);
      if (walked + d >= want || i === p.length - 1) { const t = d ? Math.min(1, (want - walked) / d) : 0; out.push([p[i - 1][0] + (p[i][0] - p[i - 1][0]) * t, p[i - 1][1] + (p[i][1] - p[i - 1][1]) * t]); break; }
      walked += d; i++;
    }
  }
  out.push(p[p.length - 1].slice()); return out;
}
// { pts, closed, corners } for a drawn stroke, or null if it is too short to lay
function fitStroke(raw, open) {
  if (raw.length < 2 || strokeLen(raw) < M.s) return null;
  const closed = !open && closesLoop(raw), z = raw.length - 1, STEP = 3;
  let p = raw.map(q => inReach(q[0], q[1]));
  if (closed) { const dx = p[0][0] - p[z][0], dy = p[0][1] - p[z][1]; p = p.map((q, i) => [q[0] + dx * i / z, q[1] + dy * i / z]); } // spread the gap along the stroke
  else {
    const a = lineEnd(raw[0][0], raw[0][1], M.round, M.s), b = lineEnd(raw[z][0], raw[z][1], M.round, M.s);
    p = [a, ...p.slice(1, -1), b];
  }
  p = resample(p, STEP);
  let n = p.length - 1; // for a loop p[n] is p[0] again
  const get = i => closed ? p[((i % n) + n) % n] : p[Math.max(0, Math.min(n, i))];
  // sharp corners: a turn of more than 60 degrees within a few samples
  const turnAt = i => {
    if (!closed && (i < 3 || i > n - 3)) return 0;
    const a = get(i - 5), b = get(i), c = get(i + 5), h = Math.atan2(c[1] - b[1], c[0] - b[0]) - Math.atan2(b[1] - a[1], b[0] - a[0]);
    return Math.abs(Math.atan2(Math.sin(h), Math.cos(h)));
  };
  const turns = Array.from({ length: closed ? n : n + 1 }, (_, i) => turnAt(i)), apart = (i, j) => { const d = Math.abs(i - j); return closed ? Math.min(d, n - d) : d; };
  let corners = [];
  for (const i of turns.map((_, i) => i).filter(i => turns[i] > 1.05).sort((a, b) => turns[b] - turns[a])) if (corners.every(j => apart(i, j) > 6)) corners.push(i);
  corners.sort((a, b) => a - b);
  if (closed && corners.length) { // start a loop on one of its corners
    const c = corners[0]; p = [...p.slice(c, n), ...p.slice(0, c)]; p.push(p[0].slice()); corners = corners.map(i => i - c);
  }
  // iron out the wobble between corners; ends and corners stay put
  const reach = Math.round(Math.max(4, Math.min(8, M.s * 0.2)) * 2 / STEP), fixed = closed && corners.length ? [...corners, n] : closed ? [] : [0, ...corners, n];
  p = p.map((q, i) => {
    const rad = Math.min(reach, ...fixed.map(j => Math.abs(i - j))); if (!rad) return q;
    let x = 0, y = 0, sum = 0;
    for (let d = -rad; d <= rad; d++) { const o = closed ? p[(((i + d) % n) + n) % n] : p[i + d], w = Math.exp(-2 * (d / rad) ** 2); x += o[0] * w; y += o[1] * w; sum += w; }
    return [x / sum, y / sum];
  });
  if (closed) p[n] = p[0].slice();
  // add points where the curve strays from the stroke until it follows closely enough
  const tol = Math.max(2, Math.min(4, M.s * 0.08));
  let at = [...new Set([0, ...corners, ...(closed ? [Math.round(n / 3), Math.round(n * 2 / 3)] : [n])])].sort((a, b) => a - b);
  const build = () => ({ pts: at.map(i => p[i].slice()), alive: true, free: true, closed, corners: corners.map(c => at.indexOf(c)) });
  for (let round = 0; round < 12; round++) {
    const w = build(), W = waveCurve(w.pts, M.round, w, true), add = [];
    for (let k = 0; k < W.knots.length - 1; k++) {
      const i0 = at[k], i1 = k + 1 < at.length ? at[k + 1] : n; if (i1 - i0 < 6) continue;
      let worst = 0, wi = -1;
      for (let i = i0 + 2; i <= i1 - 2; i++) {
        let d = Infinity; for (let j = W.knots[k]; j < W.knots[k + 1]; j++) d = Math.min(d, segDist(p[i][0], p[i][1], W.p[2 * j], W.p[2 * j + 1], W.p[2 * j + 2], W.p[2 * j + 3]));
        if (d > worst) { worst = d; wi = i; }
      }
      if (worst > tol) add.push(Math.max(i0 + 3, Math.min(i1 - 3, wi)));
    }
    if (!add.length) break;
    at = [...at, ...add].sort((a, b) => a - b);
  }
  return build();
}
// --- ellipses and rectangles: closed free lines set out from two opposite corners ---
// the corner opposite a; nearly equal sides become equal
function boxCorner([ax, ay], x, y) {
  [x, y] = inReach(x, y);
  const w = Math.abs(x - ax), h = Math.abs(y - ay), side = Math.min(w, h), even = side >= M.s && Math.abs(w - h) <= Math.max(8, Math.max(w, h) * 0.06);
  return { cur: even ? [ax + Math.sign(x - ax) * side, ay + Math.sign(y - ay) * side] : [x, y], even };
}
function boxLine(kind, [ax, ay], [bx, by]) {
  const cx = (ax + bx) / 2, cy = (ay + by) / 2, rx = Math.abs(bx - ax) / 2, ry = Math.abs(by - ay) / 2;
  const pts = kind === 'rect' ? [[cx - rx, cy - ry], [cx + rx, cy - ry], [cx + rx, cy + ry], [cx - rx, cy + ry]]
    : Array.from({ length: 12 }, (_, i) => [cx + rx * Math.cos(i * Math.PI / 6), cy + ry * Math.sin(i * Math.PI / 6)]);
  return { pts, alive: true, free: true, closed: true, corners: kind === 'rect' ? [0, 1, 2, 3] : [] };
}
// on the edge of a seamless mosaic, where both sides must stay as they are
const fixedVert = v => M.seamless && onBorder(v);
// is this corner hidden? Those on waves and lines and the pattern's own have a setting each
const hiddenVert = i => G.waveV && G.waveV.has(i) ? st.hideLineVerts || bareVert(i) : st.hideVerts;
// a corner on a line whose other sides have been deleted: nothing left to pick there
const bareVert = i => G.V[i].e.length === 2;
function hitTest(x, y) {
  const rect = cv.getBoundingClientRect(), tol = 11 * R / rect.width;
  let best = null, bd = tol;
  (M.waveCtl || []).forEach((w, k) => { if (!w.alive) return; (M.waveEff[k] || w.pts).forEach(([px, py], i) => { const d = Math.max(Math.abs(px - x), Math.abs(py - y)); if (d < bd) { bd = d; best = { type: 'w', id: k, i }; } }); });
  if (best) return best;
  bd = tol;
  let bz = -Infinity; // the frontmost shape under the pointer
  M.shapes.forEach((q, i) => { if (!q.alive) return; const d = Math.hypot(q.g.x - x, q.g.y - y), z = zOf(q, i); if (d < tol && z > bz) { bz = z; best = { type: 's', id: i }; } });
  if (best) return best;
  bd = tol * 0.8;
  G.V.forEach((v, i) => {
    if (v.dead || isCorner(v) || fixedVert(v) || hiddenVert(i)) return;
    const d = Math.hypot(v.x - x, v.y - y);
    if (d < bd && !underShape(v.x, v.y)) { bd = d; best = { type: 'v', id: i }; }
  });
  return best || sideAt(x, y, 6 * R / rect.width);
}
// the side of a piece within reach, unless it is part of a wave, a line or the canvas edge (any: those too)
function sideAt(x, y, reach, any) {
  if ((st.hideOutlines && !any) || underShape(x, y)) return null;
  let best = null, bd = reach; const near = new Set(), c = v => Math.max(0, Math.min(GW - 1, Math.floor(v / GC)));
  for (let q = c(y - reach); q <= c(y + reach); q++) for (let p = c(x - reach); p <= c(x + reach); p++) for (const id of G.cells[q * GW + p]) near.add(id);
  for (const id of near) {
    const e = G.E[id], p = e.p; if (e.dead || (!any && (isBorderEdge(e) || G.waveE.has(id)))) continue;
    for (let i = 0; i + 3 < p.length; i += 2) {
      const dx = p[i + 2] - p[i], dy = p[i + 3] - p[i + 1], t = Math.max(0, Math.min(1, ((x - p[i]) * dx + (y - p[i + 1]) * dy) / (dx * dx + dy * dy || 1)));
      const d = Math.hypot(p[i] + dx * t - x, p[i + 1] + dy * t - y); if (d < bd) { bd = d; best = { type: 'e', id }; }
    }
  }
  return best;
}
function syncSel() { $('delSel').disabled = !sel; $('delAll').disabled = !(sel && sel.type === 'w'); drawOverlay(); }
function refreshGeometry() {
  geoLayer.stale = true; regionCache = null; hover = null; trail = null; syncHist();
  updateSurface();
  updateInfo(); drawOverlay();
}
// Shift-drag the outline of a free line (ellipses and rectangles are free lines too) to resize it in proportion.
// The line under the pointer, with the point grabbed and the one across from it, which stays put.
// With any set, straight lines and waves count too.
function outlineAt(x, y, any) {
  const tol = 11 * R / cv.getBoundingClientRect().width; let best = null, bd = tol;
  (M.waveCtl || []).forEach((w, k) => {
    if (!w.alive || !(w.free || any)) return;
    const q = waveNear(M.waveCurves[k] || curveOf(w, w.pts), x, y, bd); if (!q) return;
    const xs = w.pts.map(p => p[0]), ys = w.pts.map(p => p[1]), d = p => Math.hypot(p[0] - x, p[1] - y);
    const from = w.closed ? [Math.min(...xs) + Math.max(...xs) - q.x, Math.min(...ys) + Math.max(...ys) - q.y]
      : w.pts.reduce((b, p) => Math.hypot(p[0] - q.x, p[1] - q.y) > Math.hypot(b[0] - q.x, b[1] - q.y) ? p : b).slice(); // an open line has nothing across: its farthest node
    bd = q.d; best = { id: k, i: w.pts.reduce((b, p, i) => d(p) < d(w.pts[b]) ? i : b, 0), grab: [q.x, q.y], from };
  });
  return best;
}
function resizedPts(d) {
  const { pts, closed } = M.waveCtl[d.id], [fx, fy] = d.from, gx = d.grab[0] - fx, gy = d.grab[1] - fy;
  const at = f => pts.map(([x, y]) => [fx + (x - fx) * f, fy + (y - fy) * f]);
  const span = j => { const v = pts.map(p => p[j]); return Math.max(...v) - Math.min(...v); };
  const least = Math.min(1, M.s / Math.max(1, closed ? Math.min(span(0), span(1)) : Math.max(span(0), span(1)))); // no smaller than a piece across
  const fits = f => at(f).every(([x, y]) => { const c = inReach(x, y); return Math.hypot(c[0] - x, c[1] - y) < 0.01; });
  let f = Math.max(least, ((d.cur[0] - fx) * gx + (d.cur[1] - fy) * gy) / Math.max(1, gx * gx + gy * gy));
  if (f > 1 && !fits(f)) { let lo = 1, hi = f; for (let i = 0; i < 20; i++) { const m = (lo + hi) / 2; if (fits(m)) lo = m; else hi = m; } f = lo; } // stop at the end of the margin
  return at(f);
}
// what the Move tool would pick up here: a wave or line, by one of its squares or anywhere along it
function movable(x, y) {
  const h = hitTest(x, y); if (h && h.type === 'w') return h;
  const o = outlineAt(x, y, true); return o ? { type: 'w', id: o.id, i: o.i } : null;
}
// every point shifted alike, so the shape is kept exactly; some of it has to stay in view, to be able to fetch it back
function movedPts(d) {
  const { pts } = M.waveCtl[d.id], dx = d.cur[0] - d.move[0], dy = d.cur[1] - d.move[1];
  if (!d.trace) { const { p } = curveOf(M.waveCtl[d.id], pts); d.trace = []; for (let i = 0; i < p.length; i += 8) d.trace.push([p[i], p[i + 1]]); }
  const lo = 15 - MARGIN, hi = R + MARGIN - 15, seen = f => d.trace.some(([x, y]) => x + dx * f > lo && x + dx * f < hi && y + dy * f > lo && y + dy * f < hi);
  let f = 1;
  if (!seen(1)) { let a = 0, b = 1; for (let i = 0; i < 20; i++) { const m = (a + b) / 2; if (seen(m)) a = m; else b = m; } f = a; }
  return pts.map(([x, y]) => [x + dx * f, y + dy * f]);
}
const dragPts = d => d.move ? movedPts(d) : d.grab ? resizedPts(d) : d.snap ? (M.waveEff[d.id] || M.waveCtl[d.id].pts).map((p, i) => i === d.i ? d.snap.at.slice() : p.slice()) : wavePts(d.id, d.i, d.cur);
function editDown(x, y, e) {
  if (busyGeo) return;
  ensureGraph(); hover = null;
  if (st.tool === 'merge') { mergeRegion(x, y); return; }
  if (st.tool === 'side') { ov.setPointerCapture(e.pointerId); trailClick(x, y); drag = { type: 'side', a: [x, y], cur: null }; drawOverlay(); return; }
  const from = st.tool === 'line' || st.tool === 'free' ? snapTarget(x, y) : null;
  if (st.tool === 'line') {
    ov.setPointerCapture(e.pointerId);
    sel = null; drag = { type: 'newline', a: from ? from.at : lineEnd(x, y, M.round, M.s), cur: null, from, snap: null };
    syncSel(); return;
  }
  if (st.tool === 'free') {
    ov.setPointerCapture(e.pointerId);
    sel = null; drag = { type: 'freeline', raw: [from ? from.at : [x, y]], from, snap: null };
    syncSel(); return;
  }
  if (BOX[st.tool]) {
    ov.setPointerCapture(e.pointerId);
    sel = null; drag = { type: 'box', kind: st.tool, a: [x, y], cur: null, even: false };
    syncSel(); return;
  }
  if (st.tool === 'move') {
    sel = movable(x, y); drag = null;
    if (sel) { ov.setPointerCapture(e.pointerId); drag = { ...sel, move: [x, y], cur: null }; ov.style.cursor = 'grabbing'; }
    else flashTip('Grab a wave, line or shape by its outline');
    syncSel(); return;
  }
  const whole = e.shiftKey && outlineAt(x, y);
  if (whole) {
    ov.setPointerCapture(e.pointerId);
    sel = { type: 'w', id: whole.id, i: whole.i }; drag = { type: 'w', ...whole, cur: null };
    ov.style.cursor = 'grabbing'; syncSel(); return;
  }
  const h = hitTest(x, y);
  sel = h; drag = null;
  if (h && h.type !== 'e') { // a side can only be selected
    ov.setPointerCapture(e.pointerId);
    if (h.type === 'w') drag = { type: 'w', id: h.id, i: h.i, cur: null };
    else if (h.type === 's') { const q = M.shapes[h.id]; drag = { type: 's', id: h.id, off: [q.g.x - x, q.g.y - y], cur: null, last: null, ok: true }; }
    else {
      drag = { type: 'v', id: h.id, plan: null, last: null };
      if (M.round && G.V[h.id].e.some(id => isBorderEdge(G.E[id]))) flashTip('Points on the rim stay put — Delete merges the pieces there');
      else if (G.waveV && G.waveV.has(h.id)) { const n = riderName(h.id); flashTip(`This corner follows a ${n} — drag the ${n}’s squares, or press Delete to remove its other sides`); }
    }
    ov.style.cursor = 'grabbing';
  }
  syncSel();
}
// drop a line that is still being drawn, or put back one being moved
function cancelLine() {
  if (!drag || !(drag.move || ['newline', 'freeline', 'box'].includes(drag.type))) return false;
  drag = null; $('tip').textContent = TIPS[st.tool]; drawOverlay(); return true;
}
// give up a drag of any kind, leaving everything as it was
function dropDrag() {
  if (cancelLine()) return;
  drag = null; ov.style.cursor = 'default'; drawOverlay();
}
function editMove(x, y, shift) {
  if (!drag && G && M && !busyGeo && ['merge', 'line', 'free'].includes(st.tool)) { // show what a click would merge, or where a line would snap
    const merge = st.tool === 'merge', at = merge ? regionAt(x, y) : snapTarget(x, y), old = hover && (merge ? hover.region : hover.snap);
    if (merge ? at !== (old || null) : !at !== !old || (at && (at.w !== old.w || at.i !== old.i))) { hover = at ? (merge ? { region: at } : { snap: at }) : null; drawOverlay(); }
    if (merge) ov.style.cursor = at ? 'pointer' : 'default';
    return;
  }
  if (!drag && st.tool === 'move') { ov.style.cursor = G && M && movable(x, y) ? 'move' : 'default'; return; }
  if (st.tool === 'side' && !busyGeo && G) { // what a click would catch, and where the side would go
    if (drag) drag.cur = [x, y];
    hover = { side: catchAt(x, y), at: [x, y] }; ov.style.cursor = hover.side ? 'pointer' : 'crosshair';
    if (!trailRaf) trailRaf = requestAnimationFrame(() => { trailRaf = 0; drawOverlay(); });
    return;
  }
  if (!drag && st.tool !== 'edit') return;
  if (!drag) { const h = G && M && ((shift && outlineAt(x, y)) || hitTest(x, y)); ov.style.cursor = !h ? 'default' : h.type === 'e' ? 'pointer' : 'grab'; return; }
  drag.want = [x, y];
  if (dragRaf) return;
  dragRaf = requestAnimationFrame(dragStep);
}
function dragStep() {
  dragRaf = 0; if (!drag || !drag.want) return;
  const [wx, wy] = drag.want;
  if (drag.type === 'w') {
    const w = M.waveCtl[drag.id]; drag.cur = [wx, wy];
    drag.snap = !drag.grab && !drag.move && isEnd(w, drag.i) ? snapTarget(wx, wy, w, drag.i) : null;
  }
  else if (drag.type === 'box') { Object.assign(drag, boxCorner(drag.a, wx, wy)); $('tip').textContent = drag.even ? BOX[drag.kind] : TIPS[drag.kind]; }
  else if (drag.type === 'freeline') drag.snap = snapTarget(wx, wy, null, 0, drag.from); // its path is collected as the pointer moves
  else if (drag.type === 'newline') { drag.snap = snapTarget(wx, wy, null, 0, drag.from); drag.cur = drag.snap ? drag.snap.at : lineEnd(wx, wy, M.round, M.s); }
  else if (drag.type === 'v') {
    const pl = planMove(drag.id, wx, wy);
    if (pl) { drag.plan = pl; if (pl.ok) drag.last = pl; }
  } else {
    const nx = wx + drag.off[0], ny = wy + drag.off[1];
    drag.cur = [nx, ny]; drag.ok = shapeFits(drag.id, nx, ny); if (drag.ok) drag.last = [nx, ny];
  }
  drag.want = null; drawOverlay();
}
function editUp() {
  if (!drag) return;
  cancelAnimationFrame(dragRaf); dragStep(); // catch up with the last pointer position
  const d = drag; drag = null;
  if (d.type === 'side') { if (d.cur && trail && Math.hypot(d.cur[0] - d.a[0], d.cur[1] - d.a[1]) > 14 * R / cv.getBoundingClientRect().width) trailClick(...d.cur); drawOverlay(); return; } // dragged from one point to the next
  if (d.type === 'freeline') {
    if (d.snap) d.raw.push(d.snap.at);
    const w = fitStroke(d.raw, !!d.snap);
    if (!w) { flashTip('Too short — keep the button down and draw the line'); drawOverlay(); return; }
    const before = cloneWaves(M.waveCtl);
    if (d.from) w.pts[0] = d.from.at.slice();
    if (d.snap) w.pts[w.pts.length - 1] = d.snap.at.slice();
    M.waveCtl.push(w); const id = attach(w, [d.snap, d.from].filter(Boolean));
    sel = { type: 'w', id, i: M.waveCtl[id].closed ? 0 : M.waveCtl[id].pts.length - 1 };
    commitWave(before); syncSel(); return;
  }
  if (d.type === 'box') {
    $('tip').textContent = TIPS[d.kind];
    if (!d.cur || Math.min(Math.abs(d.cur[0] - d.a[0]), Math.abs(d.cur[1] - d.a[1])) < M.s) { flashTip('Too small — it has to be at least a piece wide and high'); drawOverlay(); return; }
    const before = cloneWaves(M.waveCtl);
    M.waveCtl.push(boxLine(d.kind, d.a, d.cur)); sel = { type: 'w', id: M.waveCtl.length - 1, i: 0 };
    commitWave(before); syncSel(); return;
  }
  if (d.type === 'newline') {
    if (!d.cur || Math.hypot(d.cur[0] - d.a[0], d.cur[1] - d.a[1]) < M.s) { flashTip('Too short — drag from one end of the line to the other'); drawOverlay(); return; }
    const before = cloneWaves(M.waveCtl);
    const w = { pts: [d.a, d.cur], alive: true };
    M.waveCtl.push(w); const id = attach(w, [d.snap, d.from].filter(Boolean));
    sel = { type: 'w', id, i: M.waveCtl[id].closed ? 0 : M.waveCtl[id].pts.length - 1 };
    commitWave(before); syncSel(); return;
  }
  ov.style.cursor = 'default';
  let op = null;
  if (d.type === 'v' && d.last) { const v = G.V[d.id]; if (Math.hypot(d.last.x - v.x, d.last.y - v.y) > 0.25) op = opMoveVertex(d.id, d.last.x, d.last.y); }
  if (d.type === 's' && d.last) { const q = M.shapes[d.id]; if (Math.hypot(d.last[0] - q.g.x, d.last[1] - q.g.y) > 0.25) op = opMoveShape(d.id, d.last[0], d.last[1]); }
  if (d.type === 'w' && d.cur) {
    const pts = dragPts(d), old = d.grab || d.move ? M.waveCtl[d.id].pts : M.waveEff[d.id] || M.waveCtl[d.id].pts;
    if (pts.some((p, i) => Math.hypot(p[0] - old[i][0], p[1] - old[i][1]) > 0.5)) {
      const before = cloneWaves(M.waveCtl);
      const w = M.waveCtl[d.id]; w.pts = pts.map(p => p.slice());
      if (d.snap) { const id = attach(w, [d.snap]), at = d.snap.at; sel = { type: 'w', id, i: Math.max(0, M.waveCtl[id].pts.findIndex(p => Math.hypot(p[0] - at[0], p[1] - at[1]) < 0.5)) }; }
      commitWave(before);
    }
  }
  if (op) commitGeo(op);
  else if ((d.type === 'v' && d.plan && !d.plan.ok) || (d.type === 's' && d.cur && !d.ok)) flashTip(d.type === 'v' ? 'Lines can’t cross — the point stayed where it last fit' : 'Shapes have to stay on the canvas');
  drawOverlay();
}
// --- the Add side tool: a path of points clicked one after another ---
// trail: { nodes, at }: the points as opAddPath takes them, and where they are
let trail = null, trailRaf = 0;
// what is under the pointer: the path's own start, a dot, or a side
function catchAt(x, y) {
  const k = R / cv.getBoundingClientRect().width;
  if (trail && trail.nodes.length > 2 && Math.hypot(trail.at[0][0] - x, trail.at[0][1] - y) < 11 * k) return { close: true, at: trail.at[0] };
  if (underShape(x, y)) return null;
  let best = null, bd = 9 * k;
  G.V.forEach((v, i) => { if (v.dead || !v.e.length || underShape(v.x, v.y)) return; const d = Math.hypot(v.x - x, v.y - y); if (d < bd) { bd = d; best = { node: ['v', i], at: [v.x, v.y] }; } });
  if (best) return best;
  const s = sideAt(x, y, 6 * k, true); if (!s) return null;
  const q = nearestOn(G.E[s.id].p, x, y); return { node: ['e', s.id, q.x, q.y], at: [q.x, q.y], id: s.id };
}
const nextTip = () => { clearTimeout(tipT); $('tip').textContent = !trail ? TIPS.side : typeof trail.nodes[0][0] === 'string' ? 'Click a dot or side to finish, or inside a piece to bend · Esc cancels' : 'Click more points, then the first one again to close the outline · Esc cancels'; };
function setTrail(t) { trail = t; syncHist(); nextTip(); }
function shortenTrail() {
  if (trail.nodes.length < 2) setTrail(null); else { trail.nodes.pop(); trail.at.pop(); nextTip(); }
  drawOverlay();
}
function trailClick(x, y) {
  const c = catchAt(x, y);
  if (!c && (x < 1 || y < 1 || x > R - 1 || y > R - 1 || (M.round && beyond(x, y, true) > -1))) { flashTip('Sides have to stay on the canvas'); return; }
  if (!c && underShape(x, y)) { flashTip('This is under a shape — move the shape away first'); return; }
  const node = c ? c.node : [x, y], at = c ? c.at : [x, y];
  if (!trail) {
    // a dot on a line would have nothing to hold on to, nor on the rim of a round canvas: there it waits for its side
    if (c && node[0] === 'e' && !lineSides().has(c.id) && !(M.round && isBorderEdge(G.E[c.id]))) {
      const op = opAddPath([node], false); if (op.err) { flashTip(op.err); return; }
      commitGeo(op); setTrail({ nodes: [['v', op.dot]], at: [[G.V[op.dot].x, G.V[op.dot].y]] }); return;
    }
    setTrail({ nodes: [node], at: [at] }); return;
  }
  const { nodes } = trail, z = nodes.length - 1, last = trail.at[z], same = (a, b) => a[0] === b[0] && a[1] === b[1];
  if (Math.hypot(at[0] - last[0], at[1] - last[1]) < 2) return;
  if (trailCrosses(at, c && c.close)) { flashTip('The path can’t cross itself'); return; }
  const anchored = typeof nodes[0][0] === 'string', closing = !!(c && (c.close || (z > 1 && typeof node[0] === 'string' && same(node, nodes[0]))));
  if (!closing && !(c && anchored)) { trail.nodes.push(node); trail.at.push(at); syncHist(); nextTip(); return; }
  const op = opAddPath(closing ? nodes : [...nodes, node], closing);
  if (op.err) { flashTip(op.err); return; }
  commitGeo(op, op.inside); setTrail(null);
}
// would going on to this point cross the path so far?
function trailCrosses([x, y], closing) {
  const p = trail.at, n = p.length, side = (a, b, c) => orient(a[0], a[1], b[0], b[1], c[0], c[1]), q = [x, y], a = p[n - 1];
  for (let i = closing ? 1 : 0; i + 2 < n; i++) if (side(a, q, p[i]) * side(a, q, p[i + 1]) <= 0 && side(p[i], p[i + 1], a) * side(p[i], p[i + 1], q) <= 0) return true;
  return false;
}
function drawTrail(px, stroke) {
  const c = hover && hover.side, to = c ? c.at : hover && hover.at;
  if (c && c.id !== undefined && G.E[c.id] && !trail) { const p = G.E[c.id].p; octx.beginPath(); for (let i = 0; i < p.length; i += 2) octx.lineTo(p[i], p[i + 1]); stroke('#ffd23f', 2); }
  if (trail) {
    octx.beginPath(); for (const p of trail.at) octx.lineTo(...p); stroke('#fff', 2);
    if (to) { octx.beginPath(); octx.moveTo(...trail.at[trail.at.length - 1]); octx.lineTo(...to); stroke(trailCrosses(to, c && c.close) ? '#ff5a4a' : '#ffd23f', 2); }
  }
  const dot = ([x, y], r, col) => { octx.beginPath(); octx.arc(x, y, r * px, 0, 6.2832); octx.fillStyle = col; octx.fill(); octx.strokeStyle = 'rgba(10,14,24,.85)'; octx.lineWidth = 1.3 * px; octx.stroke(); };
  if (trail) trail.at.forEach((p, i) => dot(p, i ? 4 : 5, i ? '#fff' : '#ffd23f'));
  if (c) dot(c.at, 5.5, '#ffd23f');
}
// the pieces lying mostly inside a closed line
function piecesInside(k) {
  const w = M.waveCtl[k], P = (M.waveCurves[k] || curveOf(w, w.pts)).p, n = P.length / 2, all = new Uint32Array(M.T), inn = new Uint32Array(M.T), rows = Array.from({ length: R }, () => []);
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n, ax = P[2 * i], ay = P[2 * i + 1], bx = P[2 * j], by = P[2 * j + 1];
    for (let y = Math.max(0, Math.ceil(Math.min(ay, by) - .5)); y < R && y + .5 < Math.max(ay, by); y++) rows[y].push([ax + (y + .5 - ay) * (bx - ax) / (by - ay), by > ay ? 1 : -1]);
  }
  for (let y = 0; y < R; y++) {
    const xs = rows[y].sort((a, b) => a[0] - b[0]);
    for (let x = 0, i = 0, wind = 0; x < R; x++) { while (i < xs.length && xs[i][0] <= x + .5) wind += xs[i++][1]; const l = M.base[y * R + x]; all[l]++; if (wind) inn[l]++; }
  }
  const out = new Set(); for (let f = 0; f < M.T; f++) if (f !== M.out && inn[f] * 2 > all[f]) out.add(f);
  return out;
}
// the sides between them, longest first: if one has to stay to hold a line's end, it is a short one
function insideSides(F) {
  const ids = new Set(), walls = lineSides(); for (const f of F) for (const id of G.FE[f]) { const e = G.E[id]; if (F.has(e.f0) && F.has(e.f1) && !walls.has(id)) ids.add(id); }
  return [...ids].sort((a, b) => strokeLenOf(G.E[b].p) - strokeLenOf(G.E[a].p) || a - b);
}
const strokeLenOf = p => { let L = 0; for (let i = 2; i < p.length; i += 2) L += Math.hypot(p[i] - p[i - 2], p[i + 1] - p[i - 1]); return L; };
// delete a vertex; when that was the last one inside an enclosed region, the sides still crossing the inside go with it
function deleteVertex(v) {
  if (G.waveV.has(v)) return opRemoveSides(G.V[v].e.filter(id => !G.waveE.has(id))) || { err: 'Nothing to merge here' };
  const plain = opJoinSides(v); if (plain) return plain; // a dot along a side: the pieces stay as they are
  const within = (i, F) => G.V[i].e.every(id => F.has(G.E[id].f0) && F.has(G.E[id].f1));
  const around = [G.V[v].e.map(id => regionOf(G.E[id].f0)).find(r => r)].filter(r => r && within(v, r.F)).map(r => r.F);
  const sides = G.V[v].e.slice();
  let r = opMerge(v);
  if (r.err) { r = opRemoveSides(sides) || r; if (r.err) return r; } // beside a line's end: the sides that can go
  const extra = [];
  for (const F of around) if (!G.V.some((q, i) => !q.dead && q.e.length && !G.waveV.has(i) && within(i, F) && !underShape(q.x, q.y))) extra.push(...insideSides(F));
  if (!extra.length) return r;
  applyState(r.before);
  // name the sides as they were before the vertex went
  const ids = new Set(sides); for (const F of around) for (const id of insideSides(F)) if (extra.includes(id)) ids.add(id);
  return opRemoveSides([...ids]);
}
// take point i out of a drawn line or shape along with the line on both sides of it: a closed shape opens, an open line falls in two
function cutPoint(k, i) {
  const w = M.waveCtl[k], n = w.pts.length, seq = (a, len) => Array.from({ length: Math.max(0, len) }, (_, j) => (a + j) % n);
  const parts = (w.closed ? [seq(i + 1, n - 1)] : [seq(0, i), seq(i + 1, n - 1 - i)]).filter(ids => ids.length > 1).map(ids => ({
    pts: ids.map(j => w.pts[j].slice()), alive: true, free: true, closed: false, corners: ids.flatMap((j, at) => (w.corners || []).includes(j) ? [at] : [])
  }));
  if (!parts.length) { w.alive = false; return; }
  M.waveCtl[k] = parts[0]; if (parts[1]) M.waveCtl.push(parts[1]);
}
// whole: remove all of the selected line or shape instead of just the selected point. Generated waves always go whole.
function deleteSel(whole) {
  if (!sel || !M || drag) return;
  ensureGraph();
  if (sel.type === 'w') {
    if (busyGeo) return;
    const before = cloneWaves(M.waveCtl), w = M.waveCtl[sel.id];
    if (whole || !drawn(w)) w.alive = false; else cutPoint(sel.id, sel.i);
    sel = null; commitWave(before);
  }
  else if (sel.type === 's') { const op = opDeleteShape(sel.id); sel = null; if (op) commitGeo(op); }
  else if (sel.type === 'e') { const op = opRemoveSides([sel.id]); if (!op) { const e = G.E[sel.id]; flashTip(fixedVert(G.V[e.a]) || fixedVert(G.V[e.b]) ? EDGE_STAYS : 'That would break a wave or line'); return; } sel = null; commitGeo(op); }
  else { const r = deleteVertex(sel.id); if (r.err) { flashTip(r.err); return; } sel = null; commitGeo(r); }
  syncSel();
}
$('delSel').addEventListener('click', e => deleteSel(e.shiftKey));
$('delAll').addEventListener('click', () => deleteSel(true));
$('hideOutlines').addEventListener('change', () => {
  st.hideOutlines = $('hideOutlines').checked; geoLayer.stale = true;
  if (sel && sel.type === 'e') { sel = null; syncSel(); }
  $('wrap').classList.toggle('flat', st.hideOutlines);
  drawOverlay(); persist();
});
$('snap').addEventListener('change', () => { st.snap = $('snap').checked; hover = null; drawOverlay(); persist(); });
for (const key of ['hideVerts', 'hideLineVerts']) $(key).addEventListener('change', () => {
  st[key] = $(key).checked;
  if (sel && sel.type === 'v' && hiddenVert(sel.id)) sel = null;
  if (M) syncSel(); persist();
});
