<script lang="ts">
  import { onDestroy, onMount } from "svelte";
  import type { PaintTarget } from "../paint";
  import {
    convertCmyk,
    intents,
    prepareCmyk,
    profiles,
    type Conversion,
  } from "./convert";

  let {
    context,
    last = $bindable(null),
    onApply,
  }: {
    context: { target: PaintTarget; disabled: boolean };
    last: Conversion | null;
    onApply: (hex: string, target: PaintTarget) => boolean;
  } = $props();
  let profile = $state("");
  let intent = $state("");
  let values = $state("");
  let file = $state.raw<File>();
  let ready = $state(false);
  let busy = $state(false);
  let message = $state("Checking local conversion support…");
  let result = $state.raw<{
    value: Conversion;
    context: typeof context;
  } | null>(null);
  let applicable = $derived(
    !!result && result.context === context && !context.disabled,
  );
  let label = $derived(context.target === "fill" ? "Fill" : "Stroke");
  let live = true;
  let attempt = 0;

  const errorMessage = (error: unknown) =>
    error instanceof Error ? error.message : String(error);
  onMount(() => {
    void (async () => {
      try {
        await prepareCmyk();
        if (live) {
          ready = true;
          message = "";
        }
      } catch (error) {
        if (live) message = `CMYK unavailable. ${errorMessage(error)}`;
      }
    })();
  });
  onDestroy(() => {
    live = false;
  });

  function invalidate() {
    attempt++;
    result = null;
    busy = false;
    message = "";
  }

  async function convert(event: SubmitEvent) {
    event.preventDefault();
    if (!ready || busy) return;
    invalidate();
    const request = attempt;
    const origin = context;
    busy = true;
    message = "Verifying profile and converting…";
    try {
      const value = await convertCmyk(file, profile, intent, values);
      if (!live || request !== attempt) return;
      last = value;
      if (origin === context && !origin.disabled)
        result = { value, context: origin };
      message = "Converted to display sRGB.";
    } catch (error) {
      if (live && request === attempt)
        message = `No color converted. ${errorMessage(error)}`;
    } finally {
      if (live && request === attempt) busy = false;
    }
  }

  function apply() {
    if (!ready || !result || result.context !== context || context.disabled)
      return;
    const { hex } = result.value;
    const channel = context.target;
    result = null;
    message = onApply(hex, channel)
      ? `Applied ${hex} to ${label}.`
      : "Paint was not changed. Convert again to retry.";
  }
</script>

<p>
  Local ICC to display sRGB only. Not print proofing. Only the two exact profile
  byte sequences listed below are accepted.
</p>
<form onsubmit={convert}>
  <fieldset disabled={!ready}>
    <label>
      CMYK profile identity
      <select bind:value={profile} onchange={invalidate}>
        <option value="">Choose a profile</option>
        {#each Object.keys(profiles) as name (name)}<option value={name}>
            {name}
          </option>{/each}
      </select>
    </label>
    <label>
      Local ICC profile file
      <input
        type="file"
        accept=".icc,.icm"
        onchange={(event) => {
          invalidate();
          file = event.currentTarget.files?.[0];
        }}
      />
    </label>
    <label>
      CMYK rendering intent
      <select bind:value={intent} onchange={invalidate}>
        <option value="">Choose an intent</option>
        {#each intents as name, index (name)}<option value={String(index)}>
            {name}
          </option>{/each}
      </select>
    </label>
    <label>
      CMYK percentages
      <input
        type="text"
        placeholder="C M Y K · 0–100"
        maxlength="4096"
        bind:value={values}
        oninput={invalidate}
      />
    </label>
    <button type="submit" disabled={busy}>Convert to display sRGB</button>
  </fieldset>
</form>
<p role="status">{message}</p>
{#if last}
  <section aria-label="Last CMYK conversion">
    <strong>{last.hex}</strong>
    <span class="sample" style:background={last.hex} aria-hidden="true"></span>
    <p>CMYK (%): {last.cmyk.join(" ")}</p>
    <p>{last.profile} · {intents[last.intent]}</p>
    <p>Profile SHA-256: <code>{last.sha256}</code></p>
    <p>
      Encoded sRGB (0–255): {last.srgb255.map((v) => v.toFixed(6)).join(", ")}
    </p>
    <p>
      {last.clipped
        ? "Clipped to sRGB channel limits"
        : "No sRGB channel clipping"}. Not an ICC gamut alarm.
    </p>
    {#if !applicable}<p>
        Previous result only. Convert again for the current paint target.
      </p>{/if}
  </section>
{/if}
<button type="button" disabled={!applicable} onclick={apply}>
  Apply CMYK result to {label}
</button>

<style>
  fieldset {
    border: 0;
    padding: 0;
    margin: 0;
    min-width: 0;
    display: grid;
    gap: 6px;
  }
  label {
    display: grid;
    gap: 3px;
  }
  input,
  select {
    width: 100%;
    box-sizing: border-box;
  }
  input,
  select,
  button {
    font: inherit;
    color: inherit;
    border: 1px solid #aabfbb38;
    background: #0a0d1066;
    border-radius: 5px;
    min-width: 0;
    min-height: 27px;
    padding: 3px 5px;
  }
  button:not(:disabled):hover {
    border-color: var(--vs-accent, #a3f4dc);
  }
  button:disabled {
    opacity: 0.55;
  }
  :focus-visible {
    outline: 2px solid var(--vs-accent, #a3f4dc);
    outline-offset: -2px;
  }
  p {
    margin: 6px 0;
  }
  p:empty {
    display: none;
  }
  section {
    margin: 6px 0;
    overflow-wrap: anywhere;
  }
  .sample {
    display: inline-block;
    width: 1em;
    height: 1em;
    vertical-align: middle;
    border: 1px solid currentColor;
  }
</style>
