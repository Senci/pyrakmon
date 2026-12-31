import type { ElementPath } from "../document/selection";
import {
  artBox,
  nodeAt,
  patternPath,
  refreshMandala,
  type MandalaOptions,
} from "../document/svg";

export const svgNS = "http://www.w3.org/2000/svg";
export const tags = new Set([
  "g",
  "rect",
  "circle",
  "ellipse",
  "line",
  "polyline",
  "polygon",
  "path",
]);
export const key = (path: ElementPath) => path.join(".");
export const prefix = (a: ElementPath, b: ElementPath) =>
  a.length <= b.length && a.every((i, j) => i === b[j]);
export const rounded = (n: number) => Number(n.toFixed(7));
export type Point = { x: number; y: number };
export const project = (matrix: DOMMatrixReadOnly, { x, y }: Point) =>
  new DOMPoint(x, y).matrixTransform(matrix);
export const difference = (a: Point, b: Point) => ({
  x: a.x - b.x,
  y: a.y - b.y,
});
export const client = (e: MouseEvent) => ({ x: e.clientX, y: e.clientY });

export function graphics(
  root: SVGSVGElement,
  path: ElementPath,
): SVGGraphicsElement | null {
  const node = nodeAt(root, path);
  return node instanceof SVGGraphicsElement ? node : null;
}

export function inverse(node: SVGGraphicsElement | null) {
  const m = node?.getScreenCTM()?.inverse();
  return m && [m.a, m.b, m.c, m.d, m.e, m.f].every(Number.isFinite) ? m : null;
}

/**
 * Reconcile the trusted viewport clone by element-child path. No stage markup is serialized.
 *
 * The clone is part of the host page, so its IDs and the paint that refers to them start
 * with `scope:`. Otherwise a file could shadow the host's elements and gradients.
 */
