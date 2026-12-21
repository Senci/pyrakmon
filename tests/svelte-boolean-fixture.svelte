<script lang="ts">
  import BooleanControls from "../src/geometry/BooleanControls.svelte";
  import { applyBooleanSelection } from "../src/geometry/svg-command";
  import type { BooleanOperation } from "../src/geometry/fill";
  import { bindSelection } from "../src/document/selection";
  import { createSession, undo } from "../src/document/session";
  import { exportDocument, importDocument } from "../src/document/svg";

  const original = createSession(
    importDocument(
      "combine.svg",
      `<svg xmlns="http://www.w3.org/2000/svg" width="40mm" height="3cm" viewBox="-5 0 50 30"><g fill="crimson" transform="translate(1 2)"><rect width="20" height="20" rx="3" transform="translate(10 0) scale(1)" fill-opacity="0.6" stroke="black"/><line id="untouched" x2="10" stroke="black"/><polygon points="20,0 40,0 40,20 20,20" fill="blue"/></g></svg>`,
    ),
  );
  const selection = bindSelection(original.committed, [
    [0, 2],
    [0, 0],
  ]);
  let session = $state.raw(original);
  let selected = $state.raw(selection);
  let message = $state("");
  function apply(operation: BooleanOperation) {
    const result = applyBooleanSelection(session, selected, operation);
    message = result.status === "applied" ? "Applied" : result.reason;
    if (result.status === "applied") {
      session = result.session;
      selected = result.selection;
    }
  }
  function restore() {
    session = undo(session);
    if (session.committed === original.committed) selected = selection;
  }
</script>

<BooleanControls
  selectionCount={selected.paths.length}
  onoperation={apply}
  {message}
/>
<button type="button" onclick={restore}>Undo fixture</button>
<button
  type="button"
  onclick={() => {
    selected = bindSelection(session.committed, [
      [0, 0],
      [0, 1],
    ]);
  }}
>
  Select line fixture
</button>
<output id="history">{session.history.length}</output>
<pre id="export">{exportDocument(session)}</pre>
