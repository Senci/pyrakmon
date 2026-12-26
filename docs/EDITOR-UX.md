# Editor UX pass

**Goal:** Make Pyrakmon’s everyday editing feel direct and predictable. Use real pointer sessions and screenshots to find the biggest friction, fix and regression-test it, and stop when the core flows pass at desktop and split-pane sizes with no known work-stopping issue—or a concrete blocker is recorded.

## Worklist

- [x] Make Space-drag move selected objects, keep empty-selection pan, and add directional resize and rotation cursors.
- [x] Enable proportional and centered resize, including flips past zero.
- [x] Replace Apply Properties with direct, individually undoable edits. Organize everyday controls separately from raw SVG attributes.
- [x] Add Group on Ctrl/Cmd+G, click-through into selected groups, and precise forgiving hit testing for thin strokes. Grouping preserves paint order by accepting adjacent siblings and leaves linked Mandalas intact. Exact hits take priority over the 3 CSS-pixel click tolerance; near-miss drags still draw a marquee.
- [x] Constrain movement to horizontal, vertical, or 45° with Shift, including Space-drag and Shift pressed midway through a gesture.
- [x] Dogfood selection, transforms, drawing, Node editing, and Inspector with real pointer and keyboard input at desktop and split-pane widths.
- [x] Run strict checks, production Chromium regressions and SVG export/Undo checks on the combined build. The installed plugin and original artwork were untouched.

## Screen audit findings

- **Compact artboard occlusion — fixed:** At 400×760 the Inspector docks below the canvas; at 700×760 it docks beside the canvas. Chromium confirmed that the selected petal remains reachable at both widths.
- **Fit scale — fixed:** The readout shows Fit at the default zoom and reports percentages relative to fit after zooming.
- **Medium · Linked Node targeting — fixed:** Clicking a generated petal now explains the redirect to the editable seed in the status bar. Chromium verified the message, linked geometry preview, and Undo.
- **Medium · Fill picker — fixed:** Named paint such as `tomato` now displays the matching swatch without rewriting the authored SVG value. Verified by Chromium.
- **Shift-drag from an unselected object — fixed:** Add the object to the selection and begin the constrained move in one gesture. Chromium checked committed geometry, an untouched sibling and one-step Undo at 400, 700 and 1280 px.
- **Shift-drawing — fixed:** Rectangle and Ellipse tools produce squares and circles with Shift, from preview through release. The production audit verified drawing, Inspector edits, byte-exact Undo and an SVG export/reopen at 400 and 1280 px.

## Object commands

- Right-click artwork or a Layers row, or press Shift+F10 with the canvas or row focused. The menu and Guide show the same editor shortcuts.
- **Duplicate** (Ctrl/Cmd+D) places a copy directly above each original at the same coordinates and selects the copies.
- **Ungroup** (Ctrl/Cmd+Shift+G) replaces one ordinary group with its children in the same paint order. Group opacity and other effects that would change the result are refused.
- **Bring forward / Send backward** (Ctrl/Cmd+] or [) move the selection by one sibling. Add Shift for **Bring to front / Send to back**. Stacking keeps the selected siblings in relative order, requires a common parent, and won't cross linked Mandala artwork.
- Each successful command takes one Undo step. Undo restores the original artwork and selection.
- Use **Redo** or Shift+Z in the focused editor to replay an edit, with object selection restored where available. In the browser, Ctrl/Cmd+Shift+Z also works. A new committed edit branches the history; previews and canceled edits do not.

## Everyday editing

