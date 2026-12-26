import { uniqueName } from "./names";
import type { ElementPath } from "./selection";
import { nodeAt } from "./svg";

const svgNS = "http://www.w3.org/2000/svg";
const targets = ["fill", "stroke"] as const;

/** The gradient a paint value points to, or null for ordinary colors. */
export const gradientId = (paint: string | null | undefined) =>
  paint?.trim().match(/^url\(#([\w.:-]+)\)$/)?.[1] ?? null;

const painted = (root: Element) => [
  root,
  ...root.querySelectorAll('[fill^="url("], [stroke^="url("]'),
];

function used(root: Element) {
  const ids = new Set<string>();
  for (const node of painted(root))
    for (const target of targets) {
      const id = gradientId(node.getAttribute(target));
      if (id) ids.add(id);
    }
  return ids;
}

const find = (root: Element, id: string) =>
  Array.from(root.querySelectorAll("defs > *")).find((node) => node.id === id);

function define(root: Element, gradient: Element) {
  let defs = root.querySelector(":scope > defs");
  if (!defs) {
    defs = root.ownerDocument.createElementNS(svgNS, "defs");
    root.append(defs); // Last, so existing element paths stay valid.
  }
  defs.append(root.ownerDocument.importNode(gradient, true));
}

/** Give a partial copy the definitions its paint refers to. */
export function copyGradients(from: Element, to: Element) {
  for (const id of used(to)) {
    const gradient = find(from, id);
    if (gradient) define(to, gradient);
  }
}

/** Move used gradients into `to`, reusing equal ones and renaming collisions in `from`. */
export function mergeGradients(from: Element, to: Element) {
  const names = new Set(
    Array.from(to.querySelectorAll("[id]"), (node) => node.id),
  );
  const renamed = new Map<string, string>();
  for (const id of used(from)) {
    const gradient = find(from, id)?.cloneNode(true) as Element | undefined;
    if (!gradient) continue;
    const same = Array.from(to.querySelectorAll("defs > *")).find((node) => {
      gradient.id = node.id;
      return node.isEqualNode(gradient);
    });
    if (!same) {
      gradient.id = uniqueName(id, names);
      names.add(gradient.id);
      define(to, gradient);
    }
    renamed.set(id, gradient.id);
  }
  for (const node of painted(from))
    for (const target of targets) {
      const next = renamed.get(gradientId(node.getAttribute(target)) ?? "");
      if (next) node.setAttribute(target, `url(#${next})`);
    }
}

export interface GradientStop {
  /** 0 to 1 along the gradient. */
  readonly offset: number;
  readonly color: string;
  readonly opacity: number;
}
export interface Gradient {
  readonly kind: "linear" | "radial";
  readonly stops: readonly GradientStop[];
  /** Degrees clockwise from left-to-right; `null` for radial or custom geometry. */
  readonly angle: number | null;
}

const clamp = (value: number) =>
  Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0;
const fraction = (raw: string | null, fallback: number) =>
  raw === null
    ? fallback
    : clamp(Number.parseFloat(raw) / (raw.trim().endsWith("%") ? 100 : 1));
const round = (value: number) => Number(value.toFixed(5));

/** Six-digit hex plus alpha, whatever notation the file used. */
function resolve(color: string): [string, number] {
  const context = document.createElement("canvas").getContext("2d");
  if (!context) return ["#000000", 1];
  context.fillStyle = "#000000";
  context.fillStyle = color;
  const value = String(context.fillStyle);
  const rgba = value.match(/^rgba\((\d+), (\d+), (\d+), ([\d.]+)\)$/);
  return rgba
    ? [
        `#${rgba
          .slice(1, 4)
          .map((part) => Number(part).toString(16).padStart(2, "0"))
          .join("")}`,
        Number(rgba[4]),
      ]
    : [value, 1];
}

export function readGradient(root: Element, paint: string): Gradient | null {
  const id = gradientId(paint);
  const node = id && find(root, id);
  if (!node) return null;
  let last = 0;
  const stops = Array.from(node.children, (stop) => {
    const [color, alpha] = resolve(stop.getAttribute("stop-color") ?? "black");
    // SVG never lets a stop go back behind the one before it.
    last = Math.max(last, fraction(stop.getAttribute("offset"), 0));
    return {
      offset: last,
      color,
      opacity: round(alpha * fraction(stop.getAttribute("stop-opacity"), 1)),
    };
  });
  const linear = node.localName === "linearGradient";
  let angle: number | null = null;
  if (
    linear &&
    !node.hasAttribute("gradientTransform") &&
    node.getAttribute("gradientUnits") !== "userSpaceOnUse"
  ) {
    const at = (key: string, fallback: number) => {
      const raw = node.getAttribute(key);
      if (raw === null) return fallback;
      return Number.parseFloat(raw) / (raw.trim().endsWith("%") ? 100 : 1);
    };
    const degrees =
      (Math.atan2(at("y2", 0) - at("y1", 0), at("x2", 1) - at("x1", 0)) * 180) /
      Math.PI;
    angle = Number.isFinite(degrees)
      ? Number(((degrees + 360) % 360).toFixed(2))
      : null;
  }
  return { kind: linear ? "linear" : "radial", stops, angle };
}

/**
 * Define `next` for these objects and return their paint value. Other objects
 * keep the gradient they shared. Position and shape stay unless kind or angle change.
 */
export function defineGradient(
  root: SVGSVGElement,
  paths: readonly ElementPath[],
  target: (typeof targets)[number],
  next: Gradient,
) {
  const paint = nodeAt(root, paths[0])?.getAttribute(target) ?? "";
  const old = find(root, gradientId(paint) ?? "");
  const before = readGradient(root, paint);
  const keep = old && before?.kind === next.kind && before.angle === next.angle;
  const node = keep
    ? (old.cloneNode(false) as Element)
    : root.ownerDocument.createElementNS(svgNS, `${next.kind}Gradient`);
  if (!keep && next.kind === "linear" && next.angle) {
    const radians = (next.angle * Math.PI) / 180;
    const x = Math.cos(radians),
      y = Math.sin(radians);
    // Long enough for the first and last color to reach the corners.
    const half = (Math.abs(x) + Math.abs(y)) / 2;
    for (const [key, value] of [
      ["x1", 0.5 - x * half],
      ["y1", 0.5 - y * half],
      ["x2", 0.5 + x * half],
      ["y2", 0.5 + y * half],
    ] as const)
      node.setAttribute(key, String(round(value)));
  }
  for (const { offset, color, opacity } of [...next.stops].sort(
    (a, b) => a.offset - b.offset,
  )) {
    const stop = root.ownerDocument.createElementNS(svgNS, "stop");
    stop.setAttribute("offset", String(round(offset)));
    stop.setAttribute("stop-color", color);
    if (opacity < 1) stop.setAttribute("stop-opacity", String(round(opacity)));
    node.append(stop);
  }
  const names = new Set(
    Array.from(root.querySelectorAll("[id]"), ({ id }) => id),
  );
  node.id = uniqueName("gradient", names);
  define(root, node);
  return `url(#${node.id})`;
}

/** Drop definitions that nothing refers to. An empty `defs` keeps paths valid. */
export function pruneGradients(root: Element) {
  const ids = used(root);
  for (const node of root.querySelectorAll("defs > *"))
    if (!ids.has(node.id)) node.remove();
}
