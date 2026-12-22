// Wind Map - Part 3: the continental-US outline (black land on a white ocean).
// The wind itself is the particle flow layer in particles.js; this file draws
// the land. (Bearing arrows lived here until 2026-12-22, when the user
// retired them - git history keeps them if ever wanted back.)
//
// The land is drawn with D3 (d3-geo), loaded from a CDN:
//   - d3.geoPath() traces the GeoJSON geometry for us - no hand-built rings.
//   - ONE Albers projection (a conic equal-area projection - the classic
//     choice for US maps), fitted to the outline and the canvas, places the
//     land. particles.js fits the SAME projection for its flow layer, so
//     streaks and coast stay aligned. (Sharing one projection is the key
//     correctness point - a mismatch would drift the flow off the land.) An
//     equirectangular projection was tried
//     first: it draws every degree of longitude at full width at every
//     latitude, which stretches the map east-west at mid-latitudes (~25% too
//     wide at 45N) and warps high-latitude shapes such as Maine.
//
// Design notes (step 2 scope + 2b + 3):
//   - DYNAMIC canvas: fills the viewport (the stylesheet gives it every
//     pixel minus header/status); the buffer re-fits and everything
//     re-renders on resize. The projection letterboxes the land inside
//     whatever box it gets, so the ocean fills the screen at any window
//     shape while the land keeps true proportions, centered.
//   - the wind is the particle flow layer (particles.js); this file draws
//     the land only.
//   - data is FETCHED ONCE (no polling / re-fetch); resizing re-renders
//     from the cache, it does not re-fetch.

var canvas = document.getElementById('map');
var ctx = canvas.getContext('2d');
var statusEl = document.getElementById('status');

// Fetched ONCE; every resize re-renders from this cache (no re-fetch).
var outline = null;
var grid = null;
var cells = [];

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

// (Re)draw the land from the cached data, re-fitting the projection to the
// canvas's current size. particles.js fits the SAME projection for its flow
// layer, so streaks and coast stay aligned.
function render() {
  if (!outline) return;
  var W = canvas.width, H = canvas.height;
  var projection = d3.geoAlbers().fitExtent([[0, 0], [W, H]], outline);
  var path = d3.geoPath(projection, ctx);
  drawLand(outline.features, path);
}

function statusFor() {
  if (!cells.length) {
    return 'No wind cells yet - the grid seeds in the background (~2 min). '
      + 'Reload once it has warmed.';
  }
  return cells.length + ' wind cells (fetched once).';
}

// Dynamic sizing: match the drawing buffer to the canvas's CSS box (the
// stylesheet gives it the whole viewport minus header/status), then
// re-render. Both dimensions come from the box, so the map fills the
// screen at any window shape; the projection letterboxes the land inside.
function resize() {
  var w = canvas.clientWidth;
  var h = canvas.clientHeight;
  if (!w || !h) return;
  canvas.width = Math.round(w);
  canvas.height = Math.round(h);
  render();
  // particles.js (part 3) reseats its layer against the new size; no-op
  // until it has started
  if (window.onWindMapResize) window.onWindMapResize();
}

var resizeTimer = null;
window.addEventListener('resize', function () {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(resize, 150);   // debounce the redraw storm
});

// size the buffer to the viewport before the fetch resolves, so there is
// no stretched first frame (render() no-ops until the outline exists)
resize();

function main() {
  Promise.all([
    fetch('/us-outline.json').then(function (r) { return r.json(); }),
    fetch('/api/wind').then(function (r) { return r.json(); })
  ]).then(function (results) {
    outline = results[0];
    grid = (results[1] && results[1].grid) || null;
    cells = (results[1] && results[1].cells) || [];
    resize();                              // size the buffer, then draw
    // hand the data to the particle layer (part 3), if present
    if (window.onWindMapReady) {
      window.onWindMapReady({ cells: cells, outline: outline, grid: grid });
    }
    statusEl.textContent = statusFor();
  }).catch(function (e) {
    statusEl.textContent = 'Could not load data: ' + e;
  });
}

main();
