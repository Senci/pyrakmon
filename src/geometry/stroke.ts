import { commandsFromPathData } from "path-bool";
import { booleanFill } from "./fill";
import { maxBooleanOperands } from "./operations";

type Point = readonly [number, number];
type Subpath = { points: Point[]; closed: boolean };
export interface StrokeOptions {
  width: number;
  cap: "butt" | "round" | "square";
  join: "bevel" | "round" | "miter";
  miterLimit: number;
}

const maxSegments = maxBooleanOperands / 2;
const maxCoordinate = 1e6;
const minFeature = 1e-5;
const same = (a: Point, b: Point) => a[0] === b[0] && a[1] === b[1];
const dot = (a: Point, b: Point) => a[0] * b[0] + a[1] * b[1];
const cross = (a: Point, b: Point) => a[0] * b[1] - a[1] * b[0];
const normal = ([x, y]: Point): Point => [-y, x];
const offset = (p: Point, v: Point, scale: number): Point => [
  p[0] + v[0] * scale,
  p[1] + v[1] * scale,
];
function bounded(value: number) {
  if (!Number.isFinite(value) || Math.abs(value) > maxCoordinate)
    throw Error("Geometry exceeds the stroke expansion coordinate range.");
  return value;
}
const xy = (p: Point) => p.map(bounded).join(" ");
const arc = (r: number, sweep: boolean, end: Point) =>
  `A${r} ${r} 0 0 ${+sweep} ${xy(end)}`;

function straightSubpaths(d: string): Subpath[] {
  if (!d || d.length > 4096)
    throw Error("Path is empty or too complex to expand.");
  if (/[CQSTA]/i.test(d))
    throw Error("Curved path segments are not supported by Expand Stroke.");
  if (
    /[^MLHVZmlhvzEe0-9+.,\t\n\r -]|(?:^|[MLHVZmlhvz,])\s*,|,\s*(?:$|[MLHVZmlhvz])/.test(
      d,
    )
  )
    throw Error("Malformed straight path data.");
  const paths: Subpath[] = [];
  let current: Point = [0, 0];
  let active: Subpath | undefined;
  let segments = 0;
  const addSegment = () => {
    if (++segments > maxSegments)
      throw Error(
        `Expand Stroke supports up to ${maxSegments} segments per path.`,
      );
  };
  const finish = (closed: boolean) => {
    if (!active) return;
    if (active.points.length < 2)
      throw Error("Cannot expand a move-only subpath.");
    if (closed) {
      if (same(current, active.points[0])) active.points.pop();
      else addSegment();
      current = active.points[0];
    }
    active.closed = closed;
    active = undefined;
  };
  for (const entry of commandsFromPathData(
    d.replace(/(?<![eE])\+(?=[\d.])/g, " "),
  )) {
    const [command] = entry;
    const relative = command === command.toLowerCase();
    if (command === "Z" || command === "z") {
      if (!active) throw Error("Unexpected close command in straight path.");
      finish(true);
      continue;
    }
    if (command === "M" || command === "m") {
      finish(false);
      const point: Point = command === "m" ? [entry[1], entry[2]] : entry[1];
      current = relative ? offset(current, point, 1) : point;
      current.forEach(bounded);
      active = { points: [current], closed: false };
      paths.push(active);
      continue;
    }
    if (!active)
      throw Error("Each straight subpath must begin with a move command.");
    let next: Point;
    if (command === "H" || command === "h")
      next = [entry[1] + (relative ? current[0] : 0), current[1]];
    else if (command === "V" || command === "v")
      next = [current[0], entry[1] + (relative ? current[1] : 0)];
    else if (command === "L") next = entry[1];
    else if (command === "l") next = offset(current, [entry[1], entry[2]], 1);
    else throw Error("Unexpected command in straight path.");
    next.forEach(bounded);
    active.points.push(next);
    current = next;
    addSegment();
  }
  finish(false);
  if (!paths.length) throw Error("Path has no straight subpaths.");
  return paths;
}

