# Next milestone: from SVG import to export

Ship a predictable editing workflow in the browser and Hermes Desktop. The project lead owns design, engineering, integration, and release decisions. Reuse existing work, isolate parallel edits, and continue any unblocked work when another milestone is waiting.

## Milestones

- [x] **1. Ship the gesture fixes.** Shift-drag and Shift-drawing shipped in `eed4fa42b999a8a6dc7e9dcd95daacd755ad13a6`. Full local quality and GitHub Quality run `50715783343` passed. Chromium verified committed geometry and one-step Undo at desktop and split-pane sizes.
- [x] **2A. Qualify the Hermes plugin.** Isolated Hermes Desktop on `eed4fa4` passed the candidate and legacy smoke tests, linked editing in a Classic split pane, editor-local `Z` Undo, and 120 mm SVG export and reopen. Removing the candidate allowed the legacy route to open, edit, and undo again. The installed plugin was not changed. Recheck the native smoke on the final candidate.
- [x] **2B. Improve grouped editing.** Integrated locally in `aa424cd`. Affinity’s documented Boolean behavior informed paint placement. Eligible groups and selections across transformed parents preserve units and paint order; invalid selections explain their refusal before clipping. Production Chromium verified physical SVG export and reopen, one-step Undo, and linked artwork preservation. The full local quality gate passed.
- [x] **3. Verify whole projects.** After both lanes, run a simple drawing, a linked mandala, and a laser-oriented SVG through import, edit, Undo, export, and reopen. Exercise selection, grouping, transforms, drawing, and the Inspector with real pointer and keyboard input at desktop and split-pane sizes. Capture screenshots and fix the biggest friction with regression tests.
  - [x] Chromium acceptance: simple drawing, linked rosette, and laser tag at 400×760 and 1280×760. SVG dimensions, geometry, byte-exact Undo/export and clean reopen passed. Fixed the Edit seed focus handoff and repeated the rosette workflow at both widths without clicking the Node tool.
  - [x] Exact-head public CI passed on `cacffe50250c96e907f2c8223f797e11ec2f2879` (Quality run `50719518682`).
  - [x] Isolated native Classic split-pane acceptance passed with the focus-scoped keyboard ownership patch for Hermes Desktop. **Edit seed** returns focus, `2` selects Nodes, and a keyboard edit updates all 12 petals. Editor Undo, 120 mm SVG export and reopen, adjacent chat type-to-focus, and same-home rollback all passed. Unpatched Hermes still has the shortcut conflict; the running app and installed plugin were not changed.
  - [x] Exact-head public CI passed on the adapter opt-in `0d309956eda3cde0f47e8f2ecbaca5deee133c4a` (Quality run `50723280327`).
  - [x] The banner-only follow-up `5bf7ea8508ddcbf7741f765d6edc87305495b1a2` passed Quality run `50723505108` on its second attempt; the first attempt did not collect the Chromium document result.
- [x] **4. Add deletion and contextual editing.** A visible **Delete selection** button, the Delete key, and accessible right-click menus on the canvas and in Layers use one undoable command.
  - Preserve multi-selection when right-clicking a selected object; target an eligible unselected object when right-clicking it. Use the same selection and command rules in both surfaces. Make the menu keyboard-operable, close it on Escape, and restore focus appropriately.
  - Support objects, groups, and multi-selection. Keep text-field deletion and existing Node anchor deletion separate; don’t remove the SVG root or silently break linked mandalas.
  - Use the menu for existing, relevant actions such as Group where applicable; keep it short and explain unavailable actions. Verify actual pointer and keyboard use at desktop and split-pane sizes, one-step Undo, and SVG export before and after the edit.
  - [x] Dedicated Chromium acceptance passed at 400 and 1280 px, including focus and menu targeting, one-step Undo, and committed SVG export. Full local quality and Trivy passed.
  - [x] The full quality gate passed with the Delete regression included in `test:editor`; Trivy found no HIGH or CRITICAL vulnerabilities among 303 packages.
  - [x] Native Classic split-pane right-click and keyboard Delete, one-step Undo, 84 mm × 6 cm SVG export and reopen, chat isolation, and same-home legacy rollback passed on the isolated keyboard-ownership-patched Hermes host.
  - [x] Exact-head public CI passed on `2f9970bbf7596b42886b16e630544163a0defaa0` (Quality run `50779214932`).

