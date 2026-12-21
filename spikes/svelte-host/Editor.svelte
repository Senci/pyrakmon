<script>
  let x = $state(20);
  let previous = $state(null);

  function move() {
    previous = x;
    x += 20;
  }

  function undo() {
    if (previous === null) return;
    x = previous;
    previous = null;
  }
</script>

<section aria-labelledby="vector-spike-title">
  <h1 id="vector-spike-title">Vector Studio · Svelte host check</h1>
  <svg
    width="320"
    height="160"
    viewBox="0 0 160 80"
    role="img"
    aria-label="Sample artwork"
  >
    <circle cx={x} cy="40" r="10" fill="currentColor" />
  </svg>
  <div>
    <button onclick={move}>Move right</button>
    <button onclick={undo} disabled={previous === null}>Undo</button>
  </div>
</section>

<style>
  section {
    display: grid;
    gap: 12px;
    padding: 20px;
    font: 1rem system-ui;
  }
  svg {
    max-width: 100%;
    color: var(--ui-accent, currentColor);
    border: 1px solid currentColor;
  }
</style>
