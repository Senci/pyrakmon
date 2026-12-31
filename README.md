# Pyrakmon

![Pyrakmon banner: a forge smith, a vector rosette, and an engraved disk](docs/assets/pyrakmon-banner.png)

[![Release](https://img.shields.io/github/v/release/Senci/pyrakmon?labelColor=1e1033&color=8b5cf6&style=flat-square)](https://github.com/Senci/pyrakmon/releases)
[![CI](https://img.shields.io/github/actions/workflow/status/Senci/pyrakmon/quality.yml?branch=main&label=CI&labelColor=1e1033&style=flat-square)](https://github.com/Senci/pyrakmon/actions/workflows/quality.yml)
[![Hermes 1.1.1 or newer](https://img.shields.io/badge/Hermes-%3E=_1.1.1-8b5cf6?labelColor=1e1033&style=flat-square)](https://github.com/NousResearch/hermes-agent)
[![MIT license](https://img.shields.io/badge/license-MIT-8b5cf6?labelColor=1e1033&style=flat-square)](LICENSE)
[![Stars](https://img.shields.io/github/stars/Senci/pyrakmon?labelColor=1e1033&color=8b5cf6&style=flat-square)](#star-history)

**An SVG drawing and laser-preparation workspace, in Hermes Desktop or as a single browser file.**

> Pyrakmon is one of the three Cyclopes at Vulcan's forge in the _Aeneid_. One eye, excellent aim. This one works in millimetres.

[Install](#install) | [Use](#use) | [Settings](#settings) | [How it works](#how-it-works) | [Safety](#safety-and-privacy) | [Troubleshooting](#limits-and-troubleshooting) | [Docs](#documentation) | [Development](#development)

## What it does

- **Draws in real units.** Rectangles, ellipses and Bezier paths, with a document size that survives the export.
- **Builds mandalas.** Edit one seed and every copy follows. Remove or restore single shapes without breaking the link.
- **Opens real files.** SVGs from Inkscape, Illustrator and similar keep their look, gradients and layer names. Anything that can't be kept is listed first.
- **Writes text.** From installed fonts or a font file, added as outlines.
- **Combines shapes.** Add, Subtract, Intersect, Xor, Divide, and Expand Stroke.
- **Keeps things tidy.** Exact position and size, layers you can name, fold and hide, align, distribute, snap to the grid, group, stack, and paint across a selection.
- **Handles colour.** Gradients, swatches, editable palettes, an eyedropper, and ASE import and export.
- **Checks before the laser does.** SVG preflight with cut length per color, bed presets and a read-only G-code preview.

![The editor with the Curled Interlace sample](hermes-plugin/docs/assets/editor.png)

## Install

**In Hermes Desktop** (1.1.1 or newer):

```sh
hermes plugins install "https://github.com/Senci/pyrakmon.git#hermes-plugin" --enable
```

The desktop half of a plugin starts switched off. In Hermes Desktop open **Capabilities > Plugins** and switch on
**Pyrakmon**. If Hermes was already running, restart the backend or the app once so the plugin's routes load.

Later: `hermes plugins update pyrakmon` updates it, `hermes plugins remove pyrakmon` removes it. Coming from 1.0.0? The plugin id
changed, so [remove the old folder](hermes-plugin/README.md#upgrading-from-100) first.

**In a browser:** download `pyrakmon-browser.html` from the
[latest release](https://github.com/Senci/pyrakmon/releases/latest) and open it in Chromium. It is one file and needs no
server.

## Use

Pick something from **Samples**, or open or drop an SVG. Click the canvas once, then use the keyboard:

| Key       | Action              | Key             | Action             |
| --------- | ------------------- | --------------- | ------------------ |
| `1`       | Select              | `Z` / `Shift+Z` | undo / redo        |
| `2`       | Node                | `F`             | fit the canvas     |
| `3`       | Pan                 | `G`             | grid               |
| `4` / `5` | rectangle / ellipse | `T`             | Mandala            |
| `P`       | Pen                 | `E`             | export an SVG copy |
| `S` / `A` | Inspector / Layers  | `?`             | all shortcuts      |

Hermes keeps some combinations such as `Ctrl+Z` for itself. The
[plugin README](hermes-plugin/README.md#shortcuts) lists what to use instead.

| Save as                       | Keeps                                                         |
| ----------------------------- | ------------------------------------------------------------- |
| SVG (`E`)                     | artwork and physical size, but not the editor's mandala links |
| Project (`Ctrl+S` or `Cmd+S`) | everything, for further editing                               |

Neither overwrites the file you opened.

![Editing the seed of a linked mandala changes every copy](hermes-plugin/docs/assets/mandala-seed.png)

## Settings

Press `,` in the editor.

| Setting                      | What it changes                                                     |
| ---------------------------- | ------------------------------------------------------------------- |
| Theme and panel opacity      | the workspace, never your artwork                                   |
| Reopen last artwork on start | whether the editor keeps your last artwork in the browser's storage |

## How it works

```mermaid
flowchart LR
  S["src/<br/>one Svelte editor"] --> B["pyrakmon-browser.html<br/>works from disk"]
  S --> H["hermes-plugin/<br/>page in Hermes Desktop"]
  F["SVG"] --> S
  S --> E["SVG, same physical size"]
```

Geometry and units are independent of the interface and of Hermes, so both builds export the same file. Module notes:
[canvas](src/canvas/README.md), [document](src/document/README.md), [geometry](src/geometry/README.md),
[inspector](src/inspector/README.md), [file workflows](src/file-workflows/README.md).

## Safety and privacy

- No network access, telemetry, shell commands or credentials.
- The editor reads only files you open, drop or paste. The browser version lists installed fonts only after you ask and the browser agrees. Exports are ordinary downloads.
- Opened artwork is reduced to an allowed set of elements and attributes. Its IDs get a prefix in the page, so that a
  file cannot stand in for parts of Hermes. Foreign styles are read in a temporary sandboxed frame that runs no scripts
  and loads nothing.
- Preferences, swatches and the last artwork stay in the browser's `localStorage`, also after you remove the plugin.
  `sessionStorage` holds a second copy of the artwork, so that each window reopens its own, until that window closes.
- To keep no artwork in either, turn off **Reopen last artwork on start**.

## Limits and troubleshooting

- **Pyrakmon does not control lasers.** It suggests no power or speed and exports no G-code. The preview covers linear XY
  moves and stops at the first command it does not know.
- Tested on Linux only, with Chromium and Hermes Desktop 1.1.1.
- Undo history ends when you reload or leave the page. The artwork stays.
- A new tab opens the artwork that was edited last in any tab.
- Added text is an outline and cannot be retyped. Hermes Desktop blocks installed fonts, so use a font file there.
- Boolean operations take 2 to 32 closed shapes with a solid fill or outline. Expand Stroke handles straight paths,
  circles and circular arcs.

![Laser Prep: a read-only toolpath preview](hermes-plugin/docs/assets/laser-prep.png)

## Documentation

| Document                                               | Read this when you want to                                |
| ------------------------------------------------------ | --------------------------------------------------------- |
| [Plugin README](hermes-plugin/README.md)               | use Pyrakmon in Hermes: shortcuts, data access, upgrading |
| [Editor UX](docs/EDITOR-UX.md)                         | see the interaction rules and how editing was refined     |
| [Project status](docs/NEXT-MILESTONE.md)               | see what is done, next and untested                       |
| [Releases](https://github.com/Senci/pyrakmon/releases) | see what changed                                          |

## Development

Needs [Bun](https://bun.sh) and Node.js. The full check also needs Chromium and [Trivy](https://trivy.dev) on `PATH`.

```sh
bun install --frozen-lockfile
bun run build                            # then open build/pyrakmon/browser/index.html
bun run check:quality                    # types, lint, format, unit and browser tests, security scan
bash scripts/rebuild-hermes-plugin.sh    # src -> hermes-plugin/desktop/plugin.js
```

Commit the source and the rebuilt bundle together: CI fails if they differ.

To test the plugin in an unmodified Hermes Desktop, with an isolated home and a private display:

```sh
bash scripts/with-private-display.sh node spikes/svelte-host/check-package.mjs <hermes-agent>/apps/desktop [screenshot-dir]
```

It needs a built Hermes Desktop checkout with Electron and Playwright, and Xvfb. The editor that came before the Svelte
version is in `prototype/`. Its SVG and G-code readers are still part of every build, through `scripts/svg-core.mjs`;
`bash scripts/check-prototype.sh` tests it.

## The family

Seven projects for [Hermes Agent](https://github.com/NousResearch/hermes-agent), one purple aesthetic.

| Project                                                        | What it does                                         |
| -------------------------------------------------------------- | ---------------------------------------------------- |
| [Kanban Graph](https://github.com/Senci/hermes-kanban-graph)   | Live dependency graph of your kanban boards          |
| [Logbuch](https://github.com/Senci/hermes-logbuch)             | Your sessions, ranked by value, with a weekly digest |
| [Mergeable](https://github.com/Senci/hermes-mergeable)         | GitLab merge requests and Renovate audits            |
| [Lavish Status](https://github.com/Senci/hermes-lavish-status) | Status bar badge for reviews that wait on you        |
| [Epeios](https://github.com/Senci/hermes-epeios)               | Turns ideas into tested Svelte apps                  |
| **Pyrakmon** (you are here)                                    | SVG drawing and laser preparation                    |
| [Hygieia](https://github.com/Senci/hygieia)                    | Audits and trims a Hermes setup                      |

## Star history

<a href="https://star-history.com/#Senci/pyrakmon&Date">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/svg?repos=Senci/pyrakmon&type=Date&theme=dark">
    <img alt="Star history of Pyrakmon" src="https://api.star-history.com/svg?repos=Senci/pyrakmon&type=Date">
  </picture>
</a>

## License

[MIT](LICENSE). Third-party notices are kept in `src/geometry/`, `src/swatches/`, `src/text/` and `src/ui/`.
