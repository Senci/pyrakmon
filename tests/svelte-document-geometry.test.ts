import { expect, test } from "bun:test";
import {
  beginDraft,
  commitDraft,
  createSession,
  undo,
  updateDraft,
  visibleDocument,
} from "../src/document/session";

type Segment = { k: string; v: number[] };
type CurveCore = {
  parseCurve(d: string): Segment[];
  curveText(curve: Segment[]): string;
  dragCurve(
    curve: Segment[],
    hit: { index: number; slot: number },
    x: number,
    y: number,
  ): Segment[];
  splitCurve(curve: Segment[], index: number, t: number): Segment[];
  toggleSubpath(curve: Segment[], index: number): Segment[];
};

// Read the same core region as the existing Vite curve slice, without loading Hermes or a DOM.
const prototype = await Bun.file(
  new URL("../prototype/plugin.mjs", import.meta.url),
).text();
const core = prototype.match(
  /\/\/ CORE START\r?\n([\s\S]+?)\/\/ CORE END/,
)?.[1];
if (!core) throw new Error("Missing prototype core markers");
const fixtureModule = `${core}\nexport { parseCurve, curveText, dragCurve, splitCurve, toggleSubpath };`;
const { parseCurve, curveText, dragCurve, splitCurve, toggleSubpath } =
  (await import(
    `data:text/javascript;base64,${Buffer.from(fixtureModule).toString("base64")}`
  )) as CurveCore;

test("closed seed anchor drag keeps closing endpoint and adjacent handles attached", () => {
  const original = "M60 60 C46 48 46 27 60 15 C74 27 74 48 60 60 Z";
  const base = createSession({ name: "seed.svg", artwork: original });
  const started = beginDraft(base);
  const { token } = started.draft;
  const curve = parseCurve(started.committed.artwork);
  const path = (x: number, y: number) =>
    curveText(dragCurve(curve, { index: 0, slot: 0 }, x, y));
  const first = updateDraft(started, token, {
    ...started.committed,
    artwork: path(62, 63),
  });
  const second = updateDraft(first, token, {
    ...started.committed,
    artwork: path(59, 64),
  });

  expect(visibleDocument(first).artwork).toBe(
    "M62 63 C48 51 46 27 60 15 C74 27 76 51 62 63 Z",
  );
  expect(visibleDocument(second).artwork).toBe(
    "M59 64 C45 52 46 27 60 15 C74 27 73 52 59 64 Z",
  );
  expect(curveText(curve)).toBe(original);
  expect(second.committed.artwork).toBe(original);
  expect(undo(commitDraft(second, token)).committed.artwork).toBe(original);
});

test("cubic midpoint split has exact control coordinates and leaves the source untouched", () => {
  const original = "M0 0 C0 12 12 12 12 0";
  const curve = parseCurve(original);
  expect(curveText(splitCurve(curve, 1, 0.5))).toBe(
    "M0 0 C0 6 3 9 6 9 C9 9 12 6 12 0",
  );
  expect(curveText(curve)).toBe(original);
});

test("relative shorthand normalizes without closing an adjacent subpath", () => {
  const curve = parseCurve("m1 2 h3 v4 m2 2 q3 2 4 0 t4 0");
  expect(curveText(curve)).toBe("M1 2 L4 2 L4 6 M6 8 Q9 10 10 8 Q11 6 14 8");
  const closed = toggleSubpath(curve, 1);
  expect(curveText(closed)).toBe("M1 2 L4 2 L4 6 Z M6 8 Q9 10 10 8 Q11 6 14 8");
  expect(toggleSubpath(closed, 1)).toEqual(curve);
});

test("arc parsing preserves radii and flags; midpoint insertion refuses arcs", () => {
  const curve = parseCurve("M5 6 a10 20 30 0 1 4 5");
  expect(curveText(curve)).toBe("M5 6 A10 20 30 0 1 9 11");
  expect(() => splitCurve(curve, 1, 0.5)).toThrow(
    "Choose a line or Bézier segment",
  );
  expect(() => parseCurve("M5 6 a10 20 30 2 1 4 5")).toThrow(
    "Invalid arc flag",
  );
});
