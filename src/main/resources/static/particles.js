// Wind Map - Part 3: the particle flow layer (Canvas2D).
//
// The map canvas (wind.js) draws the static art: black land on a white ocean
// plus the bearing arrows. This layer sits on top of it in its own canvas and
// advects thousands of particles across the wind field, leaving fading trails
// - the flow-field look. White streaks; brighter = faster wind.
//
// Why Canvas2D and not WebGL (user's call, 2026-12-18): at this particle
// count the effect needs none of what WebGL offers (GPU throughput for tens
// of thousands of points, shader effects), and Canvas2D keeps ONE
// immediate-mode mental model with wind.js. The trail dissolve is a single
// composite operation ('destination-out'); per-speed alpha is handled by
// bucketing particles into a handful of stroke styles. WebGL remains the
// right tool if particle counts ever climb past ~20k.
//
// Design notes (agreed with the user):
//   - particles live in LAT/LON, so a resize just re-projects them.
//   - wind between grid cells is BILINEAR-interpolated (east/north
//     components) for smooth continuous flow.
//   - particles live only over LAND: a land mask (rasterized once per size
//     from the same GeoJSON through the same projection) gates spawning and
//     kills drifters.
//   - data is fetched ONCE by wind.js and handed here through window hooks
//     (onWindMapReady / onWindMapResize) - this layer never fetches.
//   - trails FADE: each frame dissolves the previous frame toward
//     transparent instead of clearing it.

