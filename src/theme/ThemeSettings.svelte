<script lang="ts">
  import {
    fields,
    label,
    isHex,
    palettes,
    problem,
    decode,
    encode,
    persist,
    type Colors,
  } from "./palette";
  let { colors = $bindable() }: { colors: Colors } = $props();
  let draft = $state<Colors>({ ...colors });
  let file: HTMLInputElement;
  let importError = $state("");
  let message = $state("");
  let error = $derived(problem(draft));
  function choose(next: Colors) {
    draft = { ...next };
    message = "";
    importError = "";
  }
  function apply() {
    if (error) return;
    colors = { ...draft };
    message = persist(colors);
  }
  async function importFile() {
    const selected = file.files?.[0];
    if (!selected) return;
    file.value = "";
    message = "";
    try {
      if (selected.size > 16384)
        throw Error("Theme JSON must be 16 KiB or smaller.");
      choose(decode(await selected.text()));
      message = "Imported. Apply theme to save.";
    } catch (reason) {
      importError =
        reason instanceof Error ? reason.message : "Could not read the theme.";
    }
  }
  function download() {
    if (error) return;
    const link = document.createElement("a");
    link.download = "pyrakmon-theme.json";
    const url = URL.createObjectURL(
      new Blob([encode(draft)], { type: "application/json" }),
    );
    link.href = url;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
</script>

<section aria-label="Interface theme">
  <h3>Interface theme</h3>
  <p>Editor controls only. Artwork stays unchanged.</p>
  <div class="presets">
    {#each Object.entries(palettes) as [name, preset] (name)}
      <button
        type="button"
        style:background={preset.panel}
        style:color={preset.text}
        aria-pressed={fields.every((key) => draft[key] === preset[key])}
        onclick={() => choose(preset)}
      >
        <span style:background={preset.accent}></span>{name}
      </button>
    {/each}
  </div>
  {#each fields as key (key)}
    <label>
      {label(key)}
      <input
        aria-label={`${label(key)} picker`}
        type="color"
        value={isHex(draft[key]) ? draft[key] : colors[key]}
        oninput={(event) =>
          choose({ ...draft, [key]: event.currentTarget.value })}
      />
      <input
        aria-label={`${label(key)} hex`}
        type="text"
        spellcheck="false"
        value={draft[key]}
        oninput={(event) =>
          choose({ ...draft, [key]: event.currentTarget.value })}
      />
    </label>
  {/each}
  <p class="theme-error" role="alert">{importError || error}</p>
  <p role="status">{message}</p>
  <div class="buttons">
    <button type="button" disabled={!!error} onclick={apply}>
      Apply theme
    </button>
    <input
      hidden
      type="file"
      accept=".json,application/json"
      bind:this={file}
      onchange={importFile}
    />
    <button type="button" onclick={() => file.click()}>Import JSON</button>
    <button type="button" disabled={!!error} onclick={download}>
      Export JSON
    </button>
  </div>
</section>

<style>
  h3,
  p {
    margin: 0 0 8px;
  }
  p {
    font-size: 13px;
    color: var(--vs-muted);
  }
  p:empty {
    display: none;
  }
  .presets {
    display: grid;
    grid-template-columns: repeat(2, 1fr);
    gap: 5px;
    margin-bottom: 12px;
  }
  span {
    display: inline-block;
    width: 10px;
    height: 10px;
    border-radius: 50%;
    margin-right: 6px;
  }
  button[aria-pressed="true"] {
    outline: 2px solid var(--vs-accent);
    outline-offset: -2px;
  }
  label {
    display: grid;
    grid-template-columns: 1fr 40px 96px;
    align-items: center;
    gap: 8px;
    margin-block: 6px;
  }
  input {
    min-width: 0;
    width: 100%;
    height: 32px;
    background: #0003;
    color: inherit;
    border: 1px solid #ffffff50;
    border-radius: 6px;
    box-sizing: border-box;
    font: 14px monospace;
    padding: 4px 8px;
  }
  input[type="color"] {
    padding: 1px;
    cursor: pointer;
  }
  .buttons {
    display: grid;
    grid-template-columns: repeat(2, 1fr);
    gap: 6px;
    margin-top: 12px;
  }
  .buttons button:first-child {
    grid-column: 1/-1;
    background: var(--vs-accent);
    color: var(--vs-panel);
    font-weight: 600;
  }
  .theme-error {
    color: #ffbbae;
  }
</style>
