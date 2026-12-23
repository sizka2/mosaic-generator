/* ---------- mosaic generation ---------- */
// A shape spec { kind, x, y, size, t } -> geometry { r (bounding radius), sd (signed distance) }.
// size is the radius (circle, crescent) or apothem (square, triangle); t is the rotation.
function buildShape(sp) {
  const { kind, x, y, size, t } = sp;
  if (kind === 'circle') return { x, y, r: size, sd: (px, py) => Math.hypot(px - x, py - y) - size };
  if (kind === 'crescent') { // a disc with an offset disc bitten out of it
    const ox = x + size * 0.5 * Math.cos(t), oy = y + size * 0.5 * Math.sin(t), ir = size * 0.78;
    return { x, y, r: size, hx: x + size * 0.62 * Math.cos(t), hy: y + size * 0.62 * Math.sin(t), sd: (px, py) => Math.max(Math.hypot(px - x, py - y) - size, ir - Math.hypot(px - ox, py - oy)) };
  }
  // regular polygon by its apothem: largest edge-normal projection
  const m = kind === 'square' ? 4 : 3, nx = [], ny = [];
  for (let k = 0; k < m; k++) { nx.push(Math.cos(t + k * 6.283 / m)); ny.push(Math.sin(t + k * 6.283 / m)); }
  return { x, y, r: size / Math.cos(Math.PI / m), sd: (px, py) => { let d = -1e9; for (let k = 0; k < m; k++) d = Math.max(d, (px - x) * nx[k] + (py - y) * ny[k]); return d - size; } };
}

function makeWaves(seedStr, count, round, seam) {
  const rng = mulberry(hashStr(seedStr + '/waves')), out = [], RC = R / 2 - 2;
  const edgePt = () => {
    if (round) { const a = rng() * 6.2832; return [R / 2 + RC * Math.cos(a), R / 2 + RC * Math.sin(a), a]; }
    const side = Math.floor(rng() * 4), u = R * (0.1 + rng() * 0.8);
    return side === 0 ? [u, 0, side] : side === 1 ? [R, u, side] : side === 2 ? [u, R, side] : [0, u, side];
  };
  for (let k = 0; k < count; k++) {
    if (seam) { // leaves at the height it came in, and in the same direction
      const down = rng() < .5, u = R * (0.1 + rng() * 0.8), at = (f, off) => { const q = clampIn(f * R, u + off, false, R * 0.06)[1]; return down ? [q, f * R] : [f * R, q]; };
      const g = 0.25 + (rng() - .5) * 0.08, o1 = (rng() < .5 ? -1 : 1) * (0.08 + rng() * 0.12) * R, o2 = (rng() - .5) * 0.3 * R;
      out.push({ pts: [at(0, 0), at(g, o1), at(0.5, o2), at(1 - g, -o1), at(1, 0)], alive: true });
      continue;
    }
    let a, b, tries = 0;
    do {
      a = edgePt(); b = edgePt(); tries++;
    } while (tries < 60 && (Math.hypot(a[0] - b[0], a[1] - b[1]) < R * 0.6 || (!round && a[2] === b[2])));
    const dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy), nx = -dy / L, ny = dx / L;
    const pts = [[a[0], a[1]]];
    for (const f of [0.25, 0.5, 0.75]) {
      const g = f + (rng() - .5) * 0.08, off = (rng() < .5 ? -1 : 1) * (0.08 + rng() * 0.2) * R;
      pts.push(clampIn(a[0] + dx * g + nx * off, a[1] + dy * g + ny * off, round, R * 0.06));
    }
    pts.push([b[0], b[1]]);
    out.push({ pts, alive: true });
  }
  return out;
}

