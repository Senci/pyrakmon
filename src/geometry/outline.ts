import { parseCurve, type CurveSegment } from "../document/svg";

type Matrix = Pick<DOMMatrixReadOnly, "a" | "b" | "c" | "d" | "e" | "f">;
export type Extent = {
  left: number;
  top: number;
  right: number;
  bottom: number;
};

/** A shape as absolute path segments, in its own units. `null` if malformed. */
export function outlineOf(shape: SVGGeometryElement): CurveSegment[] | null {
  const M = (x: number, y: number) => ({ k: "M" as const, v: [x, y] });
  const L = (x: number, y: number) => ({ k: "L" as const, v: [x, y] });
  const Z = { k: "Z" as const, v: [] };
  const round = (x: number, y: number, rx: number, ry: number) => [
    M(x + rx, y),
    ...[-rx, rx].map((dx) => ({
      k: "A" as const,
      v: [rx, ry, 0, 0, 1, x + dx, y],
    })),
    Z,
  ];
  if (shape instanceof SVGPathElement) {
    try {
      return parseCurve(shape.getAttribute("d") ?? "", Infinity);
    } catch {
      return null;
    }
  }
  if (shape instanceof SVGCircleElement) {
    const r = shape.r.baseVal.value;
    return round(shape.cx.baseVal.value, shape.cy.baseVal.value, r, r);
  }
  if (shape instanceof SVGLineElement)
    return [
      M(shape.x1.baseVal.value, shape.y1.baseVal.value),
      L(shape.x2.baseVal.value, shape.y2.baseVal.value),
    ];
  if (
    shape instanceof SVGPolylineElement ||
    shape instanceof SVGPolygonElement
  ) {
    const points = Array.from(shape.points, ({ x, y }, i) =>
      i ? L(x, y) : M(x, y),
    );
    return shape instanceof SVGPolygonElement && points.length
      ? [...points, Z]
      : points;
  }
  if (!(shape instanceof SVGRectElement || shape instanceof SVGEllipseElement))
    return null;
  // A radius that isn't set follows the other one.
  let rx = shape.rx.baseVal.value,
    ry = shape.ry.baseVal.value;
  if (!shape.hasAttribute("rx")) rx = ry;
  if (!shape.hasAttribute("ry")) ry = rx;
  if (shape instanceof SVGEllipseElement)
    return round(shape.cx.baseVal.value, shape.cy.baseVal.value, rx, ry);
  const x = shape.x.baseVal.value,
    y = shape.y.baseVal.value,
    right = x + shape.width.baseVal.value,
    bottom = y + shape.height.baseVal.value;
  rx = Math.min(rx, (right - x) / 2);
  ry = Math.min(ry, (bottom - y) / 2);
  if (!(rx > 0 && ry > 0))
    return [M(x, y), L(right, y), L(right, bottom), L(x, bottom), Z];
  const corner = (toX: number, toY: number) => ({
    k: "A" as const,
    v: [rx, ry, 0, 0, 1, toX, toY],
  });
  return [
    M(x + rx, y),
    L(right - rx, y),
    corner(right, y + ry),
    L(right, bottom - ry),
    corner(right - rx, bottom),
    L(x + rx, bottom),
    corner(x, bottom - ry),
    L(x, y + ry),
    corner(x + rx, y),
    Z,
  ];
}

/** Exact under any affine map: arcs become the matching ellipse arcs. */
export function transformCurve(
  curve: readonly CurveSegment[],
  { a, b, c, d, e, f }: Matrix,
): CurveSegment[] {
  const point = (x: number, y: number) => [
    a * x + c * y + e,
    b * x + d * y + f,
  ];
  return curve.map(({ k, v }) => {
    if (k !== "A")
      return {
        k,
        v: v.flatMap((x, i) => (i % 2 ? [] : point(x, v[i + 1]))),
      };
    const [rx, ry, degrees, large, sweep, x, y] = v;
    const cos = Math.cos((degrees * Math.PI) / 180),
      sin = Math.sin((degrees * Math.PI) / 180);
    // Images of the two radii: conjugate, but no longer perpendicular.
    const ux = rx * (a * cos + c * sin),
      uy = rx * (b * cos + d * sin),
      vx = ry * (c * cos - a * sin),
      vy = ry * (d * cos - b * sin);
    const turn =
      Math.atan2(
        2 * (ux * vx + uy * vy),
        ux * ux + uy * uy - vx * vx - vy * vy,
      ) / 2;
    const p = [
      ux * Math.cos(turn) + vx * Math.sin(turn),
      uy * Math.cos(turn) + vy * Math.sin(turn),
    ];
    const q = [
      vx * Math.cos(turn) - ux * Math.sin(turn),
      vy * Math.cos(turn) - uy * Math.sin(turn),
    ];
    return {
      k,
      v: [
        Math.hypot(...p),
        Math.hypot(...q),
        (Math.atan2(p[1], p[0]) * 180) / Math.PI,
        large,
        a * d - b * c < 0 ? 1 - sweep : sweep,
        ...point(x, y),
      ],
    };
  });
}

