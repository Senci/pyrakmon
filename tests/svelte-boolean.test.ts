import { expect, test } from "bun:test";
import { booleanFill } from "../src/geometry/fill";

const back = { d: "M0 0 H10 V10 H0 Z" };
const front = { d: "M5 0 H15 V10 H5 Z" };

function area(d: string): number {
  // Polygon-only fixture assertion; production uses the curve engine.
  let sum = 0;
  let last: number[] = [];
  for (const match of d.matchAll(/([MLZ])([^MLZ]*)/g)) {
    if (match[1] === "Z") continue;
    const point = match[2].trim().split(/[, ]+/).map(Number);
    if (match[1] === "L") sum += last[0] * point[1] - last[1] * point[0];
    last = point;
  }
  return Math.abs(sum / 2);
}

test("Boolean fill operations use back-to-front order and split Divide by owner", () => {
  for (const [operation, expected] of [
    ["add", [150]],
    ["subtract", [50]],
    ["intersect", [50]],
    ["xor", [100]],
    ["divide", [50, 50, 50]],
  ] as const) {
    const result = booleanFill(operation, [back, front]);
    expect(result.status).toBe("applied");
    if (result.status !== "applied") throw Error(result.status);
    expect(result.pieces.map(({ d }) => area(d))).toEqual([...expected]);
    expect(result.pieces.map(({ owner }) => owner)).toEqual(
      operation === "divide" ? [0, 1, 1] : [0],
    );
  }
});

test("Subtract and Divide preserve disjoint fills including a cutter inside an evenodd hole", () => {
  const ring = {
    d: "M0 0 H10 V10 H0 Z M2 2 H8 V8 H2 Z",
    fillRule: "evenodd",
  } as const;
  const inside = { d: "M3 3 H7 V7 H3 Z" };
  for (const op of ["subtract", "intersect", "divide"] as const)
    expect(booleanFill(op, [ring, inside]).status).toBe("unchanged");
  const nonzero = booleanFill("subtract", [{ d: ring.d }, inside]);
  expect(nonzero.status).toBe("applied");
  if (nonzero.status === "applied") expect(area(nonzero.pieces[0].d)).toBe(84);
});

test("closed arc, quadratic and cubic boundaries survive affine transformation and clipping", () => {
  const boundedClip = { d: "M0 -100 H100 V100 H0 Z" };
  for (const [command, d] of [
    ["A", "M-10 0 A10 6 0 0 1 10 0 A10 6 0 0 1 -10 0 Z"],
    ["Q", "M-10 2 Q0 -15 10 2 Z"],
    ["C", "M-10 2 C-6 -15 6 -15 10 2 Z"],
  ] as const) {
    const result = booleanFill("intersect", [
      { d, transform: [-1, 0.1, 0.5, 1, 0, 0] },
      boundedClip,
    ]);
    expect(result.status).toBe("applied");
    if (result.status === "applied")
      expect(result.pieces[0].d).toContain(command);
  }
});

test("malformed, open, zero-area, singular and oversized operands fail closed", () => {
  for (const shape of [
    { d: "M0 0 L10 0 L10 10" },
    { d: "M0 0 H10 V10 H0 Z, " },
    { d: "M0 0 L2 0 L1 0 Z" },
    { d: "M0 0 A-4 3 0 0 1 6 0 Z" },
    { ...back, transform: [1, 0, 0, 0, 0, 0] as const },
    { d: "M0 0 " + "L4 0 ".repeat(400) + "Z" },
  ])
    expect(booleanFill("add", [shape, front]).status).toBe("rejected");
});

test("Divide preserves partition areas for three overlapping inputs", () => {
  const third = { d: "M7 0 H17 V10 H7 Z" };
  const result = booleanFill("divide", [back, front, third]);
  expect(result.status).toBe("applied");
  if (result.status !== "applied") throw Error(result.reason);
  expect(result.pieces.map(({ owner }) => owner)).toEqual([0, 1, 2, 2, 2]);
  for (const [owner, expected] of [50, 20, 100].entries())
    expect(
      result.pieces
        .filter((piece) => piece.owner === owner)
        .reduce((sum, piece) => sum + area(piece.d), 0),
    ).toBe(expected);
});

test("Divide can split two overlapping curved fills", () => {
  const result = booleanFill("divide", [
    { d: "M0 5 A5 5 0 0 1 10 5 A5 5 0 0 1 0 5 Z" },
    { d: "M5 5 A5 5 0 0 1 15 5 A5 5 0 0 1 5 5 Z" },
  ]);
  expect(result.status).toBe("applied");
  if (result.status !== "applied") throw Error(result.reason);
  expect(result.pieces.map(({ owner }) => owner)).toEqual([0, 1, 1]);
  expect(result.pieces.every(({ d }) => d.includes("A"))).toBe(true);
});

test("three-way XOR uses parity; exact cancellation yields an empty result", () => {
  expect(booleanFill("xor", [back, back])).toEqual({
    status: "applied",
    pieces: [],
  });
  const triple = booleanFill("xor", [back, back, back]);
  expect(triple.status).toBe("applied");
  if (triple.status === "applied") expect(area(triple.pieces[0].d)).toBe(100);
});

test("a dozen ordinary shapes apply in one Boolean call", () => {
  const operands = Array.from({ length: 12 }, (_, x) => ({
    d: `M${x} 0 h15 v10 h-15 Z`,
  }));
  for (const [operation, expected] of [
    ["add", 260],
    ["subtract", 10],
    ["intersect", 40],
    ["xor", 120],
    ["divide", 260],
  ] as const) {
    const result = booleanFill(operation, operands);
    if (result.status !== "applied")
      throw Error(`${operation}: ${result.reason}`);
    expect(result.pieces.reduce((sum, { d }) => sum + area(d), 0)).toBe(
      expected,
    );
  }
});
