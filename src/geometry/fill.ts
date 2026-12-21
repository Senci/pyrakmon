import {
  commandsFromPathData,
  FillRule,
  PathBoolean,
  PathBooleanOperation as Op,
  pathFromCommands,
} from "path-bool";
import type { Path, PathBooleanInput } from "path-bool";
import type { BooleanOperation } from "./operations";
import { booleanOperations, maxBooleanOperands } from "./operations";
export { booleanOperations, maxBooleanOperands } from "./operations";
export type { BooleanOperation } from "./operations";
export type SvgFillRule = "nonzero" | "evenodd";
export type Affine = readonly [number, number, number, number, number, number];
export interface FillOperand {
  readonly d: string;
  readonly fillRule?: SvgFillRule;
  readonly transform?: Affine;
}
export interface FillPiece {
  readonly d: string;
  /** Index of the paint donor in the back-to-front input. */
  readonly owner: number;
}
export type FillResult =
  | { readonly status: "applied"; readonly pieces: readonly FillPiece[] }
  | { readonly status: "unchanged" | "rejected"; readonly reason: string };

const maxSegments = 384;
const maxOutputSegments = 1800;
const identity: Affine = [1, 0, 0, 1, 0, 0];
type Point = [number, number];
type Segment = Path[number];

function bounded(n: number) {
  if (!Number.isFinite(n) || Math.abs(n) > 1e7)
    throw Error("Geometry coordinates exceed the Boolean range.");
  return n;
}

/** Fail closed before using an SVG transform to map geometry. */
export function validateBooleanTransform(matrix: Affine) {
  const [a, b, c, d] = matrix;
  const det = a * d - b * c;
  const norm = Math.hypot(a, b, c, d);
  if (!matrix.every(Number.isFinite) || !(Math.abs(det) > norm * norm * 1e-10))
    throw Error("Singular or unstable shape transform.");
  return det;
}

function transformPath(path: Path, matrix: Affine): Path {
  const [a, b, c, d, e, f] = matrix;
  const det = validateBooleanTransform(matrix);
  const point = ([x, y]: Point): Point => [
    bounded(a * x + c * y + e),
    bounded(b * x + d * y + f),
  ];
  return path.flatMap((s): Path => {
    switch (s[0]) {
      case "L":
        return [["L", point(s[1]), point(s[2])]];
      case "Q":
        return [["Q", point(s[1]), point(s[2]), point(s[3])]];
      case "C":
        return [["C", point(s[1]), point(s[2]), point(s[3]), point(s[4])]];
      case "A": {
        const [, start, rx, ry, angle, large, sweep, end] = s;
        if (start[0] === end[0] && start[1] === end[1]) return [];
        if (!rx || !ry) return [["L", point(start), point(end)]];
        let xRadius = bounded(rx),
          yRadius = bounded(ry),
          rotation = bounded(angle);
        if (b === 0 && c === 0 && a === d && a > 0) {
          xRadius *= a;
          yRadius *= a;
        } else if (b === 0 && c === 0 && angle % 180 === 0) {
          xRadius *= Math.abs(a);
          yRadius *= Math.abs(d);
        } else {
          // Columns of A · R(angle) · diag(rx, ry). The eigenvectors of
          // M·Mᵀ give the new ellipse axes, not a Bézier approximation.
          const cos = Math.cos(((angle % 360) * Math.PI) / 180);
          const sin = Math.sin(((angle % 360) * Math.PI) / 180);
          const ux = (a * cos + c * sin) * rx;
          const uy = (b * cos + d * sin) * rx;
          const vx = (c * cos - a * sin) * ry;
          const vy = (d * cos - b * sin) * ry;
          const xx = ux * ux + vx * vx;
          const yy = uy * uy + vy * vy;
          const xy = ux * uy + vx * vy;
          xRadius = Math.sqrt((xx + yy + Math.hypot(xx - yy, 2 * xy)) / 2);
          yRadius = (Math.abs(det) * rx * ry) / xRadius;
          rotation = (Math.atan2(2 * xy, xx - yy) * 90) / Math.PI;
        }
        if (Math.min(xRadius, yRadius) <= Math.max(xRadius, yRadius) * 1e-10)
          throw Error("Arc is too thin for Boolean geometry.");
        return [
          [
            "A",
            point(start),
            bounded(xRadius),
            bounded(yRadius),
            rotation,
            large,
            det > 0 ? sweep : !sweep,
            point(end),
          ],
        ];
      }
    }
  });
}

