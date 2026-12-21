export const tools = [
  ["select", "Select tool", "mouse-pointer-2", "1"],
  ["node", "Node tool", "spline", "2"],
  ["hand", "Pan tool", "hand", "3"],
  ["rect", "Draw rectangle", "square", "4"],
  ["ellipse", "Draw ellipse", "circle", "5"],
] as const;

// Entries drive both dispatch and the Guide. Aliases intentionally stay out of the Guide.
const rows = [
  ...tools.map(([id, name, , key]) => ["Tools", key, name, id, [key]] as const),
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
  ["Curves", "C", "Corner node", "corner", ["c"]],
  ["Curves", "Shift C", "Smooth node", "smooth", ["shift+c"]],
  ["Curves", "Shift B", "Symmetric handles", "symmetric", ["shift+b"]],
  ["Curves", "B", "Open / close subpath", "toggle", ["b"]],
  ["Curves", "X", "Delete node", "delete", ["x"]],
  ["Curves", "Arrows", "Nudge active node (Shift: ×10)", "nudge", []],
  ["Edit", "Z / Ctrl Z", "Undo", "undo", ["z", "mod+z"]],
  ["Edit", "Ctrl G", "Group selection", "group", ["mod+g"]],
  ["Edit", "R", "Open Repeat", "repeat", ["r", "p"]],
  ["Edit", "T", "Open Mandala", "mandala", ["t", "m"]],
  ["Edit", "Enter", "Apply Repeat when panel is open", "apply", ["Enter"]],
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
        keys: command === "group" && isMac() ? "Cmd G" : keys,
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

export function shortcut(event: KeyboardEvent, stage: boolean) {
  const target = event.target instanceof Element ? event.target : null;
  if (
    event.defaultPrevented ||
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
    if (event.shiftKey) return;
    if (key === "z") return bindings.get("mod+z");
    if (
      key === "g" &&
      (isMac()
        ? event.metaKey && !event.ctrlKey
        : event.ctrlKey && !event.metaKey)
    )
      return bindings.get("mod+g");
    return;
  }
  if (event.code === "Space") return stage ? "space" : undefined;
  if (key === "Enter" && target?.closest('button, a[href], [role="button"]'))
    return;
  if (Object.hasOwn(arrows, key)) return stage ? "nudge" : undefined;
  return bindings.get(
    event.shiftKey && /^[a-z]$/.test(key) ? `shift+${key}` : key,
  );
}
