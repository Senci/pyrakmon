import { artworkBounds } from "../canvas/precision";
import { editable } from "../canvas/scene";
import type { ElementPath } from "../document/selection";
import { artBox, curveText, unitsPx } from "../document/svg";
import { unitSize } from "../document/units";
import { curveExtent, outlineOf, transformCurve } from "../geometry/outline";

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

/**
 * Outline length after transforms. Chromium flattens curves to a fixed tolerance
 * in user units, so small holes would measure short: measure them enlarged.
 */
function outlineLength(shape: SVGGeometryElement, toArt: DOMMatrixReadOnly) {
  const curve = outlineOf(shape);
  if (!curve) return shape.getTotalLength() * Math.hypot(toArt.a, toArt.b);
  const placed = transformCurve(curve, toArt);
  const box = curveExtent(placed);
  const size = box && Math.max(box.right - box.left, box.bottom - box.top);
  if (!size) return 0;
  const factor = 10_000 / size;
  const node = document.createElementNS("http://www.w3.org/2000/svg", "path");
  node.setAttribute(
    "d",
    curveText(
      transformCurve(placed, {
        a: factor,
        b: 0,
        c: 0,
        d: factor,
        // Near the origin, where coordinates keep their precision.
        e: -box.left * factor,
        f: -box.top * factor,
      }),
    ),
  );
  return node.getTotalLength() / factor;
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
  // Percentages follow the viewBox, so an implied one has to be explicit here.
  art.setAttribute("viewBox", artBox(root).join(" "));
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
        Number.parseFloat(style.strokeOpacity) > 0 &&
        !/^rgba\(.*, 0\)$/.test(style.stroke);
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
