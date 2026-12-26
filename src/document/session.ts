import { validateDocumentPalettes, type Palette } from "../swatches/palettes";

/** An adapter-owned text payload, never a live DOM tree. */
export interface DocumentSnapshot {
  readonly name: string;
  readonly artwork: string;
  readonly palettes?: readonly Palette[];
}

export interface DocumentDraft {
  /** Keep this token with the gesture; submit subsequent events to the latest session. */
  readonly token: symbol;
  readonly preview: DocumentSnapshot;
}

export interface DocumentSession {
  readonly committed: DocumentSnapshot;
  readonly draft: DocumentDraft | null;
  /** Oldest to newest; the last entry is the next undo target. */
  readonly history: readonly DocumentSnapshot[];
  /** Farthest to nearest; the last entry is the next redo target. */
  readonly future: readonly DocumentSnapshot[];
}

const historyLimit = 25;
const emptyHistory: readonly DocumentSnapshot[] = Object.freeze([]);

function own(
  input: DocumentSnapshot,
  previous?: DocumentSnapshot,
): DocumentSnapshot {
  const palettes =
    input.palettes === undefined || input.palettes === previous?.palettes
      ? previous?.palettes
      : validateDocumentPalettes(input.palettes);
  return Object.freeze({
    name: input.name,
    artwork: input.artwork,
    ...(palettes ? { palettes } : {}),
  });
}

function same(a: DocumentSnapshot, b: DocumentSnapshot): boolean {
  return (
    a.name === b.name &&
    a.artwork === b.artwork &&
    (b.palettes === undefined ||
      a.palettes === b.palettes ||
      JSON.stringify(a.palettes ?? []) === JSON.stringify(b.palettes))
  );
}

/** A new session is also the boundary for loading an unrelated document. */
export function createSession(input: DocumentSnapshot): DocumentSession {
  return Object.freeze({
    committed: own(input),
    draft: null,
    history: emptyHistory,
    future: emptyHistory,
  });
}

/** Render this snapshot; export and preflight should read `session.committed` instead. */
export function visibleDocument(session: DocumentSession): DocumentSnapshot {
  return session.draft?.preview ?? session.committed;
}

export function beginDraft(
  session: DocumentSession,
): DocumentSession & { readonly draft: DocumentDraft } {
  if (session.draft) throw new Error("Draft already active");
  const draft = Object.freeze({
    token: Symbol("document draft"),
    preview: session.committed,
  });
  return Object.freeze({ ...session, draft });
}

/** Supply an absolute replacement; for a drag, compute it against `session.committed`. */
export function updateDraft(
  session: DocumentSession,
  token: symbol,
  input: DocumentSnapshot,
): DocumentSession {
  if (session.draft?.token !== token || same(session.draft.preview, input))
    return session;
  const preview = same(session.committed, input)
    ? session.committed
    : own(input, session.committed);
  return Object.freeze({
    ...session,
    draft: Object.freeze({ token, preview }),
  });
}

export function cancelDraft(
  session: DocumentSession,
  token: symbol,
): DocumentSession {
  return session.draft?.token === token
    ? Object.freeze({ ...session, draft: null })
    : session;
}

export function commitDraft(
  session: DocumentSession,
  token: symbol,
): DocumentSession {
  if (session.draft?.token !== token) return session;
  const { preview } = session.draft;
  if (preview === session.committed) return cancelDraft(session, token);
  return appendHistory(session, preview);
}

/** Apply a non-preview command such as a keyboard nudge or document resize. */
export function commitDocument(
  session: DocumentSession,
  input: DocumentSnapshot,
): DocumentSession {
  if (session.draft) throw new Error("Draft already active");
  return same(session.committed, input)
    ? session
    : appendHistory(session, own(input, session.committed));
}

/** Continue the last edit, such as a held arrow key, without another undo step.
 * Ending where it started leaves no step at all. */
export function amendDocument(
  session: DocumentSession,
  input: DocumentSnapshot,
): DocumentSession {
  if (session.draft) throw new Error("Draft already active");
  const start = session.history.at(-1);
  if (start && same(start, input))
    return Object.freeze({
      ...session,
      committed: start,
      history: Object.freeze(session.history.slice(0, -1)),
      future: emptyHistory,
    });
  return same(session.committed, input)
    ? session
    : Object.freeze({
        ...session,
        committed: own(input, session.committed),
        future: emptyHistory,
      });
}

function pushUndo(session: DocumentSession): readonly DocumentSnapshot[] {
  return Object.freeze([
    ...session.history.slice(1 - historyLimit),
    session.committed,
  ]);
}

function appendHistory(
  session: DocumentSession,
  committed: DocumentSnapshot,
): DocumentSession {
  return Object.freeze({
    committed,
    history: pushUndo(session),
    future: emptyHistory,
    draft: null,
  });
}

/** Undo restores committed artwork and discards any preview, even if history is empty. */
export function undo(session: DocumentSession): DocumentSession {
  const previous = session.history.at(-1);
  if (!previous)
    return session.draft ? cancelDraft(session, session.draft.token) : session;
  return Object.freeze({
    committed: previous,
    draft: null,
    history: Object.freeze(session.history.slice(0, -1)),
    future: Object.freeze([...session.future, session.committed]),
  });
}

/** Redo restores the next committed snapshot, never an old preview. */
export function redo(session: DocumentSession): DocumentSession {
  const next = session.future.at(-1);
  if (!next)
    return session.draft ? cancelDraft(session, session.draft.token) : session;
  return Object.freeze({
    committed: next,
    draft: null,
    history: pushUndo(session),
    future: Object.freeze(session.future.slice(0, -1)),
  });
}