## Next goal: qualify and release the Hermes plugin

- [x] Restore Pyrakmon’s sidebar entry in isolated Hermes Classic and reproduce the split-pane launch without changing the installed plugin. Dismissing first-run onboarding with the visible **Skip setup** control restores the sidebar; **Open in split → Right** then opens Pyrakmon.
- [x] Verify Delete, one-step Undo, physical SVG export and reopen, and rollback to the legacy plugin on the exact candidate.
- [x] Published GitHub release `v1.0.0` only after native acceptance and exact-commit CI passed. The tag target and both downloaded assets were verified against the qualified source and build.

Released source: `2f9970bbf7596b42886b16e630544163a0defaa0`. Independent clean builds reproduced the native module SHA-256 `bbe1310d7735232f22600f65b2eae300cf610067a4311f942e1a0a3f0b546f98`. Release notes disclose the patched Hermes qualification host. The live app and its installed plugins were not changed.

## Next goal: faster everyday editing

**Outcome:** Import an SVG, arrange and refine its objects without leaving the canvas, then export a verified copy. The project lead owns scope, integration, and release decisions. Run milestone 5 alongside independent feature lanes 6 and 7; milestone 8 integrates all three, and milestone 9 gates release.

- [x] **5. Browser audit and fixes — parallel lane.** Use real pointer and keyboard input against the released standalone build at desktop (1280 px), compact (700 px) and split-sized (400 px) widths. Walk the first-run guide, import and export, drawing, Layers, Inspector, Nodes and context menus. Capture screenshots and reproducible steps; rank issues by lost work, blocked interaction, or friction. Fix the highest-impact reproducible issues first, with before/after screenshots and a regression. Record what was tested and what remains; do not claim a browser viewport verifies the native host.
  - First diagnostic: in Select mode, drag from empty canvas in both directions. Verify the marquee is visible while held and commits the expected selection on release. Separately check the linked-seed marquee preview: the canvas suite returned no pending hit where the fixture expected one. Distinguish a product issue from a test-input failure before changing behavior.
  - [x] Verified the normal marquee in Chromium at 400 and 1280 px. Left-to-right shows a solid containment box; right-to-left shows a dashed crossing box. Both select the expected objects on release.
  - [x] A replacement guard prevents loss of unexported edits. **Export current copy**, **Discard and open**, and **Cancel** passed the browser regression; cancellation and rejected imports preserve the current document. Follow-up friction: compact error notices hide details, compact chrome hides document identity, and onboarding does not show SVG import.
  - [x] Long unsupported-SVG diagnostics now wrap without moving or replacing the artwork. The real-picker regression reproduced clipping before the fix and passed after integration at 400, 700 and 1280 px.
  - [x] Traced three intermittent marquee fixture failures to headless Chromium losing focus. The editor correctly canceled capture. The harness now holds page focus for ordinary input and separately asserts deliberate Tab blur and Escape cancellation; screenshots, red/green checks, and repeat runs support the fix. No editor behavior changed.
  - [x] Integrated the verified marquee test-harness change; the full combined canvas suite passed.
  - [x] Reproduced missing filename and dimensions at 400 and 700 px. The isolated fix keeps physical dimensions visible and exposes the full filename by keyboard without moving the artboard. Red/green screenshots and an independent 400/700/1280 Chromium rerun verified import, diagnostics and SVG reopen.
  - [x] Integrated the compact document-identity fix and regression. Combined quality passed, including all three viewport checks and Trivy.
  - [x] Reproduced the missing import instructions in first-run Quick start. The fix explains both **Open SVG** and dropping a file; Chromium verified visibility and import at 400, 700 and 1280 px, with before/after screenshots. Integrated quality passed.
