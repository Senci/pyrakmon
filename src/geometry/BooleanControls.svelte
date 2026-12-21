<script lang="ts">
  import { booleanOperations, maxBooleanOperands } from "./operations";
  import type { BooleanOperation } from "./operations";
  import Icon from "../ui/Icon.svelte";
  import type { IconName } from "../ui/icons";

  interface Props {
    selectionCount: number;
    onoperation: (operation: BooleanOperation) => void;
    disabledReason?: string;
    message?: string;
  }
  let {
    selectionCount,
    onoperation,
    disabledReason = "",
    message = "",
  }: Props = $props();
  const labels = {
    add: "Add",
    subtract: "Subtract",
    intersect: "Intersect",
    xor: "Xor",
    divide: "Divide",
  } satisfies Record<BooleanOperation, string>;
  const icons = {
    add: "squares-unite",
    subtract: "squares-subtract",
    intersect: "squares-intersect",
    xor: "squares-exclude",
    divide: "square-half",
  } satisfies Record<BooleanOperation, IconName>;
  const hint = $derived(
    disabledReason ||
      (selectionCount < 2 || selectionCount > maxBooleanOperands
        ? `Select 2–${maxBooleanOperands} closed shapes.`
        : ""),
  );
  const hintId = $props.id();
</script>

<div
  class="operations"
  role="group"
  aria-label="Boolean fill operations"
  aria-describedby={hint ? hintId : undefined}
>
  {#each booleanOperations as operation (operation)}
    <button
      type="button"
      aria-label={labels[operation]}
      title={labels[operation]}
      disabled={!!hint}
      onclick={() => onoperation(operation)}
    >
      <Icon name={icons[operation]} size={18} />
    </button>
  {/each}
</div>
{#if hint}<small id={hintId}>{hint}</small>{/if}
<p class="message" role="status">{message}</p>

<style>
  .operations {
    display: flex;
    flex-wrap: wrap;
    gap: 0.3rem;
  }
  button {
    display: grid;
    place-items: center;
    width: 32px;
    height: 32px;
    padding: 0;
    color: var(--vs-text, #eef2f6);
    background: color-mix(in srgb, var(--vs-panel, #161b20) 90%, white);
    border: 1px solid color-mix(in srgb, currentColor 25%, transparent);
    border-radius: 6px;
    font: inherit;
  }
  button:hover:not(:disabled) {
    color: var(--vs-accent, #82e9ce);
  }
  button:focus-visible {
    outline: 2px solid var(--vs-accent, #82e9ce);
    outline-offset: 1px;
  }
  button:disabled {
    opacity: 0.45;
  }
  .message {
    margin: 0;
  }
</style>
