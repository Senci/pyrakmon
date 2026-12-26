# Color & Swatches

Contracts for the Inspector's **Color & Swatches** panel. The original stage notes are in Git history (`git log -- docs/STAGE-11*`).

## Object paint

- Browsing, choosing a model and managing palettes never edit the SVG. Applying a color, an opacity or a swatch is one Undo step. Palette library edits are separate from document Undo.
- Accepted input: Hex (3, 4, 6 or 8 digits), RGB (0–255), HSL, Grayscale (0–100, encoded sRGB), OKLCH (lightness 0–100, chroma 0–1, hue in degrees) and Lab D50. Numbers are separated by spaces or commas, without units.
- Paint is written as six-digit sRGB hex. Opaque input leaves the existing paint opacity alone; hex with alpha and swatches set both. **None** writes `none`. **Swap** exchanges fill and stroke paint and opacity, not stroke width or object opacity.
- Out-of-gamut OKLCH reduces chroma at fixed lightness and hue. Out-of-gamut Lab clips each linear RGB channel. Both are reported. Neither is CSS gamut mapping or print color management.
- Generated Mandala copies can't be painted; edit the seed.
- **Pick artwork color** samples the rendered pixel, including opacity and overlaps. Transparent pixels and unsupported paint are refused.
- **Recent colors** keeps the last 12 picks per browser. Undo, None, Swap and opacity changes don't affect the list.

## Palettes

- **Application palettes** live in the browser (`pyrakmon.swatches.application.v1`). **Document palettes** are saved in the editable project and take part in Undo. The Tailwind CSS 3.4.17 preset is read-only; duplicate it to edit.
- Limits: 32 palettes, 512 swatches each, 1 MB of JSON. Names are 1–64 characters and unique regardless of case. Imports add a palette and never replace one. Unreadable stored data is reported, not overwritten.
- **Link** ties a shape's fill or stroke to a document swatch: editing the swatch updates every linked shape in one step. Renaming keeps links; deleting, unlinking or painting by hand leaves the last color. The root, groups and Mandalas can't be linked. Expand Stroke uses up the stroke link and keeps the fill link.
- **Create from document** collects up to 128 distinct solid paints from shape attributes in document order, fill before stroke. It doesn't sample pixels. Unsupported values are counted and skipped.
- Exported SVG has only resolved paint. Palettes and links need the editable project.

```json
{
  "format": "pyrakmon-palette",
  "version": 1,
  "palette": {
    "name": "Studio",
    "swatches": [{ "name": "Clear red", "hex": "#ff0000", "alpha": 0 }]
  }
}
```

## Editable projects

`.pyrakmon.json` version 1 has exactly the fields `format`, `version`, `name`, `artwork` and `palettes`. It must be valid UTF-8 and at most 5 MB. Artwork passes the SVG allowlist plus checks of Mandala structure, generated copies and paint links. Anything invalid is refused before the current document is replaced. History and selection are not saved.

## Lab D50

`L*` is 0–100; `a*` and `b*` are −125 to 125, which is this editor's input range, not all of CIELAB. Conversion follows [CSS Color 4](https://www.w3.org/TR/2026/CRD-css-color-4-20261201/), sections 10.11 and 19: Lab D50, XYZ D50, Bradford to D65, linear sRGB, encoded sRGB. Swatches keep the source numbers in an optional `labD50` field that must match the resolved hex. Object paint, recent colors and SVG keep only the hex.

## ASE

Supported: one flat list of ordinary named RGB swatches, read as sRGB and rounded to 8 bits, up to 1 MiB and 512 swatches. Files with groups, spot or global colors, CMYK, Lab or other models are refused whole. Export also refuses alpha, Lab source values and palettes with linked paint; use palette JSON for those. Compatibility with Adobe apps is not verified. `.afpalette` is not supported.

## CMYK display conversion (opt-in)

Off in ordinary builds. `PYRAKMON_CMYK=1 bun run build` adds the panel and its license notices.

- Converts typed CMYK percentages to sRGB with Little CMS, using a local ICC file you choose. Only two FOGRA profiles, identified by size and SHA-256, and intents 0 and 1 are accepted. Converting never edits; **Apply** is a separate step, and any change of input or target needs a new conversion.
- This is display conversion, not proofing. Profiles are neither stored nor bundled. If WebAssembly or Web Crypto is blocked, the panel says so and the editor keeps working.
- `bash scripts/cmyk/build.sh --bundle-lcms` rebuilds the payload and compares it with the checked-in bytes. It pins Little CMS 2.20 (`7717fce0d85447ef3b2df0cca2e99207c15eeecd`) and WASI SDK 34.0 (`86e11644f8d69d78e4103c6c0abecb5e364c063f`); `--write` regenerates the files only if the output matches the audited hashes. Notices are in `cmyk/NOTICES.txt`.
- To test it, run `bun run check:quality` with `PYRAKMON_CMYK=1`, `PYRAKMON_CMYK_ORACLE` (path to `cmyk-reference-vectors.json`) and `PYRAKMON_CMYK_TEST_DIR` (folder with the two ICC files).

## Checks

`bun run build && bun run test:swatches` drives production Chromium at 400 and 1280 px. Set `PYRAKMON_SWATCH_EVIDENCE` to a folder to keep screenshots and downloads.
