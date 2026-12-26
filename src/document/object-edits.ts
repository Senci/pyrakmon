import { composeAffine, svgAffine } from "../geometry/svg-input";
import {
  bindSelection,
  selectionPaths,
  type ElementPath,
  type SnapshotSelection,
} from "./selection";
import { commitDocument, type DocumentSession } from "./session";
import {
  elementCount,
  exportSVG,
  nodeAt,
  parseSVG,
  readSnapshot,
  snapshotSVG,
} from "./svg";

export type ObjectEdit =
  "duplicate" | "ungroup" | "forward" | "backward" | "front" | "back";

type Plan = string | (() => Element[]);

export const shapes = new Set([
  "g",
  "path",
  "rect",
  "circle",
  "ellipse",
  "line",
  "polyline",
  "polygon",
]);
const linked = "[data-vs-mandala], [data-vs-instance]";
const touchesLinked = (node: Element) =>
  !!(node.closest(linked) || node.querySelector(linked));
export const inheritedPaint = new Set([
  "fill",
  "fill-opacity",
  "fill-rule",
  "stroke",
  "stroke-width",
  "stroke-opacity",
  "stroke-linecap",
  "stroke-linejoin",
  "stroke-miterlimit",
  "stroke-dasharray",
  "stroke-dashoffset",
]);
const inherits = (value: string | null) => /^\s*inherit\s*$/i.test(value ?? "");

