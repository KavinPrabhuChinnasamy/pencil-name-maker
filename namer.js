// Pencil Name Maker — Core 3D Geometry, Bambu Lab A1 Presets & 3MF/STL Exporter
// Runs identically in browsers and Node.js.
// Axes: X along the pencil, Y up the letters, Z away from the build plate (lies flat).

export const BACK = 2.0;    // wall behind the pencil
export const FRONT = 1.8;   // wall in front of the pencil
export const FACE = 0.96;   // coloured face thickness (6 × 0.16mm or 12 × 0.08mm)
const RAISE = 1.6;          // raised letter height on tag style

const snapLayer = (v, lh) => Math.ceil(v / lh - 1e-6) * lh;

export const PRINT_PRESETS = {
  recommended: {
    id: 'recommended',
    label: 'Recommended (0.4 mm)',
    nozzle: '0.4',
    layerHeight: 0.16,
    initialLayer: 0.20,
    wallLoops: 3,
    topShells: 5,
    bottomShells: 4,
    outerWallSpeed: 90,
    innerWallSpeed: 160,
    topSurfaceSpeed: 80,
    firstLayerSpeed: 40,
    ironingSpeed: 30,
    ironingFlow: '15%',
    ironingSpacing: '0.15',
    elephantFoot: '0.1'
  },
  best: {
    id: 'best',
    label: 'Best Precision (0.2 mm)',
    nozzle: '0.2',
    layerHeight: 0.08,
    initialLayer: 0.10,
    wallLoops: 4,
    topShells: 7,
    bottomShells: 5,
    outerWallSpeed: 55,
    innerWallSpeed: 90,
    topSurfaceSpeed: 50,
    firstLayerSpeed: 25,
    ironingSpeed: 25,
    ironingFlow: '12%',
    ironingSpacing: '0.10',
    elephantFoot: '0.08'
  }
};

export const defaults = {
  sides: 'both',      // 'both': reads right-way-round from either side; 'one': flat back
  style: 'letters',   // 'letters' or 'tag' (only applies when sides === 'one')
  height: 20,
  spacing: 0,
  bounce: 0,
  shape: 'hex',       // 'hex' or 'round'
  size: 7,
  gap: 0.4,
  colors: 'face',     // 'one', 'face', 'alternate'
  place: 'end',       // 'end' (closed cap) or 'along' (pass-through slide)
  side: 'first',      // 'first' or 'last' letter at closed end
  preset: 'recommended', // 'recommended' (0.4mm) or 'best' (0.2mm)
  plate: 'High Temp Plate', // Bambu Studio internal enum for "Smooth PEI Plate / High Temp Plate"
  ironing: true,      // Top surface ironing for smooth, non-scraped look
  lowWaste: true      // 0.65 flush multiplier + smart flush-into-infill
};

// Pencil bore cross-section [y, z] with a narrow flat roof so it bridges cleanly with supports OFF.
function holeOutline(o) {
  const r = (o.size + o.gap) / 2, pts = [];
  if (o.shape === 'hex') {
    const R = r / Math.cos(Math.PI / 6);
    for (let i = 0; i < 6; i++) pts.push([R * Math.cos(i * Math.PI / 3), R * Math.sin(i * Math.PI / 3)]);
    return { pts, r, half: R };
  }
  for (let a = 135; a <= 405; a += 7.5) pts.push([r * Math.cos(a * Math.PI / 180), r * Math.sin(a * Math.PI / 180)]);
  pts.push([r * 0.414, r], [-r * 0.414, r]);
  return { pts, r, half: r };
}

function glyphShape(M, font, ch, size) {
  const g = font.charToGlyph(ch), rings = [];
  let ring = [], x = 0, y = 0;
  const add = (px, py) => { ring.push([px, -py]); x = px; y = py; };
  for (const c of g.getPath(0, 0, size).commands) {
    if (c.type === 'M') { ring = []; add(c.x, c.y); }
    else if (c.type === 'L') add(c.x, c.y);
    else if (c.type === 'Z') { if (ring.length > 2) rings.push(ring); ring = []; }
    else {
      const x0 = x, y0 = y, n = 10; // smoother curves for 0.2mm / soft finish
      for (let i = 1; i <= n; i++) {
        const t = i / n, u = 1 - t;
        if (c.type === 'Q') add(u * u * x0 + 2 * u * t * c.x1 + t * t * c.x, u * u * y0 + 2 * u * t * c.y1 + t * t * c.y);
        else add(u ** 3 * x0 + 3 * u * u * t * c.x1 + 3 * u * t * t * c.x2 + t ** 3 * c.x, u ** 3 * y0 + 3 * u * u * t * c.y1 + 3 * u * t * t * c.y2 + t ** 3 * c.y);
      }
    }
  }
  return { missing: g.index === 0, adv: g.advanceWidth * size / font.unitsPerEm, shape: rings.length ? new M.CrossSection(rings, 'NonZero') : null };
}

