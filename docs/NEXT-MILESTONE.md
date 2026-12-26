# Project status

The short handover between sessions. Detailed qualification records up to linked Mandalas are in this file's Git history (`git log -p -- docs/NEXT-MILESTONE.md`). Interaction rules live in [EDITOR-UX.md](EDITOR-UX.md), color contracts in [Color & Swatches](../src/swatches/README.md).

## Where things are

- **Released:** `v1.0.0` from `2f9970b`, which is also `main`.
- **Qualified, not merged:** `20d554f` on `ci/faster-everyday-editing`: Pen, Redo, object commands, precision layout, Swatches, projects and Expand Stroke. Quality run `50898428296` passed.
- **Current work:** local branch `feat/creative-workspace`, built on `20d554f`. Not pushed, released or installed.

## Done on the current branch

- [x] Remove and restore generated Mandala shapes without unlinking. Recovered after its scratch worktree was deleted; the rebuilt plugin matched the natively tested SHA-256 `e488012a1cd2daafd7f2917b1635626decca5e6e1661d8dd7b218d5f0548ad2e`.
- [x] Plywood coaster gallery, integrated from uncommitted work on `main`.
- [x] Reopen the last artwork after a reload or Hermes route change.
- [x] Nudge, Select all, Copy/Cut/Paste, Ctrl/Cmd+S and Ctrl/Cmd+Y.
- [x] Open ordinary SVGs from Inkscape, Illustrator and similar. On 2,795 system SVGs, 510 opened before; 2,418 now open without a visible change (rendered pixels compared) and 363 after listing what is lost, mostly text. One is refused; Chromium cannot draw the other 13 for comparison.
- [x] Layers: multi-selection, folding, keyboard navigation, renaming and hiding; Inkscape layer names are kept on import.
- [x] Text as outlines from installed fonts or a font file. Checked against Chromium text with 158 installed fonts.
- [x] Independent review of `1de1be2`: 19 reproduced defects. 18 are fixed with regression tests; Delete and Cut after clicking a button are intended and now documented.
- [x] Linear and radial gradients: kept on import, created and edited in the Inspector.
- [x] Laser preflight: cut length per stroke color and artwork outside the artboard.
- [x] Position, size, rotate and flip for any selection, in the document’s unit.
- [x] Paint and stroke width for several objects; contextual arrange and Boolean controls; grid snap in the status bar.

`bun run check:quality` passed locally on this work, including Trivy. The native smoke test (`check-hermes.mjs --editor`) passed on `c026ee1` in an isolated Hermes Desktop: linked editing, SVG export and reopen, nudge, clipboard, text from a font file, styled SVG import, project save, and recovery across a route change and window reload.

## Next

1. **Qualify this branch:** hosted CI on the exact commit (`t_91ab63ec`). Pushing needs the owner's approval. Repeat the native smoke test on the final commit.
2. **Merge and release** once both pass. Keep the legacy plugin as the rollback path.
3. **Test harness:** move older Chromium suites to `tests/svelte-harness.mjs`; most still carry their own copy of the setup.
4. **Editable text:** keep the wording and font of added text so it can be retyped; today it is only an outline.

## Known limits

- Expand Stroke refuses general Bézier and elliptic curves, dashes and linked art.
- CMYK is opt-in display conversion, not print proofing. ASE files are not verified in Adobe applications.
- A reload restores its own tab's document. A new tab opens whichever document was edited last.

## Release gate

Run `bun install --frozen-lockfile` and `bun run check:quality`. Verify physical units, geometry and byte-exact Undo, with no editor overlays in exports. Record native Hermes and rollback results, the commit SHA and public CI on that SHA. Laser preview stays read-only.