- [x] **6. Object and Layers commands — parallel lane.** Duplicate, Ungroup, and safe stacking passed focused and integrated Chromium checks for shared eligibility, focus, selection, paint order, one-step Undo, and physical SVG reopen.
- [x] **7. Precision layout — parallel lane.** Alignment, distribution and opt-in grid snapping passed local and combined Chromium checks for nested transforms, pan/zoom independence, preview and commit, and Undo. The grid and guides stay out of SVG exports.
- [x] **8. History and workflow integration.** The combined local candidate passed Undo/Redo, drawing, linked rosette, laser-tag and physical SVG reopen checks. Native feature-level qualification remains in milestone 9.
- [x] **9. Qualify the next release.** Full local quality and exact-commit public CI passed. Clean builds reproduced the Chromium- and native-tested artifacts, and isolated Hermes Classic passed host focus, physical SVG export/reopen, and same-home legacy rollback. Native qualification used the keyboard-ownership-patched host. No tagged release or live installation.

Keep the execution checklist, Kanban, and the Lavish dependency graph aligned. Reuse existing work; isolate edits to avoid shared-file conflicts. Preserve the v1.0.0 rollback path. Continue through recoverable blockers and stop only when the gates pass or no authorized recovery remains.

**Execution status: qualified, not published.** GitHub Quality run `50898428296` passed on `20d554fb9040de3497bf50cadb59d4d2d395c257` (`ci/faster-everyday-editing`). Exact-commit clean builds matched both tested variants byte-for-byte, and both package manifests verified. `main`, tags, published releases, and the live installation were unchanged.

Earlier feature-level native verification passed for Pen and Redo, application Swatches, and straight-path Expand Stroke. The import-diagnostic build passed full quality with zero HIGH or CRITICAL findings. Final artifact results are recorded in milestone 14.

The combined guide and CIELAB build passed full local quality. Its exact frozen browser artifact passed the creative workflow, and two independent clean builds reproduced both frozen artifacts and their packages byte-for-byte. The exact frozen plugin passed native projects, palettes, Pen, straight and circular stroke expansion, refusal, chat focus and rollback. The open-arc check passed on an unchanged-artifact rerun that waited for stable layout and confirmed trusted hit and selection; the earlier failure is retained. No release or hosted CI has been run for this snapshot.

Two fresh frozen-dependency builds and two independently staged packages matched byte-for-byte for the current local snapshot. The build hashes match the browser and native artifacts used for local verification. Repeat this check against the final source if the candidate changes; this is not exact-commit hosted CI.

A separate trusted-input run on the reproducible browser artifact covered the 700 px compact layout: Pen corners and cubic handles, close after zoom, Escape, Node handoff, byte-exact Undo/Redo, and physical SVG reopen passed. Screenshots were retained as local evidence.

## Next feature track: draw, color, and expand

Start 10–12 independently of the current editing track. Keep that track's release gate intact. Milestone 13 uses Pen-authored curves; milestone 14 integrates both tracks. Use the linked Affinity documentation as a workflow reference, not a promise of file-format or print parity.

**Execution status:** Application Swatches and Expand Stroke for straight paths and circles passed both standalone and combined Chromium checks. General Bézier stroke expansion is not supported. The three editable ringless samples are verified locally, but are not released.

Document palettes, validated editable project save/open, and global fill/stroke links for ordinary shapes passed isolated browser checks and landed in the local integration tree. The clean rebuild matched both artifact hashes and the mandala regressions passed. The exact intermediate plugin passed isolated native Classic split testing for document swatches, editable project reopen, Undo/Redo, physical SVG export, adjacent chat focus and same-home rollback. Plain SVG retains resolved paint, not palette metadata. Repeat native qualification on the final candidate.

Recent colors and document-derived palettes passed isolated and integrated Chromium at 400 and 1280 px and full local quality. Recent colors survive reload; ordered derived palettes are undoable and survive editable project reopen without changing the SVG.

