# Next milestone: from SVG import to export

Ship a predictable editing workflow in the browser and Hermes Desktop. The project lead owns design, engineering, integration, and release decisions. Reuse existing work, isolate parallel edits, and continue any unblocked work when another milestone is waiting.

## Milestones

- [ ] **1. Ship the gesture fixes.** Review the local Shift-drag and Shift-drawing changes. Verify native mouse and keyboard behavior, committed geometry, and one-step Undo. Run the full quality suite, commit using the configured repository identity, push to public `main`, and verify CI on the exact commit.
- [ ] **2A. Qualify the Hermes plugin.** After stage 1, use an isolated Hermes Desktop session to test opening the editor, keyboard focus, shortcut conflicts, Undo, and SVG export in the split pane. Verify rollback. A browser pass does not replace this check. Do not replace the installed plugin without explicit approval.
- [ ] **2B. Improve grouped editing.** Run alongside 2A. Use Affinity’s documented gestures and Boolean behavior as design references. Support ordinary closed shapes in selected groups and across transformed parents where paint order, geometry, and units can be preserved. Explain unsupported selections before execution. Preserve linked mandalas and prove one-step Undo.
- [ ] **3. Verify whole projects.** After both lanes, run a simple drawing, a linked mandala, and a laser-oriented SVG through import, edit, Undo, export, and reopen. Exercise selection, grouping, transforms, drawing, and the Inspector with real pointer and keyboard input at desktop and split-pane sizes. Capture screenshots and fix the biggest friction with regression tests.

## Release gate

Run `bun install --frozen-lockfile` and `bun run check:quality`, including Trivy. For all three fixtures, verify physical units and geometry across export and reopen, byte-exact Undo where applicable, and no editor overlays in the export. Record screenshot paths locally, native Hermes and rollback results, the final commit SHA, and passing public CI on that SHA. Mark milestones complete only with evidence.

## Boundaries

- Preserve original artwork, existing SVG round trips, linked mandalas, and the installed plugin. Keep the document logic reusable outside Hermes and host integration behind its adapter.
- Keep laser preview read-only. Report coordinate assumptions and unsupported G-code; no device control or machine-ready G-code generation.
- Keep the repo public and MIT. Use only free public-repository CI. Never publish private project data, fixtures, credentials, or local screenshot paths.
- Stop only when the release gate passes or a concrete blocker prevents further independent work. Record the failed check, what was tried, and the smallest decision or action needed.
