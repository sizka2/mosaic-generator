/* ---------- opening a saved mosaic ---------- */
// Save PNG and Export for game keep the whole state of the mosaic (snapshot in history.js) in the file: the picture as a
// text note, the zip in its list of pieces. Both can be opened here again, as can such a state on its own (.json).
const NOTE = 'mosaic-generator'; // the keyword of the note
const text8 = u8 => new TextDecoder().decode(u8), num = (u8, at) => new DataView(u8.buffer, u8.byteOffset + at);
const NO_STATE = 'This file cannot be edited: it was saved before mosaics could be opened again, or changed by another program';

// PNG: after 8 bytes, chunks of length, kind, data and checksum
function* chunks(png) {
  for (let at = 8; at + 12 <= png.length;) { const n = num(png, at).getUint32(0); yield { at, kind: text8(png.subarray(at + 4, at + 8)), data: png.subarray(at + 8, at + 8 + n) }; at += n + 12; }
}
function withNote(png, note) {
  const end = [...chunks(png)].find(c => c.kind === 'IEND').at, body = new TextEncoder().encode(`iTXt${NOTE}\0\0\0\0\0${note}`);
  const out = new Uint8Array(png.length + body.length + 8);
  out.set(png.subarray(0, end)); num(out, end).setUint32(0, body.length - 4); out.set(body, end + 4);
  num(out, end + 4 + body.length).setUint32(0, crc32(body)); out.set(png.subarray(end), end + 8 + body.length);
  return out;
}
function noteIn(png) {
  const head = NOTE + '\0\0\0\0\0';
  for (const c of chunks(png)) if (c.kind === 'iTXt' && text8(c.data.subarray(0, head.length)) === head) return text8(c.data.subarray(head.length));
  return null;
}
// zip: the first .json in it. Ours are stored as they are, but a zip packed again by another program is compressed
async function listIn(zip) {
  let end = zip.length - 22; while (end >= 0 && num(zip, end).getUint32(0, true) !== 0x06054b50) end--;
  if (end < 0) return null;
  let at = num(zip, end).getUint32(16, true);
  for (let k = num(zip, end).getUint16(10, true); k > 0; k--) {
    const v = num(zip, at), method = v.getUint16(10, true), size = v.getUint32(20, true), nm = v.getUint16(28, true), name = text8(zip.subarray(at + 46, at + 46 + nm)), local = v.getUint32(42, true);
    at += 46 + nm + v.getUint16(30, true) + v.getUint16(32, true);
    if (!/\.json$/i.test(name)) continue;
    const l = num(zip, local), from = local + 30 + l.getUint16(26, true) + l.getUint16(28, true), data = zip.subarray(from, from + size);
    return text8(method === 0 ? data : new Uint8Array(await new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer()));
  }
  return null;
}
async function stateIn(u8) {
  const text = u8[0] === 0x89 && u8[1] === 0x50 ? noteIn(u8) : u8[0] === 0x50 && u8[1] === 0x4B ? await listIn(u8) : text8(u8);
  const all = text && JSON.parse(text), d = all && all.mosaic || all;
  if (!d || typeof d.seed !== 'string' || !d.seed || !Array.isArray(d.cols) || !d.cols.every(Number.isFinite)) return null;
  for (const k of ['col', 'blank', 'grout', 'wire']) if (!/^#[0-9a-f]{6}$/i.test(d[k])) delete d[k];
  return d;
}

const ask = () => new Promise(done => { const q = $('replace'); q.returnValue = 'no'; q.addEventListener('close', () => done(q.returnValue === 'yes'), { once: true }); q.showModal(); });
let opening = false;
async function openMosaic(file) {
  if (opening || busyGeo || drag || stroke || $('busy').classList.contains('on')) return;
  opening = true;
  try {
    let d = null; try { d = await stateIn(new Uint8Array(await file.arrayBuffer())); } catch (e) {}
    if (!d) { flashTip(NO_STATE); return; }
    if (cols && cols.some(c => c !== -1) && !await ask()) return;
    // exports made from now on carry the name of this file, unless that is only the usual name, or a copy of it
    const stem = file.name.replace(/\.\w+$/, '').replace(/ ?\(\d+\)$/, '').replace(/[^\w-]+/g, '_');
    const before = M ? JSON.stringify(snapshot()) : null, load = d => new Promise(done => { try { start(d, done); } catch (e) { done(false); } });
    const fits = await load({ ...d, name: stem });
    if (fits) { if (stem === defaultName()) st.name = ''; persist(); return; }
    if (before) await load(JSON.parse(before));
    flashTip('This mosaic could not be opened: its colours do not fit its pattern');
  } finally { opening = false; }
}
$('open').addEventListener('click', () => $('openFile').click());
$('openFile').addEventListener('change', () => { const [f] = $('openFile').files; if (f) openMosaic(f); $('openFile').value = ''; });
const hasFile = e => e.dataTransfer && [...e.dataTransfer.types].includes('Files');
addEventListener('dragover', e => { if (hasFile(e)) e.preventDefault(); });
addEventListener('drop', e => { if (hasFile(e)) { e.preventDefault(); if (!$('replace').open) openMosaic(e.dataTransfer.files[0]); } });
