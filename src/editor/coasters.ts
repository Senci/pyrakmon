type Point = readonly [number, number];
type Loop = readonly Point[];
const diameter = 100;
const pitch = 110;
const margin = 10;
const tau = 2 * Math.PI;
const round = (n: number) => Number(n.toFixed(3));
const polar = (radius: number, angle: number): Point => [
  round(radius * Math.cos(angle)),
  round(radius * Math.sin(angle)),
];
const loop = (steps: number, at: (angle: number) => Point): Loop =>
  Array.from({ length: steps }, (_, i) => at((i * tau) / steps));

function ring(
  count: number,
  radius: number,
  length: number,
  width: number,
  tilt = 0,
  offset = 0,
  taper = 0,
) {
  return Array.from({ length: count }, (_, i) => {
    const angle = (i * tau) / count + offset;
    const axis = angle + tilt;
    const [x, y] = polar(radius, angle);
    return loop(24, (t) => {
      const u = length * Math.cos(t);
      const v = width * Math.sin(t) * (1 + taper * Math.cos(t));
      return [
        round(x + u * Math.cos(axis) - v * Math.sin(axis)),
        round(y + u * Math.sin(axis) + v * Math.cos(axis)),
      ];
    });
  });
}

const outside = loop(240, (a) => polar(diameter / 2, a));
const copies = <T>(n: number, motif: (angle: number, i: number) => T) =>
  Array.from({ length: n }, (_, i) => motif((i * tau) / n, i));
const spin = ([x, y]: Point, a: number): Point => [
  x * Math.cos(a) - y * Math.sin(a),
  x * Math.sin(a) + y * Math.cos(a),
];
const beads = (n: number, radius = 46.5, size = 1.1) =>
  ring(n, radius, size, size);

/** A closed opening contained in an annular band. Width and sweep are in pitches. */
function petals(
  n: number,
  inner: number,
  outer: number,
  width: number,
  options: {
    offset?: number;
    sweep?: number;
    point?: number;
    bend?: number;
    alternate?: number;
  } = {},
) {
  const { offset = 0, sweep = 0, point = 1, bend = 0, alternate = 0 } = options;
  const pitch = tau / n;
  return copies(n, (angle, i) =>
    loop(40, (t) => {
      const u = (1 - Math.cos(t)) / 2;
      const sin = Math.sin(t);
      const tip = inner + (i % 2) * alternate;
      const center = offset + sweep * (u - 0.5) + bend * Math.sin(Math.PI * u);
      const halfWidth = width * Math.sign(sin) * Math.pow(Math.abs(sin), point);
      return polar(
        tip + (outer - tip) * u,
        angle + pitch * (center - halfWidth),
      );
    }),
  );
}

/** A tapered curl that hooks back around the wood left in its middle. */
function scrolls(n: number, radius: number, scale: number, paired = false) {
  return copies(n, (angle, i) =>
    loop(44, (t) => {
      const u = (1 - Math.cos(t)) / 2;
      const theta = -1.32 + 3.85 * u;
      const r = 4.7 - 2.8 * u + 0.78 * Math.sin(t);
      return spin(
        [
          radius + scale * r * Math.cos(theta),
          (paired && i % 2 ? -1 : 1) * scale * r * Math.sin(theta),
        ],
        angle,
      );
    }),
  );
}

const withinRim = (part: Loop) =>
  part.every(([x, y]) => Math.hypot(x, y) <= 47.9);
const mix = ([x, y]: Point, [u, v]: Point, t: number): Point => [
  x + (u - x) * t,
  y + (v - y) * t,
];

const polygonArea = (points: Loop) =>
  points.reduce((sum, [x, y], i) => {
    const [u, v] = points[(i + 1) % points.length];
    return sum + x * v - y * u;
  }, 0) / 2;

