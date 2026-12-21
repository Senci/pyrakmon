# Inspector integration

Mount `Inspector.svelte` inside the right sidebar. It has no shell, canvas, storage, or Hermes dependencies. The parent owns a single latest `$state.raw<DocumentSession>` and can use this contract:

```svelte
<Inspector
  {session}
  {selection}
  panel={inspectorPanel}
  active={rightSidebarOpen}
  onPanelChange={(panel) => (inspectorPanel = panel)}
  onResetPivot={() => canvas?.resetPivot()}
  onUpdate={(next, selected, ghosts) => {
    session = next;
    if (selected !== undefined) selection = selected;
    repeatPreview =
      ghosts && next.draft
        ? { snapshot: next.draft.preview, paths: ghosts }
        : null;
  }}
/>
```

- Panel IDs: `style`, `repeat`, `mandala`. Route toolbar/keyboard actions to the parent state; the component owns no global shortcuts.
- `selection` uses element-child indices bound to `session.committed`, not the preview. `[[]]` selects the SVG root; a stale selection or anything other than a single target does not edit. The inspector supplies an explicitly rebound selection when an operation commits. Repeat selects its last copy; Mandala selects its group; Edit seed selects the first wrapper's seed.
- Render `visibleDocument(session)` and export via `exportDocument(session)`. Use `repeatPreview.paths` only if its snapshot is still the exact visible snapshot. The paths identify newly appended Repeat copies. Make those canvas nodes translucent and noninteractive in the **rendered clone**, not in snapshot artwork. Never use live DOM as the export source.
- Inspector previews own a draft token and are dismissed when selection/panel changes, `active` goes false, or the component unmounts. They do not cancel another surface's draft. If the shell needs to switch from an Inspector preview straight into a canvas gesture, clear the currently owned draft through the shared session before beginning the next one. Hide the Inspector via `active={false}` or unmount it, not just CSS on an ancestor.
- Exact inputs can exceed nominal slider bounds (as in the prototype), but the shared document operations still validate options and limits. Repeat offsets and pivots, and Mandala centers, use the seed's parent coordinate system. “Center pivot” resets the canvas tool's temporary origin through `onResetPivot`; it does not change Repeat's separate pivot coordinates or the document history.
- The Svelte component uses the shared typed SVG bindings, registered through `svgCore()` from `scripts/svg-core.mjs` in Vite. Headless Chromium fixture: `node tests/svelte-inspector.mjs`.
