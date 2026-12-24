// panel sections remember whether they are folded, separately from the mosaic
const FOLD_KEY = 'mosaic-generator-folds';
try { const fo = JSON.parse(localStorage.getItem(FOLD_KEY) || '{}'); document.querySelectorAll('.fold').forEach(d => { if (typeof fo[d.dataset.fold] === 'boolean') d.open = fo[d.dataset.fold]; }); } catch (e) {}
document.querySelectorAll('.fold').forEach(d => d.addEventListener('toggle', () => {
  const fo = {}; document.querySelectorAll('.fold').forEach(x => { fo[x.dataset.fold] = x.open; });
  try { localStorage.setItem(FOLD_KEY, JSON.stringify(fo)); } catch (e) {}
}));

function updateInfo() {
  if (!M) return;
  syncGroutBox();
  let n = 0, np = 0, ns = 0;
  for (let t = 0; t < M.T; t++) {
    if (!M.pix[t].length || t === M.out) continue; // a deleted shape, a piece hidden under one, or outside the disc
    if (M.lead && M.lead[t] !== t) continue; // counted with the rest of its piece
    if (isGrout(colAt(t))) continue;
    if (M.isShape[t]) ns++; else np++;
    if (colAt(t) >= 0) n++;
  }
  $('info').innerHTML = '';
  const b = document.createElement('b'); b.textContent = np.toLocaleString() + ' pieces' + (ns ? ' + ' + ns + (ns === 1 ? ' shape' : ' shapes') : '');
  $('info').append(b, ` · ${n.toLocaleString()} coloured · seed “`, document.createTextNode(st.seed), '”');
}

/* ---------- painting interaction ---------- */
const tileAt = (x, y) => {
  x = Math.min(R - 1, Math.max(0, x | 0)); y = Math.min(R - 1, Math.max(0, y | 0));
  if (st.style === 'tapestry') { const tp = tapestry(); return tp.cl[Math.floor(y / STITCH) * tp.C + Math.floor(x / STITCH)]; }
  return M.lab[y * R + x];
};
let stroke = null;
function touchTile(t) {
  if (t === M.out || stroke.map.has(t)) return;
  if (isGrout(colAt(t)) !== (st.tool === 'add') || (st.tool === 'erase' && colAt(t) < 0)) return;
  if (st.tool === 'brush' && colAt(t) < 0 && !paints('paintCol')) { flashTip('Uncoloured pieces stay as they are while Colour is switched off'); return; }
  const after = st.tool === 'erase' ? -1 : swaps() ? swapGrout(colAt(t)) : paintColour(colAt(t)), all = matesOf(t);
  for (const u of all) { stroke.map.set(u, [cols[u], after]); cols[u] = after; }
  all.forEach(paintTile);
}
function dab(x, y) {
  const rad = st.size, touch = (x, y) => { if (!isGeo() || (x >= 0 && y >= 0 && x < R && y < R)) touchTile(tileAt(x, y)); }; // the margin around the Geometry view is not part of the mosaic
  if (rad < 1) { touch(x, y); return; }
  const step = Math.max(2, Math.min(M.s / 3, rad / 3));
  for (let dy = -rad; dy <= rad; dy += step) for (let dx = -rad; dx <= rad; dx += step)
    if (dx * dx + dy * dy <= rad * rad) touch(x + dx, y + dy);
  touch(x, y);
}
function strokeTo(x, y) {
  const [lx, ly] = stroke.last, dist = Math.hypot(x - lx, y - ly);
  const step = Math.max(1.5, (st.size || M.s * 0.3) * 0.5), n = Math.ceil(dist / step);
  for (let i = 1; i <= n; i++) dab(lx + (x - lx) * i / n, ly + (y - ly) * i / n);
  stroke.last = [x, y];
}
function endStroke() {
  if (!stroke) return;
  const ids = [], before = [], after = [];
  for (const [t, [b, a]] of stroke.map) { ids.push(t); before.push(b); after.push(a); }
  stroke = null; commit(ids, before, after);
}
function dropStroke() {
  if (!stroke) return;
  const ids = [...stroke.map.keys()], before = ids.map(t => stroke.map.get(t)[0]);
  stroke = null; applyOp(ids, before);
}
function bucket(x, y) {
  const t0 = tileAt(x, y);
  if (t0 === M.out) return;
  if (isGrout(colAt(t0))) { flashTip(NO_PAINT); return; }
  if (!paints('paintCol')) { flashTip('Bucket fills uncoloured pieces — switch Colour on under Brush changes'); return; }
  if (colAt(t0) >= 0) { flashTip('Bucket fills uncoloured pieces — erase this one first to refill it'); return; }
  const near = neighbours(), seen = new Uint8Array(M.T), q = [t0], ids = [], before = [], after = [];
  seen[t0] = 1;
  while (q.length) {
    const t = q.pop(), c = paintColour();
    for (const w of matesOf(t)) {
      seen[w] = 1; ids.push(w); before.push(cols[w]); after.push(c);
      for (const u of near[w]) if (!seen[u] && colAt(u) === -1 && u !== M.out) { for (const v of matesOf(u)) seen[v] = 1; q.push(u); }
    }
  }
  applyOp(ids, after); commit(ids, before, after);
}
const NO_PAINT = 'This is grout, which cannot be coloured — Add piece in the Geometry view brings it back';
let tipT = 0;
function flashTip(msg) { $('tip').textContent = msg; clearTimeout(tipT); tipT = setTimeout(() => $('tip').textContent = TIPS[st.tool], 2600); }

