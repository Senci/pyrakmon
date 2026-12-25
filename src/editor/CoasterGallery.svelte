<script lang="ts">
  import {
    coasterId,
    coasterLayout,
    coasterSvg,
    coasters,
    outline,
    plywoodScene,
  } from "./coasters";

  let {
    onOpen,
    initiallyOpen = false,
  }: { onOpen: (name: string, svg: string) => void; initiallyOpen?: boolean } =
    $props();
  let dialog: HTMLDialogElement;
  let mode = $state<"drawing" | "pieces" | "sheet">("drawing");
  let selected = $state<number | undefined>();
  let thickness = $state<number | undefined>(6);
  let sheetWidth = $state<number | undefined>(340);
  const width = $derived(
    Math.min(670, Math.max(120, Math.round(sheetWidth ?? 340))),
  );
  const depth = $derived(Math.min(30, Math.max(1, thickness ?? 6)));
  const layout = $derived(coasterLayout(width));
  const detail = $derived(
    selected === undefined ? undefined : coasters[selected],
  );
  const scene = $derived(
    plywoodScene(
      mode === "pieces" && selected !== undefined
        ? coasterLayout(width, selected)
        : layout,
      depth,
      mode === "sheet",
    ),
  );

  $effect(() => {
    if (initiallyOpen) show();
  });

  export function show() {
    dialog.showModal();
  }

  function openTemplate(index?: number) {
    const name =
      index === undefined
        ? "mandala-coasters"
        : coasterId(coasters[index].name);
    dialog.close();
    onOpen(
      `${name}.svg`,
      coasterSvg(index === undefined ? layout : coasterLayout(width, index)),
    );
  }
</script>