function planUngroup(nodes: Element[]): Plan {
  const [group] = nodes;
  if (nodes.length !== 1 || group.localName !== "g")
    return "Select one ordinary group to ungroup.";
  const children = Array.from(group.children);
  if (!children.length) return "This group has no artwork to ungroup.";
  if (children.some((child) => !shapes.has(child.localName)))
    return "This group owns SVG metadata that cannot be ungrouped.";
  const opacity = group.getAttribute("opacity")?.trim();
  if (opacity !== undefined && !/^(?:1(?:\.0*)?|100(?:\.0*)?%)$/.test(opacity))
    return "Ungrouping would change group opacity and compositing.";
  if (
    Array.from(group.attributes).some(
      ({ name }) =>
        !inheritedPaint.has(name) &&
        !["id", "transform", "opacity"].includes(name),
    ) ||
    children.some(
      (child) =>
        inherits(child.getAttribute("opacity")) ||
        inherits(child.getAttribute("vector-effect")),
    )
  )
    return "Ungrouping would change a group effect.";
  if (
    [group, ...group.querySelectorAll("[transform]")].some((node) =>
      inherits(node.getAttribute("transform")),
    )
  )
    return "Ungrouping cannot preserve inherited transforms.";

  const paint = children.map(() => new Map<string, string>());
  for (const name of inheritedPaint) {
    const value = group.getAttribute(name);
    if (value === null || !CSS.supports(name, value)) continue;
    const contextual = /\b(?:var|env|attr)\s*\(|\brevert(?:-layer)?\b/i;
    for (const [i, child] of children.entries()) {
      const own = child.getAttribute(name) ?? "";
      if (contextual.test(own) || contextual.test(value))
        return "Ungrouping cannot preserve context-dependent group paint.";
      // Invalid presentation declarations are ignored by SVG and inherit too.
      if (/^\s*(inherit|unset)\s*$/i.test(own) || !CSS.supports(name, own))
        paint[i].set(name, value);
    }
  }

  const transform = (node: Element) => {
    const value = node.getAttribute("transform")?.trim() ?? "";
    return /^none$/i.test(value) ? "" : value;
  };
  const raw = transform(group);
  let transforms: string[] = [];
  if (raw) {
    try {
      const outer = svgAffine(raw);
      transforms = children.map((child) => {
        const matrix = composeAffine(outer, svgAffine(transform(child)));
        if (!matrix.every(Number.isFinite)) throw Error("Nonfinite transform");
        return `matrix(${matrix.join(" ")})`;
      });
    } catch {
      return "Ungrouping requires supported SVG transforms on the group and its children.";
    }
  }
  return () => {
    children.forEach((child, i) => {
      if (raw) child.setAttribute("transform", transforms[i]);
      for (const [name, value] of paint[i]) child.setAttribute(name, value);
    });
    group.replaceWith(...group.childNodes);
    return children;
  };
}

/** Rename only IDs that already exist in `root`, before inserting the copies. */
export function uniqueIds(root: SVGSVGElement, copies: readonly Element[]) {
  const used = new Set(
    Array.from(root.querySelectorAll("[id]"), (node) => node.id),
  );
  used.add(root.id);
  for (const copy of copies)
    for (const part of [copy, ...copy.querySelectorAll("[id]")]) {
      if (!part.id) continue;
      const base = `${part.id}-copy`;
      let id = part.id;
      for (let i = 1; used.has(id); i++) id = i === 1 ? base : `${base}-${i}`;
      used.add(id);
      part.id = id;
    }
}

function planDuplicate(root: SVGSVGElement, nodes: Element[]): Plan {
  const subtotal = nodes.reduce(
    (count, node) => count + 1 + node.querySelectorAll("*").length,
    0,
  );
  if (elementCount(root) + subtotal > 1500)
    return "Duplicate would exceed the 1,500-element SVG limit.";
  return () => {
    const copies = nodes.map((node) => node.cloneNode(true) as Element);
    uniqueIds(root, copies);
    nodes.forEach((node, i) => node.after(copies[i]));
    return copies;
  };
}

function planStack(
  nodes: Element[],
  command: Exclude<ObjectEdit, "duplicate" | "ungroup">,
): Plan {
  const parent = nodes[0].parentElement!;
  if (nodes.some((node) => node.parentElement !== parent))
    return "Select objects under the same parent to change stacking order.";
  const siblings = Array.from(parent.children).filter((node) =>
    shapes.has(node.localName),
  );
  const selected = new Set(nodes);
  let order = [...siblings];
  if (command === "front" || command === "back") {
    const picked = siblings.filter((node) => selected.has(node));
    const rest = siblings.filter((node) => !selected.has(node));
    order = command === "front" ? [...rest, ...picked] : [...picked, ...rest];
  } else {
    const step = command === "forward" ? 1 : -1;
    // Walk from the destination end so each selected run passes only one sibling.
    for (
      let i = step > 0 ? order.length - 2 : 1;
      i >= 0 && i < order.length;
      i -= step
    ) {
      const j = i + step;
      if (selected.has(order[i]) && !selected.has(order[j]))
        [order[i], order[j]] = [order[j], order[i]];
    }
  }
  if (siblings.every((node, i) => node === order[i]))
    return command === "front" || command === "forward"
      ? "Selection is already at the front."
      : "Selection is already at the back.";
  if (siblings.some((node, i) => node !== order[i] && touchesLinked(node)))
    return "Stacking cannot cross linked Mandala artwork.";
  return () => {
    // Keep metadata and non-element content in their existing slots.
    const slots = siblings.map((node) => {
      const slot = node.ownerDocument.createComment("");
      node.replaceWith(slot);
      return slot;
    });
    slots.forEach((slot, i) => slot.replaceWith(order[i]));
    return order.filter((node) => selected.has(node));
  };
}

function planObjectEdit(
  root: SVGSVGElement,
  paths: readonly ElementPath[],
  command: ObjectEdit,
): Plan {
  if (!paths.length) return "Select artwork first.";
  if (paths.some((path) => !path.length))
    return "The SVG root is not an editable object.";
  const nodes = paths.map((path) => nodeAt(root, path));
  if (
    !nodes.every(
      (node): node is SVGElement => !!node && shapes.has(node.localName),
    )
  )
    return "Only shapes and groups can be edited.";
  if (nodes.some(touchesLinked)) return "Linked Mandala artwork is protected.";
  if (
    nodes.some((node, i) =>
      nodes.some((other, j) => i !== j && node.contains(other)),
    )
  )
    return "Select distinct objects without their descendants.";
  if (command === "ungroup") return planUngroup(nodes);
  if (command === "duplicate") return planDuplicate(root, nodes);
  return planStack(nodes, command);
}

export function objectEditRefusal(
  root: SVGSVGElement,
  paths: readonly ElementPath[],
  command: ObjectEdit,
) {
  const plan = planObjectEdit(root, paths, command);
  return typeof plan === "string" ? plan : null;
}

export function applyObjectEdit(
  session: DocumentSession,
  selection: SnapshotSelection | null,
  command: ObjectEdit,
) {
  if (session.draft) return { reason: "Finish the active edit first." };
  const root = readSnapshot(session.committed);
  const plan = planObjectEdit(
    root,
    selection ? (selectionPaths(session.committed, selection) ?? []) : [],
    command,
  );
  if (typeof plan === "string") return { reason: plan };
  const result = plan();
  if (command === "duplicate" || command === "ungroup") {
    // These edits can increase serialized size; don't commit a copy that cannot reopen.
    try {
      parseSVG(exportSVG(root));
    } catch (error) {
      if (!(error instanceof Error)) throw error;
      return { reason: `Cannot edit and reopen this SVG: ${error.message}` };
    }
  }
  function pathOf(node: Element): ElementPath {
    const parent: Element = node.parentElement!;
    const index = Array.from(parent.children).indexOf(node);
    return parent === root ? [index] : [...pathOf(parent), index];
  }
  const next = commitDocument(
    session,
    snapshotSVG(session.committed.name, root),
  );
  return {
    session: next,
    selection: bindSelection(next.committed, result.map(pathOf)),
  };
}