function canvasPt(e) { const r = cv.getBoundingClientRect(); return [(e.clientX - r.left) / r.width * R, (e.clientY - r.top) / r.height * R]; }
// the overlay lies on top in the Geometry view and takes the pointer there, margin included
const onBoth = (type, fn) => { for (const el of [cv, $('ov')]) el.addEventListener(type, fn); };
onBoth('pointerdown', e => {
  if (isGeo() && fingerDown(e)) return;
  if (!M || e.button > 0) return;
  const [x, y] = canvasPt(e);
  if (isGeo() && !swaps()) { trackPtr(e); editDown(x, y, e); return; }
  if (busyGeo) return;
  if (st.tool === 'bucket') { bucket(x, y); return; }
  e.currentTarget.setPointerCapture(e.pointerId);
  stroke = { map: new Map(), last: [x, y] };
  if (st.tool === 'brush' && isGrout(colAt(tileAt(x, y)))) flashTip(NO_PAINT);
  dab(x, y);
});
onBoth('pointermove', e => {
  if (isGeo() && fingerMove(e)) return;
  moveRing(e);
  if (drag && drag.type === 'freeline') { // every sample counts
    const evs = e.getCoalescedEvents ? e.getCoalescedEvents() : [];
    for (const ev of (evs.length ? evs : [e])) drag.raw.push(canvasPt(ev));
  }
  if (isGeo() && !swaps()) { trackPtr(e); if (drag) edgeScroll(); if (M) { const [x, y] = canvasPt(e); editMove(x, y, e.shiftKey); } return; }
  if (!stroke) return;
  const evs = e.getCoalescedEvents ? e.getCoalescedEvents() : [e];
  for (const ev of (evs.length ? evs : [e])) { const [x, y] = canvasPt(ev); strokeTo(x, y); }
});
onBoth('pointerup', e => { if (fingerUp(e)) return; endStroke(); editUp(); });
onBoth('pointercancel', e => { if (fingerUp(e)) return; endStroke(); if (!cancelLine()) editUp(); });
$('ov').addEventListener('pointerleave', () => { if (hover) { hover = null; drawOverlay(); } if (!stroke) $('ring').style.display = 'none'; });
cv.addEventListener('pointerleave', () => { if (!stroke) $('ring').style.display = 'none'; });
function moveRing(e) {
  const ring = $('ring');
  if (st.tool === 'bucket' || (isGeo() && !swaps()) || st.size < 1 || e.pointerType === 'touch') { ring.style.display = 'none'; return; }
  const r = cv.getBoundingClientRect(), w = $('wrap').getBoundingClientRect(), d = st.size * 2 * r.width / R;
  ring.style.display = 'block'; ring.style.width = ring.style.height = d + 'px';
  ring.style.left = (e.clientX - w.left) + 'px'; ring.style.top = (e.clientY - w.top) + 'px';
}

