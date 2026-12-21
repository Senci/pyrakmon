import { difference, inverse, project, rounded, type Point } from "./scene";

export const resizeStops = [
  [0, 0],
  [1, 0],
  [1, 1],
  [0, 1],
  [0.5, 0],
  [1, 0.5],
  [0.5, 1],
  [0, 0.5],
] as const;
export const boxPoint = (box: DOMRect, ix: number, iy: number): Point => ({
  x: box.x + ix * box.width,
  y: box.y + iy * box.height,
});
export const corners = (box: DOMRect, map: DOMMatrixReadOnly) =>
  resizeStops
    .slice(0, 4)
    .map(([ix, iy]) => project(map, boxPoint(box, ix, iy)));
export const pointList = (points: readonly Point[]) =>
  points.map((p) => `${p.x},${p.y}`).join(" ");

export function resizeCursor(map: DOMMatrixReadOnly, ix: number, iy: number) {
  const u = (ix - 0.5) / Math.hypot(map.a, map.b);
  const v = (iy - 0.5) / Math.hypot(map.c, map.d);
  const angle = Math.atan2(map.b * u + map.d * v, map.a * u + map.c * v);
  return (["ew-resize", "nwse-resize", "ns-resize", "nesw-resize"] as const)[
    (Math.round(angle / (Math.PI / 4)) + 4) % 4
  ];
}

export function resizeSpec(
  node: SVGGraphicsElement,
  origin: Point,
  ix: number,
  iy: number,
) {
  const box = node.getBBox(),
    matrix = inverse(node);
  if (!matrix) return null;
  const start = project(matrix, origin);
  const handle = boxPoint(box, ix, iy);
  const anchor = (center: boolean) =>
    center ? boxPoint(box, 0.5, 0.5) : boxPoint(box, 1 - ix, 1 - iy);
  if ((!box.width || ix === 0.5) && (!box.height || iy === 0.5)) return null;
  const original = node.getAttribute("transform");
  // Keep the matrix invertible at exactly zero, while allowing a signed flip.
  const nonzero = (scale: number) =>
    rounded(scale) || (scale < 0 ? -1e-7 : 1e-7);
  return {
    anchor,
    value(p: Point, shift: boolean, center = false) {
      const fixed = anchor(center);
      const { x: dx, y: dy } = difference(handle, fixed);
      const delta = difference(project(matrix, p), start);
      let x = dx ? 1 + delta.x / dx : 1;
      let y = dy ? 1 + delta.y / dy : 1;
      if (shift) {
        const magnitude =
          Math.abs(Math.abs(x) - 1) > Math.abs(Math.abs(y) - 1)
            ? Math.abs(x)
            : Math.abs(y);
        x = (x < 0 ? -1 : 1) * magnitude;
        y = (y < 0 ? -1 : 1) * magnitude;
      }
      x = nonzero(x);
      y = nonzero(y);
      if (x === 1 && y === 1) return null;
      // Post-compose in the shape's local space, with the opposite point held fixed.
      return `${original ? original + " " : ""}translate(${fixed.x} ${fixed.y}) scale(${x} ${y}) translate(${-fixed.x} ${-fixed.y})`;
    },
  };
}

export function rotateSpec(
  node: SVGGraphicsElement,
  origin: Point,
  pivot: Point,
) {
  const parent = node.parentElement;
  const m = inverse(parent instanceof SVGGraphicsElement ? parent : null);
  const nodeMatrix = node.getScreenCTM();
  if (!m || !nodeMatrix) return null;
  const center = project(m.multiply(nodeMatrix), pivot);
  const angle = (p: Point) => {
    const d = difference(project(m, p), center);
    return Math.atan2(d.y, d.x);
  };
  const start = angle(origin);
  const original = node.getAttribute("transform");
  return {
    value(p: Point, shift: boolean) {
      let deg = ((angle(p) - start) * 180) / Math.PI;
      deg = (((deg % 360) + 540) % 360) - 180;
      deg = rounded(shift ? Math.round(deg / 15) * 15 : deg);
      // Pre-compose in parent space, not screen space (a skewed parent matters).
      return deg
        ? `rotate(${deg} ${center.x} ${center.y})${original ? " " + original : ""}`
        : null;
    },
  };
}
