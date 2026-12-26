import { artworkBounds } from "../canvas/precision";
import { editable } from "../canvas/scene";
import type { ElementPath } from "../document/selection";
import { artBox, curveText, parseCurve, unitsPx } from "../document/svg";
import { unitSize } from "../document/units";
import { shapePath } from "../geometry/svg-input";

export interface ColorGroup {
  /** Canonical #rrggbb, "gradient", or null for shapes without a visible stroke. */
  readonly color: string | null;
  readonly paths: readonly ElementPath[];
  readonly count: number;
  /** Outline length in mm; null without a physical document size. */
  readonly length: number | null;
}

export interface CutSummary {
  readonly colors: readonly ColorGroup[];
  readonly outside: readonly ElementPath[];
}

const shapes = "path,rect,circle,ellipse,line,polyline,polygon";

/** Length after transforms. Uneven scaling is measured along a fine polyline. */
function outlineLength(shape: SVGGeometryElement, toArt: DOMMatrixReadOnly) {
  const { node, factor } = enlarged(shape);
  const length = node.getTotalLength() / factor;
  if (!length) return 0;
  const { a, b, c, d } = toArt;
  const x = Math.hypot(a, b),
    y = Math.hypot(c, d);
  if (Math.abs(x - y) <= 1e-6 * x && Math.abs(a * c + b * d) <= 1e-6 * x * y)
    return length * x;
  const steps = Math.min(2000, Math.max(200, Math.ceil(length)));
  let total = 0,
    previous = node.getPointAtLength(0);
  const step = (length * factor) / steps;
  for (let i = 1; i <= steps; i++) {
    const point = node.getPointAtLength(step * i);
    const dx = point.x - previous.x,
      dy = point.y - previous.y;
    // Skip the pen-up jump between subpaths; it is longer than its arc length.
    if (Math.hypot(dx, dy) <= step * 1.001)
      total += Math.hypot(a * dx + c * dy, b * dx + d * dy);
    previous = point;
  }
  return total / factor;
}

/**
 * Chromium flattens curves to a fixed tolerance in user units, so small holes
 * measure visibly short. Measure an enlarged copy of the outline instead.
 */
function enlarged(shape: SVGGeometryElement) {
  const { width, height } = shape.getBBox();
  const size = Math.max(width, height);
  if (!size || /^(?:line|poly)/.test(shape.localName))
    return { node: shape, factor: 1 };
  const factor = 10_000 / size;
  try {
    const curve = parseCurve(shapePath(shape)).map(({ k, v }) => ({
      k,
      // An arc's rotation and flags don't scale.
      v: v.map((n, i) => (k === "A" && i > 1 && i < 5 ? n : n * factor)),
    }));
    const node = document.createElementNS("http://www.w3.org/2000/svg", "path");
    node.setAttribute("d", curveText(curve));
    return { node, factor };
  } catch {
    return { node: shape, factor: 1 }; // Such as lengths written with units.
  }
}

/** Measure a detached copy in a hidden, inert host; the artwork is never touched. */
export function summarizeCuts(root: SVGSVGElement, physical: boolean) {
  const host = document.createElement("div");
  host.inert = true;
  host.style.cssText =
    "position:fixed;inset:0 auto auto 0;width:1000px;visibility:hidden;pointer-events:none;contain:strict;height:1000px";
  const art = document.importNode(root, true);
  art.removeAttribute("id");
  for (const node of art.querySelectorAll("[id]")) node.removeAttribute("id");
  art.setAttribute("width", "1000");
  art.setAttribute("height", "1000");
  host.append(art);
  document.body.append(host);
  try {
    const groups = new Map<
      string | null,
      { paths: ElementPath[]; count: number; length: number }
    >();
    const outside: ElementPath[] = [];
    const perUser = unitSize(root) / unitsPx.mm;
    const [x, y, width, height] = artBox(root);
    const slack = 1e-4 * Math.max(width, height);
    const fromScreen = art.getScreenCTM()?.inverse();
    for (const node of art.querySelectorAll<SVGGeometryElement>(shapes)) {
      if (!node.checkVisibility()) continue;
      const path = pathOf(art, node);
      const screen = node.getScreenCTM();
      if (!fromScreen || !screen) continue;
      const style = getComputedStyle(node);
      const stroked =
        style.stroke !== "none" &&
        Number.parseFloat(style.strokeWidth) > 0 &&
        Number.parseFloat(style.strokeOpacity) > 0;
      if (!stroked && style.fill === "none") continue;
      const color = stroked
        ? style.stroke.startsWith("url(")
          ? "gradient"
          : hex(style.stroke)
        : null;
      const group = groups.get(color) ?? { paths: [], count: 0, length: 0 };
      groups.set(color, group);
      group.count++;
      group.length += outlineLength(node, fromScreen.multiply(screen));
      const target = selectable(root, path);
      if (target) add(group.paths, target);
      const [box] = artworkBounds(art, [path]) ?? [];
      if (
        target &&
        box &&
        (box.left < x - slack ||
          box.top < y - slack ||
          box.right > x + width + slack ||
          box.bottom > y + height + slack)
      )
        add(outside, target);
    }
    const colors = Array.from(groups, ([color, group]) => ({
      ...group,
      color,
      length: physical ? group.length * perUser : null,
    })).sort((a, b) => Number(!a.color) - Number(!b.color));
    return { colors, outside } satisfies CutSummary;
  } finally {
    host.remove();
  }
}

/** Generated Mandala copies can't be selected; point at their nearest editable owner. */
function selectable(root: SVGSVGElement, path: ElementPath) {
  for (let end = path.length; end; end--) {
    const candidate = path.slice(0, end);
    if (editable(root, candidate)) return candidate;
  }
  return null;
}

function add(paths: ElementPath[], path: ElementPath) {
  if (!paths.some((known) => known.join(".") === path.join(".")))
    paths.push(path);
}

function pathOf(root: Element, node: Element): ElementPath {
  const path: number[] = [];
  for (let n = node; n !== root; n = n.parentElement!)
    path.unshift(Array.from(n.parentElement!.children).indexOf(n));
  return path;
}

function hex(color: string) {
  const parts = color.match(/[\d.]+/g)?.slice(0, 3) ?? [];
  return `#${parts.map((part) => Math.round(Number(part)).toString(16).padStart(2, "0")).join("")}`;
}