function readOperand({
  d,
  fillRule = "nonzero",
  transform = identity,
}: FillOperand): PathBooleanInput {
  if (fillRule !== "nonzero" && fillRule !== "evenodd")
    throw Error("Unsupported fill rule.");
  if (!d || d.length > 32_000)
    throw Error("Path is empty or too complex for Boolean geometry.");
  // The upstream parser accepts some bad comma placements and omits leading
  // plus support. Reject bad delimiters, and replace numeric + with spacing.
  if (
    /(?:^|[MLCSQTAZHVmlcsqtazhv,])\s*,|,\s*(?:$|[MLCSQTAZHVmlcsqtazhv])/.test(d)
  )
    throw Error("Malformed path separators.");
  const commands = [
    ...commandsFromPathData(d.replace(/(?<![eE])\+(?=[\d.])/g, " ")),
  ];
  if (commands.length > maxSegments)
    throw Error("Too many path commands for Boolean geometry.");
  let open = false;
  let drawn = false;
  for (const [command, x, y] of commands) {
    if (command === "M" || command === "m") {
      if (open)
        throw Error("Boolean geometry requires explicitly closed subpaths.");
      open = true;
      drawn = false;
    } else if (command === "Z" || command === "z") {
      if (!open || !drawn) throw Error("Empty or malformed closed subpath.");
      open = false;
    } else {
      if (!open)
        throw Error("Boolean geometry requires explicitly closed subpaths.");
      if (
        (command === "A" || command === "a") &&
        (x < 0 || typeof y !== "number" || y < 0)
      )
        throw Error("Arc radii cannot be negative.");
      drawn = true;
    }
  }
  if (open)
    throw Error("Boolean geometry requires explicitly closed subpaths.");
  return {
    path: transformPath([...pathFromCommands(commands)], transform),
    fillRule: fillRule === "evenodd" ? FillRule.EvenOdd : FillRule.NonZero,
  };
}

/** Parse and bound input geometry without running the clipping engine. */
export function prepareBooleanOperands(operands: readonly FillOperand[]) {
  if (operands.length < 2 || operands.length > maxBooleanOperands)
    throw Error(`Choose 2–${maxBooleanOperands} closed shapes.`);
  const inputs = operands.map(readOperand);
  if (
    inputs.reduce((count, input) => count + input.path.length, 0) > maxSegments
  )
    throw Error(
      `Boolean geometry supports up to ${maxSegments} segments per selection.`,
    );
  return inputs;
}

function endPoint(s: Segment): Point {
  switch (s[0]) {
    case "L":
      return s[2];
    case "Q":
      return s[3];
    case "C":
      return s[4];
    case "A":
      return s[7];
  }
}

function writePath(path: Path): string {
  const same = (a: Point, b: Point) => a[0] === b[0] && a[1] === b[1];
  const xy = (p: Point) => p.map(bounded).join(" ");
  const parts: string[] = [];
  let first: Point | undefined;
  let last: Point | undefined;
  for (const s of path) {
    const start = s[1];
    if (!last || !same(last, start)) {
      if (first) throw Error("Boolean engine returned a broken contour.");
      first = start;
      parts.push(`M${xy(start)}`);
    }
    last = endPoint(s);
    switch (s[0]) {
      case "L":
        parts.push(`L${xy(last)}`);
        break;
      case "Q":
        parts.push(`Q${xy(s[2])} ${xy(last)}`);
        break;
      case "C":
        parts.push(`C${xy(s[2])} ${xy(s[3])} ${xy(last)}`);
        break;
      case "A":
        parts.push(
          `A${bounded(s[2])} ${bounded(s[3])} ${bounded(s[4])} ${+s[5]} ${+s[6]} ${xy(last)}`,
        );
        break;
    }
    if (first && same(first, last)) {
      parts.push("Z");
      first = last = undefined;
    }
  }
  if (first) throw Error("Boolean engine returned an open contour.");
  return parts.join(" ");
}

