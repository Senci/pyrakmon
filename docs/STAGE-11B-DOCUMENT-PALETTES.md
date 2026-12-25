# Stage 11B: document palettes and editable projects

In **Inspector → Color & Swatches → Document palettes**, create, duplicate, rename, delete, import, or export a palette. Add, edit, reorder, and delete swatches in the same panel. Application palettes and the Tailwind preset remain in **Application palettes** and are not saved to the project. Palette JSON is shared interchange; importing a palette makes a copy in the currently selected library. Document changes participate in Undo/Redo; application library changes do not.

Select one ordinary shape, choose **Fill** or **Stroke**, and click **Link** beside a document swatch. **Apply** copies the paint once. Editing the swatch updates every linked paint target and its opacity in one history step. Renaming a palette or a swatch preserves the links. Deleting a palette/swatches or using **Unlink** leaves the last resolved paint. Manual paint or opacity edits detach that target. Links do not target the root, groups, or Mandala seeds/instances; making a Mandala from a bound shape keeps the resolved colors. Expand Stroke consumes the stroke link and preserves an existing fill link on the original fill.

Use the **Editable project** toolbar button to save/open `.pyrakmon.json`. The version 1 envelope holds exact fields `format`, `version`, `name`, `artwork`, and `palettes`; it keeps committed artwork, physical dimensions, document palettes, Mandala seeds and bindings, not history, selection or editor overlays. Untrusted files pass the SVG allowlist and project-specific checks for known metadata, Mandala structure and generated content, and live references matching resolved paint. Unsupported data is rejected before replacing the current document. Projects are limited to 5 MB; SVG and palette limits still apply. The replacement guard offers both a plain SVG copy and an editable project download. A download request does not prove that the file was saved.

Project JSON must be valid UTF-8 (an optional BOM is accepted). Field checks apply to parsed JSON; repeated names follow `JSON.parse` semantics, with the last value validated. Writers emit each field once. Explicit SVG artboard dimensions must be positive finite lengths in supported units (unitless pixels, px, mm, cm, in, pt or pc); an explicit viewBox must have finite coordinates and positive extents. **New blank** starts with no document palettes; Undo restores the previous document and palettes.

**Export SVG copy** remains plain SVG with resolved paint and opacity. Reopening it brings back the art, not palette metadata or links.

## Local verification

```sh
bun install --frozen-lockfile
bun run test:document
bun run build
PYRAKMON_SWATCH_EVIDENCE="$PWD/build/stage-11b-evidence" bun run test:swatches
```

The production Chromium test uses real pointer and keyboard input at 400×760 and 1280×760. It saves and reopens editable projects and plain SVGs byte-for-byte, verifies geometry and physical units, tests palette CRUD and storage isolation, and checks rejection, cancellation, Undo/Redo and linked paint updates. The evidence folder contains viewport screenshots, cropped invalid-project diagnostics, and the actual project and SVG downloads. The document adapter test also verifies editable Mandala round trips and rejection of forged metadata and inconsistent global paints.

## Deferred

Stage 11A already handles Hex/RGB, HSL, grayscale and OKLCH input. Lab, CMYK, ICC/profile handling and print gamut policies are separate work. ASE interoperability is a separate format and fixture task; neither ASE nor `.afpalette` is supported here. Recent colors, eyedropper, document-derived palettes, and native Hermes qualification are not included.
