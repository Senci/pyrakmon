import type { ElementPath } from "../document/selection";
import { unlinkChangedPaint } from "../swatches/global";
import {
  exportSVG,
  nodeAt,
  parseSVG,
  patternPath,
  refreshMandala,
  validateMandala,
  type MandalaOptions,
} from "../document/svg";

const geometry: Readonly<Record<string, string>> = {
  svg: "width height viewBox preserveAspectRatio",
  g: "",
  rect: "x y width height rx ry",
  circle: "cx cy r",
  ellipse: "cx cy rx ry",
  line: "x1 y1 x2 y2",
  polyline: "points",
  polygon: "points",
  path: "d",
};

export function propertyFields(node: SVGElement) {
  const keys = geometry[node.localName];
  if (keys === undefined) return [];
  return [keys, node.localName === "svg" ? "" : "id fill stroke transform"]
    .join(" ")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
}

export function exactPropertyKey(
  event: KeyboardEvent & { currentTarget: HTMLInputElement },
  original: string,
  commit: (value: string) => boolean,
) {
  if (event.isComposing || (event.key !== "Enter" && event.key !== "Escape"))
    return;
  event.preventDefault();
  event.stopPropagation();
  const input = event.currentTarget;
  if (event.key === "Escape" || !commit(input.value)) input.value = original;
}

export function patternAt(root: SVGSVGElement, path: ElementPath) {
  const group = patternPath(root, path);
  if (!group) return null;
  const metadata = nodeAt(root, group)?.getAttribute("data-vs-mandala");
  if (!metadata) return null;
  // Private metadata only exists on internally generated, trusted snapshots.
  const options = JSON.parse(metadata) as MandalaOptions;
  validateMandala(options);
  return { group, seed: [...group, 0, 0], options };
}

export function isLocked(root: SVGSVGElement, path: ElementPath): boolean {
  const group = patternPath(root, path);
  // The linked group can own presentation attributes. Wrappers and generated instances cannot.
  return (
    !!group &&
    path.length > group.length &&
    (path.length === group.length + 1 || path[group.length] !== 0)
  );
}

export function inheritedStroke(node: SVGElement) {
  let current: Element | null = node;
  while (current && !current.hasAttribute("stroke-width"))
    current = current.parentElement;
  const text = current?.getAttribute("stroke-width")?.trim() || "1";
  const number = Number.parseFloat(text);
  const unit =
    text.match(/^[-+]?(?:\d*\.\d+|\d+\.?)(?:e[-+]?\d+)?\s*([a-z%]+)$/i)?.[1] ??
    "";
  return { width: Number.isFinite(number) ? Math.max(0, number) : 1, unit };
}

/** Set the same attributes on each path, or throw without changing anything. */
export function changeProperties(
  root: SVGSVGElement,
  paths: readonly ElementPath[],
  fields: readonly (readonly [string, string])[],
) {
  const next = root.cloneNode(true) as SVGSVGElement;
  const patterns = new Map<string, NonNullable<ReturnType<typeof patternAt>>>();
  let changed = false;
  for (const path of paths) {
    const node = nodeAt(next, path);
    if (!node || isLocked(root, path))
      throw Error("Generated copy: edit the linked seed instead.");
    let touched = false;
    for (const [key, value] of fields) {
      if (value !== (node.getAttribute(key) ?? "")) {
        if (value.trim()) node.setAttribute(key, value);
        else node.removeAttribute(key);
        touched = true;
      }
      const before = node.attributes.length;
      unlinkChangedPaint(node, key);
      touched ||= node.attributes.length !== before;
    }
    if (!touched) continue;
    changed = true;
    const linked = patternAt(next, path);
    if (linked && path.length >= linked.seed.length)
      patterns.set(linked.group.join("."), linked);
  }
  if (!changed) return root;
  for (const { group, options } of patterns.values())
    refreshMandala(next, group, options);
  // Validate the edited SVG without losing the private linking metadata.
  parseSVG(exportSVG(next));
  return next;
}