- **Arrow keys** nudge objects by one SVG user unit, or ten with Shift. A run of nudges on one selection is a single Undo step.
- **Layers:** Ctrl/Cmd-click adds or removes a row, Shift-click selects a range. Arrow keys move between rows; Left and Right fold groups. F2 or a double-click renames an object. The eye button or Shift+H hides an object with `display="none"`; it stays in the file and in exports, and Select all skips it. The name is stored as the SVG `id`, so it survives export; spaces become hyphens and duplicates get a number.
- **Position and size** in the Inspector use the document’s unit, measured from the artboard corner to the shape outline without its stroke. Fields accept a decimal comma and other units (`1in`). They apply to one object or the whole selection, as do Rotate 90° and Flip. Resizing scales the stroke too, like the canvas handles.
- **Ctrl/Cmd+A** selects all top-level objects, or every node in Node mode.
- **Delete** and Ctrl/Cmd+X act on the selected artwork unless a text field or dialog has focus, so they also work right after clicking a button.
- **Ctrl/Cmd+C, X and V** use plain SVG text. Paste keeps position and physical size, also between documents with different scales. Copies of linked Mandalas become ordinary shapes; Cut refuses linked artwork.
- **Ctrl/Cmd+S** downloads the editable project. **Ctrl/Cmd+Y** also redoes.
- Fill, stroke, stroke width and swatches apply to the whole selection in one Undo step. Differing paint shows **Mixed**.
- The last committed artwork reopens after a reload or Hermes route change; Undo history does not. Turn this off under **Settings → Reopen last artwork on start**. If storage fails, the status line says so and the browser asks before closing.

## Opening SVG files

- Files already in the editor's subset open exactly as written.
- Other SVGs are converted: style sheets and inline styles become attributes, `use` copies become ordinary shapes, and editor metadata is dropped. The original file never changes.
- Content the editor can't keep, such as text, images, clipping, masks and filters, is listed in a dialog first. Gradients become one solid color, patterns gray. **Open without it** continues; **Cancel** leaves the current document alone.
- Linear and radial gradients are kept, in one `<defs>` without links between them. They move with their shapes and survive copy and paste. Shapes with a gradient cannot be combined with Boolean commands, and a gradient stroke cannot be expanded.
- Hidden layers stay in the file, hidden.
- Styles are resolved by the browser in an isolated frame that cannot load anything, then written as plain attributes.
- Scripts never run and external content is never loaded. The 1,500-element limit also applies after expansion.

## Text

- **Add text** (Shift+T) turns typed text into one ordinary outline, sized by the height of a capital letter in the document's unit. Later changes mean adding it again; the letters can't be retyped.
- Fonts come from the system, after the browser asks once, or from a TTF, OTF or WOFF file. Hermes Desktop denies access to installed fonts, so use a font file there.
- The browser places each letter, kerning included; `opentype.js` only supplies the outlines. Ligatures are off. Right-to-left and joined scripts, combining marks and letters missing from the font are refused rather than drawn wrong.

## Gradients

- **Gradient** under Fill or Stroke starts from the current color. Set linear or radial, the angle (0 is left to right, 90 top to bottom), and the color, position and opacity of each stop. Each change is one Undo step; choosing a plain color replaces the gradient.
- Editing changes only the selected objects, even when others share the gradient. Linked Mandala copies follow their seed.
- Imported gradients keep their own position and shape until the type or angle changes; such directions show **Custom**.

## Laser preflight

- Lists stroke colors with shape count and cut length in mm, because laser software assigns operations by color. **Select** picks every shape of one color. Lengths follow each outline once, without travel, passes or kerf; documents without a physical size show no length.
- Warns about objects reaching outside the artboard, open paths and exact duplicates. It never edits artwork.

## Interaction references

- Affinity Designer's [Transform panel](https://affinity.help/designer2/en-US.lproj/pages/Panels/transformPanel.html) and [Stroke panel](https://affinity.help/designer2/en-US.lproj/pages/Panels/strokePanel.html) put precise geometry and appearance controls next to the selection, separately from raw path attributes. Pyrakmon applies individual text edits on Enter or focus loss, cancels unfinished entries on Escape, and keeps one Undo step per edit.
- Affinity Studio's [editing shortcuts](https://www.affinity.studio/help/workspace-shortcuts-editing/) distinguish Shift movement/rotation constraints from Ctrl/Command centered resizing. The selection-dependent Space gesture is specific to Pyrakmon.