/* ---------- controls ---------- */
$('sw').innerHTML = PALETTE.map(c => `<button style="background:${c}" data-c="${c}" aria-label="Colour ${c}" aria-pressed="false"></button>`).join('');
const lastTool = { canvas: 'brush', geometry: 'edit' }; // each view returns to the tool last used in it
function setTool(t) {
  if (stroke) endStroke();
  if (trail) { trail = null; syncHist(); }
  st.tool = t;
  const geo = isGeo(), view = geo ? 'geometry' : 'canvas';
  lastTool[view] = t;
  document.querySelectorAll('[data-view]').forEach(b => b.setAttribute('aria-pressed', b.dataset.view === view));
  const entering = geo && !$('wrap').classList.contains('geo');
  $('wrap').classList.toggle('geo', geo); $('ring').style.display = 'none';
  fingers.clear(); panning = null;
  $('canvasTools').hidden = $('colourSec').hidden = geo; $('geoTools').hidden = $('viewSec').hidden = !geo;
  $('editHint').hidden = t !== 'edit'; $('moveHint').hidden = t !== 'move'; $('lineHint').hidden = t !== 'line'; $('freeHint').hidden = t !== 'free';
  $('mergeHint').hidden = t !== 'merge'; $('groutHint').hidden = !swaps(); $('sideHint').hidden = t !== 'side'; $('snapRow').hidden = !['edit', 'line', 'free'].includes(t); hover = null;
  $('boxHint').hidden = !BOX[t]; if (BOX[t]) $('boxKind').textContent = BOX[t].toLowerCase();
  document.querySelectorAll('[data-tool]').forEach(b => b.setAttribute('aria-pressed', b.dataset.tool === t));
  $('sizeRow').style.opacity = t === 'bucket' ? .45 : 1;
  $('sizeRow').hidden = geo && !swaps(); $('editRow').hidden = !geo;
  $('tip').textContent = TIPS[t];
  cv.style.cursor = ov.style.cursor = t === 'bucket' ? 'cell' : t === 'edit' || t === 'move' || t === 'merge' ? 'default' : 'crosshair';
  ov.style.display = geo ? 'block' : 'none';
  if (geo && M) ensureGraph();
  drag = null; if (!geo || t === 'merge' || t === 'side' || swaps()) sel = null;
  if (entering) centrePane();
  sizeOverlay();
  if (M) syncSel();
  persist();
}
function renderPreview() {
  $('prev').innerHTML = Array.from({ length: 24 }, () => `<i style="background:${toHex(variedColour())}"></i>`).join('');
}
const PAINTS = ['paintCol', 'paintLustre', 'paintVivid'];
function syncControls() {
  $('snap').checked = st.snap; $('hideVerts').checked = st.hideVerts; $('hideLineVerts').checked = st.hideLineVerts; $('hideOutlines').checked = st.hideOutlines; $('wrap').classList.toggle('flat', st.hideOutlines);
  $('seed').value = st.seed; $('pieces').value = st.n; for (const k of SHAPES) $(k).value = st[k]; pickShape(st.shape); pickCanvas(st.canvas); $('size').value = st.size; $('col').value = st.col;
  $('lustre').value = st.lustre; $('lv').value = st.lv; $('vivid').value = st.vivid; $('vlv').value = st.vlv; for (const k of PAINTS) $(k).checked = st[k];
  $('hv').value = st.hv; $('sv').value = st.sv; $('vv').value = st.vv;
  setStyle(st.style, false);
  syncOutputs(); setTool(st.tool);
}
function syncOutputs() {
  $('piecesO').textContent = (+$('pieces').value).toLocaleString();
  for (const k of SHAPES) $(k + 'O').textContent = +$(k).value ? (k === 'breaks' ? $(k).value + '%' : $(k).value) : 'None';
  $('sizeO').textContent = st.size < 1 ? 'Single piece' : st.size + ' px';
  $('lustreO').textContent = st.lustre + '%'; $('lvO').textContent = '±' + st.lv + '%';
  $('vividO').textContent = st.vivid + '%'; $('vlvO').textContent = '±' + st.vlv + '%';
  $('hvO').textContent = '±' + st.hv + '°';
  $('svO').textContent = '±' + st.sv + '%';
  $('vvO').textContent = '±' + st.vv + '%';
  document.querySelectorAll('#sw button').forEach(b => b.setAttribute('aria-pressed', b.dataset.c.toLowerCase() === st.col.toLowerCase()));
  renderPreview();
}
document.querySelectorAll('[data-view]').forEach(b => b.addEventListener('click', () => setTool(lastTool[b.dataset.view])));
document.querySelectorAll('[data-tool]').forEach(b => b.addEventListener('click', () => setTool(b.dataset.tool)));
$('sw').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; st.col = b.dataset.c; $('col').value = st.col; syncOutputs(); persist(); });
$('col').addEventListener('input', () => { st.col = $('col').value; syncOutputs(); persist(); });
// structure is chosen here and applied by Generate, like the seed and piece count
let pendingShape = 'organic';
function pickShape(s) {
  pendingShape = ['crystal', 'tiled'].includes(s) ? s : 'organic';
  document.querySelectorAll('[data-shape]').forEach(b => b.setAttribute('aria-pressed', b.dataset.shape === pendingShape));
}
document.querySelectorAll('[data-shape]').forEach(b => b.addEventListener('click', () => pickShape(b.dataset.shape)));
let pendingCanvas = 'square';
function pickCanvas(c) {
  pendingCanvas = ['round', 'seamless'].includes(c) ? c : 'square';
  document.querySelectorAll('[data-canvas]').forEach(b => b.setAttribute('aria-pressed', b.dataset.canvas === pendingCanvas));
}
document.querySelectorAll('[data-canvas]').forEach(b => b.addEventListener('click', () => pickCanvas(b.dataset.canvas)));
for (const k of PAINTS) $(k).addEventListener('change', () => { st[k] = $(k).checked; persist(); });
$('showVivid').addEventListener('change', () => { showVivid = $('showVivid').checked; if (M) compose(); });
for (const id of ['lustre', 'lv', 'vivid', 'vlv', 'hv', 'sv', 'vv', 'size']) $(id).addEventListener('input', () => { st[id] = +$(id).value; syncOutputs(); persist(); });
$('pieces').addEventListener('input', syncOutputs);
for (const k of SHAPES) $(k).addEventListener('input', syncOutputs);
// tapestry seams take each piece's own colour, so there the grout colour only matters for pieces replaced with grout
function syncGroutBox() { $('groutBox').hidden = st.style === 'tapestry' && !(cols && cols.some(isGrout)); }
let bgRaf = 0, bgGrout = false;
function applyBackground(groutChanged) {
  const glass = st.style === 'glass';
  BLANK = hexToRgb(st.blank); GROUT = hexToRgb(st.grout); WIRE = hexToRgb(st.wire);
  $('blank').value = st.blank; $('grout').value = glass ? st.wire : st.grout;
  $('groutL').textContent = glass ? 'Wire frame' : 'Grout';
  syncGroutBox();
  bgGrout = bgGrout || groutChanged;
  if (!M || bgRaf) return;
  bgRaf = requestAnimationFrame(() => {
    // grout touches every piece; a new blank colour only touches uncoloured ones
    for (let t = 0; t < M.T; t++) if (bgGrout || colAt(t) < 0) paintTile(t);
    bgRaf = 0; bgGrout = false;
  });
}
$('blank').addEventListener('input', () => { st.blank = $('blank').value; applyBackground(false); persist(); });
$('grout').addEventListener('input', () => { st[st.style === 'glass' ? 'wire' : 'grout'] = $('grout').value; applyBackground(true); persist(); });
$('bgReset').addEventListener('click', () => { st.blank = DEF_BLANK; st.grout = DEF_GROUT; st.wire = DEF_WIRE; st.outline = st.geoOutline = 100; st.outlineVar = 0; applyBackground(true); applyOutlines(); persist(); });
// outline thickness, in percent of the width that suits the piece size, and how much it varies
const OUTLINES = ['outline', 'geoOutline', 'outlineVar'];
let olT = 0, olCost = 0;
function syncOutlines() {
  for (const k of OUTLINES) {
    $(k).value = st[k];
    if (k === 'outlineVar') { $(k + 'O').textContent = '±' + st[k] + '%'; continue; }
    const n = stitches(k);
    $(k + 'O').textContent = st.style === 'tapestry' ? (n ? n + (n === 1 ? ' stitch' : ' stitches') : 'None') : st[k] ? st[k] + '%' : 'None';
  }
}
function applyOutlines() {
  syncOutlines();
  if (!M || olT) return;
  // a full redraw is slow, so leave the slider as long to move as the last one took; the latest value always lands
  olT = setTimeout(() => {
    olT = 0; const t = performance.now();
    repaint(); olCost = performance.now() - t;
  }, Math.min(400, olCost));
}
for (const k of OUTLINES) $(k).addEventListener('input', () => { st[k] = +$(k).value; applyOutlines(); persist(); });
function setStyle(s, redraw) {
  const usual = st.vivid === usualVivid(); // the slider follows the style until it is moved
  st.style = ['glass', 'tapestry', 'nacre'].includes(s) ? s : 'ceramic';
  if (usual) { st.vivid = usualVivid(); $('vivid').value = st.vivid; $('vividO').textContent = st.vivid + '%'; }
  document.querySelectorAll('[data-style]').forEach(b => b.setAttribute('aria-pressed', b.dataset.style === st.style));
  $('bloomRow').hidden = st.style !== 'glass';
  for (const k of ['lustreRow', 'lvRow', 'vividRow', 'vlvRow', 'paintsRow', 'showVividRow']) $(k).hidden = st.style === 'tapestry';
  $('iridRow').hidden = $('gleamRow').hidden = st.style !== 'nacre';
  for (const k of ['irid', 'gleam']) { $(k).value = st[k]; $(k + 'O').textContent = st[k] + '%'; }
  syncOutlines();
  $('bloom').value = st.bloom; $('bloomO').textContent = st.bloom + '%';
  applyBackground(false);
  if (redraw && M) repaint();
}
document.querySelectorAll('[data-style]').forEach(b => b.addEventListener('click', () => { if (b.dataset.style !== st.style) { setStyle(b.dataset.style, true); persist(); } }));
$('bloom').addEventListener('input', () => { st.bloom = +$('bloom').value; $('bloomO').textContent = st.bloom + '%'; compose(); persist(); });
$('gleam').addEventListener('input', () => { st.gleam = +$('gleam').value; $('gleamO').textContent = st.gleam + '%'; compose(); persist(); });
let iridRaf = 0;
$('irid').addEventListener('input', () => {
  st.irid = +$('irid').value; $('iridO').textContent = st.irid + '%'; persist();
  if (M && !iridRaf) iridRaf = requestAnimationFrame(() => { iridRaf = 0; if (st.style === 'nacre') { paintAll(); flush(); } });
});
$('dice').addEventListener('click', () => {
  // an 11-digit number, never starting with 0
  $('seed').value = String(1 + Math.floor(Math.random() * 9)) + Array.from({ length: 10 }, () => Math.floor(Math.random() * 10)).join('');
});
let armed = 0;
$('gen').addEventListener('click', () => {
  const has = cols && cols.some(c => c !== -1);
  if (has && !armed) {
    $('gen').textContent = 'Discard colours and generate?';
    armed = setTimeout(() => { armed = 0; $('gen').textContent = 'Generate'; }, 3500);
    return;
  }
  clearTimeout(armed); armed = 0; $('gen').textContent = 'Generate';
  st.seed = $('seed').value.trim() || 'trencadis'; $('seed').value = st.seed;
  st.n = +$('pieces').value;
  for (const k of SHAPES) st[k] = +$(k).value;
  st.sizes = readSizeInputs(); st.squareUpright = $('sqUpright').checked;
  st.overlap = $('ovOn').checked; st.overlapAmt = +$('ovAmt').value;
  st.name = '';
  st.shape = pendingShape;
  st.canvas = pendingCanvas;
  st.fillGaps = true;
  regenerate(null, null, M ? M.waveCtl.filter(w => drawn(w) && w.alive) : null);
});
$('seed').addEventListener('keydown', e => { if (e.key === 'Enter') $('gen').click(); });
// shape sizes: min and max per kind; moving one past the other pushes it along
const fmtSz = v => (+v).toFixed(1).replace(/\.0$/, '');
function syncSizeOut() { for (const k of SIZE_KINDS) $('sz-' + k + 'O').textContent = fmtSz($('sz-' + k + '-min').value) + '–' + fmtSz($('sz-' + k + '-max').value); }
function setSizeInputs(sz) { for (const k of SIZE_KINDS) { $('sz-' + k + '-min').value = sz[k][0]; $('sz-' + k + '-max').value = sz[k][1]; } syncSizeOut(); }
function readSizeInputs() { return Object.fromEntries(SIZE_KINDS.map(k => [k, [+$('sz-' + k + '-min').value, +$('sz-' + k + '-max').value]])); }
for (const k of SIZE_KINDS) for (const end of ['min', 'max']) $('sz-' + k + '-' + end).addEventListener('input', () => {
  const lo = $('sz-' + k + '-min'), hi = $('sz-' + k + '-max');
  if (+lo.value > +hi.value) { if (end === 'min') hi.value = lo.value; else lo.value = hi.value; }
  syncSizeOut();
});
$('szReset').addEventListener('click', () => { setSizeInputs(defSizes()); $('sqUpright').checked = false; setOverlapInputs(false, 50); });
function syncOverlap() { const on = $('ovOn').checked; $('ovAmt').disabled = !on; $('ovRow').classList.toggle('off', !on); $('ovAmtO').textContent = $('ovAmt').value + '%'; }
function setOverlapInputs(on, amt) { $('ovOn').checked = on; $('ovAmt').value = amt; syncOverlap(); }
$('ovOn').addEventListener('change', syncOverlap); $('ovAmt').addEventListener('input', syncOverlap);
$('undo').addEventListener('click', undo);
$('redo').addEventListener('click', redo);
$('clear').addEventListener('click', () => {
  const ids = [], before = [], after = [];
  for (let t = 0; t < M.T; t++) if (cols[t] >= 0) { ids.push(t); before.push(cols[t]); after.push(-1); }
  applyOp(ids, after); commit(ids, before, after);
});
// straight and free lines go, in one undoable step; generated waves stay
$('clearLines').addEventListener('click', () => {
  if (!M || busyGeo || drag || !M.waveCtl.some(w => drawn(w) && w.alive)) return;
  const before = cloneWaves(M.waveCtl);
  for (const w of M.waveCtl) if (drawn(w)) w.alive = false;
  sel = null; commitWave(before); if (isGeo()) syncSel();
});
const TOOL_KEYS = { b: 'brush', g: 'bucket', e: 'erase', x: 'grout', a: 'add', s: 'side', v: 'edit', m: 'move', l: 'line', f: 'free', o: 'ellipse', r: 'rect', i: 'merge' };
addEventListener('keydown', e => {
  if (e.target.matches('input[type=text]')) return;
  const k = e.key.toLowerCase();
  if ((e.ctrlKey || e.metaKey) && k === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo(); return; }
  if ((e.ctrlKey || e.metaKey) && k === 'y') { e.preventDefault(); redo(); return; }
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  if (TOOL_KEYS[k]) setTool(TOOL_KEYS[k]);
  else if ((e.key === 'Delete' || e.key === 'Backspace') && isGeo() && sel) { e.preventDefault(); deleteSel(e.shiftKey); }
  else if (e.key === 'Escape' && isGeo()) { if (trail) { drag = null; setTrail(null); drawOverlay(); } else if (drag) dropDrag(); else if (st.tool === 'merge') setTool('edit'); else { sel = null; syncSel(); } }
});

