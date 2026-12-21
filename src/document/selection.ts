import type { DocumentSnapshot } from "./session";

/** Element-child indices, not childNodes indices. An empty path denotes the root. */
export type ElementPath = readonly number[];

export interface SnapshotSelection {
  readonly snapshot: DocumentSnapshot;
  readonly paths: readonly ElementPath[];
}

/** Bind adapter-validated paths to one exact snapshot, not to an SVG `id`. */
export function bindSelection(
  snapshot: DocumentSnapshot,
  paths: readonly ElementPath[],
): SnapshotSelection {
  const owned = Array.from(paths, (path) => {
    const copy = Array.from(path);
    if (copy.some((index) => !Number.isSafeInteger(index) || index < 0))
      throw new Error("Invalid selection path");
    return Object.freeze(copy);
  });
  return Object.freeze({ snapshot, paths: Object.freeze(owned) });
}

/** `null` means stale; `[]` means a valid empty selection. */
export function selectionPaths(
  snapshot: DocumentSnapshot,
  selection: SnapshotSelection,
): readonly ElementPath[] | null {
  return snapshot === selection.snapshot ? selection.paths : null;
}
