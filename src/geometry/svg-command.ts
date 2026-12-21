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
import { booleanFill, maxBooleanOperands } from "./fill";
import type { BooleanOperation, FillOperand } from "./fill";
import { shapePath, svgAffine } from "./svg-input";

export type BooleanCommandResult = {
  readonly session: DocumentSession;
  readonly selection: SnapshotSelection;
} & (
  | { readonly status: "applied" }
  | { readonly status: "unchanged" | "rejected"; readonly reason: string }
);

const ns = "http://www.w3.org/2000/svg";
const linked = "[data-vs-mandala],[data-vs-instance]";
const strokeAttributes = [
  "stroke-width",
  "stroke-linecap",
  "stroke-linejoin",
  "stroke-miterlimit",
  "stroke-dasharray",
  "stroke-dashoffset",
  "vector-effect",
];

function solidColor(value: string) {
  return (
    !/^(?:currentcolor|revert(?:-layer)?|context-(?:fill|stroke))$/i.test(
      value,
    ) && CSS.supports("color", value)
  );
}

function inherited(node: Element, attr: string, initial: string): string {
  for (
    let cursor: Element | null = node;
    cursor;
    cursor = cursor.parentElement
  ) {
    const value = cursor.getAttribute(attr)?.trim();
    if (value !== undefined && !/^(?:inherit|unset)$/i.test(value))
      return /^initial$/i.test(value) ? initial : value;
  }
  return initial;
}

function paintOpacity(raw: string, name: string) {
  if (!/^[+-]?(?:\d*\.\d+|\d+\.?)(?:e[+-]?\d+)?%?$/i.test(raw))
    throw Error(`Unsupported ${name} value.`);
  const value = raw.endsWith("%")
    ? Number(raw.slice(0, -1)) / 100
    : Number(raw);
  if (!Number.isFinite(value)) throw Error(`Unsupported ${name} value.`);
  return Math.max(0, Math.min(1, value));
}

function opacity(node: Element): number {
  const raw = node.getAttribute("opacity")?.trim();
  if (raw === undefined || /^(?:initial|unset)$/i.test(raw)) return 1;
  if (/^inherit$/i.test(raw))
    return node.parentElement ? opacity(node.parentElement) : 1;
  return paintOpacity(raw, "opacity");
}

function makeOperand(node: Element) {
  if (node.closest(linked) || node.querySelector(linked))
    throw Error(
      "Boolean operations cannot edit linked pattern seeds or instances.",
    );
  const d = shapePath(node);
  const fill = inherited(node, "fill", "black");
  const fillOpacity = paintOpacity(
    inherited(node, "fill-opacity", "1"),
    "fill opacity",
  );
  const ownOpacity = opacity(node);
  const outline = /^none$/i.test(fill);
  const stroke = outline ? inherited(node, "stroke", "none") : "none";
  const strokeOpacity = outline
    ? paintOpacity(inherited(node, "stroke-opacity", "1"), "stroke opacity")
    : 1;
  if (
    !ownOpacity ||
    (outline
      ? !solidColor(stroke) || !strokeOpacity
      : !solidColor(fill) || !fillOpacity)
  )
    throw Error("Choose closed shapes with a supported solid fill or outline.");
  const fillRule = inherited(node, "fill-rule", "nonzero").toLowerCase();
  if (fillRule !== "nonzero" && fillRule !== "evenodd")
    throw Error("Unsupported SVG fill rule.");
  const geometry: FillOperand = {
    d,
    fillRule,
    transform: svgAffine(node.getAttribute("transform") ?? ""),
  };
  return {
    node,
    geometry,
    fill,
    fillOpacity,
    ownOpacity,
    stroke,
    strokeOpacity,
    outline,
  };
}