/* ---------- saving an image ---------- */
// as a Claude artifact the page saves through Claude; opened on its own, it is an ordinary browser download
let downloads = null;
const standalone = !window.claude?.use;
if (standalone) $('save').hidden = false;
else window.claude.use('downloads')?.then(d => { if (d) { downloads = d; $('save').hidden = false; } }).catch(() => {});
const fileName = () => st.name || defaultName();
const defaultName = () => `mosaic-${st.seed.replace(/[^\w-]+/g, '_')}`;
// The picture as shown, with everything needed to open and edit it here again (open.js)
function savedPicture() {
  if (showVivid) compose(true);
  const bin = atob(cv.toDataURL('image/png').split(',')[1]), u8 = new Uint8Array(bin.length);
  if (showVivid) compose();
  for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
  return withNote(u8, JSON.stringify(snapshot()));
}
$('save').addEventListener('click', async () => {
  const filename = fileName() + '.png';
  if (standalone) {
    let u8; try { u8 = savedPicture(); } catch (e) { flashTip('The image could not be saved'); return; }
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([u8], { type: 'image/png' })); a.download = filename; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 10000);
    return;
  }
  if (!downloads) return;
  const u8 = savedPicture();
  try { await downloads.save({ filename, data: u8 }); }
  catch (err) {
    if (err?.code === 'declined') return;
    if (err?.code === 'rate_limited') { flashTip('A save is already waiting — try again in a moment'); return; }
    flashTip('Saving is not available here'); $('save').hidden = true;
  }
});

