<script lang="ts" module>
  import type { ElementPath } from "../document/selection";
  import type { IconName } from "../ui/icons";

  export interface Layer {
    readonly path: ElementPath;
    readonly key: string;
    readonly label: string;
    readonly icon: IconName;
    /** The SVG `id`, or null where a name can't be set. */
    readonly name: string | null;
    readonly parent: boolean;
    /** Hidden itself; null where it can't be changed. */
    readonly hidden: boolean | null;
    /** Hidden itself or by a parent group. */
    readonly dimmed: boolean;
  }
</script>

<script lang="ts">
  import { tick } from "svelte";
  import { SvelteSet } from "svelte/reactivity";
  import Icon from "../ui/Icon.svelte";

  let {
    layers,
    selected,
    documentName,
    onSelect,
    onRename,
    onHide,
    onContext,
  }: {
    layers: readonly Layer[];
    selected: ReadonlySet<string>;
    /** Folding starts over with another document. */
    documentName: string;
    onSelect: (paths: readonly ElementPath[]) => void;
    onRename: (path: ElementPath, name: string) => void;
    onHide: (path: ElementPath, hide: boolean) => void;
    onContext: (row: HTMLElement, path: ElementPath, event: MouseEvent) => void;
  } = $props();

  let list: HTMLElement;
  /** Keyed by name where there is one: paths shift when siblings change. */
  const folded = new SvelteSet<string>();
  const names = $derived.by(() => {
    const count: Record<string, number> = Object.create(null);
    for (const { name } of layers)
      if (name) count[name] = (count[name] ?? 0) + 1;
    return count;
  });
  const foldKey = ({ name, key }: Layer) =>
    name && names[name] === 1 ? name : key;
  let anchor: string | null = null;
  let renaming = $state<string | null>(null);

  // Derived, so that edits to the same document do not count as another one.
  const openDocument = $derived(documentName);
  $effect(() => {
    void openDocument;
    folded.clear();
    anchor = null;
    renaming = null;
  });

  const holdsSelection = (key: string) =>
    Array.from(selected).some((item) => item.startsWith(`${key}.`));
  const isFolded = (layer: Layer) =>
    layer.parent && folded.has(foldKey(layer)) && !holdsSelection(layer.key);
  const rows = $derived.by(() => {
    const result: Layer[] = [];
    let closed: string | null = null;
    for (const layer of layers) {
      if (closed !== null && layer.key.startsWith(closed)) continue;
      closed = isFolded(layer) ? `${layer.key}.` : null;
      result.push(layer);
    }
    return result;
  });

  function fold(layer: Layer, close: boolean) {
    if (!layer.parent) return;
    if (!close) folded.delete(foldKey(layer));
    else {
      folded.add(foldKey(layer));
      // A group with a selected child would stay open, so select the group.
      if (holdsSelection(layer.key)) onSelect([layer.path]);
    }
  }

  function pick(
    layer: Layer,
    event: { shiftKey: boolean; ctrlKey: boolean; metaKey: boolean },
  ) {
    const from = rows.findIndex((row) => row.key === anchor);
    const to = rows.indexOf(layer);
    if (event.shiftKey && from > 0 && to > 0) {
      onSelect(
        rows
          .slice(Math.min(from, to), Math.max(from, to) + 1)
          .map((row) => row.path),
      );
      return;
    }
    anchor = layer.key;
    if ((event.ctrlKey || event.metaKey) && layer.path.length) {
      const kept = layers.filter(
        (row) => row.path.length && selected.has(row.key),
      );
      onSelect(
        (selected.has(layer.key)
          ? kept.filter((row) => row !== layer)
          : [...kept, layer]
        ).map((row) => row.path),
      );
    } else onSelect([layer.path]);
  }

  function rowElement(key: string) {
    return list.querySelector<HTMLElement>(`[data-layer-path="${key}"]`);
  }

  export async function rename(path: ElementPath) {
    const key = path.join(".");
    if (layers.find((layer) => layer.key === key)?.name == null) return;
    renaming = key;
    await tick();
    const input = list.querySelector<HTMLInputElement>("input");
    input?.focus();
    input?.select();
  }

  async function finish(layer: Layer, name: string | null, refocus = true) {
    if (renaming !== layer.key) return;
    renaming = null;
    if (name !== null && name.trim() !== layer.name) onRename(layer.path, name);
    if (!refocus) return; // Clicking elsewhere already chose the next focus.
    await tick();
    rowElement(layer.key)?.focus({ preventScroll: true });
  }

  function rowKey(event: KeyboardEvent, layer: Layer) {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    const index = rows.indexOf(layer);
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      const next = rows[index + (event.key === "ArrowDown" ? 1 : -1)];
      if (next) {
        pick(next, event);
        rowElement(next.key)?.focus();
      }
    } else if (event.key === "ArrowRight") fold(layer, false);
    else if (event.key === "ArrowLeft") fold(layer, true);
    else if (event.key === "F2") void rename(layer.path);
    else if (
      event.shiftKey &&
      event.key.toLowerCase() === "h" &&
      layer.hidden !== null
    )
      onHide(layer.path, !layer.hidden);
    else return;
    event.preventDefault();
    event.stopPropagation();
  }
