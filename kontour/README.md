# Kontour Design Landing

Static landing site for Kontour Design: 3D plywood wall art you design online, then cut and assemble yourself.

- `index.html`: the page. Text marked `data-ink` is redrawn with a single-stroke pen font and written as you scroll.
- `js/ink.js`: the pen engine (adapted from hew.me), plus parametric sketches: `field` (strip art cut lines), `grid` (egg-crate ribs) and `ribbon` (flowing background lines).
- `js/patterns.js`: pattern presets ported from the editor (`stripart/src/core/patterns`), shared by the sketches and the 3D model.
- `js/model3d.js`: three.js showcase that morphs between Strips and Grid designs. three.js r169 is vendored in `js/vendor/`.

Run locally: `python3 -m http.server -d kontour 8080`. Paths are absolute, so serve the folder as the site root.

Placeholders to replace: the editor URL (`https://sixthkind.github.io/stripper/`), the shop link (`#`), the contact email, and the photos in `img/`.
