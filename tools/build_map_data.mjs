// Builds united/js/mapdata.js: the outlines and airport positions behind the route-map slide.
//
// Nothing here runs on the site; it is kept so the data file can be rebuilt. In an empty folder:
//   npm i us-atlas world-atlas topojson-client
//   curl -LO https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_50m_lakes.geojson
//   curl -LO https://raw.githubusercontent.com/davidmegginson/ourairports-data/main/airports.csv
//   node build_map_data.mjs . > mapdata.js
//
// Sources, all public domain: Natural Earth (countries and lakes, via world-atlas), the US Census Bureau's
// cartographic boundary files (states, via us-atlas) and OurAirports (airport positions).
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const dir = path.resolve(process.argv[2] || '.');
const require = createRequire(path.join(dir, 'x.js'));
const topo = require('topojson-client');
const read = (p) => JSON.parse(fs.readFileSync(p, 'utf8'));

// ---- geometry helpers: rings are [[lon, lat], ...] ----
function simplify(pts, tol) {                    // Douglas-Peucker
  if (pts.length < 3) return pts;
  const keep = new Uint8Array(pts.length); keep[0] = keep[pts.length - 1] = 1;
  const stack = [[0, pts.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop();
    const [ax, ay] = pts[a], [bx, by] = pts[b], dx = bx - ax, dy = by - ay, len = Math.hypot(dx, dy);
    let worst = 0, at = -1;
    for (let i = a + 1; i < b; i++) {
      // A closed ring starts and ends on one point, so there is no line to measure from: use the distance to it.
      const d = len ? Math.abs(dy * (pts[i][0] - ax) - dx * (pts[i][1] - ay)) / len : Math.hypot(pts[i][0] - ax, pts[i][1] - ay);
      if (d > worst) { worst = d; at = i; }
    }
    if (worst > tol) { keep[at] = 1; stack.push([a, at], [at, b]); }
  }
  return pts.filter((_, i) => keep[i]);
}
const area = (r) => Math.abs(r.reduce((s, p, i) => { const q = r[(i + 1) % r.length]; return s + p[0] * q[1] - q[0] * p[1]; }, 0) / 2);
const polys = (g) => !g ? [] : g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : [];
// Outer rings only (holes are lakes, drawn from their own layer), simplified, small ones dropped,
// then written as hundredths of a degree: first point absolute, the rest as steps from the one before.
function pack(geom, tol, minArea) {
  const out = [];
  for (const poly of polys(geom)) {
    // world-atlas joins shapes across the 180th meridian, so a ring can jump from one edge of the map to
    // the other. Keep the longitudes running on instead (Russia ends past 180); the map draws the world
    // more than once, so that lands in the right place. A ring that circles the pole never closes: skip it.
    const ring = [];
    for (const [x, y] of poly[0]) {
      let lon = x;
      if (ring.length) { const prev = ring[ring.length - 1][0]; while (lon - prev > 180) lon -= 360; while (lon - prev < -180) lon += 360; }
      ring.push([lon, y]);
    }
    if (Math.abs(ring[0][0] - ring[ring.length - 1][0]) > 1 || area(ring) < minArea) continue;
    const s = simplify(ring, tol).map(([x, y]) => [Math.round(x * 100), Math.round(y * 100)]);
    const flat = []; let px = 0, py = 0;
    for (const [x, y] of s) {
      if (flat.length && x === px && y === py) continue;
      flat.push(x - px, y - py); px = x; py = y;
    }
    if (flat.length >= 8) out.push(flat);
  }
  return out;
}

// ---- countries: finer around North America, where most of these flights are, coarse elsewhere ----
const w50 = read(require.resolve('world-atlas/countries-50m.json'));
const w110 = read(require.resolve('world-atlas/countries-110m.json'));
const NEAR = new Set(['Canada', 'Mexico', 'United States of America', 'Cuba', 'Bahamas', 'Guatemala', 'Belize', 'Honduras',
  'El Salvador', 'Nicaragua', 'Costa Rica', 'Panama', 'Jamaica', 'Haiti', 'Dominican Rep.', 'Puerto Rico']);
const land = [];
for (const f of topo.feature(w50, w50.objects.countries).features)
  if (NEAR.has(f.properties.name) && f.properties.name !== 'United States of America') land.push(...pack(f.geometry, 0.04, 0.02));
for (const f of topo.feature(w110, w110.objects.countries).features)
  if (!NEAR.has(f.properties.name)) land.push(...pack(f.geometry, 0.08, 0.05));

// ---- US states, with a spot for each one's name ----
const us = read(require.resolve('us-atlas/states-10m.json'));
const states = [];
for (const f of topo.feature(us, us.objects.states).features) {
  const rings = pack(f.geometry, 0.025, 0.004);
  if (!rings.length) continue;
  const big = polys(f.geometry).map((p) => p[0]).sort((a, b) => area(b) - area(a))[0];
  const xs = big.map((p) => p[0]), ys = big.map((p) => p[1]);
  const mid = (v) => Math.round((Math.min(...v) + Math.max(...v)) / 2 * 100) / 100;
  states.push({ n: f.properties.name, c: [mid(xs), mid(ys)], r: rings });
}

// ---- lakes big enough to read at these scales ----
const lakes = [];
for (const f of read(path.join(dir, 'ne_50m_lakes.geojson')).features)
  if ((f.properties.scalerank ?? 9) <= 1) lakes.push(...pack(f.geometry, 0.03, 0.05));

// ---- airports with scheduled service: "ORD41.98,-87.9;..." ----
const rows = fs.readFileSync(path.join(dir, 'airports.csv'), 'utf8').split('\n').slice(1);
const cells = (line) => { const o = []; line.replace(/("((?:[^"]|"")*)"|[^,]*)(,|$)/g, (m, a, q) => { o.push(q !== undefined ? q : a); return ''; }); return o; };
const seen = new Map();
for (const line of rows) {
  const c = cells(line);
  const [type, lat, lon, sched, iata] = [c[2], +c[4], +c[5], c[11], c[13]];
  if (!/^[A-Z]{3}$/.test(iata || '') || !/_airport$/.test(type || '') || sched !== 'yes') continue;
  const rank = type === 'large_airport' ? 3 : type === 'medium_airport' ? 2 : 1;
  if (!seen.has(iata) || seen.get(iata).rank < rank) seen.set(iata, { rank, s: iata + +lat.toFixed(2) + ',' + +lon.toFixed(2) });
}
const airports = [...seen.keys()].sort().map((k) => seen.get(k).s).join(';');

process.stdout.write(
  '// Generated by tools/build_map_data.mjs; do not edit by hand. Outlines are in hundredths of a degree,\n' +
  '// each ring one flat list: the first point, then steps from the point before. Public-domain sources:\n' +
  '// Natural Earth, US Census Bureau cartographic boundaries, OurAirports.\n' +
  'window.FIDS = window.FIDS || {};\n' +
  'FIDS.MAPDATA = ' + JSON.stringify({ land, states, lakes, airports }) + ';\n');
const pts = (a) => a.reduce((s, r) => s + r.length / 2, 0);
console.error('land', land.length, pts(land), 'states', pts(states.flatMap((s) => s.r)), 'lakes', lakes.length, pts(lakes), 'airports', seen.size);