// Tiled: rectangular pieces on a grid of square cells. A pattern maps a cell (i along the rows, j across them) to a
// number naming the piece that covers it; every piece is a whole rectangle of cells. deep is how many rows it takes
// for the pattern to repeat. Each is built from rng once, so its proportions don't depend on the size of the grid.
const cellKey = (a, b, c) => ((a + 256) * 1024 + b + 256) * 4 + (c || 0);
const TILINGS = {
  // rows laid head to head, joints in line
  stack(rng) { const L = 2 + Math.floor(rng() * 3); return { deep: 1, at: (i, j) => cellKey(Math.floor(i / L), j) }; },
  // rows laid head to head, each shifted against the last
  brick(rng) { const L = 2 + Math.floor(rng() * 3), sh = rng() < .6 ? L >> 1 : 1; return { deep: 2, at: (i, j) => cellKey(Math.floor((i + j * sh % L) / L), j) }; },
  // rows of rectangles side by side, parted by one or two rows laid head to head
  soldier(rng) {
    const L = 2 + Math.floor(rng() * 3), n = 1 + Math.floor(rng() * 2), P = L + n;
    return { deep: P, at: (i, j) => { const q = Math.floor(j / P), r = j - q * P; return r < L ? cellKey(i, q) : cellKey(Math.floor((i + (r - L) * (L >> 1)) / L), q, r - L + 1); } };
  },
  // rows of mixed lengths
  mixed(rng) {
    const key = Math.floor(rng() * 4294967296), rows = [];
    const row = j => { // the piece number at every cell of row j
      if (!rows[j]) { const r = mulberry(key + j * 7919), a = rows[j] = []; for (let k = 0; a.length < 256; k++) for (let n = 1 + Math.floor(r() * 4); n--;) a.push(k); }
      return rows[j];
    };
    return { deep: 2, at: (i, j) => cellKey(row(j)[i], j) };
  },
  // blocks of rectangles, turned by a quarter from block to block
  basket(rng) {
    const n = 2 + Math.floor(rng() * 2);
    return { deep: n * 2, at: (i, j) => { const a = Math.floor(i / n), b = Math.floor(j / n); return (a + b) & 1 ? cellKey(i, b, 1) : cellKey(a, j); } };
  },
  // a square with four rectangles running round it
  pinwheel(rng) {
    const P = 3 + Math.floor(rng() * 2), z = P - 1;
    return { deep: P, at: (i, j) => {
      const a = Math.floor(i / P), b = Math.floor(j / P), x = i - a * P, y = j - b * P;
      const c = y === 0 && x < z ? 0 : x === z && y < z ? 1 : y === z && x > 0 ? 2 : x === 0 && y > 0 ? 3 : 4;
      return cellKey(a, b * 5 + c);
    } };
  },
  // large squares framed by narrow rectangles, with a small square at each crossing
  framed(rng) {
    const c = 2 + Math.floor(rng() * 2), P = c + 1;
    return { deep: P, at: (i, j) => { const a = Math.floor(i / P), b = Math.floor(j / P); return cellKey(a, b, (i - a * P === c ? 1 : 0) + (j - b * P === c ? 2 : 0)); } };
  },
  // squares and rectangles by turns along each row
  chain(rng) {
    const L = 2 + Math.floor(rng() * 2), P = L + 1, sh = 1 + Math.floor(rng() * L);
    return { deep: 2, at: (i, j) => { const u = i + j * sh % P, a = Math.floor(u / P); return cellKey(a, j, u - a * P === L ? 1 : 0); } };
  },
  // a row of squares, then one to three rows of rectangles
  courses(rng) {
    const L = 2 + Math.floor(rng() * 3), n = 1 + Math.floor(rng() * 3), P = n + 1;
    return { deep: P, at: (i, j) => { const r = j % P; return r === 0 ? cellKey(i, j) : cellKey(Math.floor((i + (r & 1) * (L >> 1)) / L), j); } };
  },
  herringbone(rng) {
    const L = 2 + Math.floor(rng() * 3), P = 2 * L;
    return { deep: P, at: (i, j) => { const t = ((i - j) % P + P) % P; return t < L ? cellKey(i - t, j) : cellKey(i, j - (P - 1 - t), 1); } };
  }
};
// { lab: a label per pixel, count: how many; g, kind and names tell what was laid }. The seed picks one pattern for the whole canvas,
// bands across it, or a patchwork of areas; pieces are cut to their area, which leaves them rectangles.
function tiledLabels(seedStr, N, round) {
  const rng = mulberry(hashStr(seedStr + '/tiled')), names = Object.keys(TILINGS);
  const pattern = not => {
    let name; do name = names[Math.floor(rng() * names.length)]; while (not.includes(name));
    return { name, turn: rng() < .5, ...TILINGS[name](rng) };
  };
  const u = rng(), kind = u < .5 ? 'patchwork' : u < .8 ? 'bands' : 'single';
  let layout; // g -> the areas in cells, as [x0, y0, x1, y1, pattern]
  if (kind === 'single') {
    const p = pattern([]); layout = g => [[0, 0, g, g, p]];
  } else if (kind === 'bands') {
    const upright = rng() < .5, list = [];
    for (let k = 0; k < 64; k++) list.push({ p: pattern(k ? [list[k - 1].p.name] : []), f: 0.05 + rng() * rng() * 0.3 });
    layout = g => {
      const out = [];
      for (let k = 0, a = 0; a < g; k++) { // whole repeats of each pattern, the last band taking what is left
        const { p, f } = list[k % 64], deep = p.turn ? 1 : p.deep;
        let b = Math.min(g, a + Math.max(2, Math.round(f * g / deep) * deep || deep)); if (g - b < 2) b = g;
        out.push(upright ? [a, 0, b, g, { ...p, turn: !p.turn }] : [0, a, g, b, p]); a = b;
      }
      return out;
    };
  } else {
    // split the canvas again and again, always leaving room for a pattern to show
    const least = Math.max(0.15, 5 / Math.sqrt(N * 2.5)), areas = [];
    const split = (x0, y0, x1, y1, depth) => {
      const w = x1 - x0, h = y1 - y0, across = w > h * 1.3 || (h <= w * 1.3 && rng() < .5), d = across ? w : h;
      if (d < 2 * least || (depth > 1 && w * h < 0.3 && rng() < .3)) { areas.push([x0, y0, x1, y1]); return; }
      const c = least + rng() * (d - 2 * least);
      if (across) { split(x0, y0, x0 + c, y1, depth + 1); split(x0 + c, y0, x1, y1, depth + 1); }
      else { split(x0, y0, x1, y0 + c, depth + 1); split(x0, y0 + c, x1, y1, depth + 1); }
    };
    split(0, 0, 1, 1, 0);
    const touch = (a, b) => a[0] <= b[2] + 1e-9 && b[0] <= a[2] + 1e-9 && a[1] <= b[3] + 1e-9 && b[1] <= a[3] + 1e-9;
    areas.forEach((a, k) => { a.p = pattern(areas.slice(0, k).filter(b => touch(a, b)).map(b => b.p.name).slice(-names.length + 1)); });
    layout = g => areas.map(a => [Math.round(a[0] * g), Math.round(a[1] * g), Math.round(a[2] * g), Math.round(a[3] * g), a.p]);
  }
  const lay = g => {
    const cells = new Int32Array(g * g), Z = layout(g), RC = g / 2 * (1 - 4 / R); let n = 0, seen = 0;
    for (const [x0, y0, x1, y1, p] of Z) {
      const ids = new Map(), shown = new Set();
      for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
        const k = p.turn ? p.at(y - y0, x - x0) : p.at(x - x0, y - y0); let id = ids.get(k);
        if (id === undefined) ids.set(k, id = n++);
        cells[y * g + x] = id;
        if (round && Math.hypot(x + .5 - g / 2, y + .5 - g / 2) < RC) shown.add(id);
      }
      seen += round ? shown.size : ids.size;
    }
    return { g, cells, Z, count: n, seen };
  };
  // the grid that comes closest to the wanted number of pieces (they cover one to four or so cells each)
  let best = null; const full = round ? N * 4 / Math.PI : N;
  for (let g = Math.max(4, Math.floor(Math.sqrt(full))); g <= Math.ceil(Math.sqrt(full * 5)); g++) {
    const t = lay(g); if (!best || Math.abs(t.seen - N) < Math.abs(best.seen - N)) best = t;
    if (t.seen > N * 1.3) break;
  }
  const { g, cells, count } = best, at = new Int32Array(R), lab = new Int32Array(R * R);
  for (let i = 0; i < g; i++) at.fill(i, Math.round(i * R / g), Math.round((i + 1) * R / g));
  for (let y = 0; y < R; y++) for (let x = 0; x < R; x++) lab[y * R + x] = cells[at[y] * g + at[x]];
  return { lab, count, g, kind, names: best.Z.map(z => z[4].name) };
}

