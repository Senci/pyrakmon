import type { ElementPath } from "../document/selection";
import { nodeAt } from "../document/svg";
import {
  curveExtent,
  outlineOf,
  transformCurve,
  type Extent,
} from "../geometry/outline";
import { graphics, inverse, project, rounded, type Point } from "./scene";

export const gridStep = 10;
export type LayoutOperation =
  | "left"
  | "center"
  | "right"
  | "top"
  | "middle"
  | "bottom"
  | "horizontal"
  | "vertical";

/** Page-axis box in user units, relative to the artboard corner. */
export type SelectionBounds = Readonly<{
  x: number;
  y: number;
  width: number;
  height: number;
}>;

type Bounds = Extent;

/**
 * Tight page-axis boxes around the visible outlines, excluding strokes, effects
 * and editor overlays. A rotated local box would be larger than its shape.
 */
export function artworkBounds(
  root: SVGSVGElement,
  paths: readonly ElementPath[],
) {
  const fromScreen = inverse(root);
  if (!fromScreen) return null;
  const bounds: Bounds[] = [];
  for (const path of paths) {
    const node = graphics(root, path);
    if (!node?.checkVisibility()) return null;
    const leaves =
      node instanceof SVGGeometryElement
        ? [node]
        : Array.from(
            node.querySelectorAll<SVGGeometryElement>(
              "path,rect,circle,ellipse,line,polyline,polygon",
            ),
          );
    const boxes: Bounds[] = [];
    for (const leaf of leaves) {
      const toScreen = leaf.getScreenCTM();
      if (!toScreen || (leaf !== node && !leaf.checkVisibility())) continue;
      const box = leafBounds(leaf, fromScreen.multiply(toScreen));
      if (box && Object.values(box).every(Number.isFinite)) boxes.push(box);
    }
    if (!boxes.length) return null;
    bounds.push(envelope(boxes));
  }
  return bounds;
}

function leafBounds(leaf: SVGGeometryElement, matrix: DOMMatrixReadOnly) {
  const { a, b, c, d } = matrix;
  const tilt = 1e-9 * Math.max(...[a, b, c, d].map(Math.abs));
  const upright =
    Math.max(Math.abs(b), Math.abs(c)) <= tilt ||
    Math.max(Math.abs(a), Math.abs(d)) <= tilt;
  const curve = upright ? null : outlineOf(leaf);
  if (curve) return curveExtent(transformCurve(curve, matrix));
  const box = leaf.getBBox();
  return envelope(
    [
      [box.x, box.y],
      [box.x + box.width, box.y],
      [box.x, box.y + box.height],
      [box.x + box.width, box.y + box.height],
    ].map(([x, y]) => {
      const p = project(matrix, { x, y });
      return { left: p.x, right: p.x, top: p.y, bottom: p.y };
    }),
  );
}

export function envelope(boxes: readonly Bounds[]): Bounds {
  return {
    left: Math.min(...boxes.map((b) => b.left)),
    top: Math.min(...boxes.map((b) => b.top)),
    right: Math.max(...boxes.map((b) => b.right)),
    bottom: Math.max(...boxes.map((b) => b.bottom)),
  };
}

export function layoutOffsets(
  boxes: readonly Bounds[],
  operation: LayoutOperation,
) {
  const horizontal = ["left", "center", "right", "horizontal"].includes(
    operation,
  );
  const [start, end] = horizontal
    ? (["left", "right"] as const)
    : (["top", "bottom"] as const);
  const point = (delta: number): Point =>
    horizontal ? { x: delta, y: 0 } : { x: 0, y: delta };
  if (operation === "horizontal" || operation === "vertical") {
    const sorted = boxes
      .map((box, i) => ({ box, i }))
      .sort((a, b) => a.box[start] - b.box[start] || a.box[end] - b.box[end]);
    const first = sorted[0].box,
      last = sorted[sorted.length - 1].box;
    const size = (box: Bounds) => box[end] - box[start];
    const gap =
      (last[end] -
        first[start] -
        boxes.reduce((sum, box) => sum + size(box), 0)) /
      (boxes.length - 1);
    if (rounded(gap) < 0) return null;
    const offsets = boxes.map(() => point(0));
    let next = first[end] + gap;
    for (const { box, i } of sorted.slice(1, -1)) {
      offsets[i] = point(next - box[start]);
      next += size(box) + gap;
    }
    return offsets;
  }
  const edge = (box: Bounds) =>
    operation === "center" || operation === "middle"
      ? (box[start] + box[end]) / 2
      : box[operation];
  const reference = edge(envelope(boxes));
  return boxes.map((box) => point(reference - edge(box)));
}

export function snapPoint(point: Point, origin: Point): Point {
  const snap = (value: number, start: number) =>
    start + Math.round((value - start) / gridStep) * gridStep;
  return { x: snap(point.x, origin.x), y: snap(point.y, origin.y) };
}

const generated =
  /^(translate|matrix)\(([-\d.e]+(?: [-\d.e]+){1,5})\)(?: (?=\S)|$)/;

/**
 * Prepend a parent-space transform. Folds into a leading transform of the same
 * kind, so repeated edits don't grow the list; the authored rest stays literal.
 */
export function prependTransform(
  root: SVGSVGElement,
  path: ElementPath,
  map: DOMMatrixReadOnly,
) {
  const node = nodeAt(root, path);
  if (!node) return false;
  const existing = node.getAttribute("transform")?.trim() ?? "";
  const plain = (m: DOMMatrixReadOnly) =>
    [m.a - 1, m.b, m.c, m.d - 1].every((value) => !rounded(value));
  const empty = (m: DOMMatrixReadOnly) =>
    plain(m) && !rounded(m.e) && !rounded(m.f);
  if (empty(map)) return false;
  let next = map,
    rest = existing;
  const lead = existing.match(generated);
  const numbers = lead?.[2].split(" ").map(Number) ?? [];
  if (
    lead &&
    numbers.every(Number.isFinite) &&
    (lead[1] === "matrix"
      ? numbers.length === 6
      : numbers.length === 2 && plain(map))
  ) {
    next = map.multiply(
      new DOMMatrix(
        lead[1] === "matrix" ? numbers : [1, 0, 0, 1, numbers[0], numbers[1]],
      ),
    );
    rest = existing.slice(lead[0].length);
  }
  const own = empty(next)
    ? ""
    : plain(next)
      ? `translate(${rounded(next.e)} ${rounded(next.f)})`
      : `matrix(${[next.a, next.b, next.c, next.d, next.e, next.f].map(rounded).join(" ")})`;
  const value = [own, rest].filter(Boolean).join(" ");
  if (value) node.setAttribute("transform", value);
  else node.removeAttribute("transform");
  return true;
}

export function translate(
  root: SVGSVGElement,
  path: ElementPath,
  delta: Point,
) {
  return prependTransform(
    root,
    path,
    new DOMMatrix([1, 0, 0, 1, delta.x, delta.y]),
  );
}
