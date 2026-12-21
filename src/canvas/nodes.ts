import {
  changeNode,
  removeCurveNode,
  segmentPoints,
  splitCurve,
  toggleSubpath,
  type CurveSegment,
  type CurveHit,
} from "../document/svg";
import { topologyContext, type TopologyCommand } from "./curve-topology";
import { difference, project, type Point } from "./scene";

type GeometryCommand = "corner" | "smooth" | "symmetric";
export type NodeCommand =
  GeometryCommand | TopologyCommand | "midpoint" | "delete" | "toggle";
export const nodeCommands: readonly {
  id: NodeCommand;
  label: string;
  caption: string;
  help: string;
}[] = [
  {
    id: "corner",
    label: "Sharp node",
    caption: "Sharp",
    help: "Collapse the two tangents at each selected line or Bézier junction.",
  },
  {
    id: "smooth",
    label: "Smooth node",
    caption: "Smooth",
    help: "Align opposite tangents at each selected line or Bézier junction without making their lengths equal.",
  },
  {
    id: "symmetric",
    label: "Symmetric node",
    caption: "Symmetric",
    help: "Align opposite tangents and make their lengths equal at each selected line or Bézier junction.",
  },
  {
    id: "midpoint",
    label: "Insert midpoint",
    caption: "Midpoint",
    help: "Select one anchor beside a line or Bézier segment with room for another node.",
  },
  {
    id: "delete",
    label: "Delete node",
    caption: "Delete",
    help: "Select one interior anchor between line or Bézier segments.",
  },
  {
    id: "toggle",
    label: "Close or open subpath",
    caption: "Close path",
    help: "Select one anchor to add or remove its subpath's closing edge.",
  },
  {
    id: "reverse",
    label: "Reverse path direction",
    caption: "Reverse",
    help: "Reverse every contour to preserve compound fills and exact segment geometry.",
  },
  {
    id: "break",
    label: "Break path at anchor",
    caption: "Break",
    help: "Select one anchor on a closed contour or an interior anchor on an unfilled open contour. Retains the traced edges.",
  },
  {
    id: "join",
    label: "Join coincident endpoints",
    caption: "Join",
    help: "Select two coincident open ends on the same SVG path. Joining separate contours requires no fill.",
  },
];

export const anchorSlot = (c: CurveSegment) => c.v.length - 2;
const point = (v: readonly number[], slot = 0): Point => ({
  x: v[slot],
  y: v[slot + 1],
});
export const anchor = (c: CurveSegment) => point(c.v, anchorSlot(c));
const same = (a: Point, b: Point) => a.x === b.x && a.y === b.y;

/** An explicit closing segment can end on the same logical anchor as M. */
function anchorOwners(curve: readonly CurveSegment[]) {
  let first = -1;
  return curve.map((segment, index) => {
    if (segment.k === "M") first = index;
    if (segment.k === "Z") first = -1;
    return first >= 0 &&
      curve[index + 1]?.k === "Z" &&
      same(anchor(segment), anchor(curve[first]))
      ? first
      : index;
  });
}

export function moveAnchors(
  curve: readonly CurveSegment[],
  indices: readonly number[],
  delta: Point,
) {
  const owners = anchorOwners(curve);
  const selected = new Set(indices);
  const moves = (index: number) => selected.has(owners[index]);
  return curve.map((segment, index) => {
    const end = moves(index),
      start = moves(index - 1);
    const slots = new Set<number>();
    if (end && segment.k !== "Z") slots.add(anchorSlot(segment));
    if (segment.k === "C") {
      if (start) slots.add(0);
      if (end) slots.add(2);
    } else if (segment.k === "Q" && (start || end)) slots.add(0);
    const v = [...segment.v];
    for (const slot of slots) {
      v[slot] += delta.x;
      v[slot + 1] += delta.y;
    }
    return { k: segment.k, v };
  });
}

/** Project existing segment controls for display; edits run through the shared curve core. */
export function nodeOverlay(
  curve: readonly CurveSegment[],
  map: DOMMatrixReadOnly,
  selected: readonly number[] = [],
) {
  const anchors: (CurveHit & { p: Point })[] = [];
  const controls: (CurveHit & { p: Point })[] = [];
  const lines: { a: Point; b: Point }[] = [];
  const owners = anchorOwners(curve),
    active = new Set(selected);
  for (const [index, c] of curve.entries()) {
    if (c.k === "Z") continue;
    const end = anchor(c);
    if (owners[index] === index)
      anchors.push({ index, slot: anchorSlot(c), p: project(map, end) });
    const points =
      c.k === "C" || c.k === "Q" ? segmentPoints(curve, index) : null;
    if (!points) continue;
    const a = project(map, point(points[1]));
    const start = active.has(owners[index - 1]),
      finish = active.has(owners[index]);
    if (start || (c.k === "Q" && finish))
      controls.push({ index, slot: 0, p: a });
    if (start) lines.push({ a: project(map, point(points[0])), b: a });
    const b = c.k === "C" ? project(map, point(points[2])) : a;
    if (finish && c.k === "C") controls.push({ index, slot: 2, p: b });
    if (finish) lines.push({ a: project(map, end), b });
  }
  return { anchors, controls, lines };
}