export function render(root: SVGSVGElement, art: SVGSVGElement, scope: string) {
  const scoped = ({ name, value }: Attr) =>
    name === "id"
      ? value && `${scope}:${value}`
      : name === "fill" || name === "stroke"
        ? value.replace(/^url\(#/, `url(#${scope}:`)
        : value;
  function copy(src: Element) {
    const dst = src.cloneNode(false) as Element;
    sync(dst, src);
    return dst;
  }
  function sync(dst: Element, src: Element) {
    for (const attr of Array.from(dst.attributes)) {
      if (!src.hasAttributeNS(attr.namespaceURI, attr.localName))
        dst.removeAttributeNS(attr.namespaceURI, attr.localName);
    }
    for (const attr of src.attributes) {
      const value = scoped(attr);
      if (dst.getAttributeNS(attr.namespaceURI, attr.localName) !== value)
        dst.setAttributeNS(attr.namespaceURI, attr.name, value);
    }
    if (src.localName === "title" || src.localName === "desc") {
      if (dst.textContent !== src.textContent)
        dst.textContent = src.textContent;
      return;
    }
    for (const [i, child] of Array.from(src.children).entries()) {
      const existing = dst.children[i];
      if (existing?.localName === child.localName) sync(existing, child);
      else if (existing) existing.replaceWith(copy(child));
      else dst.append(copy(child));
    }
    while (dst.children.length > src.children.length)
      dst.lastElementChild!.remove();
  }
  sync(root, art);
  // Match prototype fallback coordinates when artwork has physical sizes but no viewBox.
  const explicit = art
    .getAttribute("viewBox")
    ?.trim()
    .split(/[ ,]+/)
    .map(Number);
  if (
    !explicit ||
    explicit.length !== 4 ||
    !explicit.every(Number.isFinite) ||
    explicit[2] <= 0 ||
    explicit[3] <= 0
  )
    root.setAttribute("viewBox", artBox(art).join(" "));
}

export function exactHitPath(
  root: SVGSVGElement,
  target: EventTarget | null,
): ElementPath | null {
  if (
    !(target instanceof SVGGraphicsElement) ||
    target === root ||
    !root.contains(target)
  )
    return null;
  const path: number[] = [];
  let current: Element = target;
  while (current !== root) {
    const parent = current.parentElement!;
    path.unshift(Array.from(parent.children).indexOf(current));
    current = parent;
  }
  return path;
}

export function hitPath(
  root: SVGSVGElement,
  target: EventTarget | null,
  nodeMode: boolean,
): ElementPath | null {
  const path = exactHitPath(root, target);
  if (!path) return null;
  const pattern = patternPath(root, path);
  if (pattern && path[pattern.length] > 0)
    return nodeMode
      ? [...pattern, 0, ...path.slice(pattern.length + 1)]
      : pattern;
  return path;
}

/** Prefer editable artwork to overlapping Mandala replicas. An isolated replica
 * still points to its pattern (Select) or corresponding seed (Node/Alt). */
export function artworkHit(root: SVGSVGElement, p: Point, deep: boolean) {
  let replica: SVGGraphicsElement | undefined;
  const pick = (element: SVGGraphicsElement) => {
    const leaf = hitPath(root, element, deep);
    return leaf && { element, leaf, path: deep ? leaf : leaf.slice(0, 1) };
  };
  for (const element of root.ownerDocument.elementsFromPoint(p.x, p.y)) {
    if (
      !(element instanceof SVGGraphicsElement) ||
      element === root ||
      !root.contains(element)
    )
      continue;
    if (element.closest("[data-pyrakmon-ghost]")) continue;
    const instance = element.closest("[data-vs-instance]");
    if (instance && instance.getAttribute("data-vs-instance") !== "0") {
      replica ??= element;
      continue;
    }
    const hit = pick(element);
    if (hit) return hit;
  }
  const hit = replica && pick(replica);
  return hit ? { ...hit, replica: true } : null;
}

/** Click-only tolerance, on the rendered clone and only after exact hit testing. */
export function nearbyStroke(root: SVGSVGElement, p: Point) {
  let best: SVGGeometryElement | null = null;
  let limit = 3;
  for (const node of Array.from(
    root.querySelectorAll("path,rect,circle,ellipse,line,polyline,polygon"),
  ).reverse()) {
    if (
      !(node instanceof SVGGeometryElement) ||
      node.closest(
        '[data-pyrakmon-ghost], [data-vs-instance]:not([data-vs-instance="0"])',
      )
    )
      continue;
    const r = node.getBoundingClientRect();
    const pad = limit + 1;
    if (
      p.x < r.left - pad ||
      p.x > r.right + pad ||
      p.y < r.top - pad ||
      p.y > r.bottom + pad
    )
      continue;
    const style = getComputedStyle(node);
    if (
      style.stroke === "none" ||
      style.visibility !== "visible" ||
      style.pointerEvents === "none" ||
      style.strokeOpacity === "0" ||
      style.opacity === "0"
    )
      continue;
    const width = Number.parseFloat(style.strokeWidth);
    const map = node.getScreenCTM();
    if (!map || !Number.isFinite(width) || width <= 0) continue;
    const { a, b, c, d } = map;
    // Largest singular value bounds screen expansion even under skew.
    const scale =
      style.vectorEffect === "non-scaling-stroke"
        ? 1
        : (Math.hypot(a + d, b - c) + Math.hypot(a - d, b + c)) / 2;
    const local = project(map.inverse(), p);
    if (
      !scale ||
      width * scale > 2 ||
      !Number.isFinite(local.x) ||
      !Number.isFinite(local.y)
    )
      continue;
    const inline = node.getAttribute("style");
    const touches = (distance: number) => {
      node.style.setProperty(
        "stroke-width",
        `${width + (2 * distance) / scale}px`,
        "important",
      );
      return node.isPointInStroke(local);
    };
    try {
      if (!touches(limit)) continue;
      let low = 0,
        high = limit;
      for (let i = 0; i < 6; i++) {
        const mid = (low + high) / 2;
        if (touches(mid)) high = mid;
        else low = mid;
      }
      if (!best || high < limit - 0.045) {
        best = node;
        limit = high;
      }
    } finally {
      if (inline === null) node.removeAttribute("style");
      else node.setAttribute("style", inline);
    }
  }
  return best ? hitPath(root, best, true) : null;
}

/** Update linked copies once on the detached candidate, even when several seed descendants changed. */
export function regenerate(root: SVGSVGElement, paths: readonly ElementPath[]) {
  const seen = new Set<string>();
  for (const path of paths) {
    const linked = patternPath(root, path);
    if (!linked || path[linked.length] !== 0 || seen.has(key(linked))) continue;
    const options = nodeAt(root, linked)?.getAttribute("data-vs-mandala");
    if (options)
      refreshMandala(root, linked, JSON.parse(options) as MandalaOptions);
    seen.add(key(linked));
  }
}

/** Hidden itself or through a parent group. */
export function isHidden(root: SVGSVGElement, path: ElementPath) {
  return !!nodeAt(root, path)?.closest('[display="none"]');
}

export function editable(root: SVGSVGElement, path: ElementPath) {
  const node = nodeAt(root, path);
  const group = patternPath(root, path);
  return (
    !!node &&
    tags.has(node.localName) &&
    (!group ||
      path.length === group.length ||
      (path[group.length] === 0 && !node.hasAttribute("data-vs-instance")))
  );
}
