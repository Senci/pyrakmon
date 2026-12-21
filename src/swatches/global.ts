import type { PaintTarget } from "./paint";
import type { Palette, Swatch } from "./palettes";

export const bindingAttrs = {
  fill: "data-vs-global-fill",
  stroke: "data-vs-global-stroke",
} as const;
const targets = ["fill", "stroke"] as const;
const selector = targets.map((target) => `[${bindingAttrs[target]}]`).join(",");
const shapes = new Set([
  "rect",
  "circle",
  "ellipse",
  "line",
  "polyline",
  "polygon",
  "path",
]);
type Binding = readonly [palette: string, swatch: string];
export type PaletteRename = Readonly<{
  palette: string;
  swatch?: string;
  name: string;
}>;

export function canBindPaint(node: Element | undefined): node is Element {
  return (
    !!node &&
    shapes.has(node.localName) &&
    !node.closest("[data-vs-mandala], [data-vs-instance]")
  );
}

export function readBinding(
  node: Element | undefined,
  target: PaintTarget,
): Binding | null {
  const raw = node?.getAttribute(bindingAttrs[target]);
  if (raw == null) return null;
  if (raw.length <= 1024) {
    const value: unknown = JSON.parse(raw);
    if (
      Array.isArray(value) &&
      value.length === 2 &&
      value.every((part) => typeof part === "string")
    )
      return [value[0], value[1]];
  }
  throw Error("Invalid project global paint binding.");
}

export function bindPaint(
  node: Element,
  target: PaintTarget,
  palette: string,
  swatch: Swatch,
) {
  node.setAttribute(
    bindingAttrs[target],
    JSON.stringify([palette, swatch.name]),
  );
  node.setAttribute(target, swatch.hex);
  node.setAttribute(`${target}-opacity`, String(swatch.alpha));
}

function findSwatch(palettes: readonly Palette[], [palette, swatch]: Binding) {
  return palettes
    .find((item) => item.name === palette)
    ?.swatches.find((item) => item.name === swatch);
}

export function hasPaletteBindings(root: SVGSVGElement, palette: string) {
  return Array.from(root.querySelectorAll(selector)).some((node) =>
    targets.some((target) => readBinding(node, target)?.[0] === palette),
  );
}

export function validateBindings(
  root: SVGSVGElement,
  palettes: readonly Palette[],
) {
  for (const node of [root, ...root.querySelectorAll(selector)]) {
    for (const target of targets) {
      const binding = readBinding(node, target);
      if (!binding) continue;
      const swatch = findSwatch(palettes, binding);
      if (
        !canBindPaint(node) ||
        !swatch ||
        node.getAttribute(target) !== swatch.hex ||
        node.getAttribute(`${target}-opacity`) !== String(swatch.alpha)
      )
        throw Error(
          "Invalid project global paint reference or resolved color.",
        );
    }
  }
}

/** A deleted swatch leaves its last resolved paint, but no dangling reference. */
export function updateBindings(
  root: SVGSVGElement,
  palettes: readonly Palette[],
  rename?: PaletteRename,
) {
  for (const node of root.querySelectorAll(selector)) {
    for (const target of targets) {
      const binding = readBinding(node, target);
      if (!binding) continue;
      let [palette, name] = binding;
      if (rename?.palette === palette) {
        if (rename.swatch === undefined) palette = rename.name;
        else if (rename.swatch === name) name = rename.name;
      }
      const swatch = findSwatch(palettes, [palette, name]);
      if (swatch) bindPaint(node, target, palette, swatch);
      else node.removeAttribute(bindingAttrs[target]);
    }
  }
}

export function unlinkChangedPaint(node: Element, key: string) {
  const target = targets.find(
    (target) => key === target || key === `${target}-opacity`,
  );
  if (target) node.removeAttribute(bindingAttrs[target]);
}
