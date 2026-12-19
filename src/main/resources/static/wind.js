// Wind Map - Part 2b: the continental-US outline (black land on a white ocean)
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
// Design notes (step 2 scope + 2b):
//   - DYNAMIC canvas: CSS-capped width with a fixed 960:500 aspect; the
//     drawing buffer re-fits and everything re-renders on resize.
//   - markers are BEARING ARROWS (2b): a stroke + chevron head pointing
//     where the wind blows TO; cells with no usable bearing are skipped.
//   - data is FETCHED ONCE (no polling / re-fetch); resizing re-renders
//     from the cache, it does not re-fetch.

var canvas = document.getElementById('map');
var ctx = canvas.getContext('2d');
var statusEl = document.getElementById('status');

// Fetched ONCE; every resize re-renders from this cache (no re-fetch).
var outline = null;
var grid = null;
var cells = [];
var arrowsVisible = true;

// White ocean first, then trace + fill every outline feature black (the land).
// `path` is a D3 geoPath bound to ctx - it does the ring-building for us.
function drawLand(features, path) {
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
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

// (Re)draw everything from the cached data, re-fitting the projection to the
// canvas's current size. One projection drives land AND arrows. Returns the
// number of arrows drawn.
function render() {
  if (!outline) return 0;
  var W = canvas.width, H = canvas.height;
  var projection = d3.geoAlbers().fitExtent([[0, 0], [W, H]], outline);
  var path = d3.geoPath(projection, ctx);
  drawLand(outline.features, path);
  return arrowsVisible ? drawWind(cells, projection) : 0;
}

function statusFor(drawn) {
  if (!cells.length) {
    return 'No wind cells yet - the grid seeds in the background (~2 min). '
      + 'Reload once it has warmed.';
  }
  return arrowsVisible
    ? drawn + ' of ' + cells.length + ' wind cells drawn (fetched once).'
    : 'arrows hidden; ' + cells.length + ' wind cells (fetched once).';
}

// Dynamic sizing: match the drawing buffer to the canvas's CSS box (capped
// width, fixed 960:500 aspect from the stylesheet), then re-render.
function resize() {
  var w = canvas.clientWidth;
  if (!w) return 0;
  canvas.width = Math.round(w);
  canvas.height = Math.round(w * 500 / 960);
  var drawn = render();
  // particles.js (part 3) reseats its layer against the new size; no-op
  // until it has started
  if (window.onWindMapResize) window.onWindMapResize();
  return drawn;
}

var resizeTimer = null;
window.addEventListener('resize', function () {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(resize, 150);   // debounce the redraw storm
});

// the arrows toggle re-renders the map layer only; particles keep flowing
var arrowsBox = document.getElementById('show-arrows');
if (arrowsBox) {
  arrowsBox.addEventListener('change', function () {
    arrowsVisible = arrowsBox.checked;
    statusEl.textContent = statusFor(render());
  });
}

function main() {
  Promise.all([
    fetch('/us-outline.json').then(function (r) { return r.json(); }),
    fetch('/api/wind').then(function (r) { return r.json(); })
  ]).then(function (results) {
    outline = results[0];
    grid = (results[1] && results[1].grid) || null;
    cells = (results[1] && results[1].cells) || [];
    var drawn = resize();                  // size the buffer, then draw
    // hand the data to the particle layer (part 3), if present
    if (window.onWindMapReady) {
      window.onWindMapReady({ cells: cells, outline: outline, grid: grid });
    }
    statusEl.textContent = statusFor(drawn);
  }).catch(function (e) {
    statusEl.textContent = 'Could not load data: ' + e;
  });
}

main();