/** Tight box around the outline itself, not around its control points. */
export function curveExtent(curve: readonly CurveSegment[]): Extent | null {
  const xs: number[] = [],
    ys: number[] = [];
  const add = (x: number, y: number) => {
    xs.push(x);
    ys.push(y);
  };
  let x0 = 0,
    y0 = 0,
    startX = 0,
    startY = 0;
  for (const [i, { k, v }] of curve.entries()) {
    if (k === "Z") {
      x0 = startX;
      y0 = startY;
      continue;
    }
    const x = v[v.length - 2],
      y = v[v.length - 1];
    if (k === "M") {
      startX = x;
      startY = y;
      // A move that draws nothing has no extent.
      if (curve[i + 1] && curve[i + 1].k !== "M") add(x, y);
    } else {
      add(x0, y0);
      add(x, y);
      if (k === "Q" || k === "C") {
        const at = (t: number, axis: 0 | 1) => {
          const p = [axis ? y0 : x0, ...v.filter((_, j) => j % 2 === axis)];
          for (let n = p.length - 1; n; n--)
            for (let j = 0; j < n; j++) p[j] += (p[j + 1] - p[j]) * t;
          return p[0];
        };
        for (const axis of [0, 1] as const)
          for (const t of turns([
            axis ? y0 : x0,
            ...v.filter((_, j) => j % 2 === axis),
          ]))
            (axis ? ys : xs).push(at(t, axis));
      } else if (k === "A") addArc(x0, y0, v, xs, ys);
    }
    x0 = x;
    y0 = y;
  }
  if (!xs.length || ![...xs, ...ys].every(Number.isFinite)) return null;
  const least = (list: number[]) => list.reduce((p, n) => Math.min(p, n)),
    most = (list: number[]) => list.reduce((p, n) => Math.max(p, n));
  return { left: least(xs), top: least(ys), right: most(xs), bottom: most(ys) };
}

/** Where a quadratic or cubic Bézier coordinate changes direction. */
function turns(p: readonly number[]) {
  const roots: number[] = [];
  if (p.length === 3) roots.push((p[0] - p[1]) / (p[0] - 2 * p[1] + p[2]));
  else {
    const a = p[3] - 3 * p[2] + 3 * p[1] - p[0],
      b = 2 * (p[2] - 2 * p[1] + p[0]),
      c = p[1] - p[0];
    const root = Math.sqrt(b * b - 4 * a * c);
    // The second form stays exact when the cubic is nearly a quadratic.
    const q = -(b + (b < 0 ? -root : root)) / 2;
    roots.push(q / a, c / q);
  }
  return roots.filter((t) => t > 0 && t < 1);
}

/** SVG 2 appendix B.2.4: endpoint to center parameters, then the axis extremes. */
function addArc(
  x0: number,
  y0: number,
  [r1, r2, degrees, large, sweep, x, y]: readonly number[],
  xs: number[],
  ys: number[],
) {
  if (!r1 || !r2 || (x0 === x && y0 === y)) return;
  const cos = Math.cos((degrees * Math.PI) / 180),
    sin = Math.sin((degrees * Math.PI) / 180);
  const hx = (x0 - x) / 2,
    hy = (y0 - y) / 2;
  const px = cos * hx + sin * hy,
    py = cos * hy - sin * hx;
  const grow = Math.max(1, Math.hypot(px / r1, py / r2));
  const rx = r1 * grow,
    ry = r2 * grow;
  const spread = (px / rx) ** 2 + (py / ry) ** 2;
  const side =
    Math.sqrt(Math.max(0, 1 / spread - 1)) * (large === sweep ? -1 : 1);
  const ox = (side * rx * py) / ry,
    oy = (-side * ry * px) / rx;
  const cx = cos * ox - sin * oy + (x0 + x) / 2,
    cy = sin * ox + cos * oy + (y0 + y) / 2;
  const from = Math.atan2((py - oy) / ry, (px - ox) / rx),
    to = Math.atan2((-py - oy) / ry, (-px - ox) / rx);
  const full = 2 * Math.PI;
  const wrap = (angle: number) => ((angle % full) + full) % full;
  const span = sweep ? wrap(to - from) : wrap(from - to);
  for (const [angle, list] of [
    [Math.atan2(-ry * sin, rx * cos), xs],
    [Math.atan2(ry * cos, rx * sin), ys],
  ] as const)
    for (const t of [angle, angle + Math.PI]) {
      if (wrap(sweep ? t - from : from - t) > span) continue;
      list.push(
        list === xs
          ? cx + rx * cos * Math.cos(t) - ry * sin * Math.sin(t)
          : cy + rx * sin * Math.cos(t) + ry * cos * Math.sin(t),
      );
    }
}
