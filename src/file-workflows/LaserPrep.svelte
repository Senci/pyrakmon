<script lang="ts">
  import { onDestroy } from "svelte";
  import Icon from "../ui/Icon.svelte";
  import type { DocumentSnapshot } from "../document/session";
  import { inspectLaser, readSnapshot } from "../document/svg";
  import {
    bedPreview,
    exampleJob,
    gcodeAccept,
    jobPaths,
    laserBeds,
    readJob,
    validBed,
  } from "./laser";
  import type { Job } from "./laser";
  import { errorText, rounded } from "./workflows";

  let {
    snapshot,
    onPreflight,
    onExport,
  }: {
    snapshot: DocumentSnapshot;
    onPreflight: () => void;
    onExport: () => void;
  } = $props();
  const falcon = laserBeds.find(([id]) => id === "falcon")!;
  let dialog: HTMLDialogElement;
  let input: HTMLInputElement;
  let preset = $state(falcon[0]);
  let width = $state<number | undefined>(falcon[2]);
  let height = $state<number | undefined>(falcon[3]);
  let job = $state.raw<Job | null>(null);
  let ticket = 0;
  let shown = $state(false);
  onDestroy(() => {
    ticket++;
  });

  const physical = $derived(
    shown ? inspectLaser(readSnapshot(snapshot)).physical : null,
  );
  const w = $derived(width ?? NaN);
  const h = $derived(height ?? NaN);
  const larger = $derived(
    physical &&
      validBed(w, h) &&
      (physical[0] > w + 1e-6 || physical[1] > h + 1e-6),
  );
  const bed = $derived(bedPreview(w, h, job));
  const paths = $derived(jobPaths(job));

  export function open() {
    shown = true;
    dialog.showModal();
  }

  function changeBed(event: Event & { currentTarget: HTMLSelectElement }) {
    preset = event.currentTarget.value;
    const row = laserBeds.find(([id]) => id === preset);
    if (row) [, , width, height] = row;
  }

  async function pickJob(event: Event & { currentTarget: HTMLInputElement }) {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    if (!file) return;
    const id = ++ticket;
    try {
      const next = await readJob(file);
      if (id === ticket) job = next;
    } catch (error) {
      if (id === ticket) job = { name: file.name, error: errorText(error) };
    }
  }
</script>

<dialog
  bind:this={dialog}
  aria-label="Laser Prep"
  onclose={() => (shown = dialog.open)}
>
  <header>
    <h2>Laser Prep</h2>
    <button
      type="button"
      class="workflow-close"
      aria-label="Close"
      onclick={() => dialog.close()}
    >
      <Icon name="x" size={16} />
    </button>
  </header>
  <div class="workflow-body layout">
    <div class="settings">
      <label>
        Laser bed preset
        <select value={preset} onchange={changeBed}>
          <option value="">Custom bed</option>
          {#each laserBeds as [id, label] (id)}<option value={id}>
              {label}
            </option>{/each}
        </select>
      </label>
      <div class="fields">
        <label>
          Bed width (mm) <input
            aria-label="Bed width (mm)"
            type="number"
            min="1"
            max="20000"
            step="any"
            bind:value={width}
            oninput={() => (preset = "")}
          />
        </label>
        <label>
          Bed height (mm) <input
            aria-label="Bed height (mm)"
            type="number"
            min="1"
            max="20000"
            step="any"
            bind:value={height}
            oninput={() => (preset = "")}
          />
        </label>
      </div>
      <p>Nominal dimensions only; verify the usable bed on your machine.</p>
      <div class="workflow-actions">
        <button
          type="button"
          class="workflow-primary"
          onclick={() => input.click()}
        >
          <Icon name="folder-open" size={16} />
          Open G-code
        </button>
        <button
          type="button"
          onclick={() => {
            ticket++;
            job = exampleJob();
          }}
        >
          Example
        </button>
      </div>
      <input
        type="file"
        aria-label="G-code file"
        accept={gcodeAccept}
        bind:this={input}
        onchange={pickJob}
        hidden
      />
    </div>
    <div class="preview">
      <p role="status" data-job-status class={{ error: bed.error }}>
        {bed.status}
      </p>
      {#if bed.viewBox}
        <svg
          class="toolpath"
          viewBox={bed.viewBox}
          role="img"
          aria-label="G-code XY toolpath preview"
        >
          <rect
            x="0"
            y={-h}
            width={w}
            height={h}
            vector-effect="non-scaling-stroke"
          />
          {#if paths.travel}<path
              data-plot="travel"
              d={paths.travel}
              vector-effect="non-scaling-stroke"
            />{/if}
          {#if paths.mark}<path
              data-plot="mark"
              d={paths.mark}
              vector-effect="non-scaling-stroke"
            />{/if}
        </svg>
        <p>Mint: commanded positive-power feed · Gray: other travel</p>
      {/if}
      <p>
        Read-only linear XY preview. Starts at a bed origin of 0,0 and
        interprets moves as mm and absolute until the file declares otherwise.
        It does not simulate homing, offsets, dwell or machine behavior.
        Unsupported moves stop the preview.
      </p>
    </div>
    <div class="svg-tools">
      <p class={{ error: larger }}>
        {physical
          ? `SVG artboard: ${physical.map(rounded).join(" × ")} mm${larger ? " · larger than the selected bed" : ""}`
          : "SVG artboard has no explicit physical dimensions. Set mm or in under Document size."}
      </p>
      <div class="workflow-actions">
        <button
          type="button"
          onclick={() => {
            dialog.close();
            onPreflight();
          }}
        >
          <Icon name="scan-line" size={16} />
          SVG preflight
        </button>
        <button
          type="button"
          onclick={() => {
            dialog.close();
            onExport();
          }}
        >
          <Icon name="download" size={16} />
          Export SVG
        </button>
      </div>
    </div>
  </div>
</dialog>

<style>
  dialog {
    --workflow-width: 52rem;
  }
  .layout {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 18rem), 1fr));
    gap: 1rem;
    align-items: start;
  }
  .settings,
  .preview,
  .svg-tools {
    display: grid;
    min-inline-size: 0;
    gap: 10px;
  }
  .svg-tools {
    grid-column: 1 / -1;
    border-block-start: 1px solid #ffffff20;
    padding-block-start: 12px;
  }
  .fields {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 0.5rem;
    align-items: end;
  }
  .toolpath {
    display: block;
    inline-size: 100%;
    block-size: clamp(10rem, 34dvh, 19rem);
    background: #151a1c;
    border-radius: 8px;
  }
  rect {
    fill: #253333;
    stroke: #a0acab;
  }
  path {
    fill: none;
    stroke: #a0acab;
  }
  path[data-plot="mark"] {
    stroke: #a3f4dc;
  }
  .error {
    color: #ffbba4;
  }
</style>
