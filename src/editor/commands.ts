import type { ObjectEdit } from "../document/object-edits";

export const tools = [
  ["select", "Select tool", "mouse-pointer-2", "1"],
  ["node", "Node tool", "spline", "2"],
  ["hand", "Pan tool", "hand", "3"],
  ["rect", "Draw rectangle", "square", "4"],
  ["ellipse", "Draw ellipse", "circle", "5"],
  ["pen", "Pen Tool", "pen-tool", "P"],
] as const;

export const objectCommands = [
  ["duplicate", "Duplicate", "D", "mod+d"],
  ["ungroup", "Ungroup", "Shift G", "mod+shift+g"],
  ["forward", "Bring forward", "]", "mod+]"],
  ["backward", "Send backward", "[", "mod+["],
  ["front", "Bring to front", "Shift ]", "mod+shift+]"],
  ["back", "Send to back", "Shift [", "mod+shift+["],
] as const satisfies readonly [ObjectEdit, string, string, string][];

export const modLabel = isMac() ? "Cmd" : "Ctrl";

// Entries drive both dispatch and the Guide. Aliases intentionally stay out of the Guide.
const rows = [
  ...tools.map(
    ([id, name, , key]) =>
      ["Tools", key, name, id, [key.toLowerCase()]] as const,
  ),
  ["Tools", "Shift T", "Add text", "text", ["shift+t"]],
  ["Navigate", "Q / W", "Previous / next object or node", "step", ["q", "w"]],
  [
    "Navigate",
    "Shift Q/W",
    "Previous / next object",
    "stepObject",
    ["shift+q", "shift+w"],
  ],
  ["Navigate", "A", "Toggle Layers", "layers", ["a", "l"]],
  ["Navigate", "S", "Toggle Inspector", "inspector", ["s", "i"]],
  ["Navigate", "Esc", "Cancel gesture or clear selection", "clear", ["Escape"]],
  [
    "Navigate",
    `${modLabel} A`,
    "Select all objects or nodes",
    "selectAll",
    ["mod+a"],
  ],
  ["Curves", "C", "Corner node", "corner", ["c"]],
  ["Curves", "Shift C", "Smooth node", "smooth", ["shift+c"]],
  ["Curves", "Shift B", "Symmetric handles", "symmetric", ["shift+b"]],
  ["Curves", "B", "Open / close subpath", "toggle", ["b"]],
  ["Curves", "X", "Delete node", "delete", ["x"]],
  ["Edit", `Z / ${modLabel} Z`, "Undo", "undo", ["z", "mod+z"]],
  [
    "Edit",
    `Shift Z / ${modLabel} Shift Z`,
    "Redo",
    "redo",
    ["shift+z", "mod+shift+z", "mod+y"],
  ],
  ["Edit", "F2", "Rename selection", "rename", ["F2"]],
  ["Edit", "Shift H", "Hide / show selection", "hide", ["shift+h"]],
  ["Edit", "Arrows", "Nudge selection or nodes (Shift: ×10)", "nudge", []],
  [
    "Edit",
    `${modLabel} C / X / V`,
    "Copy, cut or paste as SVG",
    "clipboard",
    [],
  ],
  ["Edit", `${modLabel} G`, "Group selection", "group", ["mod+g"]],
  ...objectCommands.map(
    ([id, name, keys, binding]) =>
      ["Edit", `${modLabel} ${keys}`, name, id, [binding]] as const,
  ),
  ["Edit", "R", "Open Repeat", "repeat", ["r"]],
  ["Edit", "T", "Open Mandala", "mandala", ["t", "m"]],
  [
    "Edit",
    "Enter",
    "Finish an open Pen path or apply Repeat",
    "apply",
    ["Enter"],
  ],
  [
    "Canvas",
    "Space + drag",
    "Move selection, or pan when nothing is selected",
    "space",
    ["Space"],
  ],
  ["Canvas", "+ / −", "Zoom in / out", "zoom", ["+", "=", "-"]],
  ["Canvas", "F", "Fit canvas", "fit", ["f", "0"]],
  ["Canvas", "G", "Toggle grid", "grid", ["g"]],
  ["Files & help", "Shift E", "Open SVG", "open", ["shift+e", "u"]],
  ["Files & help", "E", "Export SVG copy", "export", ["e"]],
  ["Files & help", `${modLabel} S`, "Save editable project", "save", ["mod+s"]],
  ["Files & help", "D", "Document size", "size", ["d"]],
  ["Files & help", "Shift G", "Laser Prep", "laser", ["shift+g", "k"]],
  ["Files & help", ",", "Settings", "settings", [","]],
  ["Files & help", "?", "Toggle Guide", "guide", ["?"]],
] as const;
export const guideGroups = [...new Set(rows.map(([group]) => group))].map(
  (group) => ({
    group,
    entries: rows
      .filter((row) => row[0] === group)
      .map(([, keys, label, command]) => ({
        keys,
        label,
        command,
      })),
  }),
);
type Command = (typeof rows)[number][3];
const bindings = new Map<string, Command>();
for (const [, , , command, keys] of rows)
  for (const key of keys) bindings.set(key, command);
for (const [key, command] of [
  ["v", "select"],
  ["n", "node"],
  ["h", "hand"],
  ["o", "ellipse"],
] as const)
  bindings.set(key, command);

export const arrows = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
} as const;

function isMac() {
  return typeof navigator !== "undefined" && /^Mac/.test(navigator.platform);
}

// Hermes 1.1.1 runs its own action for these chords by default, wherever focus is.
const menu = "Right-click";
export const hostAlternatives: Partial<Record<Command, string>> = {
  undo: "Z",
  redo: "Shift Z",
  group: menu,
  duplicate: menu,
  front: menu,
  back: menu,
  ...(isMac() && { forward: menu, backward: menu }),
};

export function shortcut(
  event: KeyboardEvent,
  stage: boolean,
  yielded = false,
) {
  const target = event.target instanceof Element ? event.target : null;
  if (
    (event.defaultPrevented && !yielded) ||
    event.isComposing ||
    event.altKey ||
    target?.closest(
      'input, select, textarea, [role="textbox"], dialog, [role="dialog"]',
    ) ||
    (target instanceof HTMLElement && target.isContentEditable)
  )
    return;
  const key = event.key.length === 1 ? event.key.toLowerCase() : event.key;
  if (event.ctrlKey || event.metaKey) {
    if (key === "z" && !event.shiftKey) return bindings.get("mod+z");
    if (
      isMac()
        ? !event.metaKey || event.ctrlKey
        : !event.ctrlKey || event.metaKey
    )
      return;
    const bracket =
      event.code === "BracketLeft"
        ? "["
        : event.code === "BracketRight"
          ? "]"
          : key;
    return bindings.get(`mod+${event.shiftKey ? "shift+" : ""}${bracket}`);
  }
  if (event.code === "Space") return stage ? "space" : undefined;
  if (
    key === "Enter" &&
    target?.closest('button, summary, a[href], [role="button"]')
  )
    return;
  if (Object.hasOwn(arrows, key)) return stage ? "nudge" : undefined;
  return bindings.get(
    event.shiftKey && /^[a-z]$/.test(key) ? `shift+${key}` : key,
  );
}
