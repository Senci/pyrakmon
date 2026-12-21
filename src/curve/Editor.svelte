<script lang="ts">
  import {
    handle,
    initialPath,
    moveHandle,
    serialize,
    style,
    transforms,
    viewBox,
  } from "./document";

  type Drag = {
    id: number;
    inverse: DOMMatrix;
    startX: number;
    startY: number;
    x: number;
    y: number;
    original: string;
  };
  let committed = $state(initialPath);
  let draft = $state<string | null>(null);
  let history = $state<string[]>([]);
  let graphic: SVGSVGElement;
  let drag: Drag | undefined;
  const path = $derived(draft ?? committed);
  const point = $derived(handle(path));

  function start(event: PointerEvent) {
    if (event.button !== 0 || drag) return;
    const matrix = graphic.getScreenCTM();
    if (!matrix) return;
    const inverse = matrix.inverse();
    const start = new DOMPoint(event.clientX, event.clientY).matrixTransform(
      inverse,
    );
    if (!Number.isFinite(start.x) || !Number.isFinite(start.y)) return;
    const [x, y] = handle(committed);
    drag = {
      id: event.pointerId,
      inverse,
      startX: start.x,
      startY: start.y,
      x,
      y,
      original: committed,
    };
    const target = event.currentTarget as SVGElement;
    target.focus();
    target.setPointerCapture(event.pointerId);
  }
  function move(event: PointerEvent) {
    if (!drag || drag.id !== event.pointerId) return;
    const local = new DOMPoint(event.clientX, event.clientY).matrixTransform(
      drag.inverse,
    );
    const dx = local.x - drag.startX,
      dy = local.y - drag.startY;
    draft =
      dx === 0 && dy === 0
        ? drag.original
        : moveHandle(drag.original, drag.x + dx, drag.y + dy);
  }
  function finish(event: PointerEvent) {
    if (!drag || drag.id !== event.pointerId) return;
    move(event);
    if (draft !== null && draft !== committed) {
      history = [...history.slice(-49), committed];
      committed = draft;
    }
    cancel();
  }
  function cancel(event?: PointerEvent) {
    if (event && drag?.id !== event.pointerId) return;
    drag = undefined;
    draft = null;
  }
  function keyboard(event: KeyboardEvent) {
    if (event.key === "Escape" && drag) {
      event.stopPropagation();
      cancel();
      return;
    }
    const step = event.shiftKey ? 5 : 0.5;
    const directions: Record<string, [number, number]> = {
      ArrowLeft: [-step, 0],
      ArrowRight: [step, 0],
      ArrowUp: [0, -step],
      ArrowDown: [0, step],
    };
    const offset = directions[event.key];
    if (!offset || drag || event.altKey || event.ctrlKey || event.metaKey)
      return;
    event.preventDefault();
    event.stopPropagation();
    const [x, y] = handle(committed);
    history = [...history.slice(-49), committed];
    committed = moveHandle(committed, x + offset[0], y + offset[1]);
  }
  function bindHandle(node: SVGCircleElement) {
    const controller = new AbortController();
    const options = { signal: controller.signal };
    node.addEventListener("pointerdown", start, options);
    const win = node.ownerDocument.defaultView!;
    win.addEventListener("pointermove", move, options);
    win.addEventListener("pointerup", finish, options);
    win.addEventListener("pointercancel", cancel, options);
    node.addEventListener("lostpointercapture", cancel, options);
    node.addEventListener("keydown", keyboard, options);
    return () => controller.abort();
  }
  function undo() {
    const previous = history.at(-1);
    if (previous === undefined) return;
    cancel();
    committed = previous;
    history = history.slice(0, -1);
  }
  function download() {
    const url = URL.createObjectURL(
      new Blob([serialize(committed)], { type: "image/svg+xml" }),
    );
    const link = document.createElement("a");
    link.href = url;
    link.download = "linked-mandala.svg";
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
</script>

<svelte:window onblur={() => cancel()} />
<section aria-label="Linked curve editor">
  <header>
    <div>
      <h1>Linked curves</h1>
      <p>
        Drag the gold handle to edit all 12 petals. Arrow keys nudge it; Esc
        cancels a drag.
      </p>
    </div>
    <div class="actions">
      <button onclick={undo} disabled={!history.length}>Undo</button><button
        onclick={download}
      >
        Export SVG
      </button>
    </div>
  </header>
  <svg bind:this={graphic} {viewBox} aria-label="Linked mandala drawing">
    <g
      fill={style.fill}
      stroke={style.stroke}
      stroke-width={style.strokeWidth}
      pointer-events="none"
    >
      {#each transforms as transform, index (index)}
        <path data-linked-petal {transform} d={path} />
      {/each}
    </g>
    <g class="editor-controls">
      <line x1="60" y1="15" x2={point[0]} y2={point[1]} />
      <circle cx="60" cy="15" r=".65" pointer-events="none" />
      <!-- svelte-ignore a11y_no_noninteractive_tabindex (the control supports two-axis arrow-key editing) -->
      <circle
        data-curve-handle
        cx={point[0]}
        cy={point[1]}
        r="1.3"
        tabindex="0"
        role="application"
        aria-label="Bézier control point. Use the arrow keys to move it."
        {@attach bindHandle}
      />
    </g>
  </svg>
</section>

<style>
  section {
    box-sizing: border-box;
    display: grid;
    grid-template-rows: auto minmax(0, 1fr);
    min-height: 370px;
    height: 100%;
    padding: 18px;
    color: var(--ui-text, #edf5f4);
    background: var(--ui-chat-surface-background, #101618);
    font: 1rem system-ui;
  }
  header {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
  }
  h1 {
    margin: 0;
    font-size: 1.15rem;
  }
  p {
    margin: 0.35rem 0;
    color: var(--ui-text-secondary, #a4b9b7);
    font-size: 0.85rem;
  }
  .actions {
    display: flex;
    gap: 8px;
  }
  button {
    padding: 0.5em 0.8em;
    color: inherit;
    background: transparent;
    border: 1px solid var(--ui-stroke-secondary, #536764);
    border-radius: 6px;
    cursor: pointer;
  }
  button:disabled {
    opacity: 0.42;
    cursor: default;
  }
  svg {
    display: block;
    width: min(100%, 70vh);
    height: auto;
    margin: auto;
    touch-action: none;
  }
  .editor-controls {
    fill: #f0c77e;
    stroke: #f0c77e;
    stroke-width: 0.24;
  }
  .editor-controls line {
    stroke-dasharray: 0.7 0.5;
    pointer-events: none;
  }
  [data-curve-handle] {
    cursor: grab;
    stroke: #101618;
    stroke-width: 0.35;
  }
  [data-curve-handle]:active {
    cursor: grabbing;
  }
  [data-curve-handle]:focus-visible {
    stroke: white;
    outline: none;
  }
</style>
