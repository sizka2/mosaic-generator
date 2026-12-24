/* ---------- exporting for a game ---------- */
// Save PNG flattens the mosaic with its light baked in. A game lights it itself, so this saves what a shader needs as
// separate images of the same size, plus a list of the pieces, together in one zip:
//   _albedo  colours without light            _normal  which way the surface faces (y points up)
//   _mask    R light let through, G lustre, B leading or grout
//   _id      piece number: R + 256 G,        .json    the pieces, and under `mosaic` everything needed to open and
//            B vividness + 1 (0: not given)           edit it here again
// Outside a round canvas everything is transparent, except _id, which must stay exact.
const EXPORT_STYLES = ['ceramic', 'glass', 'nacre'];
const BEVEL = 0.75, TILT = 0.22; // slope at the very edge of a piece, and the most a whole piece leans

// distances to the joints, evened out a little: they change in steps, which would show as ragged bevels
function evenNear() {
  let a = M.near;
  for (let pass = 0; pass < 2; pass++) {
    const b = new Float32Array(R * R);
    for (let y = 0; y < R; y++) for (let x = 0; x < R; x++) {
      let v = 0, n = 0;
      if (M.cross && (x === 0 || y === 0 || x === R - 1 || y === R - 1)) { const i = y * R + x; for (const dx of [-1, 0, 1]) for (const dy of [-1, 0, 1]) { const k = dx ? stepX(i, dx) : i; v += a[dy ? stepY(k, dy) : k]; n++; } }
      else for (let q = Math.max(0, y - 1); q <= Math.min(R - 1, y + 1); q++) for (let p = Math.max(0, x - 1); p <= Math.min(R - 1, x + 1); p++) { v += a[q * R + p]; n++; }
      b[y * R + x] = v / n;
    }
    a = b;
  }
  return a;
}
function gameMaps() {
  const { T, near, bev, alpha, AL, GL, out } = M, lab = M.lead ? M.lab.map(t => M.lead[t]) : M.lab, glass = st.style === 'glass', J = glass ? WIRE : GROUT, n = R * R;
  const maps = Object.fromEntries(['albedo', 'normal', 'mask', 'id'].map(k => [k, new Uint8ClampedArray(n * 4)]));
  const { albedo, normal, mask, id } = maps, even = evenNear(), film = st.style === 'nacre' ? nacre() : null;
  const [w1] = jointWidths(st.style), rng = mulberry(hashStr(st.seed + '/tilt'));
  const byte = v => Math.round((v * 0.5 + 0.5) * 255);
  const lean = Array.from({ length: T }, () => { const a = rng() * 6.2832, k = TILT * Math.sqrt(rng()); return [k * Math.cos(a), k * Math.sin(a)]; });
  const bright = Uint8Array.from(cols, (c, t) => c < 0 || t === out ? 0 : vividOf(c) + 1);
  for (let i = 0; i < n; i++) {
    const t = lab[i], o = i * 4, c = cols[t], a = t === out || isGrout(c) ? 0 : AL[i], d = near[i];
    const rgb = c < 0 ? BLANK : [c >> 16 & 255, c >> 8 & 255, c & 255], lustre = lustreOf(c) / 100;
    const q = film ? st.irid / 50 * lustre * 2 : 0;
    for (let k = 0; k < 3; k++) albedo[o + k] = a * rgb[k] * (film ? 1 + q * (film.tint[i * 3 + k] - 1) : 1) + (1 - a) * J[k];
    albedo[o + 3] = normal[o + 3] = mask[o + 3] = alpha ? alpha[i] : 255;
    // near grows away from the joints, so a bevel faces the way it falls
    const gx = even[stepX(i, 1)] - even[stepX(i, -1)], gy = even[stepY(i, 1)] - even[stepY(i, -1)];
    const len = Math.hypot(gx, gy) || 1, rim = a * BEVEL * (1 - smooth(w1, w1 + bev, d));
    const nx = -gx / len * rim + a * lean[t][0], ny = gy / len * rim + a * lean[t][1], l = Math.hypot(nx, ny, 1);
    normal[o] = byte(nx / l); normal[o + 1] = byte(ny / l); normal[o + 2] = byte(1 / l);
    mask[o] = glass && c >= 0 && t !== out ? GL[i] * 255 : 0; mask[o + 1] = a * lustre * 255; mask[o + 2] = (1 - a) * 255;
    id[o] = t & 255; id[o + 1] = t >> 8; id[o + 2] = bright[t]; id[o + 3] = 255;
  }
  return maps;
}
function pieceList() {
  const pieces = [];
  for (let t = 0; t < M.T; t++) {
    if (t === M.out || isGrout(cols[t]) || !M.pix[t].length || (M.lead && M.lead[t] !== t)) continue;
    // a piece that crosses the edge is measured in one stretch, so its box may reach beyond the canvas
    const all = matesOf(t), sh = u => M.shift && M.shift[u] || [0, 0], n = all.reduce((q, u) => q + M.pix[u].length, 0), box = [Infinity, Infinity, -Infinity, -Infinity];
    let x = 0, y = 0;
    for (const u of all) {
      const [dx, dy] = sh(u); for (const i of M.pix[u]) { x += i % R + dx; y += ((i / R) | 0) + dy; }
      box[0] = Math.min(box[0], M.bx0[u] + dx); box[1] = Math.min(box[1], M.by0[u] + dy); box[2] = Math.max(box[2], M.bx1[u] + dx); box[3] = Math.max(box[3], M.by1[u] + dy);
    }
    pieces.push({
      id: t, colour: cols[t] < 0 ? null : toHex(cols[t]), lustre: lustreOf(cols[t]), vivid: vividOf(cols[t]), area: n,
      box, centre: [+(x / n).toFixed(1), +(y / n).toFixed(1)]
    });
  }
  return { version: 1, seed: st.seed, style: st.style, size: R, round: M.round, ...(M.seamless ? { seamless: true } : {}), pieces };
}
async function pngOf(data) {
  const c = document.createElement('canvas'); c.width = c.height = R;
  c.getContext('2d').putImageData(new ImageData(data, R, R), 0, 0);
  const b = await new Promise(done => c.toBlob(done, 'image/png'));
  if (!b) throw new Error('no image');
  return new Uint8Array(await b.arrayBuffer());
}
// a plain zip: the images are compressed already, so everything is stored as it is
const CRC = Uint32Array.from({ length: 256 }, (_, v) => { for (let k = 0; k < 8; k++) v = v & 1 ? v >>> 1 ^ 0xEDB88320 : v >>> 1; return v; });
function crc32(u8) { let c = -1; for (const b of u8) c = CRC[(c ^ b) & 255] ^ c >>> 8; return ~c >>> 0; }
function zip(files) {
  const parts = [], index = []; let at = 0, indexSize = 0;
  for (const [name, data] of files) {
    const nm = new TextEncoder().encode(name), crc = crc32(data);
    const fields = [20, 0x800, 0, 0, 0x21]; // version, UTF-8 names, stored, time and date (1 Jan 1980)
    const head = (size, sig) => { const v = new DataView(new ArrayBuffer(size)); v.setUint32(0, sig, true); return v; };
    const fill = (v, p) => { fields.forEach((f, k) => v.setUint16(p + k * 2, f, true)); v.setUint32(p + 10, crc, true); v.setUint32(p + 14, data.length, true); v.setUint32(p + 18, data.length, true); v.setUint16(p + 22, nm.length, true); };
    const local = head(30, 0x04034b50); fill(local, 4);
    const entry = head(46, 0x02014b50); entry.setUint16(4, 20, true); fill(entry, 6); entry.setUint32(42, at, true);
    parts.push(local, nm, data); index.push(entry, nm);
    at += 30 + nm.length + data.length; indexSize += 46 + nm.length;
  }
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true); end.setUint16(8, files.length, true); end.setUint16(10, files.length, true);
  end.setUint32(12, indexSize, true); end.setUint32(16, at, true);
  return new Blob([...parts, ...index, end], { type: 'application/zip' });
}
async function gameZip(name) {
  const files = [];
  for (const [k, data] of Object.entries(gameMaps())) files.push([`${name}_${k}.png`, await pngOf(data)]);
  files.push([`${name}.json`, new TextEncoder().encode(JSON.stringify({ ...pieceList(), mosaic: snapshot() }))]);
  return zip(files);
}