const box = (M, x0, y0, x1, y1) => M.CrossSection.square([x1 - x0, y1 - y0]).translate([x0, y0]);

// Joins loose pieces (dots on i/j, accents, apostrophes) to the main letter body with short bars.
function bridges(M, shape) {
  const bars = [];
  for (let guard = 0; guard < 40; guard++) {
    const parts = shape.decompose();
    if (parts.length < 2) break;
    parts.sort((a, b) => b.area() - a.area());
    const pts = s => s.toPolygons().flat();
    const main = pts(parts[0]);
    let best = null;
    for (const p of parts.slice(1)) for (const a of pts(p)) for (const b of main) {
      const d = (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2;
      if (!best || d < best.d - 1e-9) best = { d, a, b, p };
    }
    const bb = best.p.bounds(), mid = (bb.min[0] + bb.max[0]) / 2;
    const w = Math.min(3, Math.max(1.8, (bb.max[0] - bb.min[0]) * 0.7));
    const probe = box(M, mid - 0.4, -500, mid + 0.4, 500).intersect(parts[0]);
    let bar;
    if (!probe.isEmpty()) {
      const ys = pts(probe).map(p => p[1]), up = ys.filter(y => y >= bb.max[1] - 0.01), dn = ys.filter(y => y <= bb.min[1] + 0.01);
      const d1 = dn.length ? bb.min[1] - Math.max(...dn) : 1e9, d2 = up.length ? Math.min(...up) - bb.max[1] : 1e9;
      if (Math.min(d1, d2) < 1e8) bar = d1 <= d2
        ? box(M, mid - w / 2, Math.max(...dn) - 1.5, mid + w / 2, bb.min[1] + 1.2)
        : box(M, mid - w / 2, bb.max[1] - 1.2, mid + w / 2, Math.min(...up) + 1.5);
    }
    let next = bar && shape.add(bar);
    if (!next || next.decompose().length >= parts.length) {
      const { a, b } = best, L = Math.hypot(a[0] - b[0], a[1] - b[1]) || 1, ux = (a[0] - b[0]) / L, uy = (a[1] - b[1]) / L;
      const cap = (p, s) => M.CrossSection.circle(w / 2, 24).translate([p[0] + ux * s, p[1] + uy * s]);
      bar = M.CrossSection.hull([cap(a, 0.8), cap(b, -0.8)]);
      next = shape.add(bar);
    }
    bars.push(bar);
    if (next.decompose().length >= parts.length) break;
    shape = next;
  }
  return bars;
}

export function makeName(M, font, text, opts) {
  const o = { ...defaults, ...opts }, warnings = [], both = o.sides === 'both', tag = both || o.style === 'tag';
  const preset = PRINT_PRESETS[o.preset] || PRINT_PRESETS.recommended;
  const lh = preset.layerHeight;
  const H = font.charToGlyph('H').getBoundingBox(), size = o.height * font.unitsPerEm / (H.y2 - H.y1);
  const hole = holeOutline(o), zc = BACK + hole.r;
  const body = snapLayer(BACK + 2 * hole.r + FRONT, lh);

  // 1. Letter outlines
  const chars = [...text.normalize('NFC').trim()];
  let items = chars.map(ch => ({ ch, ...glyphShape(M, font, ch, size) }));
  const missing = [...new Set(items.filter(i => i.missing).map(i => i.ch))];
  if (missing.length) warnings.push(`This font has no ${missing.join(' ')}, so it was left out. Baloo covers the most letters.`);
  items = items.filter(i => !i.missing);
  const drawn = items.filter(i => i.shape);
  if (!drawn.length) return null;
  const ext = i => { const b = i.shape.bounds(); return [b.min[1], b.max[1]]; };

  // 2. Hole height centered across all letters
  const word = drawn.filter(i => /[\p{L}\p{N}]/u.test(i.ch)), ref = word.length ? word : drawn;
  const lo = Math.max(...ref.map(i => Math.max(0, ext(i)[0]))), hi = Math.min(...ref.map(i => ext(i)[1]));
  const yc = (lo + hi) / 2, room = (hi - lo) / 2 - hole.half;
  let bounce = Math.min(o.bounce, Math.max(0, tag ? 6 : room - 1.2));
  let splitRisk = false;
  if (!tag && room < 1.0) {
    splitRisk = true;
    const minH = Math.ceil(o.height * (hole.half + 1.4) / Math.max(1, (hi - lo) / 2));
    warnings.push(`Pencil hole is too tall for short letters — switch to "Letters on a tag", use CAPITALS, or raise height to ≥ ${minH} mm.`);
  } else if (bounce < o.bounce - 0.05) {
    warnings.push(`Bounce limited to ${bounce.toFixed(1)} mm so the pencil stays inside every letter.`);
  }

  // 3. Kerning / spacing
  const gap = o.spacing + (tag ? 0.8 : -0.5);
  let prev = null, n = 0, space = 0;
  for (const i of items) {
    if (!i.shape) { space += o.height * 0.35; continue; }
    const s = i.shape.translate([0, bounce ? (n % 2 ? -bounce : bounce) : 0]), b = s.bounds();
    if (!prev) {
      i.placed = s.translate([-b.min[0], 0]);
    } else {
      const pb = prev.bounds(), start = pb.max[0] - b.min[0] + 0.05, least = start - o.height * 0.3;
      let x = start;
      const hit = v => s.translate([v, 0]).intersect(prev).area() > 0.02;
      while (x > least && !hit(x)) x -= 0.5;
      if (x > least) { x += 0.5; while (!hit(x)) x -= 0.1; }
      i.placed = s.translate([x + gap + space, 0]);
    }
    prev = i.placed; space = 0; i.n = n++;
  }
  const letters = M.CrossSection.union(drawn.map(i => i.placed));

  if (both) return makeBoth(M, text, o, warnings, drawn, letters, yc, hole, lh);

  // 4. One-sided flat-back construction
  const sh = hole.half - 0.3, band = letters.intersect(box(M, -999, yc - sh, 9999, yc + sh));
  const bb = (band.isEmpty() ? letters : band).bounds();
  const strap = box(M, bb.min[0] + 0.3, yc - sh, bb.max[0] - 0.3, yc + sh);
  const ex = (s, h, z = 0) => M.Manifold.extrude(s, h).translate([0, 0, z]);
  const lb = letters.bounds();
  const last = o.side === 'last', wall = 2.4;
  const edge = tag ? (last ? lb.max[0] - 0.4 : lb.min[0] + 0.4) : (last ? bb.max[0] - wall : bb.min[0] + wall);
  const closed = o.place === 'end', from = closed && !last ? edge : lb.min[0] - 30, to = closed && last ? edge : lb.max[0] + 30;
  const bore = M.Manifold.extrude(new M.CrossSection([hole.pts], 'NonZero'), to - from).rotate([90, 0, 90]).translate([from, yc, zc]);
  const stop = closed && ex(last ? box(M, edge, yc - sh, edge + 2, yc + sh) : box(M, edge - 2, yc - sh, edge, yc + sh), body - FACE);
  const solids = [];

  if (tag) {
    let plate = letters.add(box(M, lb.min[0], yc - hole.half, lb.max[0], yc + hole.half)).offset(2.4, 'Round', 2, 32);
    for (const b of bridges(M, plate)) plate = plate.add(b);
    plate = new M.CrossSection(plate.toPolygons().filter(p => p.reduce((a, q, k) => { const r = p[(k + 1) % p.length]; return a + q[0] * r[1] - r[0] * q[1]; }, 0) > 0), 'NonZero');
    solids.push({ color: 0, solid: (stop ? ex(plate, body).add(stop) : ex(plate, body)).subtract(bore) });
    const evens = o.colors === 'alternate';
    for (const k of evens ? [0, 1] : [0]) {
      const set = drawn.filter(i => !evens || i.n % 2 === k);
      if (set.length) solids.push({ color: evens ? k : o.colors === 'face' ? 1 : 0, solid: ex(M.CrossSection.union(set.map(i => i.placed)), RAISE, body) });
    }
    if (o.colors !== 'face') {
      const a = solids.filter(s => s.color === 0), b = solids.filter(s => s.color === 1);
      solids.length = 0;
      solids.push({ color: 0, solid: M.Manifold.union(a.map(s => s.solid)) }, ...b);
    }
  } else {
    const collars = drawn.filter(i => {
      const b = i.placed.bounds();
      return (b.min[1] > yc - hole.half - 1 && b.min[1] < yc + hole.half && b.max[1] < yc + hole.half + 1)
        || (b.max[1] < yc + hole.half + 1 && b.max[1] > yc - hole.half && b.min[1] > yc - hole.half - 1);
    }).map(i => {
      const b = i.placed.bounds(), g = Math.max(0, 4 - (b.max[0] - b.min[0])) / 2;
      return { n: i.n, s: box(M, b.min[0] - g, yc - hole.half - 1.8, b.max[0] + g, yc + hole.half + 1.8) };
    });
    let flat = letters.add(strap);
    for (const c of collars) flat = flat.add(c.s);
    const low = [strap, ...bridges(M, flat)];
    const lowSolid = M.Manifold.union([ex(strap, BACK), ...low.slice(1).map(b => ex(b, snapLayer(body * 0.55, lh))), ...collars.map(c => ex(c.s, body - FACE)), ...(stop ? [stop] : [])]);
    if (o.colors === 'alternate') {
      const of = k => drawn.filter(i => i.n % 2 === k).map(i => ex(i.placed, body));
      const a = M.Manifold.union([...of(0), lowSolid]).subtract(bore);
      solids.push({ color: 0, solid: a });
      if (drawn.length > 1) solids.push({ color: 1, solid: M.Manifold.union(of(1)).subtract(bore).subtract(a) });
    } else {
      const all = ex(letters, body).add(lowSolid).subtract(bore);
      if (o.colors === 'face') {
        const [top, rest] = all.splitByPlane([0, 0, 1], body - FACE);
        solids.push({ color: 0, solid: rest }, { color: 1, solid: top });
      } else {
        solids.push({ color: 0, solid: all });
      }
    }
  }

  const all = solids.length > 1 ? M.Manifold.union(solids.map(s => s.solid)) : solids[0].solid;
  const B = all.boundingBox(), cx = (B.min[0] + B.max[0]) / 2, cy = (B.min[1] + B.max[1]) / 2;
  return {
    text, warnings, splitRisk,
    parts: solids.map(s => mesh(s.solid.translate([-cx, -cy, 0]), s.color)),
    merged: mesh(all.translate([-cx, -cy, 0]), 0), // Single watertight mesh for STL export!
    size: [B.max[0] - B.min[0], B.max[1] - B.min[1], B.max[2]],
    pencil: { y: yc - cy, z: zc, end: closed ? edge - cx : null, dir: last ? -1 : 1 },
    volume: all.volume(),
    hole: hole.pts
  };
}

// Double-sided readable name: watertight boolean split with bore subtracted cleanly from all zones.
function makeBoth(M, text, o, warnings, drawn, front, yc, hole, lh) {
  const LOW = snapLayer(1.12, lh), TOP = snapLayer(1.44, lh);
  const lb = front.bounds(), mid = (lb.min[0] + lb.max[0]) / 2, zc = BACK + hole.r;
  const top = snapLayer(BACK + 2 * hole.r + 0.96, lh), T = top + TOP;
  const back = front.translate([-mid, 0]).mirror([1, 0]).translate([mid, 0]);
  const ex = (s, h, z = 0) => M.Manifold.extrude(s, h).translate([0, 0, z]);
  const last = o.side === 'last', closed = o.place === 'end';
  let edge = last ? lb.max[0] - 0.4 : lb.min[0] + 0.4;
  let plate = front.add(back).add(box(M, lb.min[0] + 0.6, yc - hole.half, lb.max[0] - 0.6, yc + hole.half)).offset(1.8, 'Round', 2, 24).simplify(0.03);
  for (const b of bridges(M, plate)) plate = plate.add(b);
  plate = new M.CrossSection(plate.toPolygons().filter(p => p.reduce((a, q, k) => { const r = p[(k + 1) % p.length]; return a + q[0] * r[1] - r[0] * q[1]; }, 0) > 0), 'NonZero');

  const STEP = o.draft ? 0.32 : lh;
  const n = Math.max(1, Math.round((top - LOW) / STEP)), seed = back.simplify(0.05), grow = d => seed.offset(d, 'Round', 2, 16);
  let slope = 1;
  while (slope < 1.45 && front.subtract(grow((top - LOW - 1) * slope)).area() > 0.05) slope += 0.05;
  const steps = [], cuts = [], lap = 0.02, full = plate.area() - 0.5;
  for (let k = 1; k <= n; k++) {
    const s = grow(k * STEP * slope).intersect(plate).simplify(0.05), done = s.area() > full, z = LOW + (k - 1) * STEP;
    cuts.push([s, z + STEP / 2, done ? top : z + STEP]);
    steps.push(ex(done ? plate : s, done ? top - z : STEP + (k < n ? lap : 0), z));
    if (done) break;
  }

  const closes = e => {
    let got = 0, want = 0;
    for (let z = zc - hole.r + 0.4; z < zc + hole.r; z += 0.8) {
      const s = (cuts.find(c => c[2] > z) ?? cuts.at(-1))[0];
      const h = o.shape === 'hex' ? hole.half - Math.abs(z - zc) / Math.sqrt(3) : Math.sqrt(Math.max(0, hole.r ** 2 - (z - zc) ** 2));
      const part = s.intersect(last ? box(M, e, yc - h, lb.max[0] + 9, yc + h) : box(M, lb.min[0] - 9, yc - h, e, yc + h));
      want += 2 * h; let y = -1e9;
      for (const b of part.decompose().filter(p => p.area() > 0.01).map(p => p.bounds()).sort((a, b) => a.min[1] - b.min[1])) {
        got += Math.max(0, b.max[1] - Math.max(y, b.min[1])); y = Math.max(y, b.max[1]);
      }
    }
    return want ? got / want : 1;
  };
  if (closed) for (let k = 0, far = (lb.max[0] - lb.min[0]) * 0.4; k * 0.8 < far && closes(edge) < 0.88; k++) edge += last ? -0.8 : 0.8;

  const from = closed && !last ? edge : lb.min[0] - 30, to = closed && last ? edge : lb.max[0] + 30;
  const bore = ex(new M.CrossSection([hole.pts], 'NonZero'), to - from).rotate([90, 0, 90]).translate([from, yc, zc]);

  // Build one unified watertight solid first (with bore subtracted cleanly from EVERY zone!), then split cleanly by Z planes!
  const unified = M.Manifold.union([ex(back, LOW + lap), M.Manifold.union(steps), ex(front, TOP + lap, top - lap)]).subtract(bore);
  const B = unified.boundingBox(), cx = (B.min[0] + B.max[0]) / 2, cy = (B.min[1] + B.max[1]) / 2;

  let solids;
  if (o.colors === 'one') {
    solids = [{ color: 0, solid: unified }];
  } else {
    const [aboveLow, lowZone] = unified.splitByPlane([0, 0, 1], LOW);
    const [upZone, midZone] = aboveLow.splitByPlane([0, 0, 1], top);
    solids = [{ color: 0, solid: midZone }, { color: 1, solid: lowZone }, { color: 1, solid: upZone }];
  }

  return {
    text, warnings, splitRisk: false,
    parts: solids.map(s => mesh(s.solid.translate([-cx, -cy, 0]), s.color)),
    merged: mesh(unified.translate([-cx, -cy, 0]), 0),
    size: [B.max[0] - B.min[0], B.max[1] - B.min[1], T],
    pencil: { y: yc - cy, z: zc, end: closed ? edge - cx : null, dir: last ? -1 : 1 },
    volume: unified.volume(),
    hole: hole.pts
  };
}

// Dynamic 4-hole fit test centered around user's gap if > 0.8mm
export function getTestGaps(gap = 0.4) {
  if (gap <= 0.8) return [0.2, 0.4, 0.6, 0.8];
  const base = Math.round(gap * 5) / 5;
  return [Math.max(0.2, base - 0.4), Math.max(0.4, base - 0.2), base, Math.min(1.6, base + 0.2)].map(v => Math.round(v * 10) / 10);
}

export function makeTest(M, font, opts) {
  const o = { ...defaults, ...opts }, gaps = getTestGaps(o.gap);
  const preset = PRINT_PRESETS[o.preset] || PRINT_PRESETS.recommended;
  const maxGap = Math.max(...gaps), pitch = o.size * 1.155 + 4.2, W = 10;
  const T = snapLayer(BACK + o.size + maxGap + FRONT, preset.layerHeight);
  let s = M.Manifold.cube([W, pitch * 4, T]);
  gaps.forEach((gap, k) => {
    const h = holeOutline({ ...o, gap }), y = pitch * (k + 0.5);
    s = s.subtract(M.Manifold.extrude(new M.CrossSection([h.pts], 'NonZero'), W + 20).rotate([90, 0, 90]).translate([-10, y, BACK + h.r]));
    let x = 0, cs = [];
    const fs = 4.4 * font.unitsPerEm / 700;
    for (const ch of gap.toFixed(1)) { const g = glyphShape(M, font, ch, fs); cs.push(g.shape.translate([x, 0])); x += g.adv; }
    const t = M.CrossSection.union(cs), b = t.bounds();
    s = s.add(M.Manifold.extrude(t, 0.64).translate([W / 2 - (b.min[0] + b.max[0]) / 2, y - (b.min[1] + b.max[1]) / 2, T - 0.16]));
  });
  s = s.translate([-W / 2, -pitch * 2, 0]);
  const [marks, block] = s.splitByPlane([0, 0, 1], T);
  return {
    text: 'Fit test', warnings: [], gaps,
    preview: [mesh(block, 0), mesh(marks, 1)],
    parts: [mesh(block, 0), mesh(marks, 1)],
    merged: mesh(s, 0),
    size: [W, pitch * 4, T + 0.48],
    volume: s.volume(),
    pencil: { y: pitch * 1.5 - pitch * 2, z: BACK + (o.size + gaps[1]) / 2, end: -W / 2 - 12, dir: 1 }
  };
}

function mesh(solid, color) {
  const m = solid.getMesh(), n = m.numProp, v = new Float32Array(m.vertProperties.length / n * 3);
  for (let i = 0; i < v.length / 3; i++) for (let k = 0; k < 3; k++) v[i * 3 + k] = m.vertProperties[i * n + k];
  return { color, vertices: v, triangles: new Uint32Array(m.triVerts) };
}

// A1 256×256mm bed packing: reserves front 16mm for A1 flow calibration/purge strip and back for prime tower.
export function layout(names, hasTower) {
  const bed = 256, sideEdge = 12, minY = 16, maxY = hasTower ? 198 : 244, rows = [];
  let over = false;
  for (const n of names) {
    if (n.size[0] > bed - 2 * sideEdge) over = true;
    let r = rows.find(r => r.w + 6 + n.size[0] <= bed - 2 * sideEdge);
    if (!r) rows.push(r = { w: -6, h: 0, items: [] });
    r.items.push(n); r.w += 6 + n.size[0]; r.h = Math.max(r.h, n.size[1]);
  }
  const H = rows.reduce((a, r) => a + r.h + 6, -6);
  if (H > maxY - minY) over = true;
  let y = (minY + maxY) / 2 + H / 2;
  const at = new Map();
  for (const r of rows) {
    let x = bed / 2 - r.w / 2;
    for (const n of r.items) { at.set(n, [x + n.size[0] / 2, y - r.h / 2]); x += n.size[0] + 6; }
    y -= r.h + 6;
  }
  return { at, over };
}

// Luminance helper to decide if Flush-into-Infill is safe without dark pigment bleeding through a light shell.
function hexLuminance(hex) {
  const c = (hex || '#000000').replace('#', '');
  const r = parseInt(c.slice(0, 2), 16) || 0, g = parseInt(c.slice(2, 4), 16) || 0, b = parseInt(c.slice(4, 6), 16) || 0;
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255;
}

// Smart Nozzle & Waste Advisor for UI display
export function analyzePrint(models, o, colors) {
  const preset = PRINT_PRESETS[o.preset] || PRINT_PRESETS.recommended;
  const totalVolMm3 = models.reduce((s, m) => s + (m.volume || 0), 0);
  // Rough PLA density 1.24 g/cm³ with ~45% effective fill (walls + 15% gyroid)
  const modelGrams = Math.max(0.5, (totalVolMm3 / 1000) * 1.24 * 0.55);
  const maxZ = models.length ? Math.max(...models.map(m => m.size[2])) : 11;
  let swaps = 0;
  if (o.colors === 'face') swaps = o.sides === 'both' ? 2 : 1;
  else if (o.colors === 'alternate') swaps = Math.round(maxZ / preset.layerHeight);

  const flushPerSwapGrams = o.lowWaste ? 0.55 : 0.85;
  const wasteGrams = swaps * flushPerSwapGrams;

  // Should 0.2mm nozzle be recommended?
  const suggest02 = o.height <= 17 || (o.font === 'chewy' && o.height <= 19);
  const nozzleAdvice = suggest02
    ? (o.preset === 'best'
      ? '0.2 mm nozzle active — ideal for crisp small lettering (' + o.height + ' mm) and an ultra-round bore.'
      : 'Tip: Letter height is ' + o.height + ' mm — switching to Best Precision (0.2 mm nozzle) will make small curves & inner holes noticeably sharper.')
    : (o.preset === 'best'
      ? 'Best Precision (0.2 mm) active — silky injection-molded finish, ~2.5× longer print time.'
      : 'Recommended (0.4 mm + 0.16 mm layers + Ironing) — optimal balance of speed, soft finish & precision.');

  const darkToLight = o.colors !== 'one' && Math.abs(hexLuminance(colors[0]) - hexLuminance(colors[1])) > 0.55;
  const safeFlushInfill = o.lowWaste && o.colors !== 'one' && hexLuminance(colors[0]) < 0.72;

  return {
    modelGrams: modelGrams.toFixed(1),
    wasteGrams: wasteGrams.toFixed(1),
    swaps,
    suggest02,
    nozzleAdvice,
    darkToLight,
    safeFlushInfill
  };
}

const esc = s => s.replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`).replace(/[\u0000-\u001f]/g, ' ');

// Bambu Studio A1 .3mf exporter with tuned Recommended (0.4mm) / Best (0.2mm) + Soft Finish + Low Waste settings.
export function make3mf(names, settings, colors, opts) {
  const o = { ...defaults, ...opts };
  const preset = PRINT_PRESETS[o.preset] || PRINT_PRESETS.recommended;
  const mode = o.colors;
  const hasTower = mode !== 'one';
  const { at } = layout(names, hasTower);
  const res = [], build = [], conf = [], inst = [];
  let id = 1;

  for (const n of names) {
    const comps = [], parts = [];
    for (const p of n.parts) {
      const me = id++; let v = '', t = '';
      for (let i = 0; i < p.vertices.length; i += 3) v += `<vertex x="${p.vertices[i].toFixed(5)}" y="${p.vertices[i + 1].toFixed(5)}" z="${p.vertices[i + 2].toFixed(5)}"/>`;
      for (let i = 0; i < p.triangles.length; i += 3) t += `<triangle v1="${p.triangles[i]}" v2="${p.triangles[i + 1]}" v3="${p.triangles[i + 2]}"/>`;
      res.push(`<object id="${me}" type="model"><mesh><vertices>${v}</vertices><triangles>${t}</triangles></mesh></object>`);
      comps.push(`<component objectid="${me}" transform="1 0 0 0 1 0 0 0 1 0 0 0"/>`);
      parts.push(`<part id="${me}" subtype="normal_part"><metadata key="name" value="${esc(n.text)} ${p.color ? 'color 2' : 'color 1'}"/><metadata key="matrix" value="1 0 0 0 0 1 0 0 0 0 1 0 0 0 0 1"/><metadata key="extruder" value="${p.color + 1}"/></part>`);
    }
    const me = id++, [x, y] = at.get(n);
    res.push(`<object id="${me}" type="model"><components>${comps.join('')}</components></object>`);
    build.push(`<item objectid="${me}" transform="1 0 0 0 1 0 0 0 1 ${x.toFixed(4)} ${y.toFixed(4)} 0" printable="1"/>`);
    conf.push(`<object id="${me}"><metadata key="name" value="${esc(n.text)}"/><metadata key="extruder" value="1"/>${parts.join('')}</object>`);
    inst.push(`<model_instance><metadata key="object_id" value="${me}"/><metadata key="instance_id" value="0"/><metadata key="identify_id" value="${100 + me}"/></model_instance>`);
  }

  const safeFlushInfill = o.lowWaste && hasTower && hexLuminance(colors[0]) < 0.72;
  const bedType = o.plate === 'Smooth PEI Plate / High Temp Plate' ? 'High Temp Plate' : o.plate;
  const cfg = {
    ...settings,
    printer_model: 'Bambu Lab A1',
    nozzle_diameter: [preset.nozzle],
    curr_bed_type: bedType,
    layer_height: String(preset.layerHeight),
    initial_layer_print_height: String(preset.initialLayer),
    wall_generator: 'arachne',
    wall_loops: String(preset.wallLoops),
    top_shell_layers: String(preset.topShells),
    bottom_shell_layers: String(preset.bottomShells),
    sparse_infill_density: '15%',
    sparse_infill_pattern: 'gyroid',
    top_surface_pattern: 'monotonicline',
    bottom_surface_pattern: 'monotonic',
    outer_wall_speed: [String(preset.outerWallSpeed)],
    inner_wall_speed: [String(preset.innerWallSpeed)],
    top_surface_speed: [String(preset.topSurfaceSpeed)],
    initial_layer_speed: [String(preset.firstLayerSpeed)],
    ironing_type: o.ironing ? 'top' : 'no ironing',
    ironing_speed: String(preset.ironingSpeed),
    ironing_flow: preset.ironingFlow,
    ironing_spacing: preset.ironingSpacing,
    seam_position: 'back',
    elefant_foot_compensation: preset.elephantFoot,
    enable_support: '0',
    brim_type: 'no_brim',
    skirt_loops: '0',
    filament_colour: colors.map(c => c.toUpperCase()),
    flush_multiplier: [o.lowWaste ? '0.65' : '1'],
    flush_into_infill: safeFlushInfill ? '1' : '0',
    enable_prime_tower: hasTower ? '1' : '0',
    prime_tower_width: mode === 'alternate' ? '35' : '25',
    wipe_tower_x: ['20'],
    wipe_tower_y: ['208']
  };

  const X = '<?xml version="1.0" encoding="UTF-8"?>\n';
  return zip({
    '[Content_Types].xml': X + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/></Types>',
    '_rels/.rels': X + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Target="/3D/3dmodel.model" Id="rel-1" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/></Relationships>',
    '3D/3dmodel.model': X + `<model unit="millimeter" xml:lang="en-US" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02" xmlns:BambuStudio="http://schemas.bambulab.com/package/2021">\n<metadata name="Application">BambuStudio-02.09.02.65</metadata>\n<metadata name="BambuStudio:3mfVersion">1</metadata>\n<metadata name="Title">Pencil names</metadata>\n<resources>${res.join('')}</resources>\n<build>${build.join('')}</build>\n</model>`,
    'Metadata/model_settings.config': X + `<config>${conf.join('')}<plate><metadata key="plater_id" value="1"/><metadata key="plater_name" value=""/><metadata key="locked" value="false"/>${inst.join('')}</plate></config>`,
    'Metadata/project_settings.config': JSON.stringify(cfg, null, 1)
  });
}