function validateDocument(root: SVGSVGElement) {
  // The trusted snapshot decoder is deliberately broader than the external
  // allowlist. Check the reference-free export projection before editing.
  for (const node of [root, ...root.querySelectorAll("*")]) {
    if (
      [
        "use",
        "defs",
        "style",
        "mask",
        "clipPath",
        "filter",
        "linearGradient",
        "radialGradient",
        "pattern",
      ].includes(node.localName) ||
      [...node.attributes].some(
        (attr) =>
          attr.localName === "href" ||
          /url\s*\(/i.test(attr.value) ||
          ["clip-path", "mask", "filter"].includes(attr.localName),
      )
    ) {
      throw Error(
        "SVG references, masks, filters, stylesheets and paint servers are not supported.",
      );
    }
  }
  parseSVG(exportSVG(root));
}

/** Compute and commit an atomic Boolean edit against the latest committed selection. */
export function applyBooleanSelection(
  session: DocumentSession,
  selection: SnapshotSelection,
  operation: BooleanOperation,
): BooleanCommandResult {
  const reject = (reason: string): BooleanCommandResult => ({
    status: "rejected",
    reason,
    session,
    selection,
  });
  if (session.draft) return reject("Finish or cancel the current edit first.");
  const paths = selectionPaths(session.committed, selection);
  if (!paths) return reject("Selection is stale; select the shapes again.");
  if (paths.length < 2 || paths.length > maxBooleanOperands)
    return reject(`Choose 2–${maxBooleanOperands} closed shapes.`);

  try {
    const root = readSnapshot(session.committed);
    validateDocument(root);
    const parentPath = paths[0].slice(0, -1);
    if (
      paths.some(
        (path) =>
          !path.length ||
          path.length !== parentPath.length + 1 ||
          parentPath.some((index, i) => index !== path[i]),
      )
    )
      return reject("Select shapes with the same SVG parent.");
    const parent = nodeAt(root, parentPath);
    if (!parent || !["svg", "g"].includes(parent.localName))
      return reject("Select shapes with the same SVG parent.");
    const indices = paths
      .map((path) => path[path.length - 1])
      .sort((a, b) => a - b);
    if (new Set(indices).size !== indices.length)
      return reject("Selection contains duplicate shapes.");
    const operands = indices.map((index) => {
      const node = parent.children[index];
      if (!node) throw Error("Selection does not match the document.");
      return makeOperand(node);
    });
    const computed = booleanFill(
      operation,
      operands.map(({ geometry }) => geometry),
    );
    if (computed.status !== "applied")
      return { ...computed, session, selection };
    const outputs = computed.pieces.map(({ d, owner }) => {
      const donor = operands[owner];
      const path = root.ownerDocument.createElementNS(ns, "path");
      path.setAttribute("d", d);
      path.setAttribute("fill-rule", "evenodd");
      path.setAttribute("fill", donor.fill);
      path.setAttribute("fill-opacity", String(donor.fillOpacity));
      path.setAttribute("opacity", String(donor.ownOpacity));
      path.setAttribute("stroke", donor.stroke);
      if (donor.outline) {
        path.setAttribute("stroke-opacity", String(donor.strokeOpacity));
        // The output stays beside its donor, so unset properties still
        // inherit from the same parent. The stroke is paint, not geometry.
        for (const attr of strokeAttributes) {
          const value = donor.node.getAttribute(attr);
          if (value !== null) path.setAttribute(attr, value);
        }
      }
      donor.node.before(path);
      return path;
    });
    for (const { node } of operands) node.remove();
    // Limits, supported SVG and export round trip must hold for the entire
    // candidate. The original snapshot and current history remain untouched.
    parseSVG(exportSVG(root));
    const siblings = [...parent.children];
    const remapped = outputs.map((path) => [
      ...parentPath,
      siblings.indexOf(path),
    ]);
    const next = commitDocument(
      session,
      snapshotSVG(session.committed.name, root),
    );
    if (next === session)
      return {
        status: "unchanged",
        reason: "The result matches the original.",
        session,
        selection,
      };
    return {
      status: "applied",
      session: next,
      selection: bindSelection(next.committed, remapped),
    };
  } catch (error) {
    return reject(
      error instanceof Error
        ? error.message
        : "Unable to apply Boolean geometry.",
    );
  }
}