D50 CIELAB input passed reference vectors, Chromium and full local quality both separately and after integration. Swatches retain source coordinates; recents and plain SVG use resolved sRGB.

The artwork eyedropper passed standalone and combined quality at 400 and 1280 px. The exact eyedropper snapshot also passed isolated native Classic split acceptance for composited Fill and Stroke, pan, Escape, transparent refusal, Undo, adjacent chat, physical SVG reopen and rollback. The overlap differed from the Chromium fixture by one 8-bit alpha step; the native test now checks the renderer's quantization. Repeat on the final candidate.

Flat, ordinary RGB ASE palette import and export passed independent decoder checks and full combined quality at 400 and 1280 px. The exact combined ASE snapshot passed native split acceptance: imports and downloads, persistence, document Undo/Redo, atomic refusals, editable project and physical SVG reopen, chat focus and legacy rollback. Native application and document downloads passed a separate decoder check. Adobe application compatibility is not verified.

An offline CMYK-to-sRGB prototype matched all 28 same-profile reference vectors across two byte-identified ICC profiles and two rendering intents in Chromium and isolated Hermes under its existing renderer policy. The locally merged default and CMYK-enabled builds both passed full quality; the enabled Chromium run verified all 28 vectors at 400 and 1280 px, stale-target refusal, Undo, physical SVG reopen, and safe refusal under restrictive policy. Clean package rebuilds and native checks remain separate. This is display conversion, not print proofing or arbitrary ICC support.

The circular-arc stroke increment passed standalone and integrated quality, including Trivy (303 packages, zero HIGH or CRITICAL findings), 4,749 Chromium geometry probes per width, byte-exact SVG reopen/re-export and one-step Undo. The project-reopen regression verifies that expansion resolves the stroke link into a filled outline, preserves the existing fill link, and restores links on Undo. Isolated native testing passed on the exact standalone build, including open arcs, a full-circle hole, physical reopen, safe refusal, chat focus and rollback. Repeat on the final build. General Bézier and elliptic offsets remain unsupported unless a bounded accuracy contract and regressions are verified.

Flowing Ribbon, Curled Interlace and Asymmetric Wave passed linked editing, Undo and physical SVG reopen at 400 and 1280 px. The standalone sample quality rerun passed, including Trivy (303 packages, zero HIGH or CRITICAL findings).

