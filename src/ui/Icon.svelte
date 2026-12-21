<script lang="ts">
  import { icons, type IconName, type Shape } from "./icons";
  let { name, size = 18 }: { name: IconName; size?: number } = $props();
</script>

<svg
  aria-hidden="true"
  focusable="false"
  width={size}
  height={size}
  viewBox="0 0 24 24"
  fill="none"
  stroke="currentColor"
  stroke-width="2"
  stroke-linecap="round"
  stroke-linejoin="round"
>
  {#each icons[name] as shape (shape)}
    {@render draw(shape)}
  {/each}
</svg>

{#snippet draw([tag, attributes, ...children]: Shape)}
  <svelte:element this={tag} xmlns="http://www.w3.org/2000/svg" {...attributes}>
    {#each children as child (child)}
      {@render draw(child)}
    {/each}
  </svelte:element>
{/snippet}
