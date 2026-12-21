import {
  curveText,
  dragCurve,
  exportSVG,
  makeMandala,
  parseCurve,
  parseSVG,
} from "virtual:vector-svg-core";

// The detached pattern is never mounted. In editor state only the seed path
// changes; transforms and the document’s physical size are shared by both hosts.
const source =
  '<svg xmlns="http://www.w3.org/2000/svg" width="120mm" height="120mm" viewBox="0 0 120 120" fill="none" stroke="#82e9ce" stroke-width="0.34"><path id="Petal-seed" d="M60 60 C46 48 46 27 60 15 C74 27 74 48 60 60 Z"/></svg>';
const initial = makeMandala(parseSVG(source), [0], {
  copies: 12,
  rings: 1,
  phase: 0,
  ratio: 0.7,
  twist: 15,
  cx: 60,
  cy: 60,
}).svg as SVGSVGElement;
const seed = initial.querySelector("path")!;
export const initialPath = seed.getAttribute("d")!;
export const viewBox = initial.getAttribute("viewBox")!;
export const style = {
  fill: initial.getAttribute("fill"),
  stroke: initial.getAttribute("stroke"),
  strokeWidth: initial.getAttribute("stroke-width"),
};
export const transforms = Array.from(
  initial.querySelectorAll("g[data-vs-instance]"),
  (node) => node.getAttribute("transform"),
);

// First cubic's incoming control, in seed coordinates.
const control = { index: 1, slot: 2 };
export const handle = (path: string): [number, number] => {
  const { v } = parseCurve(path)[control.index];
  return [v[control.slot], v[control.slot + 1]];
};
export const moveHandle = (path: string, x: number, y: number): string => {
  if (!Number.isFinite(x) || !Number.isFinite(y)) return path;
  return curveText(
    dragCurve(
      parseCurve(path),
      control,
      Math.round(x * 1e5) / 1e5,
      Math.round(y * 1e5) / 1e5,
    ),
  );
};
export function serialize(path: string): string {
  const svg = initial.cloneNode(true) as SVGSVGElement;
  for (const petal of svg.querySelectorAll("path"))
    petal.setAttribute("d", path);
  return exportSVG(svg);
}
