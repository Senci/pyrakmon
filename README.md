# Pyrakmon

![Pyrakmon banner: a forge smith, a vector rosette, and an engraved disk](docs/assets/pyrakmon-banner.png)

An SVG-first drawing and laser-preparation workspace. The same Svelte editor builds as a standalone browser file and a Hermes Desktop plugin.

## Use it in Hermes Desktop

```sh
hermes plugins install "https://github.com/Senci/pyrakmon.git#hermes-plugin" --enable
```

Then switch it on under **Hermes Market → Plugins → Installed**. It needs Hermes 1.1.1 or later. See the [plugin README](hermes-plugin/README.md) for screenshots, shortcuts, data access and upgrading from 1.0.0, whose plugin id was `pyrakmon-svelte`.

## Run Pyrakmon locally

```sh
bun install --frozen-lockfile
bun run build
```

Open `build/pyrakmon/browser/index.html` in Chromium. It works from disk without a server. Start with a sample or open/drop an SVG. The Samples menu includes Flowing Ribbon, Curled Interlace and Asymmetric Wave: 120 × 120 mm linked mandalas made from open strokes, with no border rings. Open Mandala → Edit seed to change every copy. SVG export preserves the artwork and size, but reopens as ordinary SVG without the editor’s links. Export never overwrites the source.

`hermes-plugin/` is the installable Hermes package (`pyrakmon`). Its `desktop/plugin.js` is built from `src/`: after a source change, run `bash scripts/rebuild-hermes-plugin.sh` and commit the result. CI fails when it is stale.

## Verify

`bun run check:quality` runs strict typechecking, lint, formatting, unit tests, production bundles, Chromium interaction tests and Trivy. It requires Bun, Node.js, Chromium and Trivy on `PATH`.

GitHub CI runs these checks only in the public repository, on a standard GitHub-hosted Linux runner. It does not publish artifacts or deploy anything.

```sh
bash scripts/with-private-display.sh node spikes/svelte-host/check-package.mjs /path/to/hermes-agent/apps/desktop [screenshot-dir]
```

This acceptance run loads `hermes-plugin/` into an unmodified Hermes Desktop and prints a pass/fail table. It uses an isolated home and a private Xvfb display. Set `XVFB` if it isn't on `PATH`. It requires an already built Hermes Desktop checkout with Electron and Playwright installed.

## Run the baseline

```sh
python3 scripts/bundle_prototype.py
```

Open `build/preview.html` in Chromium or the Hermes preview pane. `prototype/plugin.mjs` contains the same editor with a thin Hermes route adapter.

## Checks

```sh
bash scripts/check-prototype.sh
```

The legacy parity check builds the preview and runs all five Chromium fixtures. It requires Python 3, Chromium, and a recent Node.js with built-in `WebSocket`.

## Current scope

- SVG authoring with transforms, Bézier handles, linked mandalas, and configurable document sizes
- Select objects with Shift-click or a directional marquee. In Node (`2`), the contextual controls edit the selected anchors or eligible curves; see [Canvas controls](src/canvas/README.md).
- The Inspector shows Add, Subtract, Intersect, Xor and Divide for a multi-selection. Select 2–32 closed shapes with a solid fill or outline and the same SVG parent. The commands use the enclosed region, not the stroke width, and do not edit linked instances or open paths. Results are selected; one Undo restores and reselects the operands. See [Boolean geometry](src/geometry/README.md).
- Theme presets and panel opacity change the workspace, never the authored SVG.
- Laser bed presets, SVG preflight, and read-only linear XY G-code preview
- No connection to a laser, power/speed recommendation, or machine-ready G-code export

## License

Pyrakmon is [MIT licensed](LICENSE). Third-party notices are retained in `src/geometry/` and `src/ui/`.
