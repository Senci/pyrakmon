/** Transitional browser adapter exposed by spikes/svelte-host/vite.config.mjs. */
declare module "virtual:vector-svg-core" {
  export interface CurveSegment {
    k: "M" | "L" | "C" | "Q" | "A" | "Z";
    v: number[];
  }

  export interface CurveHit {
    readonly index: number;
    readonly slot: number;
  }

  export interface MandalaOptions {
    readonly copies: number;
    readonly rings: number;
    readonly phase: number;
    readonly ratio: number;
    readonly twist: number;
    readonly cx: number;
    readonly cy: number;
  }

  export const SAMPLE: string;
  export const rosetteSeed: string;
  export const mandalaDefaults: MandalaOptions;
  export const svgTextLimit: number;
  export function svgViewBox(
    raw: string,
  ): [number, number, number, number] | null;
  export function mandalaTransform(
    options: MandalaOptions,
    ring: number,
    copy: number,
  ): string | null;
  export function parseSVG(text: string): SVGSVGElement;
  export function parseAllowedSVG(
    text: string,
    projectAttribute: (node: Element, attribute: Attr) => boolean,
  ): SVGSVGElement;
  export function parseCurve(d: string, limit?: number): CurveSegment[];
  export function curveText(curve: readonly CurveSegment[]): string;
  export function dragCurve(
    curve: readonly CurveSegment[],
    hit: CurveHit,
    x: number,
    y: number,
  ): CurveSegment[];
  export function makeMandala(
    root: SVGSVGElement,
    path: readonly number[],
    options: MandalaOptions,
  ): { svg: SVGSVGElement; path: readonly number[] };
  export const mandalaOmitAttr: string;
  export function mandalaOmissions(node: Element, count?: number): number[];
  export function applyMandalaOmissions(clone: Element, slot: number): boolean;
  export function exportSVG(root: SVGSVGElement): string;
  type Path = readonly number[];
  type Curve = readonly CurveSegment[];
  export function splitCurve(
    curve: Curve,
    index: number,
    t: number,
  ): CurveSegment[];
  export function segmentPoints(curve: Curve, index: number): number[][] | null;
  export function changeNode(
    curve: Curve,
    index: number,
    kind: "corner" | "smooth" | "symmetric",
  ): CurveSegment[];
  export function toggleSubpath(curve: Curve, index: number): CurveSegment[];
  export function removeCurveNode(curve: Curve, index: number): CurveSegment[];
  export function serializeSVG(root: SVGSVGElement): string;
  export function nodeAt(
    root: SVGSVGElement,
    path: Path,
  ): SVGElement | undefined;
  export function editSVG(
    root: SVGSVGElement,
    path: Path,
    key: string,
    value: string,
  ): SVGSVGElement;
  export function patternPath(root: SVGSVGElement, path: Path): Path | null;
  export function refreshMandala(
    root: SVGSVGElement,
    path: Path,
    options: MandalaOptions,
  ): void;
  export function validateMandala(options: MandalaOptions): void;
  export interface RepeatOptions {
    count: number;
    angle: number;
    scale: number;
    x: number;
    y: number;
    cx: number;
    cy: number;
    strokeDelta: number;
    branches?: 1 | 2;
  }
  export function repeatSVG(
    root: SVGSVGElement,
    path: Path,
    options: RepeatOptions,
  ): { svg: SVGSVGElement; last: Path; total: number };
  export type Unit = "mm" | "cm" | "in" | "px" | "pt" | "pc";
  export const unitsPx: Readonly<Record<Unit, number>>;
  export const documentPresets: Readonly<
    Record<string, readonly (readonly [string, string, number, number, Unit])[]>
  >;
  export function svgLength(
    raw: string | null,
  ): { value: number; unit: Unit } | null;
  export function artBox(root: SVGSVGElement): [number, number, number, number];
  export function resizeDocument(
    root: SVGSVGElement,
    w: number,
    h: number,
    unit: Unit,
  ): SVGSVGElement;
  export function blankDocument(
    w: number,
    h: number,
    unit: Unit,
  ): SVGSVGElement;
  export function inspectLaser(root: SVGSVGElement): {
    physical: [number, number] | null;
    open: Path[];
    duplicate: Path[];
  };
  export function parseGcode(text: string): {
    segments: { x0: number; y0: number; x: number; y: number; mark: boolean }[];
    bounds: { minX: number; minY: number; maxX: number; maxY: number };
    problem: { line: number; message: string } | null;
    hasUnits: boolean;
    hasDistance: boolean;
  };
}