/** Trim edge piercings against an inset circle; never slice the solid rim. */
const rim = loop(120, (angle) => polar(47.9, angle));
function trimToRim(polygon: Loop) {
  if (withinRim(polygon)) return polygon;
  const clipped = rim.reduce<Loop>((points, [x, y], i) => {
    const [u, v] = rim[(i + 1) % rim.length];
    const side = ([a, b]: Point) => (u - x) * (b - y) - (v - y) * (a - x);
    return points.flatMap((p, index) => {
      const q = points[(index + 1) % points.length];
      const a = side(p),
        b = side(q);
      const output = a >= 0 ? [p] : [];
      if ((a > 0 && b < 0) || (a < 0 && b > 0))
        output.push(mix(p, q, a / (a - b)));
      return output;
    });
  }, polygon);
  const distinct = clipped.filter((p, i) => {
    const q = clipped[(i + 1) % clipped.length];
    return Math.hypot(p[0] - q[0], p[1] - q[1]) > 0.015;
  });
  return Math.abs(polygonArea(distinct)) >= 2.5 ? distinct : null;
}

function flowerLattice() {
  const pitch = 14.8;
  const point = (column: number, row: number): Point => [
    pitch * (column + row / 2),
    (pitch * Math.sqrt(3) * row) / 2,
  ];
  const result: Loop[] = [];
  for (let row = -5; row <= 5; row++)
    for (let col = -6; col <= 6; col++) {
      const a = point(col, row),
        b = point(col + 1, row),
        c = point(col, row + 1),
        d = point(col - 1, row + 1);
      for (const end of [b, c, d]) {
        const [x, y] = mix(a, end, 0.5);
        const angle = Math.atan2(end[1] - a[1], end[0] - a[0]);
        const leaf = loop(24, (t) => {
          const [u, v] = spin(
            [(pitch / 2 - 1.65) * Math.cos(t), 1.1 * Math.sin(t) ** 3],
            angle,
          );
          return [x + u, y + v];
        });
        const opening = trimToRim(leaf);
        if (opening) result.push(opening);
      }
      for (const triangle of [
        [a, b, c],
        [a, c, d],
      ]) {
        const center = mix(
          triangle[0],
          mix(triangle[1], triangle[2], 0.5),
          2 / 3,
        );
        // Round the three tips and pinch the sides between adjacent almond holes.
        const tips = triangle.map((vertex) => mix(center, vertex, 0.4));
        const opening = tips.flatMap((tip, i) => {
          const previous = tips[(i + 2) % 3],
            next = tips[(i + 1) % 3];
          const start = mix(tip, previous, 0.14),
            end = mix(tip, next, 0.14);
          const nextStart = mix(next, tip, 0.14);
          return [
            ...Array.from({ length: 5 }, (_, step) => {
              const t = step / 5;
              return mix(mix(start, tip, t), mix(tip, end, t), t);
            }),
            ...Array.from({ length: 8 }, (_, step) => {
              const t = step / 8;
              return mix(
                mix(end, nextStart, t),
                center,
                0.24 * Math.sin(Math.PI * t),
              );
            }),
          ];
        });
        const clipped = trimToRim(opening);
        if (clipped) result.push(clipped);
      }
    }
  return result;
}

function diamondWeave() {
  const result: Loop[] = [];
  for (let row = -4; row <= 4; row++)
    for (let col = -4; col <= 4; col++) {
      const cell = loop(24, (t) => {
        const curve = (x: number) => Math.sign(x) * Math.abs(x) ** 1.55;
        return spin(
          [
            col * 11.6 + 4.75 * curve(Math.cos(t)),
            row * 11.6 + 4.75 * curve(Math.sin(t)),
          ],
          tau / 8,
        );
      });
      if (withinRim(cell)) result.push(cell);
    }
  return result;
}

function design(name: string, holes: Loop[]) {
  return {
    name,
    outer: outside,
    holes: holes.map((points) => {
      const rounded = points.map(([x, y]): Point => [round(x), round(y)]);
      return polygonArea(rounded) < 0 ? rounded.reverse() : rounded;
    }),
  };
}

