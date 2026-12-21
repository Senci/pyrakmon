import {
  bindSelection,
  selectionPaths,
  type SnapshotSelection,
} from "./selection";
import { commitDocument, type DocumentSession } from "./session";
import { nodeAt, readSnapshot, snapshotSVG } from "./svg";

const groupable = new Set([
  "g",
  "path",
  "rect",
  "circle",
  "ellipse",
  "line",
  "polyline",
  "polygon",
]);

type GroupResult =
  | {
      status: "applied";
      session: DocumentSession;
      selection: SnapshotSelection;
    }
  | { status: "rejected"; reason: string };

const reject = (reason: string): GroupResult => ({
  status: "rejected",
  reason,
});

/** Group a contiguous run of siblings without changing their coordinate system or paint order. */
export function groupSelection(
  session: DocumentSession,
  selection: SnapshotSelection | null,
): GroupResult {
  if (session.draft) return reject("Finish the active edit before grouping.");
  const paths = selection && selectionPaths(session.committed, selection);
  if (!paths || paths.length < 2 || paths.some((path) => !path.length))
    return reject("Select two or more objects to group.");
  const parentPath = paths[0].slice(0, -1);
  if (
    paths.some(
      (path) =>
        path.length !== parentPath.length + 1 ||
        parentPath.some((index, i) => index !== path[i]),
    )
  )
    return reject("Select objects under the same parent to group.");

  const root = readSnapshot(session.committed);
  const parent = nodeAt(root, parentPath);
  const indices = [...new Set(paths.map((path) => path[path.length - 1]))].sort(
    (a, b) => a - b,
  );
  if (!parent || indices.length !== paths.length)
    return reject("Select distinct objects to group.");
  if (indices.some((index, i) => index !== indices[0] + i))
    return reject(
      "Grouping would change paint order. Select adjacent objects to group.",
    );
  const nodes = indices.map((index) => parent.children.item(index));
  if (nodes.some((node) => !node || !groupable.has(node.localName)))
    return reject("Only shapes and groups can be grouped.");
  const linked = "[data-vs-mandala], [data-vs-instance]";
  if (
    parent.closest(linked) ||
    nodes.some((node) => node?.matches(linked) || node?.querySelector(linked))
  )
    return reject("Linked Mandala artwork cannot be regrouped.");

  const group = root.ownerDocument.createElementNS(root.namespaceURI, "g");
  parent.insertBefore(group, nodes[0]);
  nodes.forEach((node) => {
    if (node) group.append(node);
  });
  const next = commitDocument(
    session,
    snapshotSVG(session.committed.name, root),
  );
  return {
    status: "applied",
    session: next,
    selection: bindSelection(next.committed, [[...parentPath, indices[0]]]),
  };
}
