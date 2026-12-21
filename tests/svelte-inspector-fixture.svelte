<script lang="ts">
  import Inspector, {
    type InspectorPanel,
  } from "../src/inspector/Inspector.svelte";
  import {
    bindSelection,
    type ElementPath,
    type SnapshotSelection,
  } from "../src/document/selection";
  import {
    beginDraft,
    createSession,
    undo,
    updateDraft,
    visibleDocument,
    type DocumentSession,
  } from "../src/document/session";
  import {
    editSVG,
    importDocument,
    exportDocument,
    readSnapshot,
    snapshotSVG,
  } from "../src/document/svg";

  const source =
    '<svg xmlns="http://www.w3.org/2000/svg" width="40mm" height="3cm" viewBox="-5 0 40 30" stroke-width="0.5mm"><g transform="translate(3 4)"><rect id="seed" x="1" y="2" width="4" height="6" fill="red"/></g></svg>';
  const initial = createSession(importDocument("fixture.svg", source));
  let session = $state.raw(initial);
  let selection = $state.raw<SnapshotSelection | null>(
    bindSelection(initial.committed, [[0, 0]]),
  );
  let panel = $state<InspectorPanel>("style");
  let active = $state(true);
  let resets = $state(0);
  let ghosts = $state.raw<readonly ElementPath[]>([]);
  function update(
    next: DocumentSession,
    selected?: SnapshotSelection | null,
    repeatGhosts?: readonly ElementPath[],
  ) {
    session = next;
    if (selected !== undefined) selection = selected;
    ghosts = repeatGhosts ?? [];
  }
  function undoAndSelectSeed() {
    session = undo(session);
    selection = bindSelection(session.committed, [[0, 0]]);
  }
  function externalDraft() {
    const pending = beginDraft(session);
    const candidate = editSVG(
      readSnapshot(session.committed),
      [0, 0],
      "fill",
      "purple",
    );
    session = updateDraft(
      pending,
      pending.draft.token,
      snapshotSVG(session.committed.name, candidate),
    );
  }
</script>

<Inspector
  {session}
  {selection}
  {panel}
  {active}
  onPanelChange={(next) => (panel = next)}
  onUpdate={update}
  onResetPivot={() => resets++}
/>
<button onclick={undoAndSelectSeed}>Undo</button>
<button
  onclick={() => (selection = bindSelection(session.committed, [[0, 0, 1, 0]]))}
>
  Select generated copy
</button>
<button
  aria-label="Select root"
  onclick={() => (selection = bindSelection(session.committed, [[]]))}
>
  Select root
</button>
<button
  aria-label="Select fixture seed"
  onclick={() => (selection = bindSelection(session.committed, [[0, 0]]))}
>
  Select fixture seed
</button>
<button aria-label="Toggle Inspector" onclick={() => (active = !active)}>
  Toggle Inspector
</button>
<button aria-label="External draft" onclick={externalDraft}>
  External draft
</button>
<output id="visible">{visibleDocument(session).artwork}</output>
<output id="export">{exportDocument(session)}</output>
<output id="history">{session.history.length}</output>
<output id="resets">{resets}</output>
<output id="selection">{JSON.stringify(selection?.paths)}</output>
<output id="ghosts">{JSON.stringify(ghosts)}</output>

<style>
  output {
    display: none;
  }
</style>
