<script lang="ts">
  import Icon from "../ui/Icon.svelte";
  import { bindSelection } from "../document/selection";
  import type { ElementPath, SnapshotSelection } from "../document/selection";
  import type { DocumentSnapshot } from "../document/session";
  import { inspectLaser, readSnapshot } from "../document/svg";
  import { rounded } from "./workflows";

  let {
    snapshot,
    onSelect,
    onExport,
  }: {
    snapshot: DocumentSnapshot;
    onSelect?: (selection: SnapshotSelection) => void;
    onExport: () => void;
  } = $props();
  let dialog: HTMLDialogElement;
  let shown = $state(false);
  const report = $derived(shown ? inspectLaser(readSnapshot(snapshot)) : null);

  export function open() {
    shown = true;
    dialog.showModal();
  }

  function select(paths: readonly ElementPath[]) {
    const selection = bindSelection(snapshot, paths);
    dialog.close();
    onSelect?.(selection);
  }
</script>

{#snippet issues(paths: readonly ElementPath[], label: string, detail: string)}
  <section>
    <strong>{paths.length} {label}</strong>
    <p>{detail}</p>
    {#if onSelect && paths.length}
      <div class="workflow-actions candidates">
        {#if paths.length > 1}
          <button type="button" onclick={() => select(paths)}>
            Select all {label}
          </button>
        {/if}
        {#each paths.slice(0, 5) as path, i (path.join("/"))}
          <button type="button" onclick={() => select([path])}>
            Select {label}
            {i + 1}
          </button>
        {/each}
      </div>
    {/if}
  </section>
{/snippet}

<dialog
  bind:this={dialog}
  aria-label="Laser preflight"
  onclose={() => (shown = dialog.open)}
>
  <header>
    <h2>Laser preflight</h2>
    <button
      type="button"
      class="workflow-close"
      aria-label="Close"
      onclick={() => dialog.close()}
    >
      <Icon name="x" size={16} />
    </button>
  </header>
  <div class="workflow-body">
    {#if report}
      <p>
        Design check only. Verify scale, layer modes, and the job preview in
        your laser software.
      </p>
      <p class="artboard">
        {report.physical
          ? `Artboard: ${report.physical.map(rounded).join(" × ")} mm`
          : "No explicit physical size. Set width and height in mm or in under Document size."}
      </p>
      {@render issues(
        report.open,
        "open or unclosed candidates",
        "Expected for scoring and some engraves; review before assigning fill or cut operations.",
      )}
      {@render issues(
        report.duplicate,
        "exact-geometry candidates",
        "Same SVG geometry and transform text. This does not detect every overlap or equivalent path.",
      )}
      <div class="workflow-actions footer">
        <button
          type="button"
          class="workflow-primary"
          onclick={() => {
            dialog.close();
            onExport();
          }}
        >
          <Icon name="download" size={16} />
          Export SVG copy anyway
        </button>
      </div>
    {/if}
  </div>
</dialog>

<style>
  .artboard {
    margin-block: 10px 12px;
    color: var(--vs-accent, #a3f4dc);
  }
  section {
    border-block-start: 1px solid #ffffff20;
    padding-block: 12px;
  }
  section p {
    margin-block-start: 4px;
  }
  .candidates {
    margin-block-start: 8px;
  }
  .footer {
    justify-content: flex-end;
  }
</style>
