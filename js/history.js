function snapshot() { return { ...st, cols: cols ? Array.from(cols) : null, edits, waveCtl: M ? M.waveCtl : null }; }
let saveT = 0;
function persist() {
  clearTimeout(saveT);
  saveT = setTimeout(() => { try { localStorage.setItem(KEY, JSON.stringify(snapshot())); } catch (e) {} }, 400);
}

function applyOp(ids, vals) { for (let k = 0; k < ids.length; k++) cols[ids[k]] = vals[k]; for (const t of ids) paintTile(t); geoLayer.stale = true; }
function record(op) {
  undoS.push(op); if (undoS.length > 200) undoS.shift();
  redoS = []; syncHist();
}
function commit(ids, before, after) {
  if (!ids.length) return;
  record({ ids, before, after }); persist(); updateInfo();
}
// recolour: pieces that lose their colour in the same step
function commitGeo(op, recolour) {
  if (busyGeo) return;
  for (const [g, f] of op.split || []) cols[g] = colAt(f); // both parts of a divided piece keep its colour
  const step = { geo: op }; record(step); edits.push(op.cmd);
  refreshGeometry();
  if (recolour) {
    const ids = [...new Set(recolour.flatMap(matesOf))]; Object.assign(step, { ids, before: ids.map(t => cols[t]), after: ids.map(() => -1) });
    applyOp(ids, step.after); updateInfo();
  }
  persist();
}
function commitWave(before) {
  record({ wave: { before, after: cloneWaves(M.waveCtl) } });
  relayout();
}
// Take one step from one history to the other; side: which of the step's two states to go to. Pattern edits made before
// the lines last changed (replay) no longer fit the graph as recorded, so they are applied by laying the pattern again.
function travel(from, to, side) {
  if (drag || busyGeo) return;
  if (trail) { if (side === 'before') shortenTrail(); return; }
  const op = from.pop(); if (!op) return;
  if (op.wave) { M.waveCtl = cloneWaves(op.wave[side]); relayout(); }
  else if (op.geo) {
    if (side === 'before') edits.pop(); else edits.push(op.geo.cmd);
    if (op.ids) applyOp(op.ids, op[side]);
    if (op.replay) relayout(); else { applyState(op.geo[side]); dropSel(); refreshGeometry(); }
  } else applyOp(op.ids, op[side]);
  to.push(op); syncHist(); persist(); updateInfo();
}
const undo = () => travel(undoS, redoS, 'before'), redo = () => travel(redoS, undoS, 'after');
function selGone() {
  const { type, id, i } = sel;
  if (type === 'w') { const w = M.waveCtl[id]; return !w || !w.alive || i >= w.pts.length; }
  if (type === 'v') return G.V[id].dead;
  if (type === 'e') return G.E[id].dead || G.waveE.has(id);
  return type === 's' && !M.shapes[id].alive;
}
function dropSel() {
  if (sel && selGone()) sel = null;
  if (isGeo()) syncSel();
}
// lay the pattern again after a change to the lines, saying so when it will take a moment
let busyGeo = false;
function relayout() {
  busyGeo = true;
  const b = $('busy'), txt = b.textContent, slow = M.waveCtl.slice(linesLaid()).filter(w => w.alive).length > 2;
  if (slow) { b.textContent = 'Laying the geometry…'; b.classList.add('on'); }
  setTimeout(() => {
    rebuildPattern(); refreshGeometry(); dropSel();
    if (slow) { b.classList.remove('on'); b.textContent = txt; }
    busyGeo = false; persist();
  }, slow ? 20 : 0);
}
function syncHist() { $('undo').disabled = !undoS.length && !trail; $('redo').disabled = !redoS.length; $('clearLines').disabled = !M || !M.waveCtl.some(w => drawn(w) && w.alive); }

// done, if given, is told whether the colours in keep belong to this pattern
function regenerate(keep, ed, wc, done) {
  $('busy').classList.add('on');
  const lay = () => {
    trail = null;
    M = generate(st.seed, st.n, st.shape, {
      circle: st.circles, crescent: st.crescents, square: st.squares, triangle: st.triangles, wave: st.waves,
      sizes: st.sizes, squareUpright: st.squareUpright, overlap: st.overlap ? st.overlapAmt / 100 : 0, fillGaps: st.fillGaps
    }, st.canvas === 'round', st.canvas === 'seamless');
    M.T0 = M.T;
    cv.style.background = M.round ? 'transparent' : '';
    G = null; edits = []; sel = null; drag = null;
    // saved waves apply only if they match the generated ones; lines are the user's own and always stay
    const given = (Array.isArray(wc) ? wc : []).filter(w => w && Array.isArray(w.pts) && w.pts.every(p => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite)));
    const waves = given.filter(w => !w.free && w.pts.length === 5), lines = given.filter(w => drawn(w) && w.pts.length >= (w.closed ? 3 : 2));
    M.waveCtl = cloneWaves([...(waves.length === M.waveCtl0.length ? waves : M.waveCtl0), ...lines]);
    M.breaks = st.breaks;
    if ((Array.isArray(ed) && ed.length) || M.waveCtl.some(w => w.alive) || M.breaks) { // lay the waves and breaks, then replay saved pattern edits
      layPattern();
      for (const c of ed || []) { if (!Array.isArray(c)) continue; runCmd(c); edits.push(c); }
      restamp();
    }
    derive(M);
    if (isGeo()) ensureGraph();
    geoLayer.stale = true;
    if (keep && keep.length > M.T && (keep.length - M.T0) % 64 === 0) growPieces(keep.length); // pieces added by hand and then taken back
    cols = new Float64Array(M.T).fill(-1);
    const fits = !keep || keep.length === M.T;
    if (keep && fits) cols.set(keep);
    if (!img) { img = ctx.createImageData(R, R); glowImg = ctx.createImageData(R, R); }
    undoS = []; redoS = []; syncHist();
    repaint();
    $('busy').classList.remove('on');
    updateInfo(); drawOverlay();
    if (!done || fits) persist();
    if (done) done(fits);
  };
  setTimeout(() => {
    if (!done) { lay(); return; }
    try { lay(); } catch (e) { $('busy').classList.remove('on'); done(false); }
  }, 30);
}
