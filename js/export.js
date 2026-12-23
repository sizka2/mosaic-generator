/* ---------- exporting for a game ---------- */
// Save PNG flattens the mosaic with its light baked in. A game lights it itself, so this saves what a shader needs as
// separate images of the same size, plus a list of the pieces, together in one zip:
//   _albedo  colours without light            _normal  which way the surface faces (y points up)
//   _mask    R light let through, G lustre, B leading or grout
//   _id      piece number: R + 256 G          .json    the pieces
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
      for (let q = Math.max(0, y - 1); q <= Math.min(R - 1, y + 1); q++) for (let p = Math.max(0, x - 1); p <= Math.min(R - 1, x + 1); p++) { v += a[q * R + p]; n++; }
      b[y * R + x] = v / n;
    }
    a = b;
  }
  return a;
}
function gameMaps() {
  const { T, lab, near, bev, alpha, AL, GL, out } = M, glass = st.style === 'glass', J = glass ? WIRE : GROUT, n = R * R;
  const maps = Object.fromEntries(['albedo', 'normal', 'mask', 'id'].map(k => [k, new Uint8ClampedArray(n * 4)]));
  const { albedo, normal, mask, id } = maps, even = evenNear(), film = st.style === 'nacre' ? nacre() : null;
  const [w1] = jointWidths(st.style), rng = mulberry(hashStr(st.seed + '/tilt'));
  const byte = v => Math.round((v * 0.5 + 0.5) * 255);
  const lean = Array.from({ length: T }, () => { const a = rng() * 6.2832, k = TILT * Math.sqrt(rng()); return [k * Math.cos(a), k * Math.sin(a)]; });
  for (let i = 0; i < n; i++) {
    const t = lab[i], o = i * 4, c = cols[t], a = t === out ? 0 : AL[i], x = i % R, y = (i / R) | 0, d = near[i];
    const rgb = c < 0 ? BLANK : [c >> 16 & 255, c >> 8 & 255, c & 255], lustre = lustreOf(c) / 100;
    const q = film ? st.irid / 50 * lustre * 2 : 0;
    for (let k = 0; k < 3; k++) albedo[o + k] = a * rgb[k] * (film ? 1 + q * (film.tint[i * 3 + k] - 1) : 1) + (1 - a) * J[k];
    albedo[o + 3] = normal[o + 3] = mask[o + 3] = alpha ? alpha[i] : 255;
    // near grows away from the joints, so a bevel faces the way it falls
    const gx = even[x < R - 1 ? i + 1 : i] - even[x > 0 ? i - 1 : i], gy = even[y < R - 1 ? i + R : i] - even[y > 0 ? i - R : i];
    const len = Math.hypot(gx, gy) || 1, rim = a * BEVEL * (1 - smooth(w1, w1 + bev, d));
    const nx = -gx / len * rim + a * lean[t][0], ny = gy / len * rim + a * lean[t][1], l = Math.hypot(nx, ny, 1);
    normal[o] = byte(nx / l); normal[o + 1] = byte(ny / l); normal[o + 2] = byte(1 / l);
    mask[o] = glass && c >= 0 && t !== out ? GL[i] * 255 : 0; mask[o + 1] = a * lustre * 255; mask[o + 2] = (1 - a) * 255;
    id[o] = t & 255; id[o + 1] = t >> 8; id[o + 2] = 0; id[o + 3] = 255;
  }
  return maps;
}
function pieceList() {
  const pieces = [];
  for (let t = 0; t < M.T; t++) {
    const px = M.pix[t]; if (t === M.out || !px.length) continue;
    let x = 0, y = 0; for (const i of px) { x += i % R; y += (i / R) | 0; }
    pieces.push({
      id: t, colour: cols[t] < 0 ? null : toHex(cols[t]), lustre: lustreOf(cols[t]), area: px.length,
      box: [M.bx0[t], M.by0[t], M.bx1[t], M.by1[t]], centre: [+(x / px.length).toFixed(1), +(y / px.length).toFixed(1)]
    });
  }
  return { version: 1, seed: st.seed, style: st.style, size: R, round: M.round, pieces };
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
  files.push([`${name}.json`, new TextEncoder().encode(JSON.stringify(pieceList()))]);
  return zip(files);
}
