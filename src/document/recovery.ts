import { decodeProject, encodeProject } from "./project";
import type { DocumentSnapshot } from "./session";

export const recoveryKey = "pyrakmon.recovery.v1";

type Store = Pick<Storage, "getItem" | "setItem" | "removeItem">;

export interface RecoveredDocument {
  readonly snapshot: DocumentSnapshot;
  /** Whether it held changes that were never replaced on purpose. */
  readonly edited: boolean;
}

/**
 * Keep the last committed document in the validated project format. The first
 * store is this tab's own, so another tab can't replace what a reload brings
 * back; the last one is shared and serves the next new tab.
 */
export function saveRecovery(
  stores: readonly Store[],
  { snapshot, edited }: RecoveredDocument,
) {
  const text = JSON.stringify({ edited, project: encodeProject(snapshot) });
  for (const [i, store] of stores.entries())
    try {
      store.setItem(recoveryKey, text);
    } catch (error) {
      if (i === stores.length - 1) throw error;
      store.removeItem(recoveryKey); // An older copy would hide the shared one.
    }
}

/** `null` means nothing is stored. Damaged or tampered data throws. */
export function loadRecovery(
  stores: readonly Store[],
): RecoveredDocument | null {
  for (const store of stores) {
    const text = store.getItem(recoveryKey);
    if (text !== null) return decode(text);
  }
  return null;
}

function decode(text: string): RecoveredDocument {
  const data: unknown = JSON.parse(text);
  if (
    typeof data !== "object" ||
    data === null ||
    !("project" in data) ||
    typeof data.project !== "string"
  )
    throw Error("Invalid recovery data.");
  return {
    snapshot: decodeProject(data.project),
    edited: !("edited" in data) || data.edited !== false,
  };
}
