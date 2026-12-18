// Wind Map - Part 2: the continental-US outline (black land on a white ocean)
// with the backend's wind cells drawn as bearing arrows.
//
// Land AND arrows are drawn with D3 (d3-geo), loaded from a CDN:
//   - d3.geoPath() traces the GeoJSON geometry for us - no hand-built rings.
//   - ONE Albers projection (a conic equal-area projection - the classic
//     choice for US maps), fitted to the outline and the canvas, places both
//     the land and the wind markers, so they stay aligned. (Using a single
//     projection for both is the key correctness point - a mismatch would
//     drift the markers off the land.) An equirectangular projection was tried
//     first: it draws every degree of longitude at full width at every
//     latitude, which stretches the map east-west at mid-latitudes (~25% too
//     wide at 45N) and warps high-latitude shapes such as Maine.
//
// Design notes (per the Step 2 scope):
//   - FIXED-size canvas (960x500); dynamic/responsive sizing is a later step.
//   - markers are BEARING ARROWS (step 2b): a stroke + chevron head pointing
//     where the wind blows TO; cells with no usable bearing are skipped.
//   - data is FETCHED ONCE (no polling / re-fetch).

var canvas = document.getElementById('map');
var ctx = canvas.getContext('2d');
var W = canvas.width;
var H = canvas.height;
var statusEl = document.getElementById('status');

// White ocean first, then trace + fill every outline feature black (the land).
// `path` is a D3 geoPath bound to ctx - it does the ring-building for us.
function drawLand(features, path) {
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = '#000000';
  for (var i = 0; i < features.length; i++) {
    ctx.beginPath();
    path(features[i]);
    ctx.fill();
  }
}

// rotate (x, y) by a radians
function rot(x, y, a) {
  return [x * Math.cos(a) - y * Math.sin(a), x * Math.sin(a) + y * Math.cos(a)];
}

// Wind cells as white arrows on the black land. Each stroke points where the
// wind blows TO: the backend's bearing is meteorological (where the wind comes
// FROM), so the draw direction is bearing + 180 - on canvas (x right, y down,
// north up) that unit vector is (-sin bearing, +cos bearing). Length, thickness
// and brightness scale with speed (0..40 mph); cells whose bearing is missing
// or NaN cannot be oriented and are skipped. `projection` is the SAME D3
// projection that drew the land, so arrows land in the right geographic places.
// Returns the number of arrows drawn.
function drawWind(cells, projection) {
  var drawn = 0;
  ctx.strokeStyle = '#ffffff';
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (var i = 0; i < cells.length; i++) {
    var c = cells[i];
    var xy = projection([c.lon, c.lat]);
    if (!xy) continue;                        // projection couldn't place it
    var b = c.bearingDegrees;
    if (typeof b !== 'number' || !isFinite(b)) continue;   // no usable bearing
    var th = b * Math.PI / 180;
    var s = Math.max(0, Math.min(c.speedMph, 40)) / 40;   // normalize speed 0..1
    var ux = -Math.sin(th), uy = Math.cos(th);            // blow-TO unit vector
    var len = 6 + 14 * s;                                 // 6..20 px
    var hx = xy[0] + ux * len, hy = xy[1] + uy * len;
    ctx.lineWidth = 1 + 2 * s;                            // 1..3 px
    ctx.globalAlpha = 0.55 + 0.45 * s;                    // 0.55..1.0
    ctx.beginPath();
    ctx.moveTo(xy[0], xy[1]);
    ctx.lineTo(hx, hy);
    ctx.stroke();
    // chevron head: two arms swept back from the tip (~149 degrees off-axis)
    var a1 = rot(ux, uy, 2.6), a2 = rot(ux, uy, -2.6);
    ctx.beginPath();
    ctx.moveTo(hx - a1[0] * 5, hy - a1[1] * 5);
    ctx.lineTo(hx, hy);
    ctx.lineTo(hx - a2[0] * 5, hy - a2[1] * 5);
    ctx.stroke();
    drawn++;
  }
  ctx.globalAlpha = 1;
  return drawn;
}

function main() {
  Promise.all([
    fetch('/us-outline.json').then(function (r) { return r.json(); }),
    fetch('/api/wind').then(function (r) { return r.json(); })
  ]).then(function (results) {
    var outline = results[0];
    var wind = results[1];

    // Fit an Albers projection to the outline + the canvas, then bind a path
    // generator to our 2D context. One projection drives land AND arrows.
    var projection = d3.geoAlbers().fitExtent([[0, 0], [W, H]], outline);
    var path = d3.geoPath(projection, ctx);

    drawLand(outline.features || [], path);
    var cells = (wind && wind.cells) || [];
    var drawn = drawWind(cells, projection);

    statusEl.textContent = cells.length
      ? drawn + ' of ' + cells.length + ' wind cells drawn (fetched once).'
      : 'No wind cells yet - the grid seeds in the background (~2 min). '
        + 'Reload once it has warmed.';
  }).catch(function (e) {
    statusEl.textContent = 'Could not load data: ' + e;
  });
}

main();
