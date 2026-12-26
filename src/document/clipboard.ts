import { copyGradients, mergeGradients } from "./gradients";
import { inheritedPaint, shapes, uniqueIds } from "./object-edits";
import { bindSelection, type ElementPath } from "./selection";
import {
  commitDocument,
  type DocumentSession,
  type DocumentSnapshot,
} from "./session";
import { svgAffine } from "../geometry/svg-input";
import { fitBox, openSVG, userLength } from "./convert";
import { unitSize } from "./units";
import {
  artBox,
  exportSVG,
  nodeAt,
  parseSVG,
  readSnapshot,
  snapshotSVG,
  svgLength,
  unitsPx,
} from "./svg";

/** What a missing root attribute means, when the target root sets one. */
const initialPaint: Record<string, string> = {
  fill: "#000000",
  "fill-opacity": "1",
  "fill-rule": "nonzero",
  stroke: "none",
  "stroke-width": "1",
  "stroke-opacity": "1",
  "stroke-linecap": "butt",
  "stroke-linejoin": "miter",
  "stroke-miterlimit": "4",
  "stroke-dasharray": "none",
  "stroke-dashoffset": "0",
};

export function looksLikeSvg(text: string) {
  let rest = text.trimStart().replace(/^<\?xml[^>]*>/i, "");
  for (;;) {
    rest = rest.trimStart();
    const comment = rest.startsWith("<!--");
    if (!comment && !/^<!DOCTYPE/i.test(rest)) return /^<svg[\s>]/i.test(rest);
    const end = rest.indexOf(comment ? "-->" : ">");
    if (end < 0) return false;
    rest = rest.slice(end + (comment ? 3 : 1));
  }
}

const pageAttributes = [
  "width",
  "height",
  "viewBox",
  "preserveAspectRatio",
  "transform",
];
const samePage = (a: Element, b: Element) =>
  pageAttributes.every((key) => a.getAttribute(key) === b.getAttribute(key));

/** From the user space of a root's children to CSS pixels on its page. */
function pageMatrix(root: SVGSVGElement) {
  const box = artBox(root);
  const unit = unitSize(root);
  const size = (key: string, fallback: number) => {
    const length = svgLength(root.getAttribute(key));
    return length ? length.value * unitsPx[length.unit] : fallback;
  };
  const [scaleX, scaleY, x, y] = fitBox(
    box,
    size("width", box[2] * unit),
    size("height", box[3] * unit),
    root.getAttribute("preserveAspectRatio"),
  );
  return new DOMMatrix([scaleX, 0, 0, scaleY, x, y]).multiply(
    new DOMMatrix([...svgAffine(root.getAttribute("transform") ?? "")]),
  );
}

/** Percentages would follow the other page, so they become numbers. */
function fixPercentages(items: readonly Element[], page: SVGSVGElement) {
  const [, , width, height] = artBox(page);
  for (const item of items)
    for (const node of [item, ...item.querySelectorAll("*")])
      for (const { name, value } of Array.from(node.attributes))
        if (
          value.trim().endsWith("%") &&
          /^(?:[xy][12]?|c[xy]|r[xy]?|width|height|stroke-width|stroke-dashoffset)$/.test(
            name,
          )
        )
          node.setAttribute(
            name,
            String(userLength(name, value, { width, height })),
          );
}

/**
 * Plain SVG text for the selection. Parent groups come along as empty shells, so
 * transforms, inherited paint and opacity survive; linked copies become shapes.
 */
export function copyArtwork(
  snapshot: DocumentSnapshot,
  paths: readonly ElementPath[],
): string | null {
  const root = readSnapshot(snapshot);
  const nodes = paths
    .filter((path) => path.length)
    .map((path) => nodeAt(root, path))
    .filter((node): node is SVGElement => !!node && shapes.has(node.localName))
    .sort((a, b) =>
      a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1,
    );
  if (!nodes.length) return null;
  const out = root.cloneNode(false) as SVGSVGElement;
  const shells = new Map<Element, Element>([[root, out]]);
  const shellOf = (parent: Element): Element => {
    const known = shells.get(parent);
    if (known) return known;
    const shell = parent.cloneNode(false) as Element;
    shell.removeAttribute("id");
    shellOf(parent.parentElement!).append(shell);
    shells.set(parent, shell);
    return shell;
  };
  for (const node of nodes)
    shellOf(node.parentElement!).append(node.cloneNode(true));
  copyGradients(root, out);
  return exportSVG(out);
}

/** Paste at the same physical place and size, as one validated undo step. */
export function pasteArtwork(session: DocumentSession, text: string) {
  if (session.draft) throw Error("Finish the active edit first.");
  const { root: source, omitted } = openSVG(text);
  const root = readSnapshot(session.committed);
  mergeGradients(source, root);
  const items = Array.from(source.children)
    .filter((node) => shapes.has(node.localName))
    .map((node) => root.ownerDocument.importNode(node, true));
  if (!items.length) throw Error("The clipboard SVG has no shapes to paste.");
  uniqueIds(root, items);

  const paint = [...inheritedPaint, "opacity"].flatMap((name) => {
    const own = source.getAttribute(name);
    if (own === root.getAttribute(name)) return [];
    // A page's own opacity already applies to everything pasted into it.
    const value = own ?? initialPaint[name];
    return value === undefined ? [] : [[name, value]];
  });
  let transform = "";
  if (!samePage(source, root)) {
    fixPercentages(items, source);
    const map = pageMatrix(root).inverse().multiply(pageMatrix(source));
    const parts = [map.a, map.b, map.c, map.d, map.e, map.f].map((n) =>
      Math.abs(n) < 1e-9 ? 0 : Number(n.toPrecision(10)),
    );
    if (!parts.every(Number.isFinite))
      throw Error("The clipboard SVG has an unusable page size.");
    const [a, b, c, d, e, f] = parts;
    if (b || c || a !== d) transform = `matrix(${parts.join(" ")})`;
    else if (a !== 1 || e || f) transform = `translate(${e} ${f}) scale(${a})`;
  }
  let added: Element[] = items;
  if (paint.length || transform) {
    const group = root.ownerDocument.createElementNS(root.namespaceURI, "g");
    for (const [name, value] of paint) group.setAttribute(name, value);
    if (transform) group.setAttribute("transform", transform);
    group.append(...items);
    added = [group];
  }
  const first = root.children.length;
  root.append(...added);
  parseSVG(exportSVG(root)); // Never commit artwork that cannot reopen.
  const next = commitDocument(
    session,
    snapshotSVG(session.committed.name, root),
  );
  return {
    session: next,
    selection: bindSelection(
      next.committed,
      added.map((_, i) => [first + i]),
    ),
    count: items.length,
    omitted,
  };
}
