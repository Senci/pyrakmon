# Svelte host check

Can one Svelte component mount as a self-contained HTML preview and in a single-file Hermes Desktop plugin? The sample edits an SVG circle and undoes the change. It is not a port of the editor.

```sh
npm ci --ignore-scripts
npm run test:spike
node spikes/svelte-host/check-hermes.mjs /path/to/hermes-agent/apps/desktop
```

The browser test needs Chromium. The desktop test needs a built Hermes Desktop checkout with Electron and Playwright installed and a working display. It uses a temporary home and a local CDP port; it does not install in the active profile. It uses DOM clicks because an unconfigured test profile can show a connection overlay. The test does not cover pointer dragging or hot reload.

## Verdict: validated for this sample

- Vite produced one standalone HTML file and one ESM plugin with only allowed host imports and no sibling assets.
- Chromium verified geometry change, undo, scoped styles, and unmount.
- An isolated Hermes Desktop instance loaded the disk plugin and verified geometry change, undo, scoped styles, and a clean remount after leaving the route.
- Scoped GPT-6.3 Astra review recommended a staged Svelte + SVG migration, with a framework-independent document model. The first production slice should exercise Bézier drag, linked radial updates, undo, and SVG export round trips in both hosts. Keep the existing editor until that slice clears native verification.
- No comparative performance traces were collected. Try Canvas 2D for a measured dense-preview rendering bottleneck, or a JavaScript worker for measured geometry cost; choose GPU rendering or Rust/Wasm only if benchmarks justify the cost.
