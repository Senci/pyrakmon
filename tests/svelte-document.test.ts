import { expect, test } from "bun:test";
import {
  beginDraft,
  cancelDraft,
  commitDocument,
  commitDraft,
  createSession,
  redo,
  undo,
  updateDraft,
  visibleDocument,
} from "../src/document/session";
import { bindSelection, selectionPaths } from "../src/document/selection";

test("owns an immutable committed snapshot and empty history", () => {
  const input = { name: "seed.svg", artwork: "M0 0 L1 2" };
  const session = createSession(input);
  input.name = "changed.svg";
  input.artwork = "M0 0";
  expect(session.committed).toEqual({ name: "seed.svg", artwork: "M0 0 L1 2" });
  expect(session.history).toEqual([]);
  expect(Object.isFrozen(session)).toBe(true);
  expect(Object.isFrozen(session.committed)).toBe(true);
  expect(Object.isFrozen(session.history)).toBe(true);
});

test("previews absolute replacements from one base and commits one undo step", () => {
  const base = createSession({ name: "seed.svg", artwork: "M0 0 L1 2" });
  const started = beginDraft(base);
  const token = started.draft!.token;
  const input = { ...base.committed, artwork: "M0 0 L2 4" };
  const first = updateDraft(started, token, input);
  input.artwork = "M0 0 L3 6";
  const second = updateDraft(first, token, input);
  input.artwork = "";
  expect(visibleDocument(first).artwork).toBe("M0 0 L2 4");
  expect(visibleDocument(second).artwork).toBe("M0 0 L3 6");
  expect(second.committed).toBe(base.committed);
  expect(second.history).toBe(base.history);
  expect(Object.isFrozen(second.draft)).toBe(true);
  expect(Object.isFrozen(visibleDocument(second))).toBe(true);
  const applied = commitDraft(second, token);
  expect(applied.draft).toBeNull();
  expect(applied.committed).toBe(visibleDocument(second));
  expect(applied.history).toEqual([base.committed]);
  expect(undo(applied).committed).toBe(base.committed);
});

test("cancel discards draft and ignores events left over from an older gesture", () => {
  const base = createSession({ name: "seed.svg", artwork: "M0 0" });
  const started = beginDraft(base);
  const token = started.draft!.token;
  expect(() => beginDraft(started)).toThrow("Draft already active");
  const edited = updateDraft(started, token, {
    ...base.committed,
    artwork: "M0 1",
  });
  const cancelled = cancelDraft(edited, token);
  expect(visibleDocument(cancelled)).toBe(base.committed);
  expect(cancelled.history).toBe(base.history);
  const restarted = beginDraft(cancelled);
  expect(updateDraft(restarted, token, edited.draft!.preview)).toBe(restarted);
  expect(commitDraft(restarted, token)).toBe(restarted);
  expect(cancelDraft(restarted, token)).toBe(restarted);
});

test("atomic commands skip no-ops, reject active previews and keep the latest 25 undo targets", () => {
  const base = createSession({ name: "seed.svg", artwork: "0" });
  expect(commitDocument(base, { ...base.committed })).toBe(base);
  expect(undo(base)).toBe(base);
  const started = beginDraft(base);
  const token = started.draft.token;
  expect(() =>
    commitDocument(started, { ...base.committed, artwork: "1" }),
  ).toThrow("Draft already active");
  expect(undo(started)).toEqual(base);
  const changed = updateDraft(started, token, {
    ...base.committed,
    artwork: "1",
  });
  const reverted = updateDraft(changed, token, { ...base.committed });
  expect(visibleDocument(reverted)).toBe(base.committed);
  expect(commitDraft(reverted, token)).toEqual(base);

  let session = base;
  for (let i = 1; i <= 30; i++) {
    session = commitDocument(session, {
      name: `step-${i}.svg`,
      artwork: String(i),
    });
  }
  expect(session.history).toHaveLength(25);
  expect(Object.isFrozen(session.history)).toBe(true);
  expect(session.history.every(Object.isFrozen)).toBe(true);
  const withDraft = beginDraft(session);
  session = undo(
    updateDraft(withDraft, withDraft.draft.token, {
      name: "preview.svg",
      artwork: "?",
    }),
  );
  expect(session.draft).toBeNull();
  expect(session.committed).toEqual({ name: "step-29.svg", artwork: "29" });
  for (let i = 0; i < 24; i++) session = undo(session);
  expect(session.committed.artwork).toBe("5");
  expect(session.history).toEqual([]);
});

test("redo replays exact snapshots in order and never records previews or no-ops", () => {
  const base = createSession({ name: "base.svg", artwork: "0" });
  const first = commitDocument(base, { name: "first.svg", artwork: "1" });
  const second = commitDocument(first, { name: "second.svg", artwork: "2" });
  const back = undo(undo(second));
  expect(back.future).toEqual([second.committed, first.committed]);
  expect(Object.isFrozen(back.future)).toBe(true);
  expect(commitDocument(back, { ...back.committed })).toBe(back);
  const drafting = beginDraft(back);
  const token = drafting.draft.token;
  const draft = updateDraft(drafting, token, {
    name: "preview.svg",
    artwork: "?",
  });
  expect(cancelDraft(draft, token)).toEqual(back);
  const forward = redo(draft);
  expect(forward.draft).toBeNull();
  expect(forward.committed).toBe(first.committed);
  expect(redo(forward)).toEqual(second);
  expect(redo(second)).toBe(second);
  expect(redo(commitDraft(draft, token)).committed).toBe(draft.draft?.preview);
  const branch = commitDocument(back, { name: "branch.svg", artwork: "3" });
  expect(branch.future).toEqual([]);
  expect(redo(branch)).toBe(branch);
  expect(redo(createSession(back.committed)).committed).not.toBe(
    first.committed,
  );
});

test("selection paths are owned and valid only against their bound snapshot", () => {
  const base = createSession({ name: "a.svg", artwork: "<svg/>" });
  const paths = [[2, 0], [1]];
  const selection = bindSelection(base.committed, paths);
  paths[0][0] = 9;
  paths.push([3]);
  const resolved = selectionPaths(base.committed, selection)!;
  expect(resolved).toEqual([[2, 0], [1]]);
  expect(
    Object.isFrozen(selection) &&
      Object.isFrozen(resolved) &&
      resolved.every(Object.isFrozen),
  ).toBe(true);
  const next = commitDocument(base, {
    ...base.committed,
    artwork: "<svg><g/></svg>",
  });
  expect(selectionPaths(next.committed, selection)).toBeNull();
  expect(
    selectionPaths(createSession(base.committed).committed, selection),
  ).toBeNull();
  expect(selectionPaths(undo(next).committed, selection)).toBe(resolved);
  expect(
    selectionPaths(next.committed, bindSelection(next.committed, [[]])),
  ).toEqual([[]]);
  expect(
    selectionPaths(next.committed, bindSelection(next.committed, [])),
  ).toEqual([]);
  expect(() => bindSelection(base.committed, [[-1]])).toThrow(
    "Invalid selection path",
  );
});
