<script lang="ts">
  import { on } from "svelte/events";
  import Icon from "../ui/Icon.svelte";
  import type { RangeSpec } from "./types";

  let {
    spec,
    value,
    disabled = false,
    onInput,
    onFinish,
    onCancel,
    onReset,
  }: {
    spec: RangeSpec;
    value: number;
    disabled?: boolean;
    onInput: (value: number) => void;
    onFinish?: (value: number) => void;
    onCancel?: () => void;
    onReset: () => void;
  } = $props();
  const fieldId = $props.id();
  let row: HTMLDivElement;
  let seen = $state(0);
  let shown = $derived(Number.isFinite(value) ? value : spec.reset);
  let lo = $derived(Math.min(spec.min, shown));
  let hi = $derived(Math.max(spec.max, shown));
  let position = $derived((100 * (shown - lo)) / (hi - lo || 1));
  let start = $derived(spec.central ? (100 * (0 - lo)) / (hi - lo || 1) : 0);
  let lower = $derived(`${Math.max(0, Math.min(position, start))}%`);
  let upper = $derived(`${Math.min(100, Math.max(position, start))}%`);

  $effect(() =>
    on(
      row,
      "wheel",
      (event) => {
        if (
          disabled ||
          !event.deltaY ||
          event.ctrlKey ||
          event.metaKey ||
          event.altKey ||
          !event.cancelable
        )
          return;
        event.preventDefault();
        const direction = event.deltaY < 0 ? 1 : -1;
        const scaled = shown + direction * spec.step;
        const next = Math.min(hi, Math.max(lo, Number(scaled.toFixed(7))));
        if (next !== value) (onFinish ?? onInput)(next);
      },
      { passive: false },
    ),
  );

  function reset() {
    onReset();
    seen++;
  }
  function inputKey(event: KeyboardEvent) {
    const input = event.currentTarget;
    if (event.key === "Escape" && onCancel) {
      event.stopPropagation();
      event.preventDefault();
      onCancel();
      // Clear any badInput text the browser keeps internally for a number field.
      if (input instanceof HTMLInputElement) input.value = String(spec.reset);
    } else if (
      event.key === "Enter" &&
      onFinish &&
      input instanceof HTMLInputElement
    ) {
      event.stopPropagation();
      event.preventDefault();
      onFinish(input.valueAsNumber);
    }
  }
</script>

<!-- svelte-ignore a11y_no_static_element_interactions (double-click duplicates the labelled Reset button) -->
<div
  class="param"
  bind:this={row}
  ondblclick={(event) => {
    if (
      !disabled &&
      event.target instanceof Element &&
      !event.target.closest("button")
    ) {
      event.preventDefault();
      reset();
    }
  }}
>
  <div class="head">
    <label for={fieldId}>{spec.label}</label>
    <span class="value">
      {#key seen}
        <input
          id={fieldId}
          type="number"
          aria-label={spec.label}
          aria-describedby={spec.unit ? `${fieldId}-unit` : undefined}
          inputmode="decimal"
          step={spec.step === 1 ? 1 : "any"}
          {disabled}
          value={Number.isFinite(value) ? value : ""}
          oninput={(event) => onInput(event.currentTarget.valueAsNumber)}
          onchange={(event) => onFinish?.(event.currentTarget.valueAsNumber)}
          onkeydown={inputKey}
        />
      {/key}
      {#if spec.unit}<small id={`${fieldId}-unit`}>{spec.unit}</small>{/if}
      <button
        type="button"
        title={`Reset ${spec.label}`}
        aria-label={`Reset ${spec.label}`}
        {disabled}
        onclick={reset}
      >
        <Icon name="rotate-ccw" size={13} />
      </button>
    </span>
  </div>
  <input
    type="range"
    aria-label={`${spec.label} slider`}
    aria-valuetext={`${shown}${spec.unit ? ` ${spec.unit}` : ""}`}
    min={lo}
    max={hi}
    step={spec.step}
    value={shown}
    {disabled}
    style:--lower={lower}
    style:--upper={upper}
    oninput={(event) => onInput(event.currentTarget.valueAsNumber)}
    onchange={(event) => onFinish?.(event.currentTarget.valueAsNumber)}
    onpointercancel={onCancel}
    onkeydown={inputKey}
  />
</div>

<style>
  .param {
    min-width: 0;
    border: 1px solid #aabfbb29;
    border-radius: 6px;
    padding: 5px 7px 2px;
  }
  .head,
  .value {
    display: flex;
    align-items: center;
    gap: 4px;
  }
  .head {
    justify-content: space-between;
    flex-wrap: wrap;
  }
  .head label {
    flex: 1 1 auto;
    min-width: 0;
    overflow-wrap: anywhere;
  }
  .value {
    flex: 0 1 8rem;
    min-width: 0;
    margin-inline-start: auto;
  }
  small {
    opacity: 0.8;
  }
  input,
  button {
    color: inherit;
    font: inherit;
  }
  input[type="number"] {
    flex: 1 1 0;
    width: 0;
    min-width: 0;
    min-block-size: 24px;
    box-sizing: border-box;
    background: #0a0d1066;
    border: 1px solid #aabfbb38;
    border-radius: 4px;
    padding: 2px 4px;
    font-variant-numeric: tabular-nums;
  }
  button {
    display: grid;
    place-items: center;
    flex: none;
    min-inline-size: 24px;
    min-block-size: 24px;
    border: 1px solid #aabfbb38;
    border-radius: 4px;
    background: transparent;
    padding: 0;
  }
  button:not(:disabled):hover {
    background: color-mix(in srgb, var(--vs-accent, #a3f4dc) 13%, transparent);
  }
  input[type="range"] {
    display: block;
    appearance: none;
    width: 100%;
    height: 24px;
    margin: 2px 0 0;
    border-radius: 5px;
    background: linear-gradient(
        to right,
        #aabfbb38 var(--lower),
        var(--vs-accent, #a3f4dc) var(--lower) var(--upper),
        #aabfbb38 var(--upper)
      )
      center / 100% 5px no-repeat;
  }
  input[type="range"]::-webkit-slider-thumb {
    appearance: none;
    width: 12px;
    height: 12px;
    border-radius: 50%;
    background: var(--vs-accent, #a3f4dc);
  }
  input[type="range"]::-moz-range-thumb {
    border: 0;
    width: 12px;
    height: 12px;
    border-radius: 50%;
    background: var(--vs-accent, #a3f4dc);
  }
  :disabled {
    opacity: 0.55;
  }
  :focus-visible {
    outline: 2px solid var(--vs-accent, #a3f4dc);
    outline-offset: 2px;
  }
</style>
