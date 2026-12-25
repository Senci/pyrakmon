# Stage 11A: application Color & Swatches

In the Inspector, open **Color & Swatches**. Select one supported object or group and choose **Fill** or **Stroke**. The panel shows the imported SVG paint literal (or the inherited/default value) before any edit. Selecting a model, browsing swatches, and managing palettes do not edit the SVG. The Properties panel still exposes the existing quick fill and exact SVG attribute controls for compatibility.

- **Apply color** accepts Hex (`#RGB`, `#RGBA`, `#RRGGBB`, `#RRGGBBAA`), RGB (three channels, 0–255), HSL (degrees, then saturation and lightness as 0–100), Grayscale (0–100, encoded sRGB), and OKLCH (lightness 0–100, chroma 0–1, hue in degrees). Numeric channels accept spaces or commas, without unit suffixes. The new authored paint is rounded to six-digit sRGB hex. Out-of-gamut OKLCH reduces chroma at fixed lightness and hue with a fixed iteration count; the panel reports the mapped result. This is a deterministic application policy, not the CSS gamut-mapping algorithm or managed print color.
- **Apply opacity** writes only the target's SVG paint opacity (0–100% input). Opaque manual input without an explicit alpha leaves existing opacity intact; alpha-bearing hex and swatches set both paint and paint opacity in one undoable edit. **None** writes `none`, not a zero-alpha color. **Swap** exchanges fill/stroke presentation paint and paint opacity, resolving inherited attributes at the selection; it does not change overall object opacity, stroke width, or geometry. Painting a generated linked copy is disabled; edit the seed instead.
- The immutable, searchable **Tailwind CSS 3.4.17** seed is bundled from tag `v3.4.17`, `src/public/colors.js` (22 color families × 11 steps, black, white, and transparent; excludes CSS context values and deprecated aliases). Its upstream MIT notice is in `src/swatches/TAILWIND-LICENSE.md` and in both production bundles. Reselecting the seed restores the canonical preset; create an editable duplicate by entering a new name. Application palettes support new/duplicate/rename/delete, swatch add/edit/reorder/delete, and search by swatch name or hex. Reordering moves one slot in the full palette, including when filtered. Palette edits are separate from document Undo; export JSON to keep a backup.
- Application palettes are stored per app origin in `pyrakmon.swatches.application.v1`, not in theme settings, an SVG, or an account. If storage cannot be loaded, the seed still works and the panel does not replace existing stored data. If a separate editor has written a new copy, reopen this panel before editing. A valid import adds a new application palette; case-insensitive name conflicts are rejected rather than overwritten. Duplicate the seed to export a custom palette.

## JSON interchange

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

Fields and versions are checked; names are trimmed (1–64 characters, no control characters); names are distinct case-insensitively within their scope. Hex must have six digits; opacity is finite in `[0, 1]`. Limits are 32 custom palettes, 512 swatches per palette, and a 1 MB JSON file/library budget. `None` is an SVG paint action, not a swatch value.

## Local verification

```sh
bun install --frozen-lockfile
bun run build
PYRAKMON_SWATCH_EVIDENCE="$PWD/build/swatches-evidence" bun run test:swatches
bun run check:quality
```

The focused test is also in `test:editor`. It drives production Chromium with real pointer and keyboard input at 1280×760 and 400×760, including palette mutation and reload, bad JSON rejection, seed-copy isolation, opacity and gamut mapping, and SVG Undo, download and reopen. The evidence command captures desktop and compact editor screenshots, a separate Chromium rendering of the downloaded SVG, and the actual SVG and JSON downloads under the ignored build directory. This is browser evidence, not native Hermes or release qualification.

## Remaining outside 11A

Recent colors, document palettes and global color links, document-derived palettes, eyedropper, ASE interoperability, `.afpalette`, Lab, CMYK and profile handling remain out of scope. The model selector is an input mode, not a bidirectional model inspector or a live picker. No palette metadata is emitted in SVG.
