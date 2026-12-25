# Svelte canvas integration

`Canvas.svelte` is browser-only and uses the existing `svgCore()` Vite plugin. Give the component a container with a resolved width and height. It has no shell, host, export, persistence, or hardware dependencies.

```svelte
<Canvas
  bind:this={canvas}
  bind:session
  bind:selection
  bind:tool
  shortcuts={false}
  {grid}
  {repeatGhosts}
  temporaryPan={spaceHeld}
  constrain={shiftHeld}
  report={showStatus}
/>
```

Keep one `$state.raw<DocumentSession>` and one `$state.raw<SnapshotSelection | null>` in the parent. Use `bindSelection(next.committed, paths)` when another adapter commits and can remap selection. On undo the canvas can restore a previously observed selection for that exact snapshot.

- **Select:** Click artwork to pick the outermost object or group. Alt-click drills to the editable child, or choose an exact row with `canvas.select([layer.path])`; a group row always selects that whole group. Shift-click toggles objects. A plain click on a selected object narrows a multiselection; dragging moves the whole set.
- **Marquee:** A left-to-right drag requires full screen-bounds containment; right-to-left takes intersecting bounds. Hold Shift when starting to add to the existing selection. The filled outlines match the pending result, and transform handles stay hidden until release or cancellation. Repeat preview copies do not contribute to bounds. A Mandala is one object for Select and retains its whole pattern bounds while copies are dimmed. Overlapping generated copies never take priority over editable artwork; an isolated Mandala copy resolves to its pattern, or its corresponding editable seed in Node mode or with Alt.
- **Node (`2`):** Click a path inside a group or pick its Layers row. Switching tools does not implicitly pick a descendant. Click an anchor to select it, Shift-click to toggle it, and drag a box from empty space to select anchors on the active path. Drag a selected anchor or nudge with the arrow keys to move the selected set together. Tangents are shown only for selected anchors. Sharp, Smooth, and Symmetric convert geometry once, not persistent handle modes. `Q`/`W` steps through anchors when using the standard keyboard bindings.
- **Path actions:** Reverse reverses all contours, preserving lines, Béziers, arcs and compound fills. Break opens a closed contour at one selected anchor, or splits an unfilled open contour at one interior anchor; it keeps the traced edges. Join is limited to two coincident open ends on the same SVG path (separate contours must be unfilled). These operations do not fit or approximate segments; stroke caps, joins, and dash direction or phase can change with topology and direction. The separate Close/Open action explicitly adds or removes the closing edge. Disabled action tooltips describe their selection requirements.

- **Pen (`P`):** Click to place a corner or drag from an anchor to set mirrored cubic handles. Click the first anchor to close or press Enter to finish an open path. Either action creates one SVG path at the root and selects it in Node mode. Escape discards the sketch without adding history. The sketch, handles, and optional `showPenHints` are canvas-only; Space-drag pans without moving the sketch or selected artwork.

Tools: `select`, `node`, `hand`, `rect`, `ellipse`, `pen`. Commands via component `bind:this`:

- `focus()`, `select(paths)`, `navigate(-1 | 1, objectsOnly?)` (active nodes first in Node mode), `isGestureActive()`, `cancel()`.
- `fit()`, `zoomBy(factor, clientAnchor?)`, `resetPivot()`.
- `nodeCommand('corner' | 'smooth' | 'symmetric' | 'midpoint' | 'delete' | 'toggle' | 'reverse' | 'break' | 'join')`, `nudge(dx, dy)` in document units for objects and path units for selected nodes; a run of nudges is one undo step. `selectAll()` picks top-level objects, or every node in Node mode. `nodeControls={false}` hides the built-in named buttons if the parent renders its own controls.

With centralized shortcuts, `shortcuts={false}` disables the canvas's stage-only shortcuts; Escape still cancels an active gesture, and Enter still finishes a Pen path at the focused stage. Resolve temporary Space pan and physical Shift in the parent (`temporaryPan`/`constrain`); middle drag and wheel continue to work. A draft from an inspector blocks artwork edits until committed/canceled, but permits pan/zoom and read-only marquee against the committed bounds during a Repeat preview. Wire the inspector's `repeatGhosts` into the like-named prop, keeping it scoped to the current inspector draft. Ghost attributes, viewport sizing, pivot, handles, and marquee are view-only. Always export via `exportDocument(session)`, never via the mounted stage or preview snapshot.

Set inherited `--vs-accent` on a canvas ancestor to theme selection outlines, transform/pivot strokes, marquee borders/translucent fills, node handles and tangent guides, and canvas/action focus outlines. Hosts that reset chrome tokens at the canvas boundary can pass the same color via `--vs-canvas-accent` instead. Neither token is applied to authored SVG fill or stroke.

Pyrakmon passes `--vs-canvas-surface`, `--vs-canvas-ink`, and `--vs-canvas-muted` for the workspace backdrop, artboard, grid and node toolbar without changing artwork presentation. Affinity's [Node Tool reference](https://affinity.help/designer2/en-US.lproj/pages/Tools/tools_node.html) describes its Sharp/Smooth/Smart conversions and cross-object Join. Pyrakmon's one-shot Symmetric is not Smart; Join uses the narrower coincident-endpoint rule above.

Curve edits use `parseCurve`, `dragCurve`, `splitCurve`, `changeNode`, `toggleSubpath`, and `removeCurveNode` from the shared SVG adapter. Arc endpoints remain editable; the shared core does not split arcs or convert/delete arc-adjacent nodes. Transform deltas use inverse CTMs captured at pointer-down. Translation and rotation compose in parent space, resize in local space about its opposite point. Linked seed changes regenerate on a detached candidate; a generated-copy node hit resolves back to the seed. Capture is retained by the stage rather than a replaceable SVG handle. Only a successful gesture release commits a changed document, once.

```sh
bunx vite build --config tests/svelte-canvas-vite.config.mjs
node tests/svelte-canvas.mjs
```

The fixture checks live geometry before release, parent/local transform correctness under skew and scale, committed export isolation, capture loss and Escape, one-step undo, viewport controls and drawing, path and linked-node operations, and inspector ghost isolation in headless Chromium.
