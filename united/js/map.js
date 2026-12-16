// The route-map slide: the flight's path on a blue map, the way the real screens show it between promos.
// The real one is FlightAware's own map, which is sold to airlines and cannot be embedded here, so this
// draws its own from public-domain outlines (js/mapdata.js) and a great-circle line between the airports.
window.FIDS = window.FIDS || {};

(function (F) {
  const W = 960, H = 703;                        // the right-hand panel on the 1920x1080 stage
  const RAD = Math.PI / 180;
  const MAX_K = 150 / RAD;                       // never closer than 150px to a degree: the outlines run out of detail
  const mercY = (lat) => Math.log(Math.tan(Math.PI / 4 + Math.max(-85, Math.min(85, lat)) * RAD / 2));

  let airports = null, layers = null;

  F.airportPos = function (code) {
    if (!F.MAPDATA) return null;
    if (!airports) {
      airports = {};
      F.MAPDATA.airports.split(';').forEach((a) => { const [lat, lon] = a.slice(3).split(','); airports[a.slice(0, 3)] = [+lon, +lat]; });
    }
    return airports[String(code || '').toUpperCase()] || null;
  };

  // Rings come as hundredths of a degree, first point then steps; unpack once into projected radians.
  function ring(flat) {
    const pts = new Float64Array(flat.length);
    let x = 0, y = 0, x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (let i = 0; i < flat.length; i += 2) {
      x += flat[i]; y += flat[i + 1];
      const px = x / 100 * RAD, py = mercY(y / 100);
      pts[i] = px; pts[i + 1] = py;
      if (px < x0) x0 = px; if (px > x1) x1 = px; if (py < y0) y0 = py; if (py > y1) y1 = py;
    }
    return { pts, x0, x1, y0, y1 };
  }
  function unpack() {
    const d = F.MAPDATA;
    layers = {
      land: d.land.map(ring),
      states: d.states.flatMap((s) => s.r.map(ring)),
      lakes: d.lakes.map(ring),
      names: d.states.map((s) => ({ n: s.n, x: s.c[0] * RAD, y: mercY(s.c[1]) })),
    };
  }

  // Points along the great circle, longitudes kept continuous so a Pacific crossing does not jump at 180.
  function greatCircle(a, b, n) {
    const [l1, p1, l2, p2] = [a[0] * RAD, a[1] * RAD, b[0] * RAD, b[1] * RAD];
    const v = (l, p) => [Math.cos(p) * Math.cos(l), Math.cos(p) * Math.sin(l), Math.sin(p)];
    const A = v(l1, p1), B = v(l2, p2);
    const w = Math.acos(Math.max(-1, Math.min(1, A[0] * B[0] + A[1] * B[1] + A[2] * B[2])));
    const out = [];
    let prev = a[0];
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      const ka = w ? Math.sin((1 - t) * w) / Math.sin(w) : 1 - t, kb = w ? Math.sin(t * w) / Math.sin(w) : t;
      const x = ka * A[0] + kb * B[0], y = ka * A[1] + kb * B[1], z = ka * A[2] + kb * B[2];
      let lon = Math.atan2(y, x) / RAD;
      while (lon - prev > 180) lon -= 360;
      while (lon - prev < -180) lon += 360;
      prev = lon;
      out.push([lon * RAD, mercY(Math.atan2(z, Math.hypot(x, y)) / RAD)]);
    }
    return out;
  }

  const cache = {};
  // The slide for a route, or '' when either airport is not in the table.
  F.routeMap = function (from, to) {
    const key = from + '>' + to;
    if (key in cache) return cache[key];
    const a = F.airportPos(from), b = F.airportPos(to);
    if (!a || !b || from === to) return (cache[key] = '');
    if (!layers) unpack();

    const line = greatCircle(a, b, 64);
    const xs = line.map((p) => p[0]), ys = line.map((p) => p[1]);
    const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
    const k = Math.min(MAX_K, (W - 360) / Math.max(1e-9, x1 - x0), (H - 300) / Math.max(1e-9, y1 - y0));
    const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
    const X = (x) => (W / 2 + (x - cx) * k), Y = (y) => (H / 2 - (y - cy) * k);
    // What the panel can see, in projected units, to skip everything else.
    const vx0 = cx - W / 2 / k, vx1 = cx + W / 2 / k, vy0 = cy - H / 2 / k, vy1 = cy + H / 2 / k;

    // The world repeats every 360 degrees, so draw whichever copies of a ring fall in view.
    const paths = (rings) => {
      let d = '';
      for (const r of rings) {
        if (r.y1 < vy0 || r.y0 > vy1) continue;
        for (let turn = -1; turn <= 1; turn++) {
          const off = turn * 2 * Math.PI;
          if (r.x1 + off < vx0 || r.x0 + off > vx1) continue;
          for (let i = 0; i < r.pts.length; i += 2)
            d += (i ? 'L' : 'M') + X(r.pts[i] + off).toFixed(1) + ' ' + Y(r.pts[i + 1]).toFixed(1);
          d += 'Z';
        }
      }
      return d;
    };

    const names = k * RAD < 28 ? '' : layers.names.map((s) => {
      const x = X(s.x), y = Y(s.y);
      return x < 40 || x > W - 40 || y < 30 || y > H - 30 ? '' :
        '<text x="' + x.toFixed(0) + '" y="' + y.toFixed(0) + '">' + s.n.toUpperCase() + '</text>';
    }).join('');

    const route = line.map((p, i) => (i ? 'L' : 'M') + X(p[0]).toFixed(1) + ' ' + Y(p[1]).toFixed(1)).join('');
    const ends = [line[0], line[line.length - 1]].map((p) => [X(p[0]), Y(p[1])]);
    // Each label sits on the far side of its dot from the other airport, so it never covers the line.
    const tag = (p, q, code, icon) => {
      const right = p[0] >= q[0], down = p[1] > q[1];
      return '<div class="map-tag" style="' + (right ? 'left:' + (p[0] + 14).toFixed(0) : 'right:' + (W - p[0] + 14).toFixed(0)) + 'px;' +
        (down ? 'top:' + (p[1] + 12).toFixed(0) : 'bottom:' + (H - p[1] + 12).toFixed(0)) + 'px">' + F.icon(icon) + code + '</div>';
    };

    return (cache[key] = '<div class="rp map"><svg viewBox="0 0 ' + W + ' ' + H + '" aria-hidden="true">' +
      '<path class="m-land" d="' + paths(layers.land) + '"/>' +
      '<path class="m-state" d="' + paths(layers.states) + '"/>' +
      '<path class="m-lake" d="' + paths(layers.lakes) + '"/>' +
      '<g class="m-names">' + names + '</g>' +
      '<path class="m-route" d="' + route + '"/>' +
      ends.map((p) => '<circle class="m-dot" cx="' + p[0].toFixed(1) + '" cy="' + p[1].toFixed(1) + '" r="7"/>').join('') +
      '</svg>' + tag(ends[0], ends[1], from, 'takeoff') + tag(ends[1], ends[0], to, 'land') +
      '<div class="map-credit">Natural Earth · US Census Bureau</div></div>');
  };
})(window.FIDS);
