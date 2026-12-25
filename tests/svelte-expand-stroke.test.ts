import { expect, test } from "bun:test";
import { commandsFromPathData, pathFromCommands } from "path-bool";
import {
  expandStraightStroke,
  expandCircleStroke,
  expandPathStroke,
} from "../src/geometry/stroke";

const options = {
  width: 2,
  cap: "butt",
  join: "miter",
  miterLimit: 4,
} as const;

// Green's theorem with exact circular-arc contributions; no curve flattening.
function signedArea(d: string) {
  let area = 0;
  for (const [
    command,
    p,
    a,
    b,
    rotation,
    large,
    sweep,
    end,
  ] of pathFromCommands(commandsFromPathData(d))) {
    if (command === "L") {
      area += (p[0] * a[1] - p[1] * a[0]) / 2;
    } else if (command === "A") {
      expect(a).toBeCloseTo(b, 10);
      expect(rotation).toBe(0);
      const chord = Math.hypot(end[0] - p[0], end[1] - p[1]);
      const minor = 2 * Math.asin(Math.min(1, chord / (2 * a)));
      const angle = (large ? 2 * Math.PI - minor : minor) * (sweep ? 1 : -1);
      area +=
        (p[0] * end[1] - p[1] * end[0] + a * a * (angle - Math.sin(angle))) / 2;
    } else throw Error("Unexpected non-circular geometry");
  }
  return area;
}

const area = (d: string) => {
  const contours = d.match(/M[^Z]+Z/g) ?? [];
  expect(contours.length).toBeGreaterThan(0);
  return Math.abs(
    contours.reduce((sum, contour) => sum + signedArea(contour), 0),
  );
};

test("open straight path: exact cap area, relative/implicit commands", () => {
  expect(area(expandStraightStroke("m +2,3 h10", options))).toBeCloseTo(20, 8);
  expect(
    area(expandStraightStroke("M2 3 12 3", { ...options, cap: "square" })),
  ).toBeCloseTo(24, 8);
  const round = expandStraightStroke("M2 3h10", { ...options, cap: "round" });
  expect(round).toMatch(/A/);
  expect(area(round)).toBeCloseTo(20 + Math.PI, 7);
  expect(
    area(expandStraightStroke("M-2-3l3e0+4", { ...options, cap: "round" })),
  ).toBeCloseTo(10 + Math.PI, 6);
});

test("right-angle joins and bevel fallback", () => {
  const line = "M0 0h10v10";
  expect(area(expandStraightStroke(line, options))).toBeCloseTo(40, 8);
  expect(
    area(expandStraightStroke(line, { ...options, miterLimit: 1.4 })),
  ).toBeCloseTo(39.5, 8);
  expect(
    area(expandStraightStroke(line, { ...options, join: "bevel" })),
  ).toBeCloseTo(39.5, 8);
  expect(
    area(expandStraightStroke(line, { ...options, join: "round" })),
  ).toBeCloseTo(39 + Math.PI / 4, 7);
  expect(
    area(expandStraightStroke("M10 10v-10h-10", { ...options, join: "round" })),
  ).toBeCloseTo(39 + Math.PI / 4, 7);
});

test("closed outline has a hole; crossing subpaths union instead of doubling", () => {
  const square = expandStraightStroke("M0 0H10V10H0Z", {
    ...options,
    cap: "round",
  });
  expect(square.match(/M/g)).toHaveLength(2);
  expect(area(square)).toBeCloseTo(80, 8);
  expect(
    area(expandStraightStroke("M0 0H10V10H0L0 0z m20 0 h5", options)),
  ).toBeCloseTo(90, 8);
  expect(area(expandStraightStroke("M0 0H10 M5 -5V5", options))).toBeCloseTo(
    36,
    8,
  );
  expect(
    area(expandStraightStroke("M0 0L10 0L0 0", { ...options, join: "round" })),
  ).toBeCloseTo(20 + Math.PI / 2, 7);
});