// Clean single-shell merged binary STL export (zero internal color-boundary walls!)
export function makeStl(names) {
  const { at } = layout(names, false);
  const all = names.map(n => [n.merged || n.parts[0], at.get(n)]);
  const count = all.reduce((a, [p]) => a + p.triangles.length / 3, 0);
  const d = new DataView(new ArrayBuffer(84 + 50 * count));
  d.setUint32(80, count, true);
  let o = 84;
  for (const [p, [dx, dy]] of all) {
    for (let i = 0; i < p.triangles.length; i += 3) {
      const q = [0, 1, 2].map(k => {
        const j = p.triangles[i + k] * 3;
        return [p.vertices[j] + dx, p.vertices[j + 1] + dy, p.vertices[j + 2]];
      });
      const u = q[1].map((c, k) => c - q[0][k]), w = q[2].map((c, k) => c - q[0][k]);
      const nn = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
      const L = Math.hypot(...nn) || 1;
      for (const c of [nn.map(c => c / L), ...q]) for (const c1 of c) { d.setFloat32(o, c1, true); o += 4; }
      o += 2;
    }
  }
  return new Uint8Array(d.buffer);
}

// Uncompressed ZIP writer compatible with Bambu Studio & OrcaSlicer
function zip(files) {
  const table = Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
  const crc = b => { let c = ~0; for (const x of b) c = table[(c ^ x) & 255] ^ (c >>> 8); return ~c >>> 0; };
  const enc = new TextEncoder(), out = [], dir = [];
  let at = 0;
  for (const [name, text] of Object.entries(files)) {
    const nb = enc.encode(name), b = enc.encode(text), c = crc(b);
    const head = (sig, extra) => {
      const d = new DataView(new ArrayBuffer(extra ? 46 : 30)); let p = 0;
      const u16 = v => { d.setUint16(p, v, true); p += 2; }, u32 = v => { d.setUint32(p, v, true); p += 4; };
      u32(sig); if (extra) u16(20); u16(20); u16(0x800); u16(0); u16(0); u16(0x5c21);
      u32(c); u32(b.length); u32(b.length); u16(nb.length); u16(0);
      if (extra) { u16(0); u16(0); u16(0); u32(0); u32(at); }
      return new Uint8Array(d.buffer);
    };
    dir.push(head(0x02014b50, true), nb);
    const h = head(0x04034b50, false);
    out.push(h, nb, b); at += h.length + nb.length + b.length;
  }
  const size = dir.reduce((a, b) => a + b.length, 0), n = Object.keys(files).length;
  const e = new DataView(new ArrayBuffer(22));
  e.setUint32(0, 0x06054b50, true); e.setUint16(8, n, true); e.setUint16(10, n, true);
  e.setUint32(12, size, true); e.setUint32(16, at, true);
  const all = [...out, ...dir, new Uint8Array(e.buffer)], r = new Uint8Array(all.reduce((a, b) => a + b.length, 0));
  let p = 0; for (const b of all) { r.set(b, p); p += b.length; }
  return r;
}
