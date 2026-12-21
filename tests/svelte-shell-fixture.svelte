<script lang="ts">
  import EditorShell from "../src/shell/EditorShell.svelte";
</script>

<EditorShell title="Shell fixture" status="Ready">
  <svg viewBox="0 0 100 80" width="500" height="400" aria-label="Artwork">
    <rect width="100" height="80" fill="#888" />
  </svg>
  {#snippet left()}<h2>Layers</h2>{/snippet}
  {#snippet right()}<h2>Properties</h2>{/snippet}
</EditorShell>
