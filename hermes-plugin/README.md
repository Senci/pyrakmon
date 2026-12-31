# Pyrakmon for Hermes Desktop

![Pyrakmon: SVG drawing in Hermes Desktop](docs/assets/cover.png)

An SVG drawing and laser-preparation workspace in the Hermes Desktop sidebar. Draw and edit shapes, text, gradients, Bézier paths and linked mandalas in real units, open SVGs from Inkscape or Illustrator, then export a clean SVG at the same physical size.

![The editor with the Curled Interlace sample](docs/assets/editor.png)

![Editing the seed of a linked mandala changes every copy](docs/assets/mandala-seed.png)

![Laser Prep: a read-only toolpath preview](docs/assets/laser-prep.png)

## Install

Requires Hermes 1.1.1 or later with the Desktop app.

From the Hermes catalog, once listed:

```sh
hermes plugins install pyrakmon --enable
```

From Git:

```sh
hermes plugins install "https://github.com/Senci/pyrakmon.git#hermes-plugin" --enable
```

Then open **Capabilities → Plugins**, switch **Pyrakmon** on, and choose **Pyrakmon** in the sidebar.

### Upgrading from 1.0.0

The plugin id changed from `pyrakmon-svelte` to `pyrakmon`. Hermes treats them as two plugins, so remove the old folder, `desktop-plugins/pyrakmon-svelte` in your Hermes home (normally `~/.hermes`), to avoid a second sidebar entry. Editor preferences carry over.

## Shortcuts

Click the canvas first; single-key shortcuts then go to the editor, also when it is open beside a chat. Press `?` for the full list.

Hermes keeps some key combinations for itself. Unless you rebind them in Hermes, use these instead:

| Action | Taken by Hermes | Use |
| --- | --- | --- |
| Undo | Ctrl/Cmd+Z | `Z` or the Undo button |
| Redo | Ctrl/Cmd+Shift+Z | `Shift+Z` or the Redo button |
| Group, Duplicate | Ctrl/Cmd+G, Ctrl/Cmd+D | Right-click the selection |
| Bring to front, Send to back | Ctrl/Cmd+Shift+] and [ | Right-click the selection |
| Bring forward, Send backward (macOS) | Cmd+] and [ | Right-click the selection |

## What it can access

- **Network:** none. No telemetry, update checks or remote assets.
- **Files:** only files you open, drop or paste. Exports and projects are ordinary downloads; originals are never overwritten.
- **Clipboard:** only when you copy, cut or paste in the editor.
- **Opened SVG files:** reduced to an allowed set of elements and attributes before they are shown. Their IDs get a prefix in the page, so a file cannot stand in for parts of Hermes. Foreign styles are read in a temporary sandboxed frame that runs no scripts and loads nothing.
- **Fonts:** a font file is read for its plain outlines only. SVG images and color layers inside it are ignored.
- **Persistent storage:** preferences, colors, swatches and your last artwork, in the app's `localStorage` under `pyrakmon.*`. Removing the plugin does not delete them.
- **Session storage:** a second copy of the last artwork in `sessionStorage`, so that each window reopens its own after a reload. It ends when the window closes.
- **Keeping no artwork:** turn off **Settings → Reopen last artwork on start**. This also deletes both copies.
- **Shell, credentials, agent:** none. The Python half registers no tools or hooks.

It uses only the public plugin SDK. `desktop/plugin.js` is readable, built from the source in this repository, and contains no WebAssembly or other compiled code. The optional CMYK build described in the project docs is not part of this plugin.

## Limits

- Laser Prep previews SVG and G-code read-only. It does not connect to or control a machine, suggest power or speed, or export G-code.
- Undo history ends when you leave the page; the artwork stays.
- A new window opens the artwork that was edited last in any window.
- Text needs a TTF, OTF or WOFF font file, because Hermes Desktop blocks access to installed fonts. It is added as an outline and cannot be retyped.

Source, build instructions and tests: [github.com/Senci/pyrakmon](https://github.com/Senci/pyrakmon). [MIT licensed](LICENSE).