function direction(a: Point, b: Point): Point {
  const x = b[0] - a[0],
    y = b[1] - a[1];
  const length = Math.hypot(x, y);
  if (length < minFeature)
    throw Error("Cannot expand zero-length or very short segments.");
  return [x / length, y / length];
}

function radius(width: number) {
  if (
    !Number.isFinite(width) ||
    width < 2 * minFeature ||
    width > maxCoordinate
  )
    throw Error(
      "Stroke width must be positive and within the expansion range.",
    );
  return width / 2;
}

/** Construct segment bodies and exterior joins, then union in local SVG space. */
export function expandStraightStroke(
  d: string,
  options: StrokeOptions,
): string {
  const r = radius(options.width);
  const { cap, join, miterLimit } = options;
  if (!Number.isFinite(miterLimit) || miterLimit < 1)
    throw Error("Stroke miter limit must be a number of at least 1.");
  const pieces: { d: string }[] = [];
  for (const { points, closed } of straightSubpaths(d)) {
    const count = closed ? points.length : points.length - 1;
    const directions = Array.from({ length: count }, (_, i) =>
      direction(points[i], points[(i + 1) % points.length]),
    );
    for (const [i, v] of directions.entries()) {
      const start = !closed && i === 0;
      const end = !closed && i === count - 1;
      const a = offset(points[i], v, start && cap === "square" ? -r : 0);
      const b = offset(
        points[(i + 1) % points.length],
        v,
        end && cap === "square" ? r : 0,
      );
      const n = normal(v);
      const a0 = offset(a, n, -r),
        a1 = offset(a, n, r);
      const b0 = offset(b, n, -r),
        b1 = offset(b, n, r);
      pieces.push({
        d: `M${xy(a0)} L${xy(b0)} ${end && cap === "round" ? arc(r, true, b1) : `L${xy(b1)}`} L${xy(a1)} ${start && cap === "round" ? arc(r, true, a0) + " " : ""}Z`,
      });
    }
    for (let i = closed ? 0 : 1; i < count; i++) {
      const v = directions[(i + count - 1) % count],
        w = directions[i];
      const turn = cross(v, w),
        alignment = dot(v, w);
      const p = points[i];
      if (turn === 0 && (alignment > 0 || join !== "round")) continue;
      // Outside of the turn, where segment bodies leave a gap.
      const side = turn < 0 ? 1 : -1;
      const n0 = normal(v),
        n1 = normal(w);
      const a = offset(p, n0, side * r),
        b = offset(p, n1, side * r);
      let edge = `L${xy(b)}`;
      if (join === "round") edge = arc(r, turn >= 0, b);
      else if (join === "miter" && 1 + alignment > 0) {
        const ratio = Math.sqrt(2 / (1 + alignment));
        if (ratio <= miterLimit) {
          const normalSum: Point = [n0[0] + n1[0], n0[1] + n1[1]];
          const m = offset(p, normalSum, (side * r) / (1 + alignment));
          edge = `L${xy(m)} L${xy(b)}`;
        }
      }
      pieces.push({ d: `M${xy(p)} L${xy(a)} ${edge} Z` });
    }
  }
  if (pieces.length === 1) return pieces[0].d;
  const union = booleanFill("add", pieces);
  if (union.status !== "applied")
    throw Error(`Cannot union stroke outlines: ${union.reason}`);
  return union.pieces.map((piece) => piece.d).join(" ");
}