<dialog bind:this={dialog} aria-label="Mandala coasters">
  <header>
    <div>
      <p class="eyebrow">Pyrakmon / {coasters.length} openwork designs</p>
      <h2>Mandala coasters</h2>
    </div>
    <button onclick={() => dialog.close()}>Close</button>
  </header>
  <div class="controls">
    <div class="modes" role="group" aria-label="Preview mode">
      <button
        aria-pressed={mode === "drawing"}
        onclick={() => (mode = "drawing")}
      >
        2D cut lines
      </button>
      <button
        aria-label="3D pieces"
        aria-pressed={mode === "pieces"}
        onclick={() => (mode = "pieces")}
      >
        3D pieces
      </button>
      <button
        aria-label="3D sheet"
        aria-pressed={mode === "sheet"}
        onclick={() => (mode = "sheet")}
      >
        3D sheet
      </button>
    </div>
    <div class="dimensions">
      <label>
        Thickness <input
          aria-label="Plywood thickness"
          type="number"
          min="1"
          max="30"
          step="1"
          bind:value={thickness}
          onblur={() => (thickness = depth)}
        /> mm
      </label>
      <label>
        Sheet width <input
          aria-label="Sheet width"
          type="number"
          min="120"
          max="670"
          step="1"
          bind:value={sheetWidth}
          onblur={() => (sheetWidth = width)}
        /> mm
      </label>
    </div>
  </div>
  {#if mode === "drawing"}
    {#if detail}
      <figure class="detail">
        <svg
          viewBox="-54 -54 108 108"
          role="img"
          aria-label={`${detail.name} detail`}
        >
          <path
            d={[
              outline(detail.outer),
              ...detail.holes.map((hole) => outline(hole)),
            ].join("")}
            fill="#deb98a"
            fill-rule="evenodd"
            stroke="#b18055"
            stroke-width="0.24"
          />
        </svg>
        <figcaption>
          {detail.name} · {detail.holes.length} through-cuts
        </figcaption>
      </figure>
    {/if}
    <div class="designs" role="group" aria-label="Coaster designs">
      {#each coasters as { name, outer, holes }, index (name)}
        <button
          class="design"
          aria-pressed={selected === index}
          onclick={() => (selected = selected === index ? undefined : index)}
        >
          <svg viewBox="-54 -54 108 108" aria-hidden="true">
            <path
              d={[outline(outer), ...holes.map((hole) => outline(hole))].join(
                "",
              )}
              fill="currentColor"
              fill-rule="evenodd"
            />
          </svg>
          <span>{name}</span>
        </button>
      {/each}
    </div>
  {:else}
    <div class="model">
      <svg viewBox={scene.viewBox} role="img" aria-label="Plywood preview">
        {#each scene.items as item (item.top)}
          <path
            d={item.top}
            transform="translate(0 3)"
            fill="#000"
            fill-rule="evenodd"
            opacity=".24"
          />
          {#each item.walls as wall (wall.d)}
            <path d={wall.d} fill={`hsl(27 37% ${wall.shade}%)`} />
          {/each}
          <path
            d={item.top}
            fill="#deb98a"
            fill-rule="evenodd"
            stroke="#9f7047"
            stroke-width="0.24"
          />
        {/each}
      </svg>
    </div>
    {#if mode === "pieces"}
      <label class="filter">
        Design
        <select
          value={selected ?? "all"}
          onchange={(e) =>
            (selected =
              e.currentTarget.value === "all"
                ? undefined
                : Number(e.currentTarget.value))}
        >
          <option value="all">All {coasters.length}</option>
          {#each coasters as { name }, index (name)}<option value={index}>
              {name}
            </option>{/each}
        </select>
      </label>
    {/if}
  {/if}
  <div class="notes">
    <span>
      100 × 100 mm per design · Sheet: {width} × {layout.height} × {depth} mm
    </span>
    <span>
      {mode === "drawing"
        ? "Closed cut lines only: inner openings and outer edges. No engraving."
        : mode === "sheet"
          ? `Leftover sheet after lifting all ${coasters.length} pieces. No kerf or machine simulation.`
          : "Solid plywood and through-holes. No kerf or machine simulation."}
    </span>
  </div>
  <footer>
    {#if selected !== undefined}
      <button onclick={() => openTemplate(selected)}>
        Open {coasters[selected].name}
      </button>
    {/if}
    <button
      class="primary"
      aria-label="Open coaster set in editor"
      onclick={() => openTemplate()}
    >
      Open set in editor
    </button>
  </footer>
</dialog>

<style>
  dialog {
    margin: auto;
    box-sizing: border-box;
    width: min(840px, calc(100vw - 24px), calc(100cqw - 24px));
    max-height: 92vh;
    overflow: auto;
    padding: 18px;
    border: 1px solid #ffffff40;
    border-radius: 12px;
    color: var(--vs-text);
    background: var(--vs-panel);
    color-scheme: dark;
    font:
      14px system-ui,
      sans-serif;
  }
  dialog::backdrop {
    background: #000a;
  }
  header,
  footer,
  .controls,
  .modes,
  .dimensions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
  }
  header,
  .controls {
    justify-content: space-between;
  }
  footer {
    justify-content: flex-end;
    border-top: 1px solid #ffffff28;
    padding-top: 12px;
  }
  .eyebrow {
    margin: 0 0 4px;
    color: var(--vs-muted, inherit);
    font:
      11px ui-monospace,
      monospace;
    text-transform: uppercase;
    letter-spacing: 0.1em;
  }
  h2 {
    margin: 0;
    font-size: 23px;
  }
  button,
  input,
  select {
    min-height: 34px;
    box-sizing: border-box;
    padding: 4px 8px;
    border: 1px solid #ffffff45;
    border-radius: 6px;
    color: inherit;
    background: #ffffff0b;
    font: inherit;
  }
  button {
    cursor: pointer;
  }
  button:hover,
  button[aria-pressed="true"],
  .primary {
    border-color: var(--vs-accent);
  }
  button[aria-pressed="true"],
  .primary {
    background: color-mix(in srgb, var(--vs-accent) 20%, var(--vs-panel));
  }
  :focus-visible {
    outline: 2px solid var(--vs-accent);
    outline-offset: 2px;
  }
  .controls {
    margin: 14px 0 10px;
  }
  label {
    display: inline-flex;
    align-items: center;
    gap: 5px;
  }
  input {
    width: 60px;
  }
  .designs {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 7px;
    max-height: min(64vh, 510px);
    overflow: auto;
    padding: 3px;
  }
  .detail {
    margin: 0 0 8px;
    display: grid;
    justify-items: center;
    gap: 4px;
    padding: 6px;
    border-radius: 6px;
    background: #201b17;
  }
  .detail svg {
    width: min(100%, 24vh, 185px);
    aspect-ratio: 1;
  }
  .design {
    display: grid;
    align-content: center;
    justify-items: center;
    padding: 8px 4px;
  }
  .design svg {
    width: min(100%, 90px);
    aspect-ratio: 1;
    color: #d3a875;
  }
  .model {
    background: #201b17;
    border: 1px solid #ffffff28;
    border-radius: 6px;
  }
  .model svg {
    display: block;
    width: 100%;
    height: clamp(165px, 42vh, 390px);
  }
  .filter {
    margin-top: 8px;
  }
  .notes {
    display: grid;
    gap: 4px;
    margin: 10px 0 12px;
    font-size: 12px;
  }
  .notes span:first-child {
    font-family: ui-monospace, monospace;
  }
  @media (max-width: 430px) {
    dialog {
      padding: 12px;
    }
    .designs {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
    .design svg {
      max-width: 95px;
    }
  }
</style>