// everything a game needs to light the mosaic itself (export.js); several files, so only outside Claude
$('exportGame').hidden = !standalone;
$('exportGame').addEventListener('click', async () => {
  if (!M) return;
  if (!EXPORT_STYLES.includes(st.style)) { flashTip('Tapestry cannot be exported for a game yet'); return; }
  $('exportGame').disabled = true;
  try {
    const name = fileName(), a = document.createElement('a');
    a.href = URL.createObjectURL(await gameZip(name)); a.download = name + '.zip'; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  } catch (e) { flashTip('The game files could not be saved'); }
  $('exportGame').disabled = false;
});

/* ---------- boot ---------- */
// done: see regenerate; given when a file is opened
function start(data, done) {
  if (done) Object.assign(st, JSON.parse(DEFAULTS));
  let d = data && data.seed ? data : null;
  if (!d) { try { d = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch (e) { d = null; } }
  if (d) for (const k of Object.keys(st)) if (d[k] !== undefined && typeof d[k] === typeof st[k]) st[k] = d[k];
  if (!d || d.vivid === undefined) st.vivid = VIVID[st.style] ?? VIVID.ceramic; // saved before vividness
  // a mosaic saved before gaps were filled keeps its pattern, and so its colours, until the next Generate
  if (d && d.fillGaps === undefined) st.fillGaps = false;
  st.n = Math.min(3000, Math.max(80, st.n));
  if (st.shape === 'crystal2') { st.shape = 'crystal'; if (!d || d.circles === undefined) st.circles = 8; } // structures that no longer exist, in saved mosaics
  if (!['round', 'seamless'].includes(st.canvas)) st.canvas = 'square';
  if (!['crystal', 'tiled'].includes(st.shape)) st.shape = 'organic';
  for (const k of SHAPES) st[k] = Math.min(+$(k).max, Math.max(0, Math.round(st[k])));
  const sz = defSizes();
  if (st.sizes && typeof st.sizes === 'object') for (const k of SIZE_KINDS) {
    const v = st.sizes[k];
    if (Array.isArray(v) && v.length === 2 && v.every(Number.isFinite)) sz[k] = v.map(x => Math.min(12, Math.max(0.5, x))).sort((a, b) => a - b);
  }
  st.sizes = sz;
  for (const k of OUTLINES) st[k] = Math.min(+$(k).max, Math.max(0, Math.round(st[k] / 10) * 10 || 0));
  for (const k of ['lustre', 'lv', 'vivid', 'vlv']) st[k] = Math.min(100, Math.max(0, Math.round(st[k]) || 0));
  st.overlapAmt = Math.min(100, Math.max(5, Math.round(+st.overlapAmt / 5) * 5 || 50));
  syncControls(); setSizeInputs(st.sizes); $('sqUpright').checked = st.squareUpright; setOverlapInputs(st.overlap, st.overlapAmt);
  regenerate(d && Array.isArray(d.cols) ? d.cols : null, d && d.edits, d && d.waveCtl, done);
}
window.claude?.hot?.snapshot?.(() => snapshot());
window.claude?.hot?.ready ? window.claude.hot.ready(start) : start(window.claude?.hot?.data ?? {});
