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
//
// TINKERING GUIDE: the knobs that change the LOOK live in one block at the
// top of the IIFE below (COUNT, LIFE_MIN/LIFE_MAX, TIME_SCALE, FADE,
// DT_MAX, BUCKETS) plus the ink-and-brightness block near the bottom of
// frame() (color, line width, line cap, alpha floor/ceiling). Everything
// else is mechanics: how particles move, where they are allowed to live,
// and how the canvas layers. Change one knob at a time, reload, and watch
// which part of the picture moved.

(function () {
  // ---- look-and-feel knobs (experiment here) ----

  // How many particles are in flight at once: the DENSITY of the picture.
  // More = a thick, overlapping fur of streaks; fewer = sparse streaks you
  // can follow individually. 5000 stays smooth at 60fps in Canvas2D; the
  // engine starts to struggle somewhere around 20-30k, which is the point
  // where WebGL would earn its keep.
  var COUNT = 2000;

  // Particle lifetimes in seconds. Each particle is born with a random age
  // budget between these two and respawns when it expires. Longer = longer
  // streaks before they restart and less frequent respawning; shorter =
  // shorter streaks and a flickerier, more restlessly refreshing picture.
  var LIFE_MIN = 4;
  var LIFE_MAX = 10;

  // How many times faster than reality the wind blows. Real winds here are
  // ~10-40 mph, which would take MINUTES to cross a state on this map, so
  // every velocity is multiplied by this before it moves a particle. 1 =
  // geographic truth (nearly still); 4 = a readable flow; 10+ = a storm.
  var TIME_SCALE = 6;

  // Trail length. Each frame dissolves the previous frame toward transparent
  // by this fraction, so a streak's tail dies to near-invisible in roughly
  // 30-40 frames (~half a second at 60fps). 0 = trails never fade (a
  // permanent smear of everywhere the flow has been); 0.5+ = tails blink out
  // almost instantly and you mostly see dots.
  var FADE = 0.04;

  // Sanity clamp on the frame delta (seconds). Does not change the look in
  // normal use - it stops a backgrounded tab (where the delta can jump to
  // whole seconds) from teleporting particles across the map in one frame
  // and leaving long ugly streaks when you come back.
  var DT_MAX = 0.05;

  // Geography, not style: ~69 miles per degree of latitude. Used to convert
  // a wind speed in mph into degrees per second, so fast winds genuinely
  // outrun slow winds. Changing it rescales every velocity; leave it unless
  // you mean to.
  var MPH_PER_DEG = 69;

  // How many distinct stroke styles the speed->brightness encoding is
  // quantized into. Particles are grouped per bucket so a frame strokes a
  // handful of paths instead of COUNT individual ones - a performance
  // encoding. More buckets = finer brightness steps, same visual ceiling.
  var BUCKETS = 16;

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
      // any pixel the land touched counts as land (alpha > 0), so the mask
      // hugs the coastline exactly as the map draws it - no fudge factor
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

    // dissolve the previous frame toward transparent by FADE: this single
    // composite operation IS the trail effect - everything drawn last frame
    // loses FADE of its opacity, so streaks decay into a tail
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
      // a segment longer than 40px in one frame is a jump, not flow (a
      // respawn, a delta spike) - we drop the segment instead of painting a
      // stray long streak. 1600 = 40 * 40. If TIME_SCALE is cranked very
      // high and legitimate motion starts vanishing, raise this ceiling.
      var dx = nx[0] - prevX[i], dy = nx[1] - prevY[i];
      if (dx * dx + dy * dy > 1600) {
        prevX[i] = nx[0];
        prevY[i] = nx[1];
        continue;
      }
      // where the streak's LOOK is decided: mag is this particle's wind
      // speed in mph; s squashes it onto 0..1 with 40 mph as the ceiling (a
      // 60 mph wind ties with a 40 mph one for brightness - raise the
      // ceiling to spread the range back out); s then picks the stroke
      // style: brighter bucket = faster wind.
      var mag = Math.sqrt(v.east * v.east + v.north * v.north);
      var s = Math.max(0, Math.min(mag, 40)) / 40;
      var bkt = Math.min(BUCKETS - 1, Math.round(s * (BUCKETS - 1)));
      paths[bkt].moveTo(prevX[i], prevY[i]);
      paths[bkt].lineTo(nx[0], nx[1]);
      prevX[i] = nx[0];
      prevY[i] = nx[1];
    }

    // the ink and the brightness encoding:
    //   strokeStyle  the streak color - white on the black land (white over
    //                the white ocean is invisible by design); a mid grey or
    //                a tint would read on both surfaces
    //   lineWidth    1px here; Canvas2D accepts 2-3 for bolder ribbons
    //   lineCap      'round' softens the streak tips; 'butt' squares them
    //   globalAlpha  the brightness floor..ceiling across the buckets
    //                (0.55 = calmest wind, 1.0 = fastest); raise the floor
    //                to see calm regions, drop the ceiling to dim the layer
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