test("bounded exact circles produce an annulus or a disk", () => {
  const ring = expandCircleStroke(4, 5, 5, 2);
  expect(ring.match(/M/g)).toHaveLength(2);
  expect(area(ring)).toBeCloseTo(20 * Math.PI, 7);
  expect(area(expandCircleStroke(4, 5, 1, 4))).toBeCloseTo(9 * Math.PI, 7);
});

test("circular A/a: concentric radii, minor/major sweeps and exact cap area", () => {
  for (const [d, angle] of [
    ["M10 0 A10 10 31 0 1 0 10", Math.PI / 2],
    ["m10,0 a10,10 0 10 -10,-10", 1.5 * Math.PI],
    ["M10 0 A10 10 0 0 1 -10 0", Math.PI],
  ] as const) {
    for (const [cap, extra] of [
      ["butt", 0],
      ["round", Math.PI],
      ["square", 4],
    ] as const) {
      const outline = expandPathStroke(d, { ...options, cap });
      expect(outline).toMatch(/A11 11/);
      expect(outline).toMatch(/A9 9/);
      expect(area(outline)).toBeCloseTo(20 * angle + extra, 7);
    }
  }
});

test("tangent joins preserve an open band and a closed ring's hole", () => {
  const semicircle = "M10 0 A10 10 0 0 1 0 10 10 10 0 0 1 -10 0";
  const closed = "M10 0 a10 10 0 0 0 -20 0 10 10 0 0 0 20 0 z";
  for (const join of ["miter", "bevel", "round"] as const) {
    expect(
      area(expandPathStroke(semicircle, { ...options, join })),
    ).toBeCloseTo(20 * Math.PI, 7);
    const ring = expandPathStroke(closed, { ...options, join, cap: "round" });
    expect(ring.match(/M/g)).toHaveLength(2);
    expect(area(ring)).toBeCloseTo(40 * Math.PI, 7);
  }
});

test("unproven arc geometry refuses with a specific reason", () => {
  for (const [d, reason] of [
    ["M10 0 A10 9 0 0 1 0 10", /elliptic/i],
    ["M10 0 A8 8 0 0 1 -10 0", /radii correction/i],
    ["M10 0 A10 10 0 0 1 0 10 Z", /closing edge/i],
    ["M10 0 A10 10 0 0 1 0 10 L0 20", /mixed/i],
    ["M10 0 A10 10 0 0 1 0 10 A10 10 0 0 0 10 0", /tangent/i],
    ["M10 0 A10 10 0 0 1 0 10 A5 5 0 0 1 -5 15", /tangent/i],
    ["M10 0 A10 10 0 0 1 10 0", /degenerate/i],
    ["M10 0 A10 10 0 2 1 0 10", /malformed/i],
    ["M10 0 A10 10 0 0 1, 0 10,", /malformed/i],
    ["M10 0 A10 10 0 1 1 9.99 -0.01", /caps may overlap/i],
  ] as const) {
    expect(() => expandPathStroke(d, { ...options, cap: "square" })).toThrow(
      reason,
    );
  }
  expect(() =>
    expandPathStroke("M10 0 A10 10 0 0 1 0 10", { ...options, width: 20 }),
  ).toThrow(/inner radius/i);
});

test("unsupported and degenerate input refuses rather than approximating", () => {
  for (const d of ["M0 0C1 2 3 4 5 6", "M0 0Q1 2 3 4", "M0 0A2 2 0 0 1 4 0"])
    expect(() => expandStraightStroke(d, options)).toThrow(/curved/i);
  for (const d of ["M0 0 L0 0", "M0 0,,L1 2", "M0 0", "L0 0", "M0 0Z L1 2"])
    expect(() => expandStraightStroke(d, options)).toThrow();
  expect(() =>
    expandStraightStroke("M0 0L1 2", { ...options, width: 0 }),
  ).toThrow(/width/i);
  expect(() =>
    expandStraightStroke(`M0 0 ${"h1 ".repeat(17)}`, options),
  ).toThrow(/up to 16 segments/);
});
