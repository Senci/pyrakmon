# Boolean fill geometry

## Integration contract

- `fill.ts`: `booleanFill(operation, operands)` is synchronous, DOM-free TypeScript. Pass 2–32 `{ d, fillRule?, transform? }` operands **back to front** in one common coordinate space. `transform` is an optional SVG `[a,b,c,d,e,f]` matrix mapping the operand into that space. `applied` returns zero or more closed path strings with the zero-based paint donor (`owner`). Set `fill-rule="evenodd"` on output; do not reuse the donor’s rule. `unchanged` and `rejected` carry a user-facing `reason` and no geometry.
- `svg-command.ts`: `applyBooleanSelection(latestSession, snapshotSelection, operation)` runs on the browser’s detached SVG adapter (`svgCore()` in the Vite config). Pass selection bound to `latestSession.committed`. On `applied`, publish both returned `session` and `selection`; the command has already committed **one** undo step and rebound the output paths. An empty selection is valid after cancellation by XOR or complete subtraction. Otherwise it returns the exact original session and selection; show `reason`. A stale selection or active draft is rejected, not canceled. Owners should clear or restore selection by snapshot on undo as usual.
- `inspectBooleanSelection(root, paths)` runs the same SVG input validation as the command on a detached committed snapshot. It returns an expanded shape count or a refusal reason, without clipping. A successful preflight cannot predict empty results, tolerance failures, or output limits.
- `BooleanControls.svelte`: a standalone labeled group of native buttons. Pass `selectionCount`, `onoperation(operation)`, an optional `disabledReason`, and an optional live `message` from the last command. The component owns no selection, history, SVG, host state or geometry engine. The editor shows it above Inspector properties for a multi-selection or a single selected group, disables it on a preflight refusal or an active draft, and restores the original selection on Undo.

## Semantics and scope

Affinity Designer 2’s [Joining objects with Booleans](https://affinity.help/designer2/en-US.lproj/pages/ObjectControl/join.html) is a design reference, not a compatibility guarantee. These are destructive **fill-region** operations, not open-endpoint joins or stroke outlining.

| Command   | Region and placement                                                                                               |
| --------- | ------------------------------------------------------------------------------------------------------------------ |
| Add       | Union as one path at the backmost selected slot, including disjoint contours.                                      |
| Subtract  | Backmost minus all other selected fills. If no cutter overlaps its fill, the originals (including cutters) stay.   |
| Intersect | Common area of all selected fills, in the backmost slot. No common area is a non-destructive no-op.                |
| Xor       | Odd coverage (not “exactly one” for 3+ shapes), as one path at the backmost slot; full cancellation can be empty.  |
| Divide    | Separate filled faces, including overlaps. Each uses the topmost fill at that face and replaces that owner's slot. |

Divide without positive-area overlap is a no-op, including tangencies. Once applied, Divide partitions the selection and replaces all its inputs. Non-Divide output uses the lowest shape’s effective solid fill, inherited fill-opacity and local opacity (including explicit `inherit`). Divide uses those properties from each face's owner. Filled donors produce fill-only output. For outline-only donors, the enclosed area defines the geometry and the result retains the donor's stroke styling. Results do not carry original IDs or shape metadata. An empty full Subtract or Xor removes only the selected inputs and is undoable.

Supported: `path` (explicit `Z` on every subpath), `polygon`, unitless `rect` including rounded corners, `circle` and `ellipse`; SVG `matrix`, `translate`, `scale`, `rotate`, `skewX`, `skewY` lists. A selected group expands to its supported descendant shapes in paint order. For selections across parents, unselected artwork must not intervene between the backmost and frontmost operands. For same-parent selections, a combined path may move geometry behind intervening siblings under the backmost-slot rule; unselected siblings retain their order. The command solves in the lowest common ancestor’s coordinates and puts results back in their paint donors’ slots (outlines keep their local stroke scale). Existing groups, including any emptied groups, keep their transforms and attributes. The viewport, physical width/height and unrelated artwork are unchanged.

Both `nonzero` and `evenodd` inputs, including inherited rules, can contain holes. Lines, quadratic/cubic segments and elliptical arcs are represented as `L`, `Q`, `C`, `A` in output where they remain nondegenerate. Affine arc conversion reparameterizes the ellipse; it does not fit replacement Béziers or polygons. PathBool uses floating-point tolerances internally for intersections, coincidences and near-degeneracies; this is not exact arithmetic or a tolerance guarantee for arbitrarily thin features.

Not supported: single-shape Add, key-object Subtract, non-destructive compounds, Divide by open lines, implicit closing of open paths/polylines, overlapping group/descendant selections, flattening or crossing a group with non-unit opacity, unsupported paint, unit-bearing or percentage geometry attributes, linked seeds or copies, referenced/dynamic styles and paint servers. Linked artwork outside the selection is preserved. Singular/unstable transforms (including shared ancestors through the SVG root), malformed contours, zero-area operands and over-limit geometry fail closed. Limits include 384 input segments across the selection, 1,800 output segments, and absolute transformed coordinates/radii up to 10⁷ SVG units. The detached candidate is validated by the external SVG allowlist before commit; a rejection never publishes partially computed geometry.

## Dependency and artifact proof

npm published candidates (unpacked registry bytes, **not** shipped browser payload):

| Candidate                  | License      | Unpacked bytes | Notes                                                                                                |
| -------------------------- | ------------ | -------------: | ---------------------------------------------------------------------------------------------------- |
| `path-bool@1.0.5`          | MIT          |        595,889 | Chosen: December 2026 release, typed ESM, native line/quadratic/cubic/arc segments and face APIs.    |
| `@velipso/polybool@2.0.11` | 0BSD         |        431,937 | September 2024 release; upstream labels cubics experimental, no SVG elliptical-arc representation.   |
| `pathkit-wasm@1.0.0`       | BSD-3-Clause |        379,752 | February 2022 release; Skia/WASM sidecar and bridge rather than the project’s inline JS pipeline.    |
| `paper@0.17.0`             | MIT          |      9,415,219 | Mature Bézier engine with a broader scene scope; SVG elliptical arcs are not native path segments.   |
| `vector-path-tools@0.1.9`  | MIT          |        596,465 | Recent TS alternative, but its arc helper converts arcs to cubics and it lacks a face-partition API. |

PathBool is exact-pinned in `package.json`; `bun.lock` also pins its `gl-matrix@3.4.4` dependency. The fixture uses the same Vite single-artifact verifier as the app and asserts a self-contained HTML and host-shaped ESM chunk without runtime imports or WASM/assets. The test prints fixture sizes separately from production artifacts. Both production inline artifacts carry [the MIT notices](THIRD_PARTY_NOTICES.md).

```sh
bun test tests/svelte-boolean.test.ts
bun tests/svelte-boolean.mjs  # Vite inline artifact proof + headless Chromium keyboard command, rejection, undo and export
```
