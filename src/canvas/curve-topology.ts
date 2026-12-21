import type { CurveSegment } from "../document/svg";

export type TopologyCommand = "reverse" | "break" | "join";
type Range = { start: number; last: number; closed: boolean };
type Edit = [CurveSegment[], number[]];
const endpoint = (s: CurveSegment) => s.v.slice(-2);
const coincident = (a: CurveSegment, b: CurveSegment) => {
  const [x, y] = endpoint(a),
    [u, v] = endpoint(b);
  return x === u && y === v;
};
const moveTo = (s: CurveSegment): CurveSegment => ({ k: "M", v: endpoint(s) });

// A command after Z without an M is legal SVG but not an explicit contour
// in our Node UI. Decline topology edits instead of silently reinterpreting it.
function rangesOf(curve: readonly CurveSegment[]): Range[] | null {
  const ranges: Range[] = [];
  for (let start = 0; start < curve.length;) {
    if (curve[start].k !== "M") return null;
    let next = start + 1;
    while (curve[next] && !["M", "Z"].includes(curve[next].k)) next++;
    const closed = curve[next]?.k === "Z";
    ranges.push({ start, last: next - 1, closed });
    start = next + Number(closed);
  }
  return ranges;
}

/** Reverse the line/curve geometry without fitting or resampling it. */
function reversed(curve: readonly CurveSegment[], { start, last }: Range) {
  const next = [moveTo(curve[last])];
  for (let i = last; i > start; i--) {
    const { k, v } = curve[i],
      previous = endpoint(curve[i - 1]);
    const controls =
      k === "C"
        ? [...v.slice(2, 4), ...v.slice(0, 2)]
        : k === "A"
          ? [...v.slice(0, 4), 1 - v[4]]
          : v.slice(0, -2);
    next.push({ k, v: [...controls, ...previous] });
  }
  return next;
}

export function topologyContext(
  curve: readonly CurveSegment[],
  indices: readonly number[],
  unfilled: boolean,
) {
  const ranges = rangesOf(curve) ?? [];
  const [i, j] = indices;
  const range = ranges.find(({ start, last }) => i >= start && i <= last);
  const openEnds = (index: number) =>
    ranges.find(
      ({ start, last, closed }) =>
        !closed && start !== last && (start === index || last === index),
    );
  const left = openEnds(Math.min(i, j)),
    right = openEnds(Math.max(i, j));
  const allowed: Record<TopologyCommand, boolean> = {
    reverse: ranges.some(({ start, last }) => last > start),
    break:
      indices.length === 1 &&
      !!range &&
      range.last > range.start &&
      (range.closed ||
        (unfilled && curve.length < 600 && i > range.start && i < range.last)),
    join:
      indices.length === 2 &&
      !!left &&
      !!right &&
      (left === right ? curve.length < 600 : unfilled) &&
      coincident(curve[i], curve[j]),
  };
  function edit(cmd: TopologyCommand): Edit {
    if (!allowed[cmd])
      throw Error("The selected path or anchors do not support this action.");
    if (cmd === "reverse") {
      // Reverse all contours together; reversing only one can change nonzero fills.
      const next = ranges.flatMap((r) => [
        ...reversed(curve, r),
        ...curve.slice(r.last + 1, r.last + 1 + Number(r.closed)),
      ]);
      return [
        next,
        indices.map((index) => {
          const r = ranges.find(
            ({ start, last }) => index >= start && index <= last,
          )!;
          return r.start + r.last - index;
        }),
      ];
    }
    if (cmd === "break" && range) {
      const { start, last, closed } = range;
      if (!closed)
        return [
          [...curve.slice(0, i + 1), moveTo(curve[i]), ...curve.slice(i + 1)],
          [i, i + 1],
        ];
      const closing: CurveSegment[] = coincident(curve[last], curve[start])
        ? []
        : [{ k: "L", v: endpoint(curve[start]) }];
      const contour = [
        moveTo(curve[i]),
        ...curve.slice(i + 1, last + 1),
        ...closing,
        ...curve.slice(start + 1, i + 1),
      ];
      return [
        [...curve.slice(0, start), ...contour, ...curve.slice(last + 2)],
        [start, start + contour.length - 1],
      ];
    }
    if (!left || !right) throw Error("Select two coincident open endpoints.");
    if (left === right) {
      const at = left.last + 1;
      return [
        [...curve.slice(0, at), { k: "Z", v: [] }, ...curve.slice(at)],
        [left.start],
      ];
    }
    const a = Math.min(i, j),
      b = Math.max(i, j);
    const leading =
      a === left.last
        ? curve.slice(left.start, left.last + 1)
        : reversed(curve, left);
    const trailing =
      b === right.start
        ? curve.slice(right.start, right.last + 1)
        : reversed(curve, right);
    return [
      [
        ...curve.slice(0, left.start),
        ...leading,
        ...trailing.slice(1),
        ...curve.slice(left.last + 1, right.start),
        ...curve.slice(right.last + 1),
      ],
      [left.start + leading.length - 1],
    ];
  }
  return { allowed, edit };
}