export const coasters = [
  design("Acanthus", [
    ...petals(6, 9, 25, 0.26, { point: 1.2 }),
    ...petals(12, 26.6, 33, 0.24, { offset: 0.5, sweep: 0.25, alternate: 1.6 }),
    ...scrolls(12, 38.5, 1.12, true),
    ...beads(24, 46.8, 1.0),
  ]),
  design("Pierced Rosette", [
    ...beads(12, 10, 1.35),
    ...petals(12, 14, 30, 0.3),
    ...petals(24, 32, 43, 0.28, { offset: 0.5, point: 0.8 }),
    ...beads(40),
  ]),
  design("Sunburst", [
    ...ring(8, 9.5, 1.75, 1.25, Math.PI / 2),
    ...petals(32, 15, 42, 0.3, { alternate: 8, point: 0.72 }),
    ...beads(36),
  ]),
  design("Flower Lattice", flowerLattice()),
  design("Dahlia", [
    ...petals(8, 7, 19, 0.24, { point: 1.3 }),
    ...petals(16, 21, 33, 0.31, { offset: 0.5, point: 1.5 }),
    ...petals(16, 35, 46, 0.39, { point: 1.1 }),
  ]),
  design("Gothic Rose", [
    ...petals(8, 9, 30, 0.31, { point: 1.1 }),
    ...beads(8, 22, 1.85).map((hole) => hole.map((p) => spin(p, tau / 16))),
    ...petals(16, 33, 46.5, 0.38, { point: 0.56, alternate: 4 }),
  ]),
  design("Chrysanthemum", [
    ...petals(12, 9, 24, 0.22, { sweep: -0.68, bend: 0.19 }),
    ...petals(24, 26, 46, 0.31, { sweep: 0.84, bend: -0.21, point: 0.7 }),
  ]),
  design("Compass", [
    ...beads(8, 7, 1.12),
    ...petals(16, 11, 37, 0.29, { alternate: 11, point: 1.25 }),
    ...ring(16, 43, 3.4, 1.45, Math.PI / 2),
  ]),
  design("Scallop Lace", [
    ...petals(10, 9, 19, 0.27, { bend: 0.26 }),
    ...petals(20, 21, 33, 0.29, { bend: -0.21, alternate: 4 }),
    ...petals(20, 35, 45, 0.3, { offset: 0.5, bend: 0.24, alternate: 3 }),
    ...beads(20, 47.5, 0.95),
  ]),
  design("Pinwheel", [
    ...petals(9, 8, 34, 0.28, { sweep: -0.62, bend: -0.35, point: 0.85 }),
    ...scrolls(18, 40, 1.25),
  ]),
  design("Shell Fan", [
    ...petals(6, 6, 17, 0.24),
    ...petals(18, 19, 29, 0.31, { point: 0.68, alternate: 4 }),
    ...petals(30, 31, 45, 0.31, { alternate: 7, sweep: 0.23 }),
  ]),
  design("Marquetry", [
    ...ring(8, 10, 2.7, 1.45, Math.PI / 4),
    ...petals(16, 15, 27, 0.34, { point: 0.42, sweep: 0.48 }),
    ...petals(24, 29, 44, 0.38, { point: 0.38, sweep: -0.5 }),
    ...beads(28, 47.2),
  ]),
  design("Lotus Crown", [
    ...petals(8, 8, 25, 0.33, { point: 1.7 }),
    ...petals(16, 27, 40, 0.33, { offset: 0.5, point: 1.3, alternate: 5 }),
    ...ring(16, 45.4, 3.7, 1.5, Math.PI / 2, tau / 32),
  ]),
  design("Arabesque", [
    ...scrolls(8, 15, 1.25, true),
    ...scrolls(12, 28, 1.53, true),
    ...scrolls(16, 40, 1.35, true),
    ...ring(16, 47.65, 0.82, 0.82, 0, tau / 32),
  ]),
  design("Seed Pearl", [
    ...beads(8, 8, 1.2),
    ...ring(12, 16, 3.7, 1.25, Math.PI / 2.6),
    ...beads(20, 23.5, 1.65),
    ...ring(24, 33, 4.8, 1.65, -Math.PI / 4),
    ...beads(32, 43.5, 1.65),
  ]),
  design("Diamond Weave", diamondWeave()),
];

