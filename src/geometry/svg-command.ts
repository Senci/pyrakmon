import { bindSelection, selectionPaths } from "../document/selection";
import type { ElementPath, SnapshotSelection } from "../document/selection";
import { commitDocument } from "../document/session";
import type { DocumentSession } from "../document/session";
import {
  exportSVG,
  nodeAt,
  parseSVG,
  readSnapshot,
  snapshotSVG,
} from "../document/svg";
import {
  maxBooleanOperands,
  prepareBooleanOperands,
  rebaseBooleanPath,
  solveBooleanOperands,
  validateBooleanTransform,
} from "./fill";
import type { Affine, BooleanOperation, FillOperand } from "./fill";
import { composeAffine, shapePath, svgAffine } from "./svg-input";

export type BooleanCommandResult = {
  readonly session: DocumentSession;
  readonly selection: SnapshotSelection;
} & (
  | { readonly status: "applied" }
  | { readonly status: "unchanged" | "rejected"; readonly reason: string }
);

const ns = "http://www.w3.org/2000/svg";
const linked = "[data-vs-mandala],[data-vs-instance]";
const identity = svgAffine("");
const operandCountHint = `Choose 2–${maxBooleanOperands} closed shapes, including shapes inside selected groups.`;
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

function rejectLinked(node: Element) {
  if (node.closest(linked) || node.querySelector(linked))
    throw Error(
      "Boolean operations cannot edit linked pattern seeds or instances.",
    );
}

function makeOperand(node: Element, parentToCommon: Affine) {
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
  const localTransform = svgAffine(node.getAttribute("transform") ?? "");
  const transform = composeAffine(parentToCommon, localTransform);
  const geometry = {
    d,
    fillRule,
    transform,
  } satisfies FillOperand;
  return {
    node,
    geometry,
    fill,
    fillOpacity,
    ownOpacity,
    stroke,
    strokeOpacity,
    outline,
    // Outlines must return to the donor's local space to retain its stroke
    // scale, including its own transform. Fills can bake the local transform.
    fromCommon: inverseAffine(outline ? transform : parentToCommon),
  };
}

function inverseAffine(matrix: Affine): Affine | null {
  if (matrix.every((value, i) => value === identity[i])) return null;
  const { a, b, c, d, e, f } = new DOMMatrix([...matrix]).inverse();
  const inverse: Affine = [a, b, c, d, e, f];
  if (!inverse.every(Number.isFinite))
    throw Error("Singular or unstable shape transform.");
  return inverse;
}

function checkGroup(group: Element) {
  if (opacity(group) !== 1)
    throw Error("Booleans cannot flatten or cross groups with group opacity.");
}

function checkPaintSpan(common: Element, leaves: readonly Element[]) {
  const first = leaves[0];
  if (leaves.every((node) => node.parentElement === first.parentElement))
    return;
  const last = leaves[leaves.length - 1];
  const operands = new Set(leaves);
  const follows = Node.DOCUMENT_POSITION_FOLLOWING;
  for (const layer of common.querySelectorAll(":not(g, title, desc)")) {
    if (
      !operands.has(layer) &&
      first.compareDocumentPosition(layer) & follows &&
      layer.compareDocumentPosition(last) & follows
    )
      throw Error(
        "Across groups, choose shapes with no intervening unselected layers.",
      );
  }
}