- [x] **10. Pen Tool.** The Lucide fountain-pen nib, `P`, corner clicks, Bézier drags, first-anchor close, Enter, Escape, and Node handoff passed Chromium at 400 and 1280 px, including one-step Undo and physical SVG reopen. Native qualification remains in milestone 9. [Affinity Pen Tool](https://affinity.help/designer2/en-US.lproj/pages/Tools/tools_pen.html).
- [x] **11. Color and Swatches — local qualification.** Pinned [Tailwind colors](https://tailwindcss.com/docs/colors), editable scoped palettes, JSON, global links, recents and derivation, artwork eyedropper, Lab and supported models, flat RGB ASE and opt-in known-profile CMYK passed combined Chromium and native checks. Plain SVG preserves resolved paint, not palette metadata. No Adobe application certification, `.afpalette`, arbitrary ICC or print proofing is claimed. [Affinity Swatches](https://www.affinity.studio/help/panels-swatches-panel/) · [Palettes](https://www.affinity.studio/help/clr-palettes/) · [Color models](https://www.affinity.studio/help/clr-selecting-clr/) · [Global colors](https://www.affinity.studio/help/clr-global-clr/).
- [x] **12. Stroke to Fill / Expand Stroke — bounded implementation.** Supported straight paths, circles and circular arc chains convert to editable fills, preserving caps, joins, original fill, paint, transforms, ordering and physical units with one-step Undo. Chromium and isolated native checks verified arcs, holes, physical SVG round trips and atomic refusal. Dashes, brushes, non-scaling strokes, linked art and general Bézier or elliptic offsets remain unsupported. Final native qualification and exact-commit CI are separate. [Affinity Expand Stroke](https://affinity.help/designer2/en-US.lproj/pages/CurvesShapes/expandStroke.html).
- [x] **13. Curve-led mandala examples.** Three linked, ringless samples use open Bézier strokes without circles or ellipse decorations. Physical exports, before/after screenshots, and byte-exact Undo/reopen were verified; final release qualification is separate.
- [x] **14. Integrated creative workflow.** Pen curves, palette exchange and persistence, fill/stroke, supported stroke expansion, the linked ringless mandala, editable project reopen, Undo/Redo, and physical SVG round trips passed in the packaged Chromium workflow at 400, 700 and 1280 px. Native feature checks and rollback passed on the exact matched modules. General cubic expansion was refused without mutation.
  - The end-to-end Chromium rehearsal passed twice at 400 and 1280 px on a frozen intermediate build. It covered palette exchange and reload, ringless Mandala seed editing after project reopen, physical SVG and byte-exact re-export. Unsupported cubic expansion was refused without mutation. Repeat against the final artifact.
  - Two clean rebuilds matched the frozen eyedropper browser and plugin bytes, and package comparison passed. The full Chromium replay passed at 400 and 1280 px, including Undo/Redo, editable project reopen, byte-identical physical SVG re-export, and atomic refusal for unsupported general cubic expansion. Repeat on the final candidate after any further changes.
  - The ASE-integrated snapshot also passed two clean rebuilds, package comparison and the trusted creative workflow at 400 and 1280 px. The standalone release HTML itself passed the same workflow at 700 px, with screenshots, Undo/Redo, physical SVG and editable project round trips. Final qualification remains open.
  - Both merged build variants passed reproducible packaging and packaged Chromium acceptance at 400, 700 and 1280 px. The optional ZIP carries the unmodified linked-code notices. The exact default build passed native project, circular arc, ASE and eyedropper checks. The exact packaged opt-in plugin passed native CMYK and rollback under the unchanged isolated host policy. The two build variants came from the same screened source archive.
  - **Final gate passed:** GitHub Quality run `50898428296` completed successfully on the exact commit above, including the `check:quality` step. Clean builds from that commit matched the default and opt-in browser HTML and native modules tested locally; license notices and package checksums verified. No `main` update, tag, release, or live installation.

## Editable linked Mandalas

- [x] Remove and restore one generated shape from Canvas or Layers without unlinking. Undo/Redo, keyboard access, seed propagation and separate Unlink passed. Restore omissions before changing copy or ring counts.
- [x] Chromium at 400 and 1280 px reopened actual editable project and 120 mm SVG downloads. The project preserved omissions and seed links; plain SVG preserved visible geometry without links. Full local quality and Trivy passed.
- [x] Isolated patched Hermes Classic split passed the native workflow, adjacent chat focus and same-home rollback on module `e488012a1cd2daafd7f2917b1635626decca5e6e1661d8dd7b218d5f0548ad2e`.
- [ ] Exact-commit hosted CI and build parity, tracked in `t_91ab63ec`. The candidate is in an isolated worktree; nothing was published or installed into the live profile.

## Release gate

Run `bun install --frozen-lockfile` and `bun run check:quality`, including Trivy. For all three fixtures, verify physical units and geometry across export and reopen, byte-exact Undo where applicable, and no editor overlays in the export. Record screenshot paths locally, native Hermes and rollback results, the final commit SHA, and passing public CI on that SHA. Mark milestones complete only with evidence.

## Boundaries

- Preserve original artwork, existing SVG round trips, linked mandalas, and the installed plugin. Keep the document logic reusable outside Hermes and host integration behind its adapter.
- Keep laser preview read-only. Report coordinate assumptions and unsupported G-code; no device control or machine-ready G-code generation.
- Keep the repo public and MIT. Use only free public-repository CI. Never publish private project data, fixtures, credentials, or local screenshot paths.
- Stop only when the release gate passes or a concrete blocker prevents further independent work. Record the failed check, what was tried, and the smallest decision or action needed.