</script>

<div class="rows" bind:this={list}>
  {#each rows as layer (layer.key)}
    <div
      class={["row", { dimmed: layer.dimmed, hides: layer.hidden }]}
      style:--depth={Math.min(5, layer.path.length)}
    >
      {#if layer.parent && layer.path.length}
        <button
          type="button"
          class="fold"
          tabindex="-1"
          aria-label={`${isFolded(layer) ? "Expand" : "Collapse"} ${layer.label}`}
          aria-expanded={!isFolded(layer)}
          onclick={() => fold(layer, !isFolded(layer))}
        >
          <Icon name="chevron-right" size={12} />
        </button>
      {/if}
      {#if renaming === layer.key}
        <input
          aria-label={`Name of ${layer.label}`}
          value={layer.name}
          onblur={(event) => finish(layer, event.currentTarget.value, false)}
          onkeydown={(event) => {
            event.stopPropagation();
            if (event.isComposing) return;
            if (event.key === "Enter")
              void finish(layer, event.currentTarget.value);
            else if (event.key === "Escape") void finish(layer, null);
          }}
        />
      {:else}
        <button
          type="button"
          class="layer"
          title={layer.label}
          data-layer-path={layer.key}
          aria-pressed={selected.has(layer.key)}
          onclick={(event) => pick(layer, event)}
          ondblclick={() => rename(layer.path)}
          onkeydown={(event) => rowKey(event, layer)}
          oncontextmenu={(event) => {
            if (event.defaultPrevented) return;
            event.preventDefault();
            onContext(event.currentTarget, layer.path, event);
          }}
        >
          <Icon name={layer.icon} size={15} />
          <span>{layer.label}</span>
        </button>
        {#if layer.hidden !== null}
          <button
            type="button"
            class="eye"
            tabindex="-1"
            aria-label={`${layer.hidden ? "Show" : "Hide"} ${layer.label}`}
            title={layer.hidden ? "Show (Shift H)" : "Hide (Shift H)"}
            onclick={() => onHide(layer.path, !layer.hidden)}
          >
            <Icon name={layer.hidden ? "eye-off" : "eye"} size={14} />
          </button>
        {/if}
      {/if}
    </div>
  {/each}
</div>

<style>
  .row {
    position: relative;
    --indent: calc(9px + var(--depth) * 11px);
  }
  .fold {
    position: absolute;
    inset-block: 0;
    inset-inline-start: calc(var(--indent) - 15px);
    display: grid;
    place-items: center;
    inline-size: 16px;
    padding: 0;
    border: 0;
    background: none;
    color: var(--vs-muted);
    cursor: pointer;
  }
  .fold:hover {
    color: var(--vs-accent);
  }
  .fold[aria-expanded="true"] {
    rotate: 90deg;
  }
  .layer {
    display: grid;
    grid-template-columns: 15px minmax(0, 1fr);
    align-items: center;
    gap: 7px;
    width: 100%;
    padding: 5px 6px 5px var(--indent);
    border: 0;
    border-radius: 6px;
    background: transparent;
    color: inherit;
    font: inherit;
    font-size: 13px;
    text-align: left;
    user-select: none;
  }
  .layer span {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .layer:hover {
    background: #ffffff10;
  }
  .layer[aria-pressed="true"] {
    background: #0003;
    color: var(--vs-accent);
    box-shadow: inset 3px 0 var(--vs-accent);
  }
  .dimmed .layer {
    opacity: 0.5;
  }
  .eye {
    position: absolute;
    inset-block: 0;
    inset-inline-end: 2px;
    display: grid;
    place-items: center;
    inline-size: 24px;
    padding: 0;
    border: 0;
    border-radius: 6px;
    background: var(--vs-panel, #171d20);
    color: var(--vs-muted);
    opacity: 0;
    cursor: pointer;
  }
  .row:is(:hover, :focus-within, .hides) .eye {
    opacity: 1;
  }
  .eye:hover {
    color: var(--vs-accent);
  }
  @media (hover: none) {
    .eye {
      opacity: 1;
    }
  }
  input {
    box-sizing: border-box;
    margin-inline-start: calc(var(--indent) + 16px);
    inline-size: calc(100% - var(--indent) - 16px);
    min-block-size: 26px;
    padding-inline: 5px;
    border: 1px solid var(--vs-accent);
    border-radius: 5px;
    background: #ffffff09;
    color: inherit;
    font: inherit;
  }
</style>