function collectOperands(root: SVGSVGElement, paths: readonly ElementPath[]) {
  if (!paths.length || paths.length > maxBooleanOperands)
    throw Error(operandCountHint);
  const selected = paths.map((path) => {
    const node = path.length && nodeAt(root, path);
    if (!node) throw Error("Select shapes or groups, not the SVG document.");
    rejectLinked(node);
    return node;
  });
  const chosen = new Set<Element>(selected);
  if (chosen.size !== selected.length)
    throw Error("Selection contains duplicate objects.");
  for (const node of selected) {
    for (
      let ancestor = node.parentElement;
      ancestor;
      ancestor = ancestor.parentElement
    )
      if (chosen.has(ancestor))
        throw Error(
          "Select a group or its descendants, not overlapping selections.",
        );
  }
  selected.sort((a, b) =>
    a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1,
  );

  const leaves: Element[] = [];
  function flatten(node: Element) {
    if (node.localName !== "g") {
      leaves.push(node);
      if (leaves.length > maxBooleanOperands) throw Error(operandCountHint);
      return;
    }
    checkGroup(node);
    const start = leaves.length;
    for (const child of node.children)
      if (child.localName !== "title" && child.localName !== "desc")
        flatten(child);
    if (leaves.length === start) throw Error("A selected group is empty.");
  }
  selected.forEach(flatten);
  if (leaves.length < 2) throw Error(operandCountHint);

  // Keep the shared ancestors in place, including the root viewport. Only
  // branch transforms between a leaf's parent and the shared space are baked.
  let common = leaves[0].parentElement!;
  while (!leaves.every((node) => common.contains(node)))
    common = common.parentElement!;
  let commonToRoot = identity;
  for (
    let ancestor: Element | null = common;
    ancestor;
    ancestor = ancestor.parentElement
  ) {
    const local = svgAffine(ancestor.getAttribute("transform") ?? "");
    validateBooleanTransform(local);
    commonToRoot = composeAffine(local, commonToRoot);
    validateBooleanTransform(commonToRoot);
    if (ancestor === root) break;
  }
  checkPaintSpan(common, leaves);
  return leaves.map((node) => {
    let matrix = identity;
    for (
      let group = node.parentElement!;
      group !== common;
      group = group.parentElement!
    ) {
      checkGroup(group);
      matrix = composeAffine(
        svgAffine(group.getAttribute("transform") ?? ""),
        matrix,
      );
    }
    const operand = makeOperand(node, matrix);
    validateBooleanTransform(
      composeAffine(commonToRoot, operand.geometry.transform),
    );
    return operand;
  });
}

function prepareBooleanSelection(
  root: SVGSVGElement,
  paths: readonly ElementPath[],
) {
  const operands = collectOperands(root, paths);
  validateDocument(root);
  const inputs = prepareBooleanOperands(
    operands.map(({ geometry }) => geometry),
  );
  return { operands, inputs };
}

/** Check the same SVG input constraints as the command, without solving regions. */
export function inspectBooleanSelection(
  root: SVGSVGElement,
  paths: readonly ElementPath[],
) {
  try {
    const { operands } = prepareBooleanSelection(root, paths);
    return { count: operands.length, reason: "" };
  } catch (error) {
    return { count: 0, reason: booleanError(error) };
  }
}

function booleanError(error: unknown) {
  return error instanceof Error
    ? error.message
    : "Unable to apply Boolean geometry.";
}

function pathOf(node: Element, root: SVGSVGElement): number[] {
  const path = [];
  for (let cursor = node; cursor !== root; cursor = cursor.parentElement!)
    path.push(
      Array.prototype.indexOf.call(cursor.parentElement!.children, cursor),
    );
  return path.reverse();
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
          [
            "clip-path",
            "mask",
            "filter",
            "style",
            "mix-blend-mode",
            "isolation",
          ].includes(attr.localName),
      )
    ) {
      throw Error(
        "SVG references, masks, filters, styles, paint servers and complex compositing are not supported.",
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
  try {
    const root = readSnapshot(session.committed);
    const { operands, inputs } = prepareBooleanSelection(root, paths);
    const computed = solveBooleanOperands(operation, inputs);
    if (computed.status !== "applied")
      return { ...computed, session, selection };
    const outputs = computed.pieces.map(({ d, owner }) => {
      const donor = operands[owner];
      const path = root.ownerDocument.createElementNS(ns, "path");
      path.setAttribute(
        "d",
        donor.fromCommon ? rebaseBooleanPath(d, donor.fromCommon) : d,
      );
      path.setAttribute("fill-rule", "evenodd");
      path.setAttribute("fill", donor.fill);
      path.setAttribute("fill-opacity", String(donor.fillOpacity));
      path.setAttribute("opacity", String(donor.ownOpacity));
      path.setAttribute("stroke", donor.stroke);
      if (donor.outline) {
        const transform = donor.node.getAttribute("transform");
        if (transform !== null) path.setAttribute("transform", transform);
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
    const remapped = outputs.map((path) => pathOf(path, root));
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
    return reject(booleanError(error));
  }
}
