# Project status

The short handover between sessions. Detailed qualification records up to linked Mandalas are in this file's Git history (`git log -p -- docs/NEXT-MILESTONE.md`). Interaction rules live in [EDITOR-UX.md](EDITOR-UX.md).

## Where things are

- **Released:** `v1.0.0` from `2f9970b`, which is also `main`.
- **Qualified, not merged:** `20d554f` on `ci/faster-everyday-editing`: Pen, Redo, object commands, precision layout, Swatches, projects and Expand Stroke. Quality run `50898428296` passed.
- **Current work:** local branch `feat/hermes-plugin-package`, built on `feat/creative-workspace` and `20d554f`. Packages 1.1.0 for the Hermes catalog.

## Done on the current branch

- [x] Remove and restore generated Mandala shapes without unlinking. Recovered after its scratch worktree was deleted; the rebuilt plugin matched the natively tested SHA-256 `e488012a1cd2daafd7f2917b1635626decca5e6e1661d8dd7b218d5f0548ad2e`.
- [x] Plywood coaster gallery, integrated from uncommitted work on `main`.
- [x] Reopen the last artwork after a reload or Hermes route change.
- [x] Nudge, Select all, Copy/Cut/Paste, Ctrl/Cmd+S and Ctrl/Cmd+Y.
- [x] Paint and stroke width for several objects; contextual arrange and Boolean controls; grid snap in the status bar.

`bun run check:quality` passed locally on this work, including Trivy. `tests/svelte-recovery.mjs` uses a stubbed host; `spikes/svelte-host/check-package.mjs` runs the committed `hermes-plugin/` on stock Hermes Desktop and passed on 1.1.1 (Linux). The plugin id changed from `pyrakmon-svelte` to `pyrakmon`.

## Next

1. **Qualify this branch:** hosted CI on the exact commit. Native clipboard, macOS and Windows are still untested.
2. **Merge and release** once both pass. Keep the legacy plugin as the rollback path.
3. **Numeric position and size** for any selection, in document units.
4. **Test harness:** move older Chromium suites to `tests/svelte-harness.mjs`; most still carry their own copy of the setup.
5. **Docs:** fold the `STAGE-11*` notes into one Swatches reference.

## Known limits

- Expand Stroke refuses general Bézier and elliptic curves, dashes and linked art.
- CMYK is opt-in display conversion, not print proofing. ASE files are not verified in Adobe applications.
- Recovery keeps one document per browser profile; two open editors overwrite each other's slot.

## Release gate

Run `bun install --frozen-lockfile` and `bun run check:quality`. Verify physical units, geometry and byte-exact Undo, with no editor overlays in exports. Record native Hermes and rollback results, the commit SHA and public CI on that SHA. Laser preview stays read-only.
