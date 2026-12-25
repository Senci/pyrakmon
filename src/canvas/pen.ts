import type { CurveSegment } from "../document/svg";
import { rounded, type Point } from "./scene";

export interface PenAnchor {
  point: Point;
  outgoing?: Point;
}

// Leave room for an explicit cubic return to the first anchor and the close command.
export const penAnchorLimit = 598;

export function incoming({ point, outgoing }: PenAnchor): Point {
  return outgoing
    ? {
        x: rounded(2 * point.x - outgoing.x),
        y: rounded(2 * point.y - outgoing.y),
      }
    : point;
}

export function penSegments(
  anchors: readonly PenAnchor[],
  closed = false,
): CurveSegment[] {
  const first = anchors[0];
  if (!first) return [];
  const xy = ({ x, y }: Point) => [x, y];
  function edge(from: PenAnchor, to: PenAnchor): CurveSegment {
    return from.outgoing || to.outgoing
      ? {
          k: "C",
          v: [
            ...xy(from.outgoing ?? from.point),
            ...xy(incoming(to)),
            ...xy(to.point),
          ],
        }
      : { k: "L", v: xy(to.point) };
  }
  const segments: CurveSegment[] = [{ k: "M", v: xy(first.point) }];
  for (let i = 1; i < anchors.length; i++)
    segments.push(edge(anchors[i - 1], anchors[i]));
  if (closed && anchors.length > 1) {
    const seam = edge(anchors[anchors.length - 1], first);
    // Z supplies the straight closing edge; only curved seams need an explicit return.
    if (seam.k === "C") segments.push(seam);
    segments.push({ k: "Z", v: [] });
  }
  return segments;
}
