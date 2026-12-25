<script lang="ts">
  import { onMount, tick, type Snippet } from "svelte";
  import Icon from "../ui/Icon.svelte";
  let {
    children,
    toolbar,
    left,
    right,
    status = "Ready",
    guideContent,
    footer,
    focusCanvas,
    leftOpen = $bindable(true),
    rightOpen = $bindable(true),
    compact = $bindable(false),
    embedded = false,
    panelOpacity = 92,
    shortcuts = true,
    leftWidth = $bindable(0),
    rightWidth = $bindable(0),
    chromeHeight = $bindable(0),
    title = "Vector editor",
  }: {
    children: Snippet;
    toolbar?: Snippet;
    left?: Snippet;
    right?: Snippet;
    status?: string;
    guideContent?: Snippet;
    footer?: Snippet;
    focusCanvas?: () => void;
    leftOpen?: boolean;
    rightOpen?: boolean;
    compact?: boolean;
    embedded?: boolean;
    panelOpacity?: number;
    shortcuts?: boolean;
    leftWidth?: number;
    rightWidth?: number;
    /** Space the floating toolbar covers at the top of the canvas. */
    chromeHeight?: number;
    title?: string;
  } = $props();
  let guideOpen = $state(false);
  let startup = $state(true);
  let openerFocus: HTMLElement | null = null;
  let shell: HTMLDivElement;
  let toolbarHeight = $state(52);
  $effect(() => {
    chromeHeight = toolbarHeight + 16;
  });
  let quick = $state<HTMLButtonElement>();
  let leftEdge = $state<HTMLButtonElement>();
  let rightEdge = $state<HTMLButtonElement>();
  let leftClose: HTMLButtonElement;
  let rightClose: HTMLButtonElement;
  let stacked = $state(false);
  let previousLeft = false;
  $effect(() => {
    if (compact && leftOpen && rightOpen) {
      if (previousLeft) leftOpen = false;
      else rightOpen = false;
    }
    previousLeft = leftOpen;
  });
  onMount(() => {
    function resize() {
      const width = shell.clientWidth;
      const narrow = embedded && width < 800;
      if (narrow && !compact) leftOpen = rightOpen = false;
      compact = narrow;
      stacked = narrow && width < 560;
      place();
    }
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(shell);
    return () => observer.disconnect();
  });
  async function rail(side: "left" | "right", open: boolean) {
    if (side === "left") leftOpen = open;
    else rightOpen = open;
    await tick();
    (side === "left"
      ? open
        ? leftClose
        : leftEdge
      : open
        ? rightClose
        : rightEdge
    )?.focus({ preventScroll: true });
  }
  let canvasOpacity = $state(100),
    showGrid = $state(true);
  let guide = $state<HTMLDivElement>();
  $effect(() => {
    if (!guide) return;
    const observer = new ResizeObserver(() => place());
    observer.observe(guide);
    return () => observer.disconnect();
  });
  let opener: HTMLButtonElement;
  let guideX = $state(24),
    guideY = $state(72),
    drag = $state<{
      id: number;
      x: number;
      y: number;
      ox: number;
      oy: number;
    } | null>(null);
  const stored = (key: string, fallback: string) => {
    try {
      return localStorage.getItem(key) ?? fallback;
    } catch {
      return fallback;
    }
  };
  onMount(() => {
    showGrid = stored("pyrakmon.grid", "true") === "true";
    canvasOpacity = Number(stored("pyrakmon.opacity", "100"));
    guideOpen = startup = stored("pyrakmon.guide", "true") === "true";
    try {
      if (localStorage.getItem("pyrakmon.guide") === null)
        localStorage.setItem("pyrakmon.guide", "true");
      if (localStorage.getItem("pyrakmon.grid") === null)
        localStorage.setItem("pyrakmon.grid", "true");
      if (localStorage.getItem("pyrakmon.opacity") === null)
        localStorage.setItem("pyrakmon.opacity", "100");
    } catch {
      /* storage may be unavailable */
    }
  });
  function persist(key: string, value: string) {
    try {
      localStorage.setItem(`pyrakmon.${key}`, value);
    } catch {
      /* storage may be unavailable */
    }
  }
  function startDrag(event: PointerEvent) {
    if (
      event.button !== 0 ||
      drag ||
      !(event.target as HTMLElement).closest(".guide-head") ||
      (event.target as HTMLElement).closest("button:not(.guide-title)")
    )
      return;
    drag = {
      id: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      ox: guideX,
      oy: guideY,
    };
    (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
  }
  function moveDrag(event: PointerEvent) {
    if (drag?.id === event.pointerId) {
      place(drag.ox + event.clientX - drag.x, drag.oy + event.clientY - drag.y);
    }
  }
  function place(x = guideX, y = guideY) {
    if (!guide) return;
    guideX = Math.max(
      0,
      Math.min(x, guide.parentElement!.clientWidth - guide.offsetWidth),
    );
    guideY = Math.max(
      0,
      Math.min(y, shell.clientHeight - guide.offsetHeight - 36),
    );
  }
  function stop(event: PointerEvent) {
    if (drag?.id === event.pointerId) drag = null;
  }
  function closeGuide() {
    if (
      guide?.contains(document.activeElement) ||
      document.activeElement === document.body
    ) {
      if (openerFocus?.isConnected) openerFocus.focus({ preventScroll: true });
      else if (focusCanvas) focusCanvas();
      else opener.focus();
    }
    guideOpen = false;
    drag = null;
  }
  export async function toggleGuide() {
    if (guideOpen) return closeGuide();
    openerFocus =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    guideOpen = true;
    await tick();
    (quick ?? guide)?.focus({ preventScroll: true });
  }
  function guideKeys(event: KeyboardEvent) {
    if (event.key === "Escape" || (shortcuts && event.key === "?")) {
      event.preventDefault();
      event.stopPropagation();
      closeGuide();
    }
  }
  function moveByKey(event: KeyboardEvent) {
    const step = event.shiftKey ? 32 : 8;
    const dx =
      event.key === "ArrowLeft" ? -step : event.key === "ArrowRight" ? step : 0;
    const dy =
      event.key === "ArrowUp" ? -step : event.key === "ArrowDown" ? step : 0;
    if (!dx && !dy) return;
    event.preventDefault();
    place(guideX + dx, guideY + dy);
  }
  let guideTab = $state<"quick" | "keys">("quick");
</script>

<svelte:window
  onpointermove={moveDrag}
  onpointerup={stop}
  onpointercancel={stop}
  onblur={() => (drag = null)}
  onresize={() => place()}
/>
<div
  class={["shell", { embedded, compact, stacked }]}
  bind:this={shell}
  style:--panel-opacity={`${panelOpacity}%`}
  style:--chrome-bottom={`${toolbarHeight + 16}px`}
  aria-label={title}
>
  <header
    class="toolbar"
    aria-label="Editor toolbar"
    bind:clientHeight={toolbarHeight}
  >
    {#if toolbar}{@render toolbar()}{:else}<button
        aria-label="Select tool"
        title="Select tool"
      >
        <Icon name="mouse-pointer-2" />
      </button><button aria-label="Draw tool" title="Draw tool">
        <Icon name="pencil" />
      </button><button aria-label="Undo" title="Undo">
        <Icon name="undo-2" />
      </button>{/if}
    {#if !toolbar}<span class="divider"></span><button
        aria-label="Toggle grid"
        aria-pressed={showGrid}
        onclick={() => {
          showGrid = !showGrid;
          persist("grid", String(showGrid));
        }}
      >
        <Icon name="grid-2x2" />
      </button>
      <label class="opacity">
        Canvas opacity <input
          aria-label="Canvas opacity"
          type="range"
          min="10"
          max="100"
          bind:value={canvasOpacity}
          oninput={(event) => persist("opacity", event.currentTarget.value)}
        />
      </label>{/if}
    <button
      bind:this={opener}
      data-guide-reopen
      aria-label="Open guide"
      title="Open guide"
      aria-expanded={guideOpen}
      onclick={toggleGuide}
    >
      <Icon name="circle-question-mark" />
    </button>
  </header>
  <aside
    class={`sidebar left ${leftOpen ? "" : "closed"}`}
    aria-label="Left sidebar"
    bind:clientWidth={leftWidth}
  >
    <div class="rail-head">
      {#if embedded}<h2><Icon name="layers" size={16} />Layers</h2>{/if}
      <button
        class="collapse"
        aria-label="Collapse left sidebar"
        bind:this={leftClose}
        onclick={() => rail("left", false)}
      >
        <Icon name="chevron-left" size={16} />
      </button>
    </div>
    {#if left}<div class="panel">{@render left()}</div>{/if}
  </aside>
  {#if !leftOpen}<button
      class="reopen left-reopen"
      aria-label="Open left sidebar"
      bind:this={leftEdge}
      onclick={() => rail("left", true)}
    >
      <Icon name="layers" />
    </button>{/if}
  <main
    class={`canvas ${showGrid ? "grid" : ""}`}
    style:--canvas-opacity={`${canvasOpacity}%`}
    aria-label="SVG canvas"
  >
    <div class="artwork">{@render children()}</div>
  </main>
  <aside
    class={`sidebar right ${rightOpen ? "" : "closed"}`}
    aria-label="Right sidebar"
    bind:clientWidth={rightWidth}
  >
    <div class="rail-head">
      {#if embedded}<h2>
          <Icon name="sliders-horizontal" size={16} />Inspector
        </h2>{/if}
      <button
        class="collapse"
        aria-label="Collapse right sidebar"
        bind:this={rightClose}
        onclick={() => rail("right", false)}
      >
        <Icon name="chevron-right" size={16} />
      </button>
    </div>
    {#if right}<div class="panel">{@render right()}</div>{/if}
  </aside>
  {#if !rightOpen}<button
      class="reopen right-reopen"
      aria-label="Open right sidebar"
      bind:this={rightEdge}
      onclick={() => rail("right", true)}
    >
      <Icon name="sliders-horizontal" />
    </button>{/if}
  <footer class="status">
    <span
      class={["status-message", { problem: status.startsWith("Error:") }]}
      role="status"
      title={status}
    >
      {status}
    </span>
    <div class="status-tail">
      {#if footer}{@render footer()}{:else}<span>
          {showGrid ? "Grid on" : "Grid off"} · {canvasOpacity}%
        </span>{/if}
    </div>
  </footer>
  {#if guideOpen}<div
      bind:this={guide}
      onlostpointercapture={stop}
      class="guide"
      role="dialog"
      tabindex="-1"
      aria-label="Guide"
      style:left={`${guideX}px`}
      style:top={`max(var(--chrome-bottom), ${guideY}px)`}
      onpointerdown={startDrag}
      onkeydown={guideKeys}
    >
      <header class="guide-head">
        <h2>
          <button
            class="guide-title"
            title="Use arrow keys to move the guide"
            onkeydown={moveByKey}
          >
            Guide
          </button>
        </h2>
        <button
          aria-label="Close guide"
          title="Close guide"
          onclick={closeGuide}
        >
          <Icon name="x" size={16} />
        </button>
      </header>
      <nav class="guide-tabs" aria-label="Guide sections">
        <button
          bind:this={quick}
          aria-pressed={guideTab === "quick"}
          onclick={() => (guideTab = "quick")}
        >
          Quick start
        </button>
        <button
          aria-pressed={guideTab === "keys"}
          onclick={() => (guideTab = "keys")}
        >
          Keyboard shortcuts
        </button>
      </nav>
      <div class="guide-content">
        {#if guideTab === "quick"}
          <ol class="quick-start">
            <li>
              <strong>Open your own SVG.</strong> Close this guide and choose
              <strong>Open SVG</strong> in the toolbar, or drop an SVG onto the canvas.
            </li>
            <li>
              <strong>Try the rosette.</strong> Close this guide and click a
              shape. Use <kbd>1</kbd> to select or <kbd>2</kbd> to edit nodes.
            </li>
            <li>
              <strong>Change the pattern.</strong> Open Inspector, choose Mandala,
              then Edit seed to change every linked petal.
            </li>
            <li>
              <strong>Save a copy.</strong> Export SVG keeps the original file untouched.
            </li>
          </ol>
          <button class="guide-start" onclick={closeGuide}>
            Back to canvas
          </button>
        {:else if guideContent}{@render guideContent()}{/if}
        <label class="guide-startup">
          <input
            type="checkbox"
            bind:checked={startup}
            onchange={(e) => persist("guide", String(e.currentTarget.checked))}
          /> Show on startup
        </label>
      </div>
    </div>{/if}
</div>

<style>
  .shell,
  .shell :global(*) {
    box-sizing: border-box;
  }
  .shell {
    height: 100dvh;
    width: 100%;
    position: relative;
    overflow: hidden;
    background: var(--vs-panel, #17191d);
    color: var(--vs-text, #eef0f4);
    font:
      14px system-ui,
      sans-serif;
  }
  .toolbar {
    position: absolute;
    z-index: 5;
    top: 8px;
    max-width: calc(100% - 16px);
    flex-wrap: wrap;
    justify-content: center;
    left: 50%;
    transform: translateX(-50%);
    display: flex;
    align-items: center;
    gap: 7px;
    padding: 8px 10px;
    border: 1px solid #ffffff24;
    border-radius: 14px;
    background: var(--vs-panel, #121418);
    backdrop-filter: blur(16px);
    box-shadow: 0 6px 28px #0007;
  }
  .toolbar button,
  .guide button,
  .collapse,
  .reopen {
    border: 0;
    border-radius: 8px;
    background: transparent;
    color: inherit;
    min-width: 34px;
    height: 34px;
    font-size: 18px;
    cursor: pointer;
  }
  .toolbar button:hover,
  .guide button:hover,
  .collapse:hover,
  .reopen:hover {
    background: #ffffff20;
  }
  .divider {
    height: 24px;
    width: 1px;
    background: #ffffff30;
  }
  .opacity {
    display: flex;
    align-items: center;
    gap: 6px;
    font-size: 11px;
  }
  .opacity input {
    width: 74px;
  }
  .sidebar {
    position: absolute;
    z-index: 2;
    top: 64px;
    max-height: calc(100% - 104px);
    display: flex;
    flex-direction: column;
    width: min(260px, 28vw);
    background: color-mix(
      in srgb,
      var(--vs-panel, #121418) calc(85% + var(--panel-opacity) * 0.15),
      transparent
    );
    backdrop-filter: blur(12px);
    border: 1px solid #ffffff14;
    overflow: hidden;
  }
  .left {
    left: 0;
    border-radius: 0 12px 12px 0;
  }
  .right {
    right: 0;
    border-radius: 12px 0 0 12px;
  }
  .sidebar.closed {
    display: none;
  }
  .panel {
    width: 100%;
    min-height: 0;
    overflow: auto;
    padding: 14px;
    max-width: 100%;
    overscroll-behavior: contain;
  }
  .rail-head {
    background: var(--vs-panel, #121418);
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 4px 6px 4px 14px;
    border-bottom: 1px solid #ffffff24;
  }
  .rail-head h2 {
    display: flex;
    align-items: center;
    gap: 8px;
    margin: 0;
    font-size: 14px;
    letter-spacing: 0.02em;
  }
  .right .rail-head {
    flex-direction: row-reverse;
    padding-inline: 6px 14px;
  }
  .right .rail-head h2 {
    margin-right: auto;
    margin-left: 6px;
  }
  .reopen {
    position: absolute;
    z-index: 3;
    top: 78px;
    background: var(--vs-panel, #111318);
    border: 1px solid #ffffff20;
  }
  .left-reopen {
    left: 0;
    border-radius: 0 8px 8px 0;
  }
  .right-reopen {
    right: 0;
    border-radius: 8px 0 0 8px;
  }
  .canvas {
    position: absolute;
    inset: 0;
    display: grid;
    place-items: center;
    overflow: auto;
    padding: 90px min(290px, 30vw) 56px;
    color: #eef0f4;
    --vs-accent: initial;
    --vs-text: initial;
    --vs-muted: initial;
    --vs-panel: initial;
    opacity: var(--canvas-opacity);
    background-color: var(--vs-canvas-surface, #1b1d21);
  }
  .canvas.grid {
    background-image:
      linear-gradient(#ffffff09 1px, transparent 1px),
      linear-gradient(90deg, #ffffff09 1px, transparent 1px);
    background-size: 20px 20px;
  }
  .artwork {
    max-width: min(100%, 1000px);
    max-height: 100%;
    overflow: auto;
  }
  .artwork :global(svg) {
    display: block;
    max-width: 100%;
    max-height: calc(100dvh - 150px);
    height: auto;
  }
  .embedded {
    height: 100%;
    container-type: inline-size;
  }
  .embedded .canvas {
    padding: 0;
    inset: 0 0 32px;
  }
  .embedded .artwork {
    max-width: none;
    width: 100%;
    height: 100%;
    overflow: hidden;
  }
  .embedded .artwork :global(svg) {
    max-height: none;
  }
  .toolbar :global(button),
  .status :global(button) {
    color: inherit;
    background: transparent;
    border: 0;
    border-radius: 6px;
    cursor: pointer;
  }
  .toolbar :global(button[aria-pressed="true"]),
  .guide button[aria-pressed="true"],
  .toolbar :global(button:hover) {
    background: #ffffff25;
  }
  .toolbar :global(button:disabled) {
    opacity: 0.4;
    cursor: default;
  }
  .status {
    position: absolute;
    bottom: 0;
    left: 0;
    right: 0;
    height: 32px;
    display: flex;
    justify-content: space-between;
    align-items: center;
    padding: 0 14px;
    gap: 8px;
    background: var(--vs-panel, #0d0e10);
    border-top: 1px solid #ffffff18;
    font-size: 12px;
    color: var(--vs-muted, #c4c7ce);
  }
  .status-message {
    min-width: 0;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .status-tail {
    display: contents;
  }
  /* The pinned footer can grow upward without changing the canvas inset. */
  .status:has(.problem) {
    flex-direction: column;
    align-items: stretch;
    height: auto;
    min-height: 32px;
    row-gap: 0;
  }
  .status:has(.problem) .status-tail {
    display: flex;
    align-items: center;
    justify-content: space-between;
    height: 31px;
    column-gap: inherit;
  }
  .status-message.problem {
    color: #ffbbae;
    padding-block: 8px;
    white-space: normal;
    overflow-wrap: anywhere;
    max-height: 8em;
    overflow: auto;
    text-overflow: clip;
  }
  .embedded .sidebar,
  .embedded .reopen {
    top: var(--chrome-bottom);
  }
  .embedded .sidebar {
    max-height: calc(100% - var(--chrome-bottom) - 40px);
  }
  .toolbar :global(button),
  .collapse,
  .reopen,
  .guide-head > button {
    display: inline-grid;
    place-items: center;
    min-width: 32px;
    min-height: 32px;
  }
  .toolbar :global(button[aria-pressed="true"]) {
    color: var(--vs-accent, #a4f6df);
    background: #0003;
    box-shadow: inset 0 0 0 1px var(--vs-accent, #82e9ce);
  }
  .shell :global(button:focus-visible) {
    outline: 2px solid var(--vs-accent, #82e9ce);
    outline-offset: -2px;
  }
  .guide {
    position: absolute;
    z-index: 8;
    width: min(310px, calc(100% - 24px));
    max-height: min(440px, calc(100% - var(--chrome-bottom) - 40px));
    overflow: auto;
    border: 1px solid #ffffff30;
    border-radius: 12px;
    background: var(--vs-panel, #111318);
    box-shadow: 0 14px 42px #0009;
  }
  .guide-head {
    position: sticky;
    top: 0;
    z-index: 1;
    background: var(--vs-panel, #111318);
    height: 44px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 0 10px;
    cursor: move;
    touch-action: none;
    user-select: none;
    border-bottom: 1px solid #ffffff18;
  }
  .guide-head h2 {
    margin: 0;
  }
  .guide-head .guide-title {
    cursor: move;
    font-size: 15px;
    font-weight: bold;
  }
  .guide-tabs {
    display: flex;
    padding: 0 10px;
  }
  .guide .guide-tabs button {
    padding-inline: 8px;
    font-size: 13px;
  }
  .guide-content {
    padding: 14px;
  }
  .quick-start {
    list-style: decimal;
    padding-inline-start: 20px;
    margin: 0 0 10px;
    font-size: 13px;
    line-height: 1.4;
  }
  .quick-start li + li {
    margin-top: 8px;
  }
  .quick-start li::marker {
    color: var(--vs-accent, #82e9ce);
  }
  .guide .guide-start {
    padding-inline: 12px;
    font-size: 13px;
    background: #0003;
    color: var(--vs-accent, #c3fff0);
  }
  .guide-startup {
    display: flex;
    align-items: center;
    gap: 5px;
    margin-top: 10px;
    font-size: 12px;
    color: var(--vs-muted, #c4c7ce);
  }
  .guide-startup input {
    accent-color: var(--vs-accent, #82e9ce);
  }
  .embedded .toolbar {
    display: grid;
    grid-template-columns: auto auto auto;
    width: max-content;
    padding: 6px;
    gap: 6px;
  }
  .embedded .toolbar :global(button[aria-label]) {
    width: 34px;
    height: 34px;
    padding: 0;
    min-width: 0;
  }
  .embedded .sidebar {
    width: min(284px, calc(100cqw - 44px));
  }
  .embedded .left {
    width: min(216px, calc(100cqw - 44px));
  }
  /* Compact panels take up layout space instead of covering the canvas. */
  .embedded.compact {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr) auto;
    grid-template-rows: var(--chrome-bottom) minmax(0, 1fr) 32px;
  }
  .compact .canvas,
  .compact .sidebar {
    position: relative;
    inset: auto;
    min-width: 0;
    min-height: 0;
  }
  .compact .canvas {
    grid-area: 2 / 2;
  }
  .embedded.compact .sidebar {
    top: auto;
    align-self: start;
    max-height: 100%;
  }
  .compact .left {
    grid-area: 2 / 1;
  }
  .compact .right {
    grid-area: 2 / 3;
  }
  .embedded.stacked {
    grid-template-columns: minmax(0, 1fr);
  }
  .embedded.stacked:has(.sidebar:not(.closed)) {
    grid-template-rows: var(--chrome-bottom) repeat(2, minmax(0, 1fr)) 32px;
  }
  .stacked .canvas {
    grid-area: 2 / 1;
  }
  .embedded.stacked .sidebar {
    grid-area: 3 / 1;
    align-self: stretch;
    width: 100%;
    border-radius: 12px 12px 0 0;
  }
  .stacked .left .collapse :global(svg) {
    rotate: -90deg;
  }
  .stacked .right .collapse :global(svg) {
    rotate: 90deg;
  }
  @container (width < 560px) {
    .embedded .toolbar {
      grid-template-columns: 1fr auto;
      gap: 4px;
      padding: 5px;
    }
    .embedded .toolbar > button {
      grid-column: 2;
      grid-row: 1;
    }
    .embedded .toolbar :global(button[aria-label]) {
      width: min(34px, calc((100cqw - 44px) / 8));
    }
    .embedded .status {
      padding-inline: 6px;
      column-gap: 4px;
    }
  }
  @media (max-width: 600px) {
    .sidebar {
      width: min(190px, 42vw);
    }
    .toolbar {
      top: 8px;
      gap: 2px;
    }
    .opacity {
      display: none;
    }
    .canvas {
      padding-left: 12px;
      padding-right: 12px;
    }
  }
</style>
