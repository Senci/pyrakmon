import type { ElementPath } from "./selection";
import {
  mandalaOmissions,
  mandalaOmitAttr,
  nodeAt,
  patternPath,
  refreshMandala,
  type MandalaOptions,
} from "./svg";

export type GeneratedShape = {
  seedPath: ElementPath;
  slot: number;
};

/** Resolve a visible replica through the projected seed tree, not by raw child index. */
export function generatedShapeAt(
  root: SVGSVGElement,
  path: ElementPath,
): GeneratedShape | undefined {
  const pattern = patternPath(root, path);
  if (!pattern || !isSeedLeaf(nodeAt(root, path))) return;
  const slot = path[pattern.length];
  if (slot <= 0 || path[pattern.length + 1] !== 0) return;
  const seedPath = [...pattern, 0, 0];
  let seed = nodeAt(root, seedPath);
  for (const index of path.slice(seedPath.length)) {
    const child =
      seed &&
      Array.from(seed.children).filter(
        (part) => !mandalaOmissions(part).includes(slot),
      )[index];
    if (!child) return;
    seedPath.push(Array.from(seed!.children).indexOf(child));
    seed = child as SVGElement;
  }
  if (isSeedLeaf(seed) && !mandalaOmissions(seed).includes(slot))
    return { seedPath, slot };
}

export function isSeedLeaf(
  node: Element | undefined,
): node is SVGGeometryElement {
  return node instanceof SVGGeometryElement;
}

/** Modify a detached candidate only. Override identity lives on the actual seed leaf. */
export function setGeneratedShapeRemoved(
  root: SVGSVGElement,
  { seedPath, slot }: GeneratedShape,
  remove: boolean,
) {
  const pattern = patternPath(root, seedPath);
  const leaf = nodeAt(root, seedPath);
  if (
    !pattern ||
    !isSeedLeaf(leaf) ||
    seedPath[pattern.length] !== 0 ||
    seedPath[pattern.length + 1] !== 0
  )
    return false;
  const group = nodeAt(root, pattern)!;
  const options = JSON.parse(
    group.getAttribute("data-vs-mandala")!,
  ) as MandalaOptions;
  const count = options.copies * options.rings;
  if (!Number.isInteger(slot) || slot <= 0 || slot >= count) return false;
  const omissions = mandalaOmissions(leaf, count);
  if (omissions.includes(slot) === remove) return false;
  const next = remove
    ? [...omissions, slot].sort((a, b) => a - b)
    : omissions.filter((value) => value !== slot);
  if (next.length) leaf.setAttribute(mandalaOmitAttr, next.join(","));
  else leaf.removeAttribute(mandalaOmitAttr);
  refreshMandala(root, pattern, options);
  return true;
}
