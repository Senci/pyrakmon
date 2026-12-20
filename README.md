# Vector Studio

An SVG-first drawing and laser-preparation workspace. This repository starts with the tested Hermes prototype; it does not yet choose a framework or a native shell.

## Run the baseline

```sh
python3 scripts/bundle_prototype.py
```

Open `build/preview.html` in Chromium or the Hermes preview pane. `prototype/plugin.mjs` contains the same editor with a thin Hermes route adapter.

## Checks

```sh
python3 scripts/bundle_prototype.py
node --check prototype/plugin.mjs
node tests/pointer.mjs "$PWD/build/preview.html"
node tests/guide-drag.mjs "$PWD/build/preview.html"
```

The pointer tests require a recent Node.js with built-in `WebSocket` and Chromium on `PATH`. `build/test-controls.html` and `build/test-laser-prep.html` exercise component interactions and file fixtures; open them with Chromium's local-file module access or serve `build/` over localhost.

## Current scope

- SVG authoring with transforms, Bézier handles, linked mandalas, and configurable document sizes
- Laser bed presets, SVG preflight, and read-only linear XY G-code preview
- No connection to a laser, power/speed recommendation, or machine-ready G-code export

The next architecture decision should preserve SVG as the canonical document, keep Hermes packaging optional, and compare rendering alternatives against representative real files before switching renderers.
