import {
  repeatSVG,
  makeMandala,
  exportSVG,
  parseSVG,
  type RepeatOptions,
  type MandalaOptions,
} from "../document/svg";
import type { ElementPath } from "../document/selection";
import type { RangeSpec } from "./types";

type Box = readonly [number, number, number, number];
type Parameter<K> = RangeSpec & { key: K; advanced?: boolean };
export type RepeatParameter = Exclude<keyof RepeatOptions, "branches">;

export const repeatDefaults = {
  count: 1,
  angle: 30,
  scale: 1,
  x: 0,
  y: 0,
  strokeDelta: 0,
  branches: 1,
} as const;
export const radial = {
  count: 11,
  branches: 1,
  angle: 30,
  scale: 1,
  x: 0,
  y: 0,
  strokeDelta: 0,
} as const;
export const branching = {
  count: 4,
  branches: 2,
  angle: 36,
  scale: 0.69,
  x: 5,
  y: -7,
  strokeDelta: 0,
} as const;

export function artCenter([x, y, width, height]: Box) {
  return {
    cx: Number((x + width / 2).toFixed(7)),
    cy: Number((y + height / 2).toFixed(7)),
  };
}

export function repeatParams(box: Box): readonly Parameter<RepeatParameter>[] {
  const [x, y, w, h] = box;
  const { cx, cy } = artCenter(box);
  return [
    { key: "count", label: "Generations", min: 1, max: 48, step: 1, reset: 1 },
    {
      key: "angle",
      label: "Rotation angle",
      min: -180,
      max: 180,
      step: 0.5,
      reset: 30,
      unit: "°",
      central: true,
    },
    {
      key: "scale",
      label: "Scale",
      min: 0.05,
      max: 3,
      step: 0.01,
      reset: 1,
      unit: "×",
    },
    {
      key: "x",
      label: "Offset X",
      min: -w,
      max: w,
      step: 0.1,
      reset: 0,
      central: true,
      advanced: true,
    },
    {
      key: "y",
      label: "Offset Y",
      min: -h,
      max: h,
      step: 0.1,
      reset: 0,
      central: true,
      advanced: true,
    },
    {
      key: "cx",
      label: "Pivot X",
      min: x,
      max: x + w,
      step: 0.1,
      reset: cx,
      advanced: true,
    },
    {
      key: "cy",
      label: "Pivot Y",
      min: y,
      max: y + h,
      step: 0.1,
      reset: cy,
      advanced: true,
    },
    {
      key: "strokeDelta",
      label: "Stroke step",
      min: -2,
      max: 2,
      step: 0.01,
      reset: 0,
      central: true,
      advanced: true,
    },
  ];
}

function result<T>(
  make: () => T,
): { value: T; error?: never } | { value?: never; error: string } {
  try {
    return { value: make() };
  } catch (error) {
    return { error: error instanceof Error ? error.message : String(error) };
  }
}

export function repeatCandidate(
  root: SVGSVGElement,
  path: ElementPath | undefined,
  options: RepeatOptions,
) {
  return result(() => {
    if (!path) throw Error("Select one shape or group to repeat.");
    const made = repeatSVG(root, path, options);
    parseSVG(exportSVG(made.svg));
    const last = made.last.at(-1)!;
    const parent = made.last.slice(0, -1);
    const ghosts = Array.from({ length: made.total }, (_, i) => [
      ...parent,
      last - made.total + 1 + i,
    ]);
    return { ...made, ghosts };
  });
}

export function mandalaParams(
  box: Box,
): readonly Parameter<keyof MandalaOptions>[] {
  const [x, y, w, h] = box;
  const { cx, cy } = artCenter(box);
  return [
    {
      key: "copies",
      label: "Petals per ring",
      min: 2,
      max: 48,
      step: 1,
      reset: 12,
    },
    { key: "rings", label: "Rings", min: 1, max: 6, step: 1, reset: 1 },
    {
      key: "phase",
      label: "Pattern rotation",
      min: -180,
      max: 180,
      step: 0.5,
      reset: 0,
      unit: "°",
      central: true,
    },
    {
      key: "ratio",
      label: "Ring scale",
      min: 0.25,
      max: 1,
      step: 0.01,
      reset: 0.7,
      unit: "×",
      advanced: true,
    },
    {
      key: "twist",
      label: "Ring twist",
      min: -180,
      max: 180,
      step: 0.5,
      reset: 15,
      unit: "°",
      central: true,
      advanced: true,
    },
    {
      key: "cx",
      label: "Center X",
      min: x,
      max: x + w,
      step: 0.1,
      reset: cx,
      advanced: true,
    },
    {
      key: "cy",
      label: "Center Y",
      min: y,
      max: y + h,
      step: 0.1,
      reset: cy,
      advanced: true,
    },
  ];
}

export function mandalaCandidate(
  root: SVGSVGElement,
  path: ElementPath | undefined,
  options: MandalaOptions,
) {
  return result(() => {
    if (!path) throw Error("Select one shape or group to start.");
    const made = makeMandala(root, path, options);
    parseSVG(exportSVG(made.svg));
    return made;
  });
}
