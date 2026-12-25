import { inheritedPaint, shapes, uniqueIds } from "./object-edits";
import { bindSelection, type ElementPath } from "./selection";
import {
  commitDocument,
  type DocumentSession,
  type DocumentSnapshot,
} from "./session";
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

export const looksLikeSvg = (text: string) =>
  /^\s*(?:<\?xml[^>]*>\s*)?(?:<!--[\s\S]*?-->\s*)*<svg[\s>]/i.test(text);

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
  return exportSVG(out);
}

/** CSS pixels per user unit, or 1 when the root has no physical size. */
function unitSize(root: SVGSVGElement) {
  const [, , width, height] = artBox(root);
  const sizes = [
    [root.getAttribute("width"), width],
    [root.getAttribute("height"), height],
  ].flatMap(([raw, units]) => {
    const length = svgLength(raw as string | null);
    return length
      ? [(length.value * unitsPx[length.unit]) / (units as number)]
      : [];
  });
  return sizes.length ? Math.min(...sizes) : 1;
}

/** Paste at the same physical place and size, as one validated undo step. */
export function pasteArtwork(session: DocumentSession, text: string) {
  if (session.draft) throw Error("Finish the active edit first.");
  const source = parseSVG(text);
  const root = readSnapshot(session.committed);
  const items = Array.from(source.children)
    .filter((node) => shapes.has(node.localName))
    .map((node) => root.ownerDocument.importNode(node, true));
  if (!items.length) throw Error("The clipboard SVG has no shapes to paste.");
  uniqueIds(root, items);

  const paint = [...inheritedPaint, "opacity"].flatMap((name) => {
    const own = source.getAttribute(name);
    const outer = name === "opacity" ? null : root.getAttribute(name);
    if (own === outer) return [];
    return [[name, own ?? initialPaint[name]]];
  });
  const scale = unitSize(source) / unitSize(root);
  const [fromX, fromY] = artBox(source),
    [toX, toY] = artBox(root);
  const round = (value: number) => Number(value.toFixed(7));
  const x = round(toX - fromX * scale),
    y = round(toY - fromY * scale);
  let added: Element[] = items;
  if (paint.length || round(scale) !== 1 || x || y) {
    const group = root.ownerDocument.createElementNS(root.namespaceURI, "g");
    for (const [name, value] of paint) group.setAttribute(name, value);
    if (round(scale) !== 1 || x || y)
      group.setAttribute(
        "transform",
        `translate(${x} ${y}) scale(${round(scale)})`,
      );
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
  };
}