/** Expand a single circular-arc chain without intersections or fitted curves. */
function expandArcStroke(d: string, width: number, cap: StrokeOptions["cap"]) {
  if (d.length > 4096) throw Error("Path is too complex to expand.");
  if (/[CQST]/i.test(d))
    throw Error("Bézier offsets are not supported by Expand Stroke.");
  if (/[LHV]/i.test(d))
    throw Error("Mixed line and arc paths are not supported by Expand Stroke.");

  // Read flags separately: SVG permits compact sequences such as `0 0110 0`.
  let rest = d;
  const space = () => {
    rest = rest.replace(/^[\t\n\r ]+/, "");
  };
  const malformed = () => Error("Malformed circular arc path data.");
  const take = (
    pattern: RegExp,
    separator: "none" | "optional" | "required",
  ) => {
    if (separator !== "none") {
      const before = rest;
      space();
      if (rest.startsWith(",")) {
        rest = rest.slice(1);
        space();
      }
      if (separator === "required" && rest === before) throw malformed();
    } else space();
    const token = pattern.exec(rest)?.[0];
    if (!token) throw malformed();
    rest = rest.slice(token.length);
    return token;
  };
  const numeric = /^[+-]?(?:\d*\.\d+|\d+)(?:[eE][+-]?\d+)?/;
  const read = (separator: "none" | "optional" = "optional") =>
    bounded(Number(take(numeric, separator)));
  take(/^[Mm]/, "none");
  const start: Point = [read("none"), read()];
  let p = start;
  let relative = false;
  let count = 0;
  let total = 0;
  let circle:
    { center: Point; size: number; sweep: boolean; angle: number } | undefined;
  space();
  while (rest && !/^[Zz]/.test(rest)) {
    const command = /^[Aa]/.exec(rest)?.[0];
    if ((!command && !count) || /^[Mm]/.test(rest))
      throw Error("Expand Stroke requires one circular arc subpath per path.");
    if (++count > maxSegments)
      throw Error(
        `Expand Stroke supports up to ${maxSegments} segments per path.`,
      );
    if (command) {
      relative = command === "a";
      rest = rest.slice(1);
    }
    const size = read(command ? "none" : "optional"),
      ry = read();
    read(); // Rotation has no geometric effect on a circle.
    const large = take(/^[01]/, "required") === "1";
    const sweep = take(/^[01]/, "optional") === "1";
    const end: Point = [read(), read()];
    const q = relative ? offset(p, end, 1) : end;
    q.forEach(bounded);
    if (size !== ry)
      throw Error("Elliptic offsets are not supported by Expand Stroke.");
    const dx = q[0] - p[0],
      dy = q[1] - p[1];
    const chord = Math.hypot(dx, dy);
    if (size < minFeature || chord < minFeature)
      throw Error("Degenerate circular arc cannot be expanded.");
    const ratio = chord / (2 * size);
    if (ratio > 1)
      throw Error(
        "Circular arcs needing SVG radii correction cannot be expanded.",
      );
    const semicircle = ratio === 1 && (dx === 0 || dy === 0);
    if (!semicircle && ratio > 1 - 1e-6)
      throw Error("Near-diameter circular arcs cannot be expanded reliably.");
    const height = size * Math.sqrt((1 - ratio) * (1 + ratio));
    const center = offset(
      offset(p, [dx, dy], 0.5),
      [-dy / chord, dx / chord],
      large === sweep ? -height : height,
    );
    const minor = 2 * Math.asin(ratio);
    const scale = Math.max(1, size, ...center.map(Math.abs));
    const roundoff = 64 * Number.EPSILON * scale;
    if (!circle) {
      circle = {
        center,
        size,
        sweep,
        angle: Math.atan2(p[1] - center[1], p[0] - center[0]),
      };
    } else if (
      size !== circle.size ||
      sweep !== circle.sweep ||
      Math.hypot(center[0] - circle.center[0], center[1] - circle.center[1]) >
        roundoff
    ) {
      throw Error(
        "Circular arc joins must be tangent on the same circle, in the same direction.",
      );
    }
    total += large ? 2 * Math.PI - minor : minor;
    p = q;
    space();
  }
  if (!circle) throw malformed();
  const closed = rest !== "";
  if (closed) {
    take(/^[Zz]/, "none");
    space();
    if (rest)
      throw Error("Expand Stroke requires one circular arc subpath per path.");
    if (!same(start, p))
      throw Error(
        "A circular arc subpath cannot have a straight closing edge.",
      );
  }
  const { center, size, sweep, angle } = circle;
  const r = radius(width),
    inner = size - r,
    outer = size + r;
  const feature = Math.max(
    minFeature,
    1e-6 * Math.max(outer, ...center.map(Math.abs)),
  );
  if (inner < feature)
    throw Error("Circular arc stroke leaves no stable inner radius.");
  if (r < feature)
    throw Error("Circular arc stroke is too thin at these coordinates.");
  for (const c of center) {
    bounded(c - outer);
    bounded(c + outer);
  }
  const full = 2 * Math.PI,
    gap = full - total;
  const guard = 1e-7;
  if (closed ? Math.abs(gap) > guard : gap <= guard)
    throw Error(
      "Circular arc subpath must not overlap itself or make multiple turns.",
    );
  if (!closed && inner * Math.min(total, gap) < feature)
    throw Error("Circular arc ends are too close at these coordinates.");
  // In each cap the radial component is >= inner and the tangential
  // component has magnitude <= r. Disjoint angular sectors certify no overlap.
  if (
    !closed &&
    cap !== "butt" &&
    gap <= 2 * Math.atan2(r, inner) + Math.max(guard, feature / inner)
  )
    throw Error("Circular arc end caps may overlap.");

  const sign = sweep ? 1 : -1;
  const radial = (t: number): Point => [
    Math.cos(angle + sign * t),
    Math.sin(angle + sign * t),
  ];
  const at = (rad: number, t: number) => offset(center, radial(t), rad);
  const span = closed ? full : total;
  // Split into <=90° arcs, avoiding ambiguous diameter endpoints on export.
  const steps = Math.ceil(span / (Math.PI / 2));
  const rim = (rad: number, reverse: boolean) =>
    Array.from({ length: steps }, (_, i) => {
      const n = reverse ? steps - i - 1 : i + 1;
      return arc(
        rad,
        sweep !== reverse,
        at(rad, closed && n === steps ? 0 : (span * n) / steps),
      );
    }).join(" ");
  if (closed)
    return `M${xy(at(outer, 0))} ${rim(outer, false)} Z M${xy(at(inner, 0))} ${rim(inner, true)} Z`;
  const endCap = (t: number, first: number, last: number, side: number) => {
    const tangent = normal(radial(t));
    const step = sign * side * r;
    const b = at(last, t);
    if (cap === "round")
      return `${arc(r, sweep, offset(at(size, t), tangent, step))} ${arc(r, sweep, b)}`;
    if (cap === "square")
      return `L${xy(offset(at(first, t), tangent, step))} L${xy(offset(b, tangent, step))} L${xy(b)}`;
    return `L${xy(b)}`;
  };
  return `M${xy(at(outer, 0))} ${rim(outer, false)} ${endCap(span, outer, inner, 1)} ${rim(inner, true)} ${endCap(0, inner, outer, -1)} Z`;
}

export function expandPathStroke(d: string, options: StrokeOptions): string {
  return /a/i.test(d)
    ? expandArcStroke(d, options.width, options.cap)
    : expandStraightStroke(d, options);
}

/** A circle strokes to concentric circular arcs, with no hole at width >= diameter. */
export function expandCircleStroke(
  x: number,
  y: number,
  size: number,
  width: number,
): string {
  if (!Number.isFinite(size) || size < minFeature)
    throw Error("Circle radius is too small or invalid.");
  const r = radius(width);
  const ring = (rad: number, sweep: boolean) => {
    const a: Point = [x + rad, y],
      b: Point = [x - rad, y];
    bounded(y + rad);
    bounded(y - rad);
    return `M${xy(a)} ${arc(rad, sweep, b)} ${arc(rad, sweep, a)} Z`;
  };
  const inner = size - r;
  if (inner > 0 && inner < minFeature)
    throw Error("Circle stroke leaves an inner radius too small to expand.");
  return ring(size + r, true) + (inner > 0 ? ` ${ring(inner, false)}` : "");
}
