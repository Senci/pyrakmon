<script lang="ts">
  import type { PaintTarget } from "../swatches/paint";
  import type { Gradient } from "../document/gradients";
  import GradientField from "./GradientField.svelte";
  import { exactPropertyKey } from "./properties";
  let {
    target,
    initial: paint,
    mixed = false,
    disabled,
    commit,
    preview,
    gradient = null,
    onGradient,
  }: {
    target: PaintTarget;
    initial: string;
    /** The selected objects differ; `initial` is empty. */
    mixed?: boolean;
    disabled: boolean;
    commit: (value: string) => boolean;
    preview?: (value: string) => void;
    gradient?: Gradient | null;
    onGradient?: (value: Gradient, finish: boolean) => void;
  } = $props();
  const initial = $derived(gradient ? "" : paint);
  let context: CanvasRenderingContext2D | null = null;
  function swatch(paint: string) {
    context ??= document.createElement("canvas").getContext("2d");
    if (!context) return "#000000";
    context.fillStyle = "#000000";
    context.fillStyle = paint;
    const color = context.fillStyle;
    if (/^#[\da-f]{6}$/i.test(color)) return color;
    const rgb = color.match(/^rgba\((\d+),\s*(\d+),\s*(\d+),/);
    return rgb
      ? `#${rgb
          .slice(1)
          .map((part) => Number(part).toString(16).padStart(2, "0"))
          .join("")}`
      : "#000000";
  }
  const color = $derived(swatch(initial));
  const title = $derived(target === "fill" ? "Fill" : "Stroke");
  /** An untouched mixed or gradient field has no value to apply. */
  function commitText(value: string) {
    return (mixed || gradient) && !value.trim() ? true : commit(value);
  }
</script>

<fieldset {disabled}>
  <legend>{title}</legend>
  <div class="paint">
    <input
      type="color"
      aria-label={`Pick ${target} color`}
      value={color}
      oninput={(event) => preview?.(event.currentTarget.value)}
      onchange={(event) => commit(event.currentTarget.value)}
    />
    <input
      type="text"
      name={target}
      aria-label={target}
      placeholder={mixed ? "Mixed" : gradient ? "Gradient" : "Inherited"}
      value={initial}
      onchange={(event) => {
        const input = event.currentTarget;
        if (!commitText(input.value)) input.value = initial;
      }}
      onkeydown={(event) => exactPropertyKey(event, initial, commitText)}
    />
  </div>
  <div class="actions">
    <button
      type="button"
      aria-label={`No ${target}`}
      aria-pressed={initial === "none"}
      onclick={() => commit("none")}
    >
      None
    </button>
    <button
      type="button"
      aria-label={`Inherit ${target}`}
      aria-pressed={!paint && !mixed}
      onclick={() => commit("")}
    >
      Inherit
    </button>
    {#if onGradient}
      <button
        type="button"
        aria-label={`Gradient ${target}`}
        aria-pressed={!!gradient}
        onclick={() => {
          if (!gradient)
            onGradient(
              {
                kind: "linear",
                angle: 0,
                stops: [
                  { offset: 0, color, opacity: 1 },
                  { offset: 1, color: "#ffffff", opacity: 1 },
                ],
              },
              true,
            );
        }}
      >
        Gradient
      </button>
    {/if}
  </div>
  {#if gradient && onGradient}
    <GradientField {target} value={gradient} onChange={onGradient} />
  {/if}
</fieldset>

<style>
  fieldset {
    min-inline-size: 0;
    display: grid;
    gap: 6px;
    border: 0;
    margin: 0;
    padding: 0;
  }
  legend {
    padding: 0 0 4px;
    font-weight: 600;
  }
  .paint {
    display: grid;
    grid-template-columns: 32px minmax(0, 1fr);
    gap: 4px;
  }
  input,
  button {
    min-inline-size: 0;
    min-block-size: 28px;
    border: 1px solid #ffffff24;
    border-radius: 5px;
    color: inherit;
    background: #ffffff09;
    font: inherit;
  }
  input[type="text"] {
    padding-inline: 5px;
  }
  input[type="color"] {
    inline-size: 100%;
    padding: 2px;
  }
  .actions {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 80px), 1fr));
    gap: 4px;
  }
  button[aria-pressed="true"] {
    border-color: currentColor;
  }
</style>
