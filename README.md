# Pencil Name Maker — Bambu Lab A1 Edition

Standalone, GitHub Pages-ready 3D pencil name topper & charm generator built with `manifold.wasm`, `Three.js`, and `opentype.js` — specifically tuned for the **Bambu Lab A1** & **AMS lite**.

## Key Upgrades
- **Native Browser Downloads:** Exports `.3mf` and merged single-shell `.stl` files directly in any modern browser (zero external platform dependencies).
- **Recommended (`0.4 mm`) vs. Best Precision (`0.2 mm`) Presets:** Automatically configures nozzle diameter, layer height (`0.16 mm` vs `0.08 mm`), outer wall speed (`90` vs `55 mm/s`), top surface ironing, and wall loops — plus a live advisor that recommends `0.2 mm` when small letter heights (`14–17 mm`) benefit most.
- **Soft-Tone, Non-Scraped Surface Finish:** Top Surface Ironing ON by default (`30 mm/s`, `15%` flow), Smooth PEI Plate option for silky two-sided finishes, and monotonic top lines.
- **AMS lite Waste Reduction:** `0.65×` flush multiplier, smart `flush_into_infill` (disabled automatically when dark-on-light bleed would occur), compact `25 mm` prime tower, and live swap + purge weight estimates.
- **Watertight Geometry Fixes:** Clean boolean plane splits on double-sided names, bore subtracted from all color zones, merged single-shell STLs, `16 mm` front purge clearance on the A1 bed, and one-click Tag fallback if short letters risk splitting.