function nodeContext(curve: readonly CurveSegment[], i: number) {
  let start = i,
    end = i + 1;
  while (start > 0 && !["M", "Z"].includes(curve[start]?.k)) start--;
  while (curve[end] && !["M", "Z"].includes(curve[end].k)) end++;
  const valid =
    i >= 0 && !!curve[i] && curve[i].k !== "Z" && curve[start]?.k === "M";
  const closed = valid && curve[end]?.k === "Z";
  const previous = valid && !!segmentPoints(curve, i);
  const next = valid && !!segmentPoints(curve, i + 1);
  const seam =
    closed &&
    i === start &&
    end > i + 1 &&
    !!segmentPoints(curve, end - 1) &&
    same(anchor(curve[start]), anchor(curve[end - 1]));
  const kind = next && (previous || seam);
  return {
    kind,
    previous,
    next,
    valid,
    size: end - start,
    closed,
    label: valid
      ? `Node ${i - start + 1}`
      : "Select an anchor or double-click a segment",
  };
}

/** Use the same context to disable controls and validate keyboard/API edits. */
export function nodeActions(
  curve: readonly CurveSegment[],
  indices: readonly number[],
  unfilled: boolean,
) {
  const i = indices.length === 1 ? indices[0] : -1;
  const context = nodeContext(curve, i);
  const kinds =
    indices.length > 0 &&
    indices.every((index) => nodeContext(curve, index).kind);
  const topology = topologyContext(curve, indices, unfilled);
  const allowed: Record<NodeCommand, boolean> = {
    ...topology.allowed,
    corner: kinds,
    smooth: kinds,
    symmetric: kinds,
    delete: context.previous && context.next,
    midpoint: curve.length < 600 && (context.previous || context.next),
    toggle:
      context.valid &&
      context.size >= 2 &&
      (context.closed || curve.length < 600),
  };
  function edit(cmd: NodeCommand): [CurveSegment[], readonly number[]] {
    if (!allowed[cmd])
      throw Error("The selected path or anchors do not support this action.");
    if (cmd === "reverse" || cmd === "break" || cmd === "join") {
      const [next, selected] = topology.edit(cmd),
        owners = anchorOwners(next);
      return [next, [...new Set(selected.map((index) => owners[index]))]];
    }
    if (cmd === "midpoint") {
      const j = context.next ? i + 1 : i;
      return [splitCurve(curve, j, 0.5), [j]];
    }
    if (cmd === "delete") return [removeCurveNode(curve, i), [i - 1]];
    if (cmd === "toggle") return [toggleSubpath(curve, i), [i]];
    return [
      indices.reduce((next, index) => changeNode(next, index, cmd), [...curve]),
      indices,
    ];
  }
  return {
    allowed,
    edit,
    closed: context.closed,
    label:
      indices.length > 1 ? `${indices.length} anchors selected` : context.label,
  };
}

/** Hit-test a sampled on-screen polyline, but split with the core's exact controls. */
export function nearestSegment(
  curve: readonly CurveSegment[],
  map: DOMMatrixReadOnly,
  target: Point,
) {
  let best = 8,
    hit: { index: number; t: number } | null = null;
  for (let index = 1; index < curve.length; index++) {
    const controls = segmentPoints(curve, index)?.map((v) =>
      project(map, point(v)),
    );
    if (!controls) continue;
    let a: Point = controls[0];
    for (let step = 1; step <= 32; step++) {
      const t = step / 32,
        u = 1 - t;
      const weights =
        controls.length === 2
          ? [u, t]
          : controls.length === 3
            ? [u * u, 2 * u * t, t * t]
            : [u * u * u, 3 * u * u * t, 3 * u * t * t, t * t * t];
      const b = controls.reduce(
        (p, c, i) => ({ x: p.x + c.x * weights[i], y: p.y + c.y * weights[i] }),
        { x: 0, y: 0 },
      );
      const d = difference(b, a),
        p = difference(target, a),
        len = d.x * d.x + d.y * d.y;
      const alpha = len
        ? Math.min(1, Math.max(0, (p.x * d.x + p.y * d.y) / len))
        : 0;
      const dist = Math.hypot(p.x - alpha * d.x, p.y - alpha * d.y),
        param = (step - 1 + alpha) / 32;
      if (dist < best && param > 0.01 && param < 0.99) {
        best = dist;
        hit = { index, t: param };
      }
      a = b;
    }
  }
  return hit;
}
