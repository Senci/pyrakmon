# Stage 11: bounded D50 CIELAB input

In **Inspector → Color & Swatches**, choose **Lab D50** in Object paint or in the swatch editor. Enter three finite numbers (`L* a* b*`, separated by spaces or commas). This editor accepts `L*` in `[0,100]` and `a*`/`b*` in `[-125,125]`. The latter are Pyrakmon's input bounds, not the full CIELAB domain. CSS `lab()` syntax, percent tokens and inline alpha are not accepted by these fields. Use the existing opacity field; applying a Lab value to an object does not set or reset its channel opacity. Applying or linking a swatch sets that channel to the swatch's separate opacity. Neither operation changes the other paint channel or object opacity.

## Conversion and storage contract

[CSS Color 4, December 1, 2026](https://www.w3.org/TR/2026/CRD-css-color-4-20261201/), sections 10.11 and 19, supplies the conversion stages and constants: inverse CIELAB → XYZ D50 → Bradford adaptation to XYZ D65 → linear sRGB → encoded sRGB. The implementation uses the published equations and matrix coefficients, not a copied implementation or a dependency.

For SVG, clamp each linear RGB channel independently to `[0,1]`, apply the sRGB transfer function and round to the nearest 8-bit channel. Mark clipping if a channel falls outside that range by more than `1e-7` (floating-point tolerance). Out-of-gamut object input displays the clipped hex; clipped swatches are labeled in the palette. This can change hue and lightness. It is not CSS perceptual gamut mapping, ICC conversion, soft proofing or a print prediction. OKLCH retains its existing chroma reduction policy.

Palette JSON, application storage and editable project JSON reuse their version 1 envelopes. Each Lab swatch adds optional `labD50: [L, a, b]` beside the resolved `hex` and independent `alpha`. Decode validates the tuple and requires its resolved hex to match. Existing hex-only files still open unchanged; the Stage 11B reader will reject files containing the new field. Editing a Lab swatch restores the original numeric coordinates (not text formatting); switching the swatch to Hex and saving drops the coordinates. Direct object edits and plain SVG keep only resolved paint, never private Lab data. Accepted Lab paint picks enter Recent colors as resolved sRGB hex, not Lab coordinates; saving a swatch alone does not count as a pick. Untouched SVG paint remains literal, and Undo restores the previous literal and opacity.

## Verification

- CSS Color 4 §9.1: D50 Lab black and white → `#000000` / `#ffffff` with no clipping.
- §2: `51.2345 -13.6271 16.2401` → `#6a805d`, no clipping. The published encoded sRGB channels are `0.41587 0.503670 0.36664`.
- §11.1: `56.03 32.3 -88.58`, published extended encoded sRGB `0.3475 0.4707 1.146` → `#5978ff` with Pyrakmon's clipping policy. A separate bounded input tests clipping negative channels as well.
- Production Chromium at 400×760 and 1280×760: keyboard Lab entry and pointer controls, clipping notice, invalid input without mutation, one Undo per valid edit and byte-exact return to the original SVG; project reopen restores Lab and its link; editing the linked swatch and undoing preserves opacity. A 40 mm × 30 mm SVG with non-zero viewBox origin and untouched stroke/opacity reopened and re-exported byte-for-byte, with no palette or editor metadata.
- `bun run check:quality` passed, including type/lint/format, browser and plugin builds, the existing regressions, and Trivy (303 Bun packages, zero HIGH/CRITICAL). Native Hermes UI and hosted CI were not run.

With the pinned dependencies already available, run `bun run build` and `PYRAKMON_SWATCH_EVIDENCE="$PWD/build/stage-11-lab-evidence" bun run test:swatches`. The evidence includes `lab-{400,1280}-{clipping,rejected,source-reopen,svg-reopen}.png`, project/palette JSON downloads, the recent-color lists and plain SVG copies.

## Deferred — separate from Lab

- CMYK: no device-independent approximation or print-accuracy claim. A future slice needs a specified profile, rendering intent and reference print vectors.
- ICC/proofing: no profile loading or embedding, device transform, rendering intent or proof preview.
- ASE: no interchange support; qualify its accepted models and edge cases with independently sourced fixtures. `.afpalette` is also unsupported.