export const coasterId = (name: string) =>
  name.toLowerCase().replaceAll(" ", "-");

const identity = (p: Point) => p;
export const outline = (points: Loop, map = identity) =>
  `M${points.map((p) => map(p).map(round).join(",")).join("L")}Z`;

export function coasterLayout(sheetWidth: number, selected?: number) {
  const designs =
    selected === undefined ? coasters : coasters.slice(selected, selected + 1);
  const width = selected === undefined ? sheetWidth : diameter + 2 * margin;
  const columns = Math.min(
    designs.length,
    Math.max(1, Math.floor((width - margin) / pitch)),
  );
  const height = Math.ceil(designs.length / columns) * pitch + margin;
  const pieces = designs.map(({ name, outer, holes }, i) => {
    const x = margin + diameter / 2 + (i % columns) * pitch;
    const y = margin + diameter / 2 + Math.floor(i / columns) * pitch;
    const move = ([px, py]: Point): Point => [x + px, y + py];
    return {
      name,
      outer: outer.map(move),
      holes: holes.map((hole) => hole.map(move)),
    };
  });
  return { width, height, pieces };
}

type Layout = ReturnType<typeof coasterLayout>;

export function coasterSvg({ width, height, pieces }: Layout) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}mm" height="${height}mm" viewBox="0 0 ${width} ${height}">
${pieces
  .map(
    ({
      name,
      outer,
      holes,
    }) => `<g id="${coasterId(name)}" fill="none" stroke="#111111" stroke-width="0.2">
${[...holes, outer].map((points) => `<path d="${outline(points)}"/>`).join("\n")}
</g>`,
  )
  .join("\n")}
</svg>`;
}

export function plywoodScene(
  { width, height, pieces }: Layout,
  thickness: number,
  sheet: boolean,
) {
  const board: Loop = [
    [0, 0],
    [width, 0],
    [width, height],
    [0, height],
  ];
  const items = sheet
    ? [{ outer: board, holes: pieces.map((piece) => piece.outer) }]
    : pieces;
  const project = ([x, y]: Point): Point => [x - y * 0.43, x * 0.21 + y * 0.57];
  const lower = ([x, y]: Point): Point => [x, y + thickness];
  const padding = 12;
  return {
    viewBox: `${-height * 0.43 - padding} ${-padding} ${width + height * 0.43 + 2 * padding} ${width * 0.21 + height * 0.57 + thickness + 2 * padding}`,
    items: items.map(({ outer, holes }) => {
      const loops = [outer, ...holes].map((points) => points.map(project));
      const walls = new Map<number, string[]>();
      loops.forEach((points, index) => {
        const oriented = index ? [...points].reverse() : points;
        oriented.forEach((a, i) => {
          const b = oriented[(i + 1) % oriented.length];
          if (a[0] <= b[0]) return;
          const angle = Math.atan2(b[1] - a[1], a[0] - b[0]);
          const shade = 31 + Math.round(18 * (0.5 + angle / Math.PI));
          if (!walls.has(shade)) walls.set(shade, []);
          walls.get(shade)?.push(outline([a, b, lower(b), lower(a)]));
        });
      });
      return {
        top: loops.map((points) => outline(points)).join(""),
        walls: Array.from(walls, ([shade, paths]) => ({
          shade,
          d: paths.join(""),
        })),
      };
    }),
  };
}
