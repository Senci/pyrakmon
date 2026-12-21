import { bindSelection, selectionPaths } from "../document/selection";
import type { SnapshotSelection } from "../document/selection";
import { commitDocument } from "../document/session";
import type { DocumentSession } from "../document/session";
import {
  exportSVG,
  nodeAt,
  parseSVG,
  readSnapshot,
  snapshotSVG,
} from "../document/svg";
import { expandCircleStroke, expandPathStroke } from "./stroke";
import { bindingAttrs } from "../swatches/global";

const ns = "http://www.w3.org/2000/svg";
const linked = "[data-vs-mandala],[data-vs-instance]";
const strokeAttributes = [
  "stroke",
  "stroke-width",
  "stroke-opacity",
  "stroke-linecap",
  "stroke-linejoin",
  "stroke-miterlimit",
  "stroke-dasharray",
  "stroke-dashoffset",
  "vector-effect",
];
const unitless = /^[+-]?(?:\d*\.\d+|\d+\.?)(?:e[+-]?\d+)?$/i;

function number(raw: string, label: string) {
  const value = Number(raw);
  if (!unitless.test(raw) || !Number.isFinite(value))
    throw Error(`Use a unitless SVG number for ${label}.`);
  return value;
}

function presentation(
  node: Element,
  attr: string,
  initial: string,
  inherits = true,
): string {
  for (
    let cursor: Element | null = node;
    cursor;
    cursor = cursor.parentElement
  ) {
    const raw = cursor.getAttribute(attr)?.trim();
    if (/^inherit$/i.test(raw ?? "")) continue;
    if (raw === undefined || /^unset$/i.test(raw)) {
      if (inherits) continue;
      return initial;
    }
    return /^initial$/i.test(raw) ? initial : raw;
  }
  return initial;
}

function createReplacement(node: Element) {
  if (presentation(node, "stroke-dasharray", "none").toLowerCase() !== "none")
    throw Error("Dashed strokes cannot be expanded.");
  if (
    presentation(node, "vector-effect", "none", false).toLowerCase() !== "none"
  )
    throw Error(
      "Non-scaling strokes and other vector effects cannot be expanded.",
    );
  const stroke = presentation(node, "stroke", "none");
  if (/^(?:none|transparent)$/i.test(stroke))
    throw Error("Select artwork with a visible stroke.");
  if (
    /^(?:currentcolor|revert(?:-layer)?|context-(?:fill|stroke))$/i.test(
      stroke,
    ) ||
    !CSS.supports("color", stroke)
  )
    throw Error("Expand Stroke requires a solid stroke color.");
  const width = number(presentation(node, "stroke-width", "1"), "stroke width");
  const cap = presentation(node, "stroke-linecap", "butt").toLowerCase();
  const join = presentation(node, "stroke-linejoin", "miter").toLowerCase();
  if (cap !== "butt" && cap !== "round" && cap !== "square")
    throw Error(`Unsupported stroke cap: ${cap}.`);
  if (join !== "bevel" && join !== "round" && join !== "miter")
    throw Error(`Unsupported stroke join: ${join}.`);
  const miterLimit = number(
    presentation(node, "stroke-miterlimit", "4"),
    "miter limit",
  );
  if (miterLimit < 1) throw Error("Stroke miter limit must be at least 1.");
  const alpha = presentation(node, "stroke-opacity", "1");
  const opacity = alpha.endsWith("%")
    ? number(alpha.slice(0, -1), "stroke opacity") / 100
    : number(alpha, "stroke opacity");
  if (opacity <= 0) throw Error("Select artwork with a visible stroke.");

  const len = (attr: string) =>
    number(node.getAttribute(attr)?.trim() ?? "0", `circle ${attr}`);
  const d =
    node.localName === "circle"
      ? expandCircleStroke(len("cx"), len("cy"), len("r"), width)
      : expandPathStroke(node.getAttribute("d") ?? "", {
          width,
          cap,
          join,
          miterLimit,
        });
  const outline = node.ownerDocument.createElementNS(ns, "path");
  outline.setAttribute("d", d);
  outline.setAttribute("fill-rule", "evenodd");
  outline.setAttribute("fill", stroke);
  outline.setAttribute("fill-opacity", String(Math.min(opacity, 1)));
  outline.setAttribute("stroke", "none");

  // Keep the fill and outline at the original stack position. A wrapper is
  // needed only when there are two paints: opacity composites them together.
  const hasFill = presentation(node, "fill", "black").toLowerCase() !== "none";
  const replacement = hasFill
    ? node.ownerDocument.createElementNS(ns, "g")
    : outline;
  const original = node.cloneNode(true) as Element;
  for (const attr of ["id", "transform", "opacity"]) {
    const value = node.getAttribute(attr);
    if (value !== null) replacement.setAttribute(attr, value);
    original.removeAttribute(attr);
  }
  if (hasFill) {
    for (const attr of strokeAttributes) original.removeAttribute(attr);
    original.removeAttribute(bindingAttrs.stroke);
    original.setAttribute("stroke", "none");
    replacement.append(original, outline);
  } else replacement.append(...original.childNodes);
  return replacement;
}

/** Compute all replacements before committing one immutable document edit. */
export function applyExpandStroke(
  session: DocumentSession,
  selection: SnapshotSelection,
) {
  const reject = (reason: string) => ({
    status: "rejected" as const,
    reason,
    session,
    selection,
  });
  if (session.draft) return reject("Finish or cancel the current edit first.");
  const paths = selectionPaths(session.committed, selection);
  if (!paths) return reject("Selection is stale; select the artwork again.");
  if (!paths.length || paths.length > 16)
    return reject("Select 1–16 individual paths or circles to expand.");
  try {
    const root = readSnapshot(session.committed);
    const nodes = paths.map((path) => {
      const node = path.length ? nodeAt(root, path) : null;
      if (node?.closest(linked) || node?.querySelector(linked))
        throw Error("Linked Mandala artwork cannot be expanded.");
      if (!node || !["path", "circle"].includes(node.localName))
        throw Error(
          "Expand Stroke supports individual paths and circles, not groups or other shapes.",
        );
      return node;
    });
    if (new Set(nodes).size !== nodes.length)
      throw Error("Selection contains duplicate objects.");
    // Reject unsupported trusted SVG too, including styles, brushes, markers,
    // paint servers and other constructs unavailable through ordinary import.
    parseSVG(exportSVG(root));
    const replacements = nodes.map(createReplacement);
    nodes.forEach((node, i) => node.replaceWith(replacements[i]));
    parseSVG(exportSVG(root));
    const next = commitDocument(
      session,
      snapshotSVG(session.committed.name, root),
    );
    return {
      status: "applied" as const,
      session: next,
      selection: bindSelection(next.committed, paths),
    };
  } catch (error) {
    return reject(
      error instanceof Error
        ? error.message
        : "Unable to expand the selection.",
    );
  }
}
