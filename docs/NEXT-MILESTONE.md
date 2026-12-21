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
- [ ] **4. Add deletion and contextual editing.** Begin after the current release gate. Add a visible **Delete selection** button, the Delete key, and a **Delete** action in accessible right-click menus on the canvas and in Layers. Back all three with one undoable command.
  - Preserve multi-selection when right-clicking a selected object; target an eligible unselected object when right-clicking it. Use the same selection and command rules in both surfaces. Make the menu keyboard-operable, close it on Escape, and restore focus appropriately.
  - Support objects, groups, and multi-selection. Keep text-field deletion and existing Node anchor deletion separate; don’t remove the SVG root or silently break linked mandalas.
  - Use the menu for existing, relevant actions such as Group where applicable; keep it short and explain unavailable actions. Verify actual pointer and keyboard use at desktop and split-pane sizes, one-step Undo, and SVG export before and after the edit.
  - [x] Dedicated Chromium acceptance passed at 400 and 1280 px, including focus and menu targeting, one-step Undo, and committed SVG export. Full local quality and Trivy passed.
  - [x] The full quality gate passed with the Delete regression included in `test:editor`; Trivy found no HIGH or CRITICAL vulnerabilities among 303 packages.
  - [ ] Verify native Classic split-pane Delete, physical SVG export and Undo, and same-home rollback. The isolated host timed out during roster enumeration before the editor became interactive.
  - [ ] Confirm public CI on the exact Stage 4 source commit. Do not mark the native plugin qualified until native acceptance passes.

## Release gate

Run `bun install --frozen-lockfile` and `bun run check:quality`, including Trivy. For all three fixtures, verify physical units and geometry across export and reopen, byte-exact Undo where applicable, and no editor overlays in the export. Record screenshot paths locally, native Hermes and rollback results, the final commit SHA, and passing public CI on that SHA. Mark milestones complete only with evidence.

## Boundaries

- Preserve original artwork, existing SVG round trips, linked mandalas, and the installed plugin. Keep the document logic reusable outside Hermes and host integration behind its adapter.
- Keep laser preview read-only. Report coordinate assumptions and unsupported G-code; no device control or machine-ready G-code generation.
- Keep the repo public and MIT. Use only free public-repository CI. Never publish private project data, fixtures, credentials, or local screenshot paths.
- Stop only when the release gate passes or a concrete blocker prevents further independent work. Record the failed check, what was tried, and the smallest decision or action needed.