function generate(seedStr, N, shape, counts, round, seamless) {
  counts = counts || {};
  const crystal = shape === 'crystal', tiled = shape === 'tiled' ? tiledLabels(seedStr, N, round) : null;
  const rng = mulberry(hashStr(seedStr));
  const seam = !!seamless && !tiled; // tiled rows end in an ordinary joint at the edge
  const nz1 = canvasNoise(makeNoise(rng), seam), nz2 = canvasNoise(makeNoise(rng), seam), nz3 = canvasNoise(makeNoise(rng), seam);
  // the shortest way from one point to another, across the edge if need be, and a place on the canvas
  const gapOf = d => seam ? d - R * Math.round(d / R) : d, wrap = v => seam ? ((v % R) + R) % R : v;
  const apart = (ax, ay, bx, by) => Math.hypot(gapOf(ax - bx), gapOf(ay - by));
  // a round canvas is the disc inside the square; pieces are sized to fill the disc, not the square
  const RC = R / 2 - 2, outC = (x, y, pad) => round && Math.hypot(x - R / 2, y - R / 2) > RC + pad;
  const s = round ? RC * Math.sqrt(Math.PI / N) : R / Math.sqrt(N);

  // natural motifs: sunflower spirals, rosettes, ripples and snail spirals
  const types = ['sun', 'rose', 'ripple', 'spiral'];
  const motifs = [];
  const m = 1 + Math.floor(rng() * 3);
  for (let k = 0; k < m; k++) {
    let rad = Math.max(R * (0.13 + rng() * 0.2) * (m === 1 ? 1.35 : 1), s * 2.4); if (seam) rad = Math.min(rad, R * 0.46);
    let x, y, tries = 0;
    do { x = R * (0.06 + rng() * 0.88); y = R * (0.06 + rng() * 0.88); tries++; }
    while (tries < 40 && (motifs.some(o => apart(o.x, o.y, x, y) < (o.r + rad) * 0.9) || outC(x, y, -R * 0.1)));
    const kinds = crystal ? ['burst', 'geode', 'sun', 'burst'] : types;
    motifs.push({ x, y, r: rad, type: kinds[Math.floor(rng() * kinds.length)], dir: rng() < .5 ? 1 : -1, arms: 1 + Math.floor(rng() * 2) });
  }
  const inside = (x, y, upto) => { for (let k = 0; k < upto; k++) { const o = motifs[k]; if (apart(x, y, o.x, o.y) < o.r) return true; } return false; };

  // whole geometric pieces set among the shards: circles, crescents, squares and triangles.
  // Each kind draws on its own random stream, so the same seed keeps every shape in place
  // whatever the other counts are.
  const C = [], gap = s * 0.45;
  const onCanvas = (x, y, r) => x - r > 3 && y - r > 3 && x + r < R - 3 && y + r < R - 3 && !outC(x, y, -r - 3);
  const fits = (x, y, r) => onCanvas(x, y, r) && !C.some(c => Math.hypot(c.x - x, c.y - y) < c.r + r + gap);
  // overlap (0..1): a new shape may lie over earlier ones, as long as each of them keeps
  // at least 1 - 2/3 * overlap of itself in view (sampled on a coarse grid)
  const ovA = Math.max(0, Math.min(1, +counts.overlap || 0)), keepVis = 1 - ovA * 2 / 3;
  const visible = (k, top) => {
    const c = C[k], st = Math.max(1.5, c.r / 10); let tot = 0, seen = 0;
    for (let y = c.y - c.r; y <= c.y + c.r; y += st) for (let x = c.x - c.r; x <= c.x + c.r; x += st) {
      if (c.sd(x, y) >= 0) continue;
      tot++;
      let cov = top.sd(x, y) < 0;
      for (let j = k + 1; j < C.length && !cov; j++) { const d = C[j]; if (Math.abs(d.x - x) < d.r && Math.abs(d.y - y) < d.r && d.sd(x, y) < 0) cov = true; }
      if (!cov) seen++;
    }
    return tot ? seen / tot : 1;
  };
  // try to lay a shape (built only when needed)
  const place = (x, y, r, build) => {
    if (!ovA) { if (!fits(x, y, r)) return false; C.push(build()); return true; }
    if (!onCanvas(x, y, r)) return false;
    const cand = build();
    for (let k = 0; k < C.length; k++) {
      const c = C[k], d = Math.hypot(c.x - x, c.y - y);
      if (d >= c.r + cand.r) { if (d < c.r + cand.r + gap) return false; continue; } // a near miss keeps the usual gap
      if (visible(k, cand) < keepVis) return false;
    }
    C.push(cand); return true;
  };
  const shp = (kind, x, y, size, t) => { const sp = { kind, x, y, size, t }; return { ...buildShape(sp), sp }; };
  const disc = (x, y, r) => shp('circle', x, y, r, 0);
  const poly = (x, y, m, ap, rot) => shp(m === 4 ? 'square' : 'triangle', x, y, ap, rot);
  const moon = (x, y, r, rot) => shp('crescent', x, y, r, rot);
  // a: radius of the circle with the same area, mostly small with the odd large one
  const make = { circle: (x, y, a) => disc(x, y, a), square: (x, y, a, t) => poly(x, y, 4, a * 0.886, t), triangle: (x, y, a, t) => poly(x, y, 3, a * 0.778, t), crescent: (x, y, a, t) => moon(x, y, Math.max(s * 0.8, a * 1.3), t) };
  const bound = { circle: 1, square: 1.253, triangle: 1.555, crescent: 1.3 };
  for (const kind of ['circle', 'square', 'triangle', 'crescent']) {
    const K = Math.max(0, Math.round(counts[kind] || 0)); if (!K) continue;
    const crng = mulberry(hashStr(seedStr + '/' + kind + 's')); let got = 0;
    // size range in pieces across (a shape's width over the piece spacing); a is half that, in units of s
    const [z0, z1] = (counts.sizes && counts.sizes[kind]) || SIZE_DEF, aLo = z0 / 2, aHi = z1 / 2;
    const cap = Math.max(R * 0.14, Math.min(R * 0.3, s * aHi)), floor = z0 > SIZE_DEF[0] ? s * aLo : 0;
    if (kind === 'circle') { // circles at the heart of a motif: the middle of the range
      let lo = Math.max(aLo, 0.7), hi = Math.min(aHi, 1.6); if (lo > hi) { lo = aLo; hi = aHi; }
      for (const o of motifs) if (got < K && crng() < 0.6) { const r = Math.min(cap, s * (lo + crng() * (hi - lo))); if (place(o.x, o.y, r, () => disc(o.x, o.y, r))) got++; }
    }
    for (let tries = 0; got < K && tries < K * 120; tries++) {
      const u = crng(), a = Math.min(cap, Math.max(floor, s * (aLo + (aHi - aLo) * u * u * u) * (tries > K * 60 ? 0.6 : 1))); // shrink if space runs out
      const r = kind === 'crescent' ? Math.max(s * 0.8, a * 1.3) : a * bound[kind];
      const x = r + crng() * (R - 2 * r), y = r + crng() * (R - 2 * r);
      let t = kind === 'circle' ? 0 : crng() * 6.283;
      if (kind === 'square' && counts.squareUpright) t = 0; // sides square to the canvas (the draw is still made, so nothing else moves)
      if (place(x, y, r, () => make[kind](x, y, a, t))) got++;
    }
  }
  const inC = (x, y, pad) => { for (const c of C) if (Math.hypot(x - c.x, y - c.y) < c.r + pad && c.sd(x, y) < pad) return true; return false; };
  const keepOut = s * 0.3; // no shard seed this close to a shape, so neighbours wrap it rather than slivering

  // flowing orientation field (axial, so averaged in doubled-angle space)
  const baseAng = rng() * Math.PI, waveF = 1.1 + rng() * 1.8;
  const around = seam ? [-R, 0, R] : [0];
  function flow(x, y) {
    const a = baseAng + nz1(x, y, waveF / R) * 1.7;
    let cx = Math.cos(2 * a) * 0.6, cy = Math.sin(2 * a) * 0.6;
    for (const o of motifs) for (const sx of around) for (const sy of around) {
      const dx = x - o.x + sx, dy = y - o.y + sy, r = Math.hypot(dx, dy) + 1e-6;
      let t = Math.atan2(dy, dx) + Math.PI / 2;
      if (o.type === 'spiral') t += o.dir * 0.35;
      const w = 2.6 * Math.exp(-((r / (o.r * 1.7)) ** 2));
      cx += Math.cos(2 * t) * w; cy += Math.sin(2 * t) * w;
    }
    return Math.atan2(cy, cx) / 2;
  }

  let S = []; // seeds: x, y, a (angle of long axis), an (elongation), w (weight), f (fixed)
  const add = (x, y, a, an, w, f) => { x = wrap(x); y = wrap(y); if ((C.length && inC(x, y, keepOut)) || outC(x, y, s)) return; if (x > -s && y > -s && x < R + s && y < R + s) S.push({ x, y, a, an, w, f }); };

  if (!tiled) motifs.forEach((o, k) => {
    const ok = (x, y) => !inside(x, y, k);
    if (o.type === 'sun') {
      const g = Math.PI * (3 - Math.sqrt(5)), c = s * 0.57;
      for (let i = 0; ; i++) {
        const r = c * Math.sqrt(i + 0.6); if (r > o.r) break;
        const t = i * g * o.dir, x = o.x + r * Math.cos(t), y = o.y + r * Math.sin(t);
        if (ok(x, y)) add(x, y, t, 1.2, 1, true);
      }
    } else if (o.type === 'rose') {
      if (ok(o.x, o.y)) add(o.x, o.y, 0, 1, 1.3, true);
      const np = 5 + Math.floor(rng() * 5), pr = s * 1.35, off = rng() * 6.283;
      for (let i = 0; i < np; i++) { const t = off + i / np * 6.283, x = o.x + pr * Math.cos(t), y = o.y + pr * Math.sin(t); if (ok(x, y)) add(x, y, t, 1.6, 1.2, true); }
      let r = pr + s * 1.2, ring = 0;
      while (r < o.r) {
        const n = Math.max(6, Math.round(6.283 * r / (s * (ring % 2 ? 1.3 : 0.95)))), ph = rng() * 6.283;
        for (let i = 0; i < n; i++) { const t = ph + i / n * 6.283, x = o.x + r * Math.cos(t), y = o.y + r * Math.sin(t); if (ok(x, y)) add(x, y, t + Math.PI / 2, ring % 2 ? 1.5 : 1.15, 1, true); }
        r += s * (ring % 2 ? 0.8 : 1.0); ring++;
      }
    } else if (o.type === 'ripple') {
      const lobes = 3 + Math.floor(rng() * 5), ph0 = rng() * 6.283;
      if (ok(o.x, o.y)) add(o.x, o.y, 0, 1, 1.1, true);
      let r = s * 1.1, ring = 0;
      while (r < o.r) {
        const amp = Math.min(r * 0.12, s * 0.35);
        const n = Math.max(5, Math.round(6.283 * r / (s * 1.15))), ph = rng() * 6.283;
        for (let i = 0; i < n; i++) {
          const t = ph + i / n * 6.283, rr = r + amp * Math.sin(lobes * t + ph0 + ring * 0.6);
          const x = o.x + rr * Math.cos(t), y = o.y + rr * Math.sin(t);
          if (ok(x, y)) add(x, y, t + Math.PI / 2, 1.4, 1, true);
        }
        r += s * 0.92; ring++;
      }
    } else if (o.type === 'burst') {
      // crystal starburst: facets on rays; extra rays begin further out, like branching growth
      if (ok(o.x, o.y)) add(o.x, o.y, 0, 1, 1, true);
      const tau = s / 1.25, rays = Math.max(8, Math.round(6.283 * o.r / tau)), off = rng() * 6.283;
      const active = r => rays * (r < o.r * 0.3 ? 0.25 : r < o.r * 0.6 ? 0.5 : 1);
      for (let j = 0; j < rays; j++) {
        const t = off + (j + (rng() - .5) * 0.45) / rays * 6.283;
        let r = j % 4 === 0 ? s * (0.8 + rng() * 0.6) : j % 2 === 0 ? o.r * 0.3 : o.r * 0.6;
        r += rng() * s * 0.8;
        while (r < o.r) {
          const x = o.x + r * Math.cos(t), y = o.y + r * Math.sin(t);
          if (ok(x, y)) add(x, y, t, 1, 1, true);
          const tang = 6.283 * r / active(r);
          // step along the ray at most ~1.4x the gap between rays, so shards stay compact, not needles
          r += Math.max(s * 0.6, Math.min(tang * 1.4, s * 1.5, s * s / tang)) * (0.85 + rng() * 0.3);
        }
      }
    } else if (o.type === 'geode') {
      // geode: polygonal growth bands, each ring slightly twisted
      const sides = 5 + Math.floor(rng() * 4), rot0 = rng() * 6.283;
      if (ok(o.x, o.y)) add(o.x, o.y, 0, 1, 1, true);
      let r = s * 1.1, ring = 0;
      while (r < o.r) {
        const rot = rot0 + ring * 0.06 * o.dir, edge = 2 * r * Math.sin(Math.PI / sides);
        const n = Math.max(sides, Math.round(sides * edge / (s * (ring % 2 ? 1.25 : 1)))), ph = rng();
        for (let i = 0; i < n; i++) {
          const q = ((i + ph) / n) * sides, e = Math.floor(q), f = q - e;
          const a0 = rot + e / sides * 6.283, a1 = rot + (e + 1) / sides * 6.283;
          const x = o.x + r * ((1 - f) * Math.cos(a0) + f * Math.cos(a1)), y = o.y + r * ((1 - f) * Math.sin(a0) + f * Math.sin(a1));
          if (ok(x, y)) add(x, y, 0, 1, 1, true);
        }
        r += s * (ring % 2 ? 0.8 : 1.0); ring++;
      }
    } else { // snail spiral
      const arms = o.arms, b = s * 0.95 * arms / 6.283;
      for (let a = 0; a < arms; a++) {
        let th = 0.9;
        while (true) {
          const r = b * th; if (r > o.r) break;
          const t = th + a * 6.283 / arms, x = o.x + r * Math.cos(t * o.dir), y = o.y + r * Math.sin(t * o.dir);
          const tang = (t + Math.atan2(r, b)) * o.dir;
          if (ok(x, y)) add(x, y, tang, 1.45, 1, true);
          th += (s * 1.2) / Math.hypot(r, b);
        }
      }
    }
  });

  // a shard nestled in each crescent's hollow, so the hollow is filled by one piece
  if (!tiled) for (const c of C) if (c.hx !== undefined) add(c.hx, c.hy, 0, 1, 1, true);

  // flowing background shards
  let nb = tiled ? 0 : Math.max(0, N - S.length);
  if (counts.fillGaps && !tiled) {
    // dense motifs can use up the whole piece count, leaving holes or a few huge pieces around them: if the space
    // outside them would get under a third of the usual number of pieces, give it a fair share on top of the count
    let open = 0; const q = 8;
    for (let y = q / 2; y < R; y += q) for (let x = q / 2; x < R; x += q) if (!outC(x, y, 0) && !inside(x, y, motifs.length) && !(C.length && inC(x, y, 0))) open += q * q;
    const usual = open / (s * s);
    if (nb < usual / 3) nb = Math.round(usual * 0.7);
  }
  for (let i = 0, tries = 0; i < nb && tries < nb * 40; tries++) {
    const x = rng() * R, y = rng() * R;
    if (outC(x, y, 0) || inside(x, y, motifs.length) || (C.length && inC(x, y, keepOut))) continue;
    if (crystal) add(x, y, 0, 1, 1, false); // compact facets, no stretching
    else add(x, y, flow(x, y), 1.25 + 0.25 * nz3(x, y, 0.6 / s), 1 + 0.12 * nz3(x, y, 0.45 / s, 50), false);
    i++;
  }

  const n = tiled ? tiled.count : S.length; // tiled pieces are laid already, with no seeds to grow them from
  let nS = n, src = null; // on a seamless canvas, seeds near an edge also count beyond the opposite one: src says whose copy each is
  let SX, SY, SC, SN, IA, IB, IW;
  const size = k => { SX = new Float32Array(k); SY = new Float32Array(k); SC = new Float32Array(k); SN = new Float32Array(k); IA = new Float32Array(k); IB = new Float32Array(k); IW = new Float32Array(k); };
  size(n);
  const copies = () => {
    const all = S.slice(), pad = 4 * s; src = S.map((_, i) => i);
    S.forEach((q, i) => { for (const sx of around) for (const sy of around) {
      const x = q.x + sx, y = q.y + sy;
      if ((sx || sy) && x > -pad && y > -pad && x < R + pad && y < R + pad) { all.push({ ...q, x, y }); src.push(i); }
    } });
    if (all.length !== nS) size(nS = all.length);
    return all;
  };
  const load = () => (seam ? copies() : S).forEach((p, i) => { SX[i] = p.x; SY[i] = p.y; SC[i] = Math.cos(p.a); SN[i] = Math.sin(p.a); IA[i] = 1 / (p.an * p.an); IB[i] = p.an * p.an; IW[i] = 1 / (p.w * p.w); if (crystal) IA[i] = IB[i] = IW[i] = 1; }); // crystal: plain distance, so every edge is straight
  const G = s, gw = Math.ceil(R / G) + 4;
  let cellStart, cellItems;
  function buildGrid() {
    const cnt = new Int32Array(gw * gw + 1), cell = new Int32Array(nS);
    for (let i = 0; i < nS; i++) { const cx = Math.min(gw - 1, Math.max(0, Math.floor(SX[i] / G) + 2)), cy = Math.min(gw - 1, Math.max(0, Math.floor(SY[i] / G) + 2)); cell[i] = cy * gw + cx; cnt[cell[i] + 1]++; }
    for (let i = 0; i < gw * gw; i++) cnt[i + 1] += cnt[i];
    cellStart = cnt.slice(); cellItems = new Int32Array(nS); const fill = cnt.slice();
    for (let i = 0; i < nS; i++) cellItems[fill[cell[i]]++] = i;
  }
  function nearest(x, y, anywhere) {
    const cx = Math.floor(x / G) + 2, cy = Math.floor(y / G) + 2;
    let best = -1, bd = Infinity;
    for (let gy = Math.max(0, cy - 2); gy <= Math.min(gw - 1, cy + 2); gy++)
      for (let gx = Math.max(0, cx - 2); gx <= Math.min(gw - 1, cx + 2); gx++) {
        const c = gy * gw + gx;
        for (let k = cellStart[c]; k < cellStart[c + 1]; k++) {
          const i = cellItems[k], dx = x - SX[i], dy = y - SY[i];
          const u = dx * SC[i] + dy * SN[i], v = dy * SC[i] - dx * SN[i];
          const d = (u * u * IA[i] + v * v * IB[i]) * IW[i];
          if (d < bd) { bd = d; best = i; }
        }
      }
    if (best < 0 && anywhere) for (let i = 0; i < nS; i++) { const d = (x - SX[i]) ** 2 + (y - SY[i]) ** 2; if (d < bd) { bd = d; best = i; } } // nothing close by: look everywhere
    return best;
  }

  // relax the background shards (Lloyd) so they pack like hand-laid pieces
  load(); buildGrid();
  const LR = 256, sc = R / LR;
  for (let it = 0; it < (tiled ? 0 : crystal ? 2 : 4); it++) { // crystal keeps more irregular facets
    const sx = new Float64Array(n), sy = new Float64Array(n), ct = new Float64Array(n);
    for (let py = 0; py < LR; py++) for (let px = 0; px < LR; px++) {
      const x = (px + .5) * sc, y = (py + .5) * sc;
      if ((C.length && inC(x, y, 0)) || outC(x, y, 0)) continue; // shapes are already laid; shards pack around them
      const j = nearest(x, y); if (j < 0) continue;
      const i = src ? src[j] : j;
      if (src) { sx[i] += x + S[i].x - SX[j]; sy[i] += y + S[i].y - SY[j]; } else { sx[i] += x; sy[i] += y; }
      ct[i]++;
    }
    for (let i = 0; i < n; i++) {
      const p = S[i]; if (p.f || !ct[i]) continue;
      const x = wrap(sx[i] / ct[i]), y = wrap(sy[i] / ct[i]);
      if (!inside(x, y, motifs.length) && !(C.length && inC(x, y, keepOut))) { p.x = x; p.y = y; if (!crystal) p.a = flow(x, y); }
    }
    load(); buildGrid();
  }

  // full-resolution labels, with a gentle domain warp that curves every edge
  const lab = new Int32Array(R * R), OUTL = n + C.length; // OUTL: outside a round canvas
  const cm = new Int32Array(C.length ? R * R : 0).fill(-1);
  C.forEach((c, k) => {
    for (let y = Math.max(0, Math.floor(c.y - c.r)); y <= Math.min(R - 1, Math.ceil(c.y + c.r)); y++)
      for (let x = Math.max(0, Math.floor(c.x - c.r)); x <= Math.min(R - 1, Math.ceil(c.x + c.r)); x++)
        if (c.sd(x + .5, y + .5) < 0) cm[y * R + x] = n + k;
  });
  const wa = crystal ? 0 : s * 0.3, wf = 1 / (s * 1.25);
  for (let y = 0; y < R; y++) for (let x = 0; x < R; x++) {
    const qx = x + .5 + wa * nz2(x, y, wf), qy = y + .5 + wa * nz2(x, y, wf, 37.1, -11.3);
    lab[y * R + x] = outC(x + .5, y + .5, 0) ? OUTL : C.length && cm[y * R + x] >= 0 ? cm[y * R + x] : tiled ? tiled.lab[y * R + x] : nearest(qx, qy, counts.fillGaps);
    if (src && lab[y * R + x] >= 0 && lab[y * R + x] < nS && !(C.length && cm[y * R + x] >= 0)) lab[y * R + x] = src[lab[y * R + x]];
  }

  // keep each piece in one connected part; fold stray crumbs and specks into a neighbour
  const comp = new Int32Array(R * R).fill(-1), stack = new Int32Array(R * R);
  const nL = n + C.length + 1; // labels n.. are the shapes, then the outside of a round canvas
  const cLab = [], cSize = [], cNb = [], bestC = new Int32Array(nL).fill(-1);
  for (let i0 = 0; i0 < R * R; i0++) {
    if (comp[i0] >= 0) continue;
    const l = lab[i0], id = cLab.length; let sp = 0, size = 0, nbl = -1, nbc = -1;
    comp[i0] = id; stack[sp++] = i0;
    while (sp) {
      const p = stack[--sp]; size++;
      const x = p % R;
      const nbs = seam ? [x > 0 ? p - 1 : p + R - 1, x < R - 1 ? p + 1 : p - R + 1, p < R ? p + R * R - R : p - R, p >= R * R - R ? p - R * R + R : p + R]
        : [x > 0 ? p - 1 : -1, x < R - 1 ? p + 1 : -1, p - R, p + R];
      for (const q of nbs) {
        if (q < 0 || q >= R * R) continue;
        if (lab[q] === l) { if (comp[q] < 0) { comp[q] = id; stack[sp++] = q; } }
        else if (lab[q] < n) { if (nbl < 0) nbl = lab[q]; }
        else if (nbc < 0) nbc = lab[q];
      }
    }
    cLab.push(l); cSize.push(size); cNb.push(nbl >= 0 ? nbl : nbc); // crumbs join a shard, never a shape
    if (bestC[l] < 0 || size > cSize[bestC[l]]) bestC[l] = id;
  }
  const minA = s * s * 0.1;
  for (let i = 0; i < R * R; i++) {
    const c = comp[i], l = cLab[c];
    if (l < n && (bestC[l] !== c || cSize[c] < minA) && cNb[c] >= 0) lab[i] = cNb[c];
  }

  // seamless: note where pieces cross the edge (columns and rows of the canvas), then give each part on the canvas its own label
  let cross = null, nP = nL;
  if (seam) {
    cross = { x: new Uint8Array(R), y: new Uint8Array(R) };
    for (let k = 0; k < R; k++) { cross.y[k] = lab[k * R] < n && lab[k * R] === lab[k * R + R - 1]; cross.x[k] = lab[k] < n && lab[k] === lab[R * R - R + k]; }
    const whole = lab.slice(), used = new Uint8Array(nL), done = new Uint8Array(R * R);
    for (let i0 = 0; i0 < R * R; i0++) {
      if (done[i0]) continue;
      const l = whole[i0], id = used[l] && l < n ? nP++ : l; used[l] = 1;
      let sp = 0; stack[sp++] = i0; done[i0] = 1;
      while (sp) {
        const q = stack[--sp], x = q % R; lab[q] = id;
        for (const o of [x > 0 ? q - 1 : -1, x < R - 1 ? q + 1 : -1, q - R, q + R]) if (o >= 0 && o < R * R && !done[o] && whole[o] === l) { done[o] = 1; stack[sp++] = o; }
      }
    }
  }

  // compact labels to tiles 0..T-1
  const remap = new Int32Array(nP).fill(-1); let T = 0;
  for (let i = 0; i < R * R; i++) { const l = lab[i]; if (remap[l] < 0) remap[l] = T++; lab[i] = remap[l]; }

  // the shapes, by tile; and a base layer where the shards carry on beneath the shapes
  const shapes = C.map((c, k) => ({ sp: c.sp, g: buildShape(c.sp), tile: remap[n + k], alive: true }));
  const isShape = new Uint8Array(T); for (const q of shapes) isShape[q.tile] = 1;
  const base = lab.slice();
  if (shapes.length) fillUnder(base, isShape);

  const sheen = new Float32Array(T);
  const gwid = Math.min(3.2, Math.max(1.05, s * 0.045)), bev = Math.max(2.5, s * 0.16);
  // per-pixel surface noise: fine grain for glaze, slow ripples for cathedral glass
  const grain = new Float32Array(R * R), tex = new Float32Array(R * R);
  const out = round ? remap[OUTL] : -1;
  let alpha = null; // soft rim for a round canvas
  if (round) {
    alpha = new Uint8Array(R * R);
    for (let y = 0; y < R; y++) for (let x = 0; x < R; x++) alpha[y * R + x] = 255 * Math.min(1, Math.max(0, RC - Math.hypot(x + .5 - R / 2, y + .5 - R / 2) + .5));
  }
  const mo = { T, lab, base, shapes, isShape, s, gap: s * 0.45, sheen, gwid, bev, grain, tex, round: !!round, seamless: !!seamless, cross, rc: RC, out, alpha,
    seed: seedStr, base0: base.slice(), shapes0: shapes.map(q => ({ sp: { ...q.sp } })), waveCtl0: makeWaves(seedStr, Math.round(counts.wave || 0), round, !!seamless) };
  for (let t = 0; t < T; t++) sheen[t] = (rng() - .5) * 0.08;
  for (let y = 0; y < R; y++) for (let x = 0; x < R; x++) {
    const i = y * R + x;
    grain[i] = nz3(x, y, 0.45) * 0.025 + nz1(x, y, 0.09) * 0.02;
    tex[i] = nz2(x, y, 0.035, 91, -17) * 0.6 + nz1(x, y, 0.12, 40) * 0.4;
  }
  const F = () => new Float32Array(R * R);
  return Object.assign(mo, { AL: F(), SH: F(), SP: F(), GN: F(), GL: F() });
}

// shard labels under the shapes: each covered pixel takes the label of the nearest shard (flood fill)
function fillUnder(base, isShape) {
  const q = new Int32Array(R * R); let qh = 0, qt = 0;
  const open = new Uint8Array(R * R);
  for (let i = 0; i < R * R; i++) if (isShape[base[i]]) open[i] = 1;
  for (let i = 0; i < R * R; i++) {
    if (open[i]) continue;
    const x = i % R;
    if ((x > 0 && open[i - 1]) || (x < R - 1 && open[i + 1]) || (i >= R && open[i - R]) || (i < R * R - R && open[i + R])) q[qt++] = i;
  }
  while (qh < qt) {
    const p = q[qh++], x = p % R, l = base[p];
    const nb = [x > 0 ? p - 1 : -1, x < R - 1 ? p + 1 : -1, p >= R ? p - R : -1, p < R * R - R ? p + R : -1];
    for (const o of nb) if (o >= 0 && open[o]) { open[o] = 0; base[o] = l; q[qt++] = o; }
  }
}
