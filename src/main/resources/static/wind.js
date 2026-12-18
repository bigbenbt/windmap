// Wind Map - Part 2: the continental-US outline (black land on a white ocean)
// with the backend's wind cells plotted as plain dots.
//
// Land AND dots are drawn with D3 (d3-geo), loaded from a CDN:
//   - d3.geoPath() traces the GeoJSON geometry for us - no hand-built rings.
//   - ONE Albers projection (a conic equal-area projection - the classic
//     choice for US maps), fitted to the outline and the canvas, places both
//     the land and the wind dots, so they stay aligned. (Using a single
//     projection for both is the key correctness point - a mismatch would
//     drift the dots off the land.) An equirectangular projection was tried
//     first: it draws every degree of longitude at full width at every
//     latitude, which stretches the map east-west at mid-latitudes (~25% too
//     wide at 45N) and warps high-latitude shapes such as Maine.
//
// Design notes (per the Step 2 scope):
//   - FIXED-size canvas (960x500); dynamic/responsive sizing is a later step.
//   - markers are DOTS here; bearing-LINES are a later step ("2b").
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

// Wind cells as white dots on the black land; bigger + brighter = faster wind.
// `projection` is the SAME D3 projection that drew the land, so the dots land
// in the right geographic places. D3 projects a [lon, lat] pair to [x, y].
function drawCells(cells, projection) {
  for (var i = 0; i < cells.length; i++) {
    var c = cells[i];
    var xy = projection([c.lon, c.lat]);
    if (!xy) continue;                        // projection couldn't place it
    var s = Math.max(0, Math.min(c.speedMph, 40)) / 40;   // normalize speed 0..1
    ctx.beginPath();
    ctx.arc(xy[0], xy[1], 1.5 + s * 2.5, 0, 2 * Math.PI);
    ctx.fillStyle = 'rgba(255,255,255,' + (0.55 + s * 0.45).toFixed(2) + ')';
    ctx.fill();
  }
}

function main() {
  Promise.all([
    fetch('/us-outline.json').then(function (r) { return r.json(); }),
    fetch('/api/wind').then(function (r) { return r.json(); })
  ]).then(function (results) {
    var outline = results[0];
    var wind = results[1];

    // Fit an Albers projection to the outline + the canvas, then bind a path
    // generator to our 2D context. One projection drives land AND dots.
    var projection = d3.geoAlbers().fitExtent([[0, 0], [W, H]], outline);
    var path = d3.geoPath(projection, ctx);

    drawLand(outline.features || [], path);
    var cells = (wind && wind.cells) || [];
    drawCells(cells, projection);

    statusEl.textContent = cells.length
      ? cells.length + ' wind cells plotted (fetched once).'
      : 'No wind cells yet - the grid seeds in the background (~2 min). '
        + 'Reload once it has warmed.';
  }).catch(function (e) {
    statusEl.textContent = 'Could not load data: ' + e;
  });
}

main();
