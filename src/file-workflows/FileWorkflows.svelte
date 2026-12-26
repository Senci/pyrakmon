<script lang="ts">
  import { onDestroy, tick } from "svelte";
  import DocumentSize from "./DocumentSize.svelte";
  import LaserPrep from "./LaserPrep.svelte";
  import SvgPreflight from "./SvgPreflight.svelte";
  import TextDialog from "../text/TextDialog.svelte";
  import type { DocumentSession } from "../document/session";
  import type { SnapshotSelection } from "../document/selection";
  import {
    downloadProject,
    errorText,
    readProjectFile,
    readSvgFile,
    svgAccept,
    svgCopy,
  } from "./workflows";
  import type { FileChange, OpenedSvg, SvgCopy } from "./workflows";

  interface Props {
    session: DocumentSession;
    onSession: (next: DocumentSession, change: FileChange) => void;
    onExport: (copy: SvgCopy) => void;
    onStatus?: (message: string, error: boolean) => void;
    onSelect?: (selection: SnapshotSelection) => void;
    onText?: (next: DocumentSession, selection: SnapshotSelection) => void;
    preflightBeforeExport?: boolean;
    showControls?: boolean;
  }

  let {
    session,
    onSession,
    onExport,
    onStatus,
    onSelect,
    onText,
    preflightBeforeExport = false,
    showControls = true,
  }: Props = $props();
  let input: HTMLInputElement;
  let projectInput: HTMLInputElement;
  let projectDialog: HTMLDialogElement;
  let projectMessage = $state("");
  let sizeDialog: ReturnType<typeof DocumentSize>;
  let preflightDialog: ReturnType<typeof SvgPreflight>;
  let laserPrep: ReturnType<typeof LaserPrep>;
  let textDialog = $state<ReturnType<typeof TextDialog>>();

  export function openDocumentSize() {
    sizeDialog.open();
  }
  let partialDialog: HTMLDialogElement;
  let partial = $state.raw<OpenedSvg | null>(null);
  let importId = 0;
  onDestroy(() => {
    importId++;
  });

  async function loadSvg(file: File) {
    const id = ++importId;
    const source = session.committed;
    try {
      const next = await readSvgFile(file);
      if (id !== importId || session.committed !== source) return;
      if (next.omitted.length) {
        partial = next;
        await tick(); // The dialog focuses its first button only if it exists.
        partialDialog.showModal();
      } else openImport(next);
    } catch (error) {
      if (id === importId && session.committed === source)
        onStatus?.(errorText(error), true);
    }
  }

  function openImport(next: OpenedSvg) {
    onSession(next.session, "import");
    onStatus?.(
      next.omitted.length
        ? `Opened without ${next.omitted.join(", ")}. The original file is unchanged.`
        : next.converted
          ? "Opened. Styles were converted to editable attributes; the original file is unchanged."
          : "SVG document",
      false,
    );
  }

  function pickSvg(event: Event & { currentTarget: HTMLInputElement }) {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    if (file) void loadSvg(file);
  }

  export function openProjectDialog() {
    importId++;
    projectMessage = "";
    projectDialog.showModal();
  }

  async function pickProject(
    event: Event & { currentTarget: HTMLInputElement },
  ) {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    if (!file) return;
    const id = ++importId;
    const source = session.committed;
    const current = () =>
      id === importId && source === session.committed && projectDialog.open;
    projectMessage = "Reading project…";
    try {
      const next = await readProjectFile(file);
      if (!current()) return;
      projectDialog.close();
      onSession(next, "project");
    } catch (error) {
      if (current())
        projectMessage = `Could not open project: ${errorText(error)}`;
    }
  }

  function saveProject() {
    try {
      downloadProject(session);
      projectMessage = "Requested project download.";
    } catch (error) {
      projectMessage = `Could not save project: ${errorText(error)}`;
    }
  }

  /** Save without the dialog; the status line carries the result. */
  export function saveProjectCopy() {
    try {
      downloadProject(session);
      onStatus?.("Requested project download.", false);
    } catch (error) {
      onStatus?.(`Could not save project: ${errorText(error)}`, true);
    }
  }

  export function dragOver(event: DragEvent) {
    const transfer = event.dataTransfer;
    if (!transfer?.types.includes("Files")) return;
    event.preventDefault();
    transfer.dropEffect = "copy";
  }

  export function dropSvg(event: DragEvent) {
    const transfer = event.dataTransfer;
    if (!transfer?.types.includes("Files")) return;
    event.preventDefault();
    const file = transfer.files[0];
    if (file) void loadSvg(file);
  }

  export function openSvg() {
    input.click();
  }

  export function openText() {
    textDialog?.open();
  }

  export function openPreflight() {
    preflightDialog.open();
  }
  export function openLaserPrep() {
    laserPrep.open();
  }

  export function exportSvg() {
    if (preflightBeforeExport) openPreflight();
    else download();
  }

  function download() {
    try {
      onExport(svgCopy(session));
      onStatus?.("Requested SVG download", false);
    } catch (error) {
      onStatus?.(errorText(error), true);
    }
  }
</script>