/** Re-express a computed piece in its destination SVG coordinate system. */
export function rebaseBooleanPath(d: string, transform: Affine): string {
  return writePath(
    transformPath([...pathFromCommands(commandsFromPathData(d))], transform),
  );
}

const operations = {
  add: Op.Union,
  subtract: Op.Difference,
  intersect: Op.Intersection,
  xor: Op.Exclusion,
} as const;
const overlaps = (a: PathBooleanInput, b: PathBooleanInput) =>
  new PathBoolean([a, b]).get(Op.Intersection).some((path) => path.length > 0);
const noOverlap = {
  status: "unchanged",
  reason: "The filled regions do not overlap.",
} as const;

/** Compute regions in a common SVG user space. Does not read DOM or mutate inputs. */
export function booleanFill(
  operation: BooleanOperation,
  operands: readonly FillOperand[],
): FillResult {
  try {
    return solveBooleanOperands(operation, prepareBooleanOperands(operands));
  } catch (error) {
    return fillError(error);
  }
}

function fillError(error: unknown): FillResult {
  return {
    status: "rejected",
    reason:
      error instanceof Error
        ? error.message
        : "Unable to compute Boolean geometry.",
  };
}

/** Solve only after the inputs have passed prepareBooleanOperands. */
export function solveBooleanOperands(
  operation: BooleanOperation,
  inputs: ReturnType<typeof prepareBooleanOperands>,
): FillResult {
  try {
    if (!booleanOperations.includes(operation))
      throw Error("Unknown Boolean operation.");
    for (const input of inputs) {
      const [region] = new PathBoolean([input]).get(Op.Union);
      if (!region.length)
        throw Error("Each operand must enclose a filled region.");
      writePath(region);
    }
    const [back, ...cutters] = inputs;
    if (operation === "subtract" && !cutters.some((cut) => overlaps(back, cut)))
      return noOverlap;
    const pieces: FillPiece[] = [];
    let segments = 0;
    function append(paths: Path[], owner: number) {
      for (const path of paths) {
        if (!path.length) continue;
        segments += path.length;
        if (segments > maxOutputSegments)
          throw Error("Boolean result is too complex.");
        pieces.push({ d: writePath(path), owner });
      }
    }
    if (operation === "divide") {
      if (
        !inputs.some((input, i) =>
          inputs.slice(0, i).some((lower) => overlaps(lower, input)),
        )
      )
        return noOverlap;
      for (const [i, input] of inputs.entries()) {
        const higher = inputs.slice(i + 1);
        const [visible] = higher.length
          ? new PathBoolean([input, ...higher]).get(Op.Difference)
          : [input.path];
        if (!visible.length) continue;
        // Cut the visible portion at lower boundaries; each face inherits the
        // topmost input covering it. Lower inputs still cut the upper faces.
        const owner = higher.length
          ? { path: visible, fillRule: FillRule.EvenOdd }
          : input;
        append(
          new PathBoolean([owner, ...inputs.slice(0, i)]).get(Op.Division),
          i,
        );
      }
    } else {
      append(new PathBoolean(inputs).get(operations[operation]), 0);
      if (!pieces.length && operation === "intersect")
        return {
          status: "unchanged",
          reason: "There is no common filled region.",
        };
      if (!pieces.length && operation === "add")
        throw Error("Boolean engine returned an empty union.");
    }
    return { status: "applied", pieces };
  } catch (error) {
    return fillError(error);
  }
}