(function () {
  // ---- tunables (one block, per the design) ----
  var COUNT = 5000;          // particles in flight
  var LIFE_MIN = 4;          // seconds
  var LIFE_MAX = 10;
  var TIME_SCALE = 4;        // exaggeration so the flow reads at a glance
  var FADE = 0.08;           // per-frame trail dissolve (0 = no trails)
  var DT_MAX = 0.05;         // clamp dt (tab switches) so particles don't jump
  var MPH_PER_DEG = 69;      // approx miles per degree of latitude
  var BUCKETS = 8;           // stroke-style buckets for per-speed alpha

  var mapCanvas = null;
  var ctx = null;
  var outline = null;
  var grid = null;
  var cells = [];
  var projection = null;
  var mask = null;           // Uint8Array: 1 = land pixel
  var spawnPool = null;      // Float32Array of land pixel [x, y] pairs
  var cellByKey = null;      // "i,j" -> cell, for the bilinear lookup
  var lat = new Float32Array(COUNT);
  var lon = new Float32Array(COUNT);
  var age = new Float32Array(COUNT);
  var life = new Float32Array(COUNT);
  var prevX = new Float32Array(COUNT);
  var prevY = new Float32Array(COUNT);
  var running = false;
  var lastT = 0;

  // wind.js calls these; this layer never fetches on its own.
  window.onWindMapReady = function (payload) { start(payload); };
  window.onWindMapResize = function () { if (running) reseat(); };

  function start(payload) {
    outline = payload.outline;
    grid = payload.grid || null;
    cells = payload.cells || [];
    mapCanvas = document.getElementById('map');
    var c = document.createElement('canvas');
    c.id = 'particles';
    document.getElementById('map-wrap').appendChild(c);
    ctx = c.getContext('2d');
    fit();                       // projection + mask + canvas size
    seedAll();
    running = true;
    lastT = performance.now();
    requestAnimationFrame(frame);
  }

  // (Re)size against the map canvas and rebuild projection + land mask.
  function fit() {
    var w = mapCanvas.width, h = mapCanvas.height;
    ctx.canvas.width = w;
    ctx.canvas.height = h;
    projection = d3.geoAlbers().fitExtent([[0, 0], [w, h]], outline);
    rasterizeMask(w, h);
    indexCells();
  }

  // On resize the particle lat/lons survive; only the screen-space
  // bookkeeping (previous positions) is invalidated.
  function reseat() {
    fit();
    for (var i = 0; i < COUNT; i++) { prevX[i] = NaN; prevY[i] = NaN; }
  }

  // Land mask: rasterize the same GeoJSON through the same projection into
  // an offscreen canvas; its alpha channel becomes the lookup table, and the
  // land pixels become the spawn pool.
  function rasterizeMask(w, h) {
    var off = document.createElement('canvas');
    off.width = w;
    off.height = h;
    var octx = off.getContext('2d');
    var path = d3.geoPath(projection, octx);
    octx.fillStyle = '#000000';
    for (var i = 0; i < outline.features.length; i++) {
      octx.beginPath();
      path(outline.features[i]);
      octx.fill();
    }
    var data = octx.getImageData(0, 0, w, h).data;
    mask = new Uint8Array(w * h);
    var pool = [];
    for (var p = 0; p < w * h; p++) {
      if (data[p * 4 + 3] > 0) {
        mask[p] = 1;
        pool.push(p % w, (p / w) | 0);
      }
    }
    spawnPool = new Float32Array(pool);
  }

  function indexCells() {
    cellByKey = new Map();
    for (var i = 0; i < cells.length; i++) {
      cellByKey.set(cellKey(cells[i].lat, cells[i].lon), cells[i]);
    }
  }

  function cellKey(latVal, lonVal) {
    if (!grid) return latVal + ',' + lonVal;
    var i = Math.round((latVal - grid.latMin) / grid.dLat);
    var j = Math.round((lonVal - grid.lonMin) / grid.dLon);
    return i + ',' + j;
  }

  // Bilinear wind at (latVal, lonVal): interpolate east/north components over
  // the lattice. Missing corners (ocean cells the backend skipped) drop out
  // and the remaining weights renormalize. Returns {east, north} in mph, or
  // null when no corner carries wind.
  function windAt(latVal, lonVal) {
    if (!grid) {
      var c0 = cellByKey.get(cellKey(latVal, lonVal));
      return c0 ? comps(c0) : null;
    }
    var fy = (latVal - grid.latMin) / grid.dLat;
    var fx = (lonVal - grid.lonMin) / grid.dLon;
    var i0 = Math.floor(fy), j0 = Math.floor(fx);
    var ty = fy - i0, tx = fx - j0;
    var corners = [
      [i0, j0, (1 - ty) * (1 - tx)],
      [i0 + 1, j0, ty * (1 - tx)],
      [i0, j0 + 1, (1 - ty) * tx],
      [i0 + 1, j0 + 1, ty * tx]
    ];
    var e = 0, n = 0, wsum = 0;
    for (var k = 0; k < 4; k++) {
      var c = cellByKey.get(corners[k][0] + ',' + corners[k][1]);
      if (!c) continue;
      var v = comps(c);
      if (!v) continue;
      e += v.east * corners[k][2];
      n += v.north * corners[k][2];
      wsum += corners[k][2];
    }
    if (wsum <= 0) return null;
    return { east: e / wsum, north: n / wsum };
  }

  // meteorological bearing (wind FROM) -> east/north components in mph
  function comps(c) {
    if (typeof c.bearingDegrees !== 'number' || !isFinite(c.bearingDegrees)) return null;
    var th = (c.bearingDegrees + 180) * Math.PI / 180;   // blow-TO
    var sp = c.speedMph || 0;
    return { east: sp * Math.sin(th), north: sp * Math.cos(th) };
  }

  function seedAll() {
    for (var i = 0; i < COUNT; i++) respawn(i);
  }

  function respawn(i) {
    prevX[i] = NaN;               // no segment for the respawn frame
    prevY[i] = NaN;
    if (!spawnPool || !spawnPool.length) return;
    var k = ((Math.random() * (spawnPool.length / 2)) | 0) * 2;
    var inv = projection.invert([spawnPool[k], spawnPool[k + 1]]);
    if (!inv) return;
    lat[i] = inv[1];
    lon[i] = inv[0];
    age[i] = 0;
    life[i] = LIFE_MIN + Math.random() * (LIFE_MAX - LIFE_MIN);
  }

  function frame(t) {
    if (!running) return;
    var dt = Math.min((t - lastT) / 1000, DT_MAX);
    lastT = t;

    // dissolve the previous frame toward transparent: the trails
    ctx.globalCompositeOperation = 'destination-out';
    ctx.fillStyle = 'rgba(0, 0, 0, ' + FADE + ')';
    ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height);
    ctx.globalCompositeOperation = 'source-over';

    // bucket particles by speed so we stroke a handful of styles, not 5000
    var paths = [];
    for (var b = 0; b < BUCKETS; b++) paths[b] = new Path2D();

    var w = ctx.canvas.width, h = ctx.canvas.height;
    for (var i = 0; i < COUNT; i++) {
      age[i] += dt;
      var xy = projection([lon[i], lat[i]]);
      var outside = !xy || xy[0] < 0 || xy[1] < 0 || xy[0] >= w || xy[1] >= h;
      if (outside || age[i] > life[i] || !mask[(xy[1] | 0) * w + (xy[0] | 0)]) {
        respawn(i);
        continue;
      }
      var v = windAt(lat[i], lon[i]);
      if (!v) {
        // no wind data at this spot (e.g. a hole in the lattice): a particle
        // that cannot be oriented must not loiter drawing stuck dots - respawn
        respawn(i);
        continue;
      }
      var dLat = v.north * TIME_SCALE / MPH_PER_DEG * dt;
      var dLon = v.east * TIME_SCALE /
          (MPH_PER_DEG * Math.cos(lat[i] * Math.PI / 180)) * dt;
      lat[i] += dLat;
      lon[i] += dLon;
      var nx = projection([lon[i], lat[i]]);
      if (!nx) { respawn(i); continue; }
      if (isNaN(prevX[i])) { prevX[i] = nx[0]; prevY[i] = nx[1]; continue; }
      // a segment longer than ~40px in one frame is a jump, not flow
      var dx = nx[0] - prevX[i], dy = nx[1] - prevY[i];
      if (dx * dx + dy * dy > 1600) {
        prevX[i] = nx[0];
        prevY[i] = nx[1];
        continue;
      }
      var mag = Math.sqrt(v.east * v.east + v.north * v.north);
      var s = Math.max(0, Math.min(mag, 40)) / 40;
      var bkt = Math.min(BUCKETS - 1, Math.round(s * (BUCKETS - 1)));
      paths[bkt].moveTo(prevX[i], prevY[i]);
      paths[bkt].lineTo(nx[0], nx[1]);
      prevX[i] = nx[0];
      prevY[i] = nx[1];
    }

    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1;
    ctx.lineCap = 'round';
    for (var bb = 0; bb < BUCKETS; bb++) {
      ctx.globalAlpha = 0.55 + 0.45 * (bb / (BUCKETS - 1));
      ctx.stroke(paths[bb]);
    }
    ctx.globalAlpha = 1;

    requestAnimationFrame(frame);
  }
})();