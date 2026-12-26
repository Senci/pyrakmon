<script lang="ts">
  import type { SelectionBounds } from "../canvas/precision";
  import { parseLength, type PaperUnit } from "../document/units";
  import Icon from "../ui/Icon.svelte";
  import type { IconName } from "../ui/icons";
  import { exactPropertyKey } from "./properties";

  let {
    bounds,
    paper,
    disabled,
    onTransform,
  }: {
    bounds: SelectionBounds;
    paper: PaperUnit;
    disabled: boolean;
    /** Map in user units from the artboard corner. */
    onTransform: (map: DOMMatrix) => boolean;
  } = $props();
  let proportional = $state(false);
  const fields = [
    ["x", "X", "X position"],
    ["y", "Y", "Y position"],
    ["width", "W", "Width"],
    ["height", "H", "Height"],
  ] as const;
  type Field = (typeof fields)[number][0];
  const shown = (key: Field) =>
    String(Number((bounds[key] * paper.perUser).toFixed(3)));
  const flat = (key: Field) =>
    (key === "width" || key === "height") && !Number(bounds[key].toFixed(7));

  function commit(key: Field, text: string) {
    if (text === shown(key)) return true;
    const value = parseLength(text, paper.unit);
    if (value === null) return false;
    const { x, y } = bounds;
    const map = new DOMMatrix();
    if (key === "x" || key === "y") {
      const delta = value / paper.perUser - bounds[key];
      map.translateSelf(key === "x" ? delta : 0, key === "y" ? delta : 0);
    } else {
      if (value < 0.001) return false;
      const scale = value / paper.perUser / bounds[key];
      map
        .translateSelf(x, y)
        .scaleSelf(
          proportional || key === "width" ? scale : 1,
          proportional || key === "height" ? scale : 1,
        )
        .translateSelf(-x, -y);
    }
    return onTransform(map);
  }

  /** Around the centre, with exact integers so repeated turns cancel out. */
  function turn(a: number, b: number, c: number, d: number) {
    const x = bounds.x + bounds.width / 2,
      y = bounds.y + bounds.height / 2;
    onTransform(
      new DOMMatrix([a, b, c, d, x - a * x - c * y, y - b * x - d * y]),
    );
  }
  const turns: readonly [IconName, string, () => void][] = [
    ["rotate-cw", "Rotate 90° clockwise", () => turn(0, 1, -1, 0)],
    ["flip-horizontal-2", "Flip horizontally", () => turn(-1, 0, 0, 1)],
    ["flip-vertical-2", "Flip vertically", () => turn(1, 0, 0, -1)],
  ];
</script>

<section aria-label="Position and size">
  <div class="fields">
    {#each fields as [key, short, label] (key)}
      <label title={`${label} of the shape outline, without its stroke`}>
        <span aria-hidden="true">{short}</span>
        <input
          type="text"
          inputmode="decimal"
          autocomplete="off"
          aria-label={label}
          disabled={disabled || flat(key)}
          value={shown(key)}
          onchange={(event) => {
            const input = event.currentTarget;
            commit(key, input.value);
            input.value = shown(key);
          }}
          onkeydown={(event) =>
            exactPropertyKey(event, shown(key), (text) => commit(key, text))}
        />
        <small>{paper.unit}</small>
      </label>
    {/each}
  </div>
  <div class="actions">
    <button
      type="button"
      aria-label="Keep proportions"
      title="Keep proportions when width or height changes"
      aria-pressed={proportional}
      onclick={() => (proportional = !proportional)}
    >
      <Icon name="link-2" size={16} />
    </button>
    {#each turns as [icon, label, run] (icon)}
      <button
        type="button"
        aria-label={label}
        title={label}
        {disabled}
        onclick={run}
      >
        <Icon name={icon} size={16} />
      </button>
    {/each}
  </div>
</section>

<style>
  section,
  .fields {
    display: grid;
    gap: 5px;
  }
  .fields {
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 88px), 1fr));
  }
  label {
    display: grid;
    grid-template-columns: 14px minmax(0, 1fr) auto;
    align-items: center;
    gap: 4px;
    padding-inline: 6px;
    border: 1px solid #ffffff24;
    border-radius: 5px;
    background: #ffffff09;
  }
  label:focus-within {
    border-color: var(--vs-accent);
  }
  span,
  small {
    color: var(--vs-muted);
  }
  input {
    min-inline-size: 0;
    min-block-size: 28px;
    padding: 0;
    border: 0;
    outline: 0;
    background: none;
    color: inherit;
    font: inherit;
    font-variant-numeric: tabular-nums;
  }
  input:disabled {
    opacity: 0.45;
  }
  .actions {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 4px;
  }
  button {
    display: grid;
    place-items: center;
    min-block-size: 28px;
    padding: 0;
    border: 1px solid #ffffff24;
    border-radius: 5px;
    background: #ffffff08;
    color: inherit;
    cursor: pointer;
  }
  button:enabled:hover,
  button[aria-pressed="true"] {
    border-color: var(--vs-accent);
    color: var(--vs-accent);
  }
  button:disabled {
    opacity: 0.45;
    cursor: default;
  }
</style>
