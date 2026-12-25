import { expect, test } from "bun:test";
import { coasters } from "../src/editor/coasters";

type Point = readonly [number, number];
type Loop = readonly Point[];
type Edge = readonly [Point, Point];
const edges = (loop: Loop): Edge[] =>
  loop.map((p, i) => [p, loop[(i + 1) % loop.length]]);
const cross = (a: Point, b: Point, p: Point) =>
  (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]);
const straddles = (a: Point, b: Point, c: Point, d: Point) =>
  cross(a, b, c) * cross(a, b, d) < 0;
function contains(polygon: Loop, [x, y]: Point) {
  return (
    edges(polygon).filter(
      ([[ax, ay], [bx, by]]) =>
        ay > y !== by > y && x < ax + ((bx - ax) * (y - ay)) / (by - ay),
    ).length %
      2 ===
    1
  );
}
function distanceToEdge(p: Point, [a, b]: Edge) {
  const dx = b[0] - a[0],
    dy = b[1] - a[1];
  const t = Math.max(
    0,
    Math.min(
      1,
      ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy),
    ),
  );
  return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
}
function clearance(edgeA: Edge, edgeB: Edge) {
  const [a, b] = edgeA,
    [c, d] = edgeB;
  if (straddles(a, b, c, d) && straddles(c, d, a, b)) return 0;
  return Math.min(
    distanceToEdge(a, edgeB),
    distanceToEdge(b, edgeB),
    distanceToEdge(c, edgeA),
    distanceToEdge(d, edgeA),
  );
}
const area = (polygon: Loop) =>
  edges(polygon).reduce(
    (sum, [[ax, ay], [bx, by]]) => sum + ax * by - ay * bx,
    0,
  ) / 2;

test("the desk-inspired flower leads sixteen fine openwork designs", () => {
  expect(coasters).toHaveLength(16);
  expect(new Set(coasters.map(({ name }) => name)).size).toBe(16);
  expect(coasters[0].name).toBe("Acanthus");
  expect(coasters.every(({ holes }) => holes.length >= 24)).toBe(true);
  expect(
    coasters.find(({ name }) => name === "Flower Lattice")?.holes.length,
  ).toBeGreaterThan(60);
});

for (const { name, outer, holes } of coasters) {
  test(`${name}: all piercings leave at least 1.4 mm of connected wood`, () => {
    const contours = [outer, ...holes];
    const margin = 1.4;
    for (const hole of holes) {
      expect(area(hole)).toBeGreaterThan(1.5);
      expect(hole.every((point) => contains(outer, point))).toBe(true);
    }
    let minimum = Infinity;
    for (const [i, loop] of contours.entries()) {
      const a = edges(loop);
      for (const [j, edgeA] of a.entries()) {
        expect(
          Math.hypot(edgeA[0][0] - edgeA[1][0], edgeA[0][1] - edgeA[1][1]),
        ).toBeGreaterThan(0);
        for (const edgeB of a.slice(j + 2, j === 0 ? -1 : undefined)) {
          if (straddles(...edgeA, ...edgeB) && straddles(...edgeB, ...edgeA))
            throw Error(`${name}: self-crossing contour ${i}`);
        }
      }
      for (const [j, other] of contours.slice(i + 1).entries()) {
        if (i && (contains(loop, other[0]) || contains(other, loop[0])))
          throw Error(`${name}: nested holes`);
        for (const ea of a)
          for (const eb of edges(other)) {
            if (
              [0, 1].some(
                (axis) =>
                  Math.min(ea[0][axis], ea[1][axis]) >
                    Math.max(eb[0][axis], eb[1][axis]) + margin ||
                  Math.min(eb[0][axis], eb[1][axis]) >
                    Math.max(ea[0][axis], ea[1][axis]) + margin,
              )
            )
              continue;
            const gap = clearance(ea, eb);
            minimum = Math.min(minimum, gap);
            if (gap < margin)
              throw Error(
                `${name}: contours ${i} and ${i + j + 1} leave ${gap.toFixed(3)} mm`,
              );
          }
      }
    }
    expect(minimum).toBeGreaterThanOrEqual(margin);
  });
}
