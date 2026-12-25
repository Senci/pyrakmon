import { decodeProject, encodeProject } from "./project";
import type { DocumentSnapshot } from "./session";

export const recoveryKey = "pyrakmon.recovery.v1";

type Store = Pick<Storage, "getItem" | "setItem" | "removeItem">;

export interface RecoveredDocument {
  readonly snapshot: DocumentSnapshot;
  /** Whether it held changes that were never replaced on purpose. */
  readonly edited: boolean;
}

/** One slot for the last committed document, in the validated project format. */
export function saveRecovery(
  store: Store,
  { snapshot, edited }: RecoveredDocument,
) {
  store.setItem(
    recoveryKey,
    JSON.stringify({ edited, project: encodeProject(snapshot) }),
  );
}

/** `null` means nothing is stored. Damaged or tampered data throws. */
export function loadRecovery(store: Store): RecoveredDocument | null {
  const text = store.getItem(recoveryKey);
  if (text === null) return null;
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
