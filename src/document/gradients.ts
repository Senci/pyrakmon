import { uniqueName } from "./names";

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