{#if showControls}
  <button type="button" onclick={openSvg}>Open SVG</button>
  <button type="button" onclick={openDocumentSize}>Document size</button>
  <button type="button" onclick={openLaserPrep}>Laser Prep</button>
  <button type="button" onclick={exportSvg}>Export SVG copy</button>
{/if}
<div class="workflow-dialogs">
  <dialog
    aria-label="Unsupported SVG content"
    bind:this={partialDialog}
    onclose={() => (partial = null)}
  >
    {#if partial}
      <header>
        <h2>Some content can’t be edited</h2>
      </header>
      <div class="workflow-body project-body">
        <p>
          Pyrakmon can open {partial.session.committed.name}, but it will look
          different. These parts are left out or simplified:
        </p>
        <ul>
          {#each partial.omitted as item (item)}<li>{item}</li>{/each}
        </ul>
        <p>
          Your original file stays unchanged.
          {#if partial.omitted.includes("text")}
            To keep text, convert it to paths in the program that made the file.
          {/if}
        </p>
        <div class="workflow-actions">
          <button
            type="button"
            class="workflow-primary"
            onclick={() => {
              const next = partial;
              partialDialog.close();
              if (next) openImport(next);
            }}
          >
            Open without it
          </button>
          <button type="button" onclick={() => partialDialog.close()}>
            Cancel
          </button>
        </div>
      </div>
    {/if}
  </dialog>
  <dialog aria-label="Editable project" bind:this={projectDialog}>
    <header>
      <h2>Editable project</h2>
      <button type="button" onclick={() => projectDialog.close()}>
        Close project
      </button>
    </header>
    <div class="workflow-body project-body">
      <p>{session.committed.name}</p>
      <p>
        Save artwork and document palettes together. Export SVG copy separately
        for plain artwork.
      </p>
      <div class="workflow-actions">
        <button type="button" onclick={() => projectInput.click()}>
          Open project
        </button>
        <button type="button" class="workflow-primary" onclick={saveProject}>
          Save project
        </button>
      </div>
      <input
        type="file"
        hidden
        aria-label="Open project file"
        accept=".pyrakmon.json,.json,application/json"
        bind:this={projectInput}
        onchange={pickProject}
      />
      {#if projectMessage}<p role="status">{projectMessage}</p>{/if}
    </div>
  </dialog>
  <DocumentSize bind:this={sizeDialog} {session} {onSession} {onStatus} />
  {#if onText}
    <TextDialog bind:this={textDialog} {session} onInsert={onText} />
  {/if}
  <SvgPreflight
    bind:this={preflightDialog}
    snapshot={session.committed}
    {onSelect}
    onExport={download}
  />
  <LaserPrep
    bind:this={laserPrep}
    snapshot={session.committed}
    onPreflight={openPreflight}
    onExport={download}
  />
</div>
<input
  type="file"
  accept={svgAccept}
  bind:this={input}
  onchange={pickSvg}
  hidden
/>

<style>
  ul {
    margin: 0;
    padding-inline-start: 20px;
  }
  .project-body {
    display: grid;
    gap: 12px;
    overflow-wrap: anywhere;
  }
  .workflow-dialogs :global(dialog) {
    margin: auto;
    box-sizing: border-box;
    inline-size: min(var(--workflow-width, 34rem), calc(100% - 24px));
    max-block-size: calc(100dvh - 24px);
    color: var(--vs-text, #eef0f4);
    accent-color: var(--vs-accent, #a3f4dc);
    color-scheme: dark;
    background: var(--vs-panel, #171d20);
    border: 1px solid #ffffff2c;
    border-radius: 14px;
    padding: 0;
    font:
      14px/1.45 system-ui,
      sans-serif;
    box-shadow: 0 16px 64px #0009;
    overflow: hidden;
  }
  .workflow-dialogs :global(dialog[open]) {
    display: flex;
    flex-direction: column;
  }
  .workflow-dialogs :global(dialog::backdrop) {
    background: #090a0bcc;
  }
  .workflow-dialogs :global(header) {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding: 10px 16px;
    border-block-end: 1px solid #ffffff20;
  }
  .workflow-dialogs :global(h2) {
    margin: 0;
    font-size: 1.18rem;
  }
  .workflow-dialogs :global(.workflow-body) {
    min-block-size: 0;
    overflow-y: auto;
    padding: 16px;
  }
  .workflow-dialogs :global(p) {
    margin: 0;
    color: var(--vs-muted, #bdc9ca);
    overflow-wrap: anywhere;
  }
  .workflow-dialogs :global(label) {
    display: grid;
    gap: 4px;
    min-inline-size: 0;
  }
  .workflow-dialogs :global(button),
  .workflow-dialogs :global(input:not([type="file"])),
  .workflow-dialogs :global(select) {
    box-sizing: border-box;
    min-inline-size: 0;
    min-block-size: 38px;
    padding: 6px 10px;
    border: 1px solid #ffffff2c;
    border-radius: 8px;
    font: inherit;
    color: inherit;
    background: #ffffff0d;
  }
  .workflow-dialogs :global(button) {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
    cursor: pointer;
  }
  .workflow-dialogs :global(button:hover) {
    background: #ffffff20;
  }
  .workflow-dialogs :global(.workflow-close) {
    inline-size: 38px;
    flex: none;
    padding: 0;
  }
  .workflow-dialogs :global(:focus-visible) {
    outline: 2px solid var(--vs-accent, #a3f4dc);
    outline-offset: 2px;
  }
  .workflow-dialogs :global(.workflow-primary) {
    color: var(--vs-panel, #102924);
    background: var(--vs-accent, #a3f4dc);
    border-color: transparent;
    font-weight: 650;
  }
  .workflow-dialogs :global(.workflow-primary:hover) {
    filter: brightness(1.08);
  }
  .workflow-dialogs :global(.workflow-actions) {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }
</style>
