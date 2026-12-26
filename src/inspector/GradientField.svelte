<script lang="ts">
  import type { Gradient, GradientStop } from "../document/gradients";
  import type { PaintTarget } from "../swatches/paint";
  import Icon from "../ui/Icon.svelte";

  let {
    target,
    value,
    onChange,
  }: {
    target: PaintTarget;
    value: Gradient;
    /** `finish` is false while a color picker is still open. */
    onChange: (value: Gradient, finish: boolean) => void;
  } = $props();

  const css = $derived(
    value.stops
      .map(
        ({ color, offset, opacity }) =>
          `color-mix(in srgb, ${color} ${opacity * 100}%, transparent) ${offset * 100}%`,
      )
      .join(","),
  );
  const percent = (part: number) => String(Number((part * 100).toFixed(2)));

  function setStops(stops: readonly GradientStop[], finish = true) {
    onChange({ ...value, stops }, finish);
  }
  function setStop(
    index: number,
    change: Partial<GradientStop>,
    finish = true,
  ) {
    setStops(
      value.stops.map((stop, i) =>
        i === index ? { ...stop, ...change } : stop,
      ),
      finish,
    );
  }
  /** Commit a number in range, or put the current one back. */
  function number(
    input: HTMLInputElement,
    current: string,
    [min, max]: readonly [number, number],
    commit: (next: number) => void,
  ) {
    const next = Number(input.value.replace(",", ".").replace(/[%°]\s*$/, ""));
    if (!input.value.trim() || !(next >= min && next <= max))
      input.value = current;
    else if (next === Number.parseFloat(current)) input.value = current;
    else commit(next);
  }
  function keys(
    event: KeyboardEvent & { currentTarget: HTMLInputElement },
    current: string,
  ) {
    if (event.isComposing || !/^(?:Enter|Escape)$/.test(event.key)) return;
    event.preventDefault();
    event.stopPropagation();
    if (event.key === "Escape") event.currentTarget.value = current;
    event.currentTarget.blur();
  }
  /** Split the widest gap with the color that is already there. */
  function addStop() {
    const { stops } = value;
    let at = 1;
    for (let i = 2; i < stops.length; i++) if (gap(i) > gap(at)) at = i;
    function gap(i: number) {
      return stops[i].offset - stops[i - 1].offset;
    }
    const [from, to] = [stops[at - 1], stops[at] ?? stops[at - 1]];
    const mix = [1, 3, 5].map((i) =>
      Math.round(
        (Number.parseInt(from.color.slice(i, i + 2), 16) +
          Number.parseInt(to.color.slice(i, i + 2), 16)) /
          2,
      )
        .toString(16)
        .padStart(2, "0"),
    );
    setStops([
      ...stops.slice(0, at),
      {
        offset: (from.offset + (stops[at]?.offset ?? 1)) / 2,
        color: `#${mix.join("")}`,
        opacity: (from.opacity + to.opacity) / 2,
      },
      ...stops.slice(at),
    ]);
  }
</script>

<div class="gradient" role="group" aria-label={`${target} gradient`}>
  <div class="bar" aria-hidden="true">
    <span style:background={`linear-gradient(90deg,${css})`}></span>
  </div>
  <div class="row shape">
    {#each ["linear", "radial"] as const as kind (kind)}
      <button
        type="button"
        aria-pressed={value.kind === kind}
        onclick={() => {
          if (value.kind !== kind)
            onChange(
              { ...value, kind, angle: kind === "linear" ? 0 : null },
              true,
            );
        }}
      >
        {kind === "linear" ? "Linear" : "Radial"}
      </button>
    {/each}
    {#if value.kind === "linear"}
      {const angle = $derived(value.angle === null ? "" : String(value.angle))}
      <input
        type="text"
        inputmode="decimal"
        aria-label={`${target} gradient angle`}
        title="Direction in degrees: 0 is left to right, 90 is top to bottom"
        placeholder="Custom"
        value={angle && `${angle}°`}
        onchange={(event) =>
          number(
            event.currentTarget,
            angle && `${angle}°`,
            [-360, 360],
            (next) => onChange({ ...value, angle: (next + 360) % 360 }, true),
          )}
        onkeydown={(event) => keys(event, angle && `${angle}°`)}
      />
    {/if}
  </div>
  <div class="row stop names" aria-hidden="true">
    <span></span><span>Position</span><span>Opacity</span>
  </div>
  {#each value.stops as stop, i (i)}
    {const label = $derived(`${target} stop ${i + 1}`)}
    <div class="row stop">
      <input
        type="color"
        aria-label={`${label} color`}
        value={stop.color}
        oninput={(event) =>
          setStop(i, { color: event.currentTarget.value }, false)}
        onchange={(event) => setStop(i, { color: event.currentTarget.value })}
      />
      {#each [["offset", "position"], ["opacity", "opacity"]] as const as [key, name] (key)}
        {const text = $derived(`${percent(stop[key])}%`)}
        <input
          type="text"
          inputmode="decimal"
          aria-label={`${label} ${name}`}
          title={name === "position" ? "Position" : "Opacity"}
          value={text}
          onchange={(event) =>
            number(event.currentTarget, text, [0, 100], (next) =>
              setStop(i, { [key]: next / 100 }),
            )}
          onkeydown={(event) => keys(event, text)}
        />
      {/each}
      <button
        type="button"
        aria-label={`Remove ${label}`}
        title="Remove stop"
        disabled={value.stops.length <= 2}
        onclick={() => setStops(value.stops.filter((_, j) => j !== i))}
      >
        <Icon name="x" size={14} />
      </button>
    </div>
  {/each}
  <div class="row shape">
    <button type="button" aria-label={`Add ${target} stop`} onclick={addStop}>
      Add stop
    </button>
    <button
      type="button"
      aria-label={`Reverse ${target} gradient`}
      onclick={() =>
        setStops(
          value.stops
            .map((stop) => ({ ...stop, offset: 1 - stop.offset }))
            .reverse(),
        )}
    >
      Reverse
    </button>
  </div>
</div>

<style>
  .gradient {
    display: grid;
    gap: 4px;
  }
  .bar {
    block-size: 18px;
    border: 1px solid #ffffff24;
    border-radius: 5px;
    background: repeating-conic-gradient(#777 0% 25%, #bbb 0% 50%) 0 0 / 8px 8px;
    overflow: hidden;
  }
  .bar span {
    display: block;
    block-size: 100%;
  }
  .row {
    display: grid;
    gap: 4px;
  }
  .shape {
    grid-auto-flow: column;
    grid-auto-columns: minmax(0, 1fr);
  }
  .stop {
    grid-template-columns: 32px minmax(0, 1fr) minmax(0, 1fr) 28px;
  }
  .names {
    padding-inline-start: 5px;
    color: var(--vs-muted, #bdc9ca);
    font-size: 11px;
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
  .stop button {
    display: grid;
    place-items: center;
    padding: 0;
  }
  button:disabled {
    opacity: 0.4;
  }
  button[aria-pressed="true"] {
    border-color: currentColor;
  }
</style>
