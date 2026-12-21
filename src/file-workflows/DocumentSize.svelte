<script lang="ts">
  import Icon from "../ui/Icon.svelte";
  import { commitDocument } from "../document/session";
  import type { DocumentSession } from "../document/session";
  import {
    artBox,
    blankDocument,
    documentPresets,
    readSnapshot,
    resizeDocument,
    snapshotSVG,
    svgLength,
    unitsPx,
  } from "../document/svg";
  import type { Unit } from "../document/svg";
  import { errorText, rounded } from "./workflows";
  import type { FileChange } from "./workflows";

  let {
    session,
    onSession,
    onStatus,
  }: {
    session: DocumentSession;
    onSession: (
      next: DocumentSession,
      change: Exclude<FileChange, "import">,
    ) => void;
    onStatus?: (message: string, error: boolean) => void;
  } = $props();
  const presets = new Map(
    Object.values(documentPresets)
      .flat()
      .map((row) => [row[0], row]),
  );
  const units = Object.keys(unitsPx) as Unit[];
  let dialog: HTMLDialogElement;
  let preset = $state("");
  let unit = $state<Unit>("mm");
  let width = $state<number | undefined>();
  let height = $state<number | undefined>();
  let status = $state("");

  export function open() {
    const root = readSnapshot(session.committed);
    const [, , vw, vh] = artBox(root);
    const w = svgLength(root.getAttribute("width"));
    const h = svgLength(root.getAttribute("height"));
    unit = w?.unit ?? h?.unit ?? "px";
    width = rounded((w ? w.value * unitsPx[w.unit] : vw) / unitsPx[unit]);
    height = rounded((h ? h.value * unitsPx[h.unit] : vh) / unitsPx[unit]);
    resetPreset();
    dialog.showModal();
  }

  function resetPreset() {
    preset = "";
    status = "";
  }

  function choosePreset(event: Event & { currentTarget: HTMLSelectElement }) {
    preset = event.currentTarget.value;
    const row = presets.get(preset);
    if (row) [, , width, height, unit] = row;
    status = "";
  }

  function changeUnit(event: Event & { currentTarget: HTMLSelectElement }) {
    const next = event.currentTarget.value as Unit;
    const scale = unitsPx[unit] / unitsPx[next];
    if (width !== undefined) width = rounded(width * scale);
    if (height !== undefined) height = rounded(height * scale);
    unit = next;
    resetPreset();
  }

  function changeSize(blank: boolean) {
    try {
      const args = [width ?? NaN, height ?? NaN, unit] as const;
      const root = blank
        ? blankDocument(...args)
        : resizeDocument(readSnapshot(session.committed), ...args);
      // Reject underflow from legacy viewBox rounding instead of silently changing scale.
      const [, , w, h] = (root.getAttribute("viewBox") ?? "")
        .split(/\s+/)
        .map(Number);
      if (![w, h].every((n) => Number.isFinite(n) && n > 0))
        throw Error("This size cannot preserve the document scale.");
      const next = snapshotSVG(
        blank ? "untitled.svg" : session.committed.name,
        root,
      );
      const applied = commitDocument(
        session,
        blank ? { ...next, palettes: [] } : next,
      );
      if (applied !== session) onSession(applied, blank ? "blank" : "resize");
      dialog.close();
      onStatus?.(
        blank
          ? "Blank document created"
          : "Document size updated · artwork coordinates unchanged",
        false,
      );
    } catch (error) {
      status = errorText(error);
    }
  }
</script>

<dialog bind:this={dialog} aria-label="Document size">
  <header>
    <h2>Document size</h2>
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
    <label>
      Document preset
      <select
        aria-label="Document preset"
        value={preset}
        onchange={choosePreset}
      >
        <option value="">Custom dimensions</option>
        {#each Object.entries(documentPresets) as [group, rows] (group)}
          <optgroup label={group}>
            {#each rows as [id, label, w, h, u] (id)}
              <option value={id}>
                {group === "Laser Cutters"
                  ? label
                  : `${label} · ${w} × ${h} ${u}`}
              </option>
            {/each}
          </optgroup>
        {/each}
      </select>
    </label>
    <div class="fields">
      <label>
        Width <input
          aria-label="Width"
          type="number"
          min="0.01"
          max="100000"
          step="any"
          bind:value={width}
          oninput={resetPreset}
        />
      </label>
      <label>
        Height <input
          aria-label="Height"
          type="number"
          min="0.01"
          max="100000"
          step="any"
          bind:value={height}
          oninput={resetPreset}
        />
      </label>
      <label>
        Units <select aria-label="Units" value={unit} onchange={changeUnit}>
          {#each units as u (u)}<option value={u}>{u}</option>{/each}
        </select>
      </label>
      <button
        type="button"
        onclick={() => {
          [width, height] = [height, width];
          resetPreset();
        }}
      >
        Swap orientation
      </button>
    </div>
    <p>
      Resize changes the canvas, not artwork coordinates. New blank replaces the
      canvas; Undo restores it. Presets cover page dimensions, not color
      profiles, bleed, or raster DPI.
    </p>
    <p role="status" class="size-status">{status}</p>
    <div class="workflow-actions">
      <button type="button" onclick={() => changeSize(true)}>New blank</button>
      <button
        type="button"
        class="workflow-primary"
        onclick={() => changeSize(false)}
      >
        Resize canvas
      </button>
    </div>
  </div>
</dialog>

<style>
  .fields {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 10px;
    margin-block: 12px;
    align-items: end;
  }
  .workflow-actions {
    justify-content: flex-end;
    margin-block-start: 16px;
  }
  .size-status:not(:empty) {
    margin-block-start: 8px;
    color: #ffbba4;
  }
</style>
