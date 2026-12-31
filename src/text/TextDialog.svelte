<script lang="ts">
  import { onDestroy } from "svelte";
  import { cleanName, uniqueName } from "../document/names";
  import { bindSelection, type SnapshotSelection } from "../document/selection";
  import { commitDocument, type DocumentSession } from "../document/session";
  import {
    artBox,
    exportSVG,
    parseSVG,
    readSnapshot,
    snapshotSVG,
  } from "../document/svg";
  import { paperUnit, parseLength } from "../document/units";
  import Icon from "../ui/Icon.svelte";
  import {
    canListFonts,
    fontAccept,
    listFonts,
    loadFont,
    type InstalledFont,
    type LoadedFont,
  } from "./fonts";
  import { outlineText, textLimit, type TextAlign } from "./outline";

  let {
    session,
    onInsert,
  }: {
    session: DocumentSession;
    onInsert: (next: DocumentSession, selection: SnapshotSelection) => void;
  } = $props();
  const rememberKey = "pyrakmon.text-font";
  let dialog: HTMLDialogElement;
  let input: HTMLInputElement;
  let area: HTMLTextAreaElement;
  let shown = $state(false);
  let text = $state("");
  let height = $state("");
  let spacing = $state(0);
  let align = $state<TextAlign>("left");
  let installed = $state.raw<readonly InstalledFont[]>([]);
  let chosen = $state("");
  let loaded = $state.raw<LoadedFont | null>(null);
  let message = $state("");
  let request = 0;
  let closed = false;

  const root = $derived(shown ? readSnapshot(session.committed) : null);
  const paper = $derived(root && paperUnit(root));
  const outline = $derived.by(() => {
    if (!loaded || !paper || !text.trim()) return { value: null, problem: "" };
    const size = parseLength(height, paper.unit);
    if (!size || size <= 0)
      return { value: null, problem: "Enter a letter height above zero." };
    try {
      return {
        value: outlineText(loaded, {
          text,
          capHeight: size / paper.perUser,
          spacing: spacing ?? 0,
          align,
        }),
        problem: "",
      };
    } catch (error) {
      return {
        value: null,
        problem: error instanceof Error ? error.message : String(error),
      };
    }
  });

  export function open() {
    shown = true;
    message = "";
    const art = readSnapshot(session.committed);
    const { unit, perUser } = paperUnit(art);
    // A tenth of the artboard is visible at any document size.
    height ||= `${Number(((artBox(art)[3] * perUser) / 10).toPrecision(2))} ${unit}`;
    dialog.showModal();
    area.select(); // Typing replaces the last text.
    void restore();
  }
  onDestroy(() => {
    closed = true;
    request++;
    loaded?.dispose();
  });

  /** Reuse a permission given earlier, but never ask just for opening the dialog. */
  async function restore() {
    if (loaded || installed.length || !canListFonts()) return;
    try {
      // Not in TypeScript's list of permission names yet.
      const query = { name: "local-fonts" } as unknown as { name: "push" };
      const { state } = await navigator.permissions.query(query);
      if (state === "granted") await showInstalled();
    } catch {
      /* The button still works where the permission can't be queried. */
    }
  }

  async function showInstalled() {
    message = "";
    try {
      installed = await listFonts();
    } catch {
      installed = [];
    }
    if (closed) return;
    if (!installed.length) {
      message =
        "Installed fonts aren’t available here. Open a font file instead.";
      return;
    }
    let last: string | null = null;
    try {
      last = localStorage.getItem(rememberKey);
    } catch {
      /* storage optional */
    }
    const first =
      installed.find((font) => font.postscriptName === last) ??
      installed.find((font) =>
        /^(?:arial|helvetica|liberation sans|dejavu sans|noto sans|segoe ui)(?: regular)?$/i.test(
          font.fullName,
        ),
      ) ??
      installed.find((font) => /^(?:regular|book)$/i.test(font.style)) ??
      installed[0];
    await choose(first.postscriptName);
  }

  async function use(source: () => Promise<LoadedFont>) {
    const id = ++request;
    message = "";
    try {
      const next = await source();
      if (id !== request) {
        next.dispose();
        return false;
      }
      loaded?.dispose();
      loaded = next;
      return true;
    } catch (error) {
      if (id === request)
        message = error instanceof Error ? error.message : String(error);
      return false;
    }
  }

  async function choose(name: string) {
    const font = installed.find((item) => item.postscriptName === name);
    if (!font) return;
    chosen = name;
    const ok = await use(async () =>
      loadFont(await font.blob(), font.fullName, font.style),
    );
    if (!ok) return;
    try {
      localStorage.setItem(rememberKey, name);
    } catch {
      /* storage optional */
    }
  }

  async function pick(event: Event & { currentTarget: HTMLInputElement }) {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    if (file && (await use(() => loadFont(file)))) chosen = "";
  }

  function insert() {
    const result = outline.value;
    if (!result || !root || session.draft) return;
    const [x, y, width, height] = artBox(root);
    const center = (start: number, size: number, own: number, length: number) =>
      Number((start + (size - length) / 2 - own).toFixed(5));
    const art = root.cloneNode(true) as SVGSVGElement;
    const path = art.ownerDocument.createElementNS(art.namespaceURI, "path");
    const taken = new Set(
      Array.from(art.querySelectorAll("[id]"), (node) => node.id),
    );
    path.id = uniqueName(cleanName(text.slice(0, 30)) ?? "Text", taken);
    path.setAttribute("d", result.d);
    path.setAttribute("fill", "#82e9ce");
    path.setAttribute("fill-rule", "nonzero");
    path.setAttribute("stroke", "none");
    path.setAttribute(
      "transform",
      `translate(${center(x, width, result.x, result.width)} ${center(y, height, result.y, result.height)})`,
    );
    art.append(path);
    try {
      parseSVG(exportSVG(art)); // Never commit artwork that cannot reopen.
      const next = commitDocument(
        session,
        snapshotSVG(session.committed.name, art),
      );
      dialog.close();
      onInsert(
        next,
        bindSelection(next.committed, [[art.children.length - 1]]),
      );
    } catch (error) {
      message = error instanceof Error ? error.message : String(error);
    }
  }
</script>

<dialog
  bind:this={dialog}
  aria-label="Add text"
  onclose={() => (shown = dialog.open)}
>
  <header>
    <h2>Add text</h2>
    <button
      type="button"
      class="workflow-close"
      aria-label="Close"
      onclick={() => dialog.close()}
    >
      <Icon name="x" size={16} />
    </button>
  </header>
  <form
    class="workflow-body"
    onsubmit={(event) => {
      event.preventDefault();
      insert();
    }}
  >
    <div class="preview" aria-hidden="true">
      {#if outline.value}
        {const box = $derived(outline.value)}
        <svg viewBox={`${box.x} ${box.y} ${box.width || 1} ${box.height || 1}`}>
          <path d={box.d} />
        </svg>
      {:else}
        <span>
          {!loaded ? "Choose a font to see a preview" : "Type to see a preview"}
        </span>
      {/if}
    </div>
    <label>
      Text
      <!-- svelte-ignore a11y_autofocus (the dialog exists to type this) -->
      <textarea
        aria-label="Text"
        rows="2"
        maxlength={textLimit}
        autofocus
        bind:this={area}
        bind:value={text}></textarea>
    </label>
    <div class="font" role="group" aria-label="Font">
      {#if installed.length}
        <label>
          Font
          <select
            aria-label="Font"
            value={chosen}
            onchange={(event) => choose(event.currentTarget.value)}
          >
            {#if !chosen}<option value="">{loaded?.label}</option>{/if}
            {#each installed as font (font.postscriptName)}
              <option value={font.postscriptName}>{font.fullName}</option>
            {/each}
          </select>
        </label>
      {:else if loaded}
        <p>Font: {loaded.label}</p>
      {/if}
      <div class="workflow-actions">
        {#if !installed.length && canListFonts()}
          <button type="button" onclick={showInstalled}>
            Use installed fonts
          </button>
        {/if}
        <button type="button" onclick={() => input.click()}>
          Open font file
        </button>
      </div>
      <input
        type="file"
        hidden
        aria-label="Open font file"
        accept={fontAccept}
        bind:this={input}
        onchange={pick}
      />
    </div>
    <div class="fields">
      <label>
        Capital letter height
        <input
          type="text"
          inputmode="decimal"
          aria-label="Capital letter height"
          bind:value={height}
        />
      </label>
      <label>
        Letter spacing (%)
        <input
          type="number"
          aria-label="Letter spacing (%)"
          min="-20"
          max="200"
          step="1"
          bind:value={spacing}
        />
      </label>
      <label>
        Alignment
        <select aria-label="Alignment" bind:value={align}>
          <option value="left">Left</option>
          <option value="center">Center</option>
          <option value="right">Right</option>
        </select>
      </label>
    </div>
    <p>
      Text becomes an ordinary outline, so it looks the same everywhere. The
      letters can’t be retyped afterwards.
    </p>
    <p role="status" class="problem">{message || outline.problem}</p>
    <div class="workflow-actions footer">
      <button
        type="submit"
        class="workflow-primary"
        disabled={!outline.value || !!session.draft}
      >
        Add to drawing
      </button>
    </div>
  </form>
</dialog>

<style>
  form {
    display: grid;
    gap: 12px;
  }
  .preview {
    display: grid;
    place-items: center;
    block-size: 110px;
    padding: 12px;
    border: 1px solid #ffffff20;
    border-radius: 8px;
    background: #0003;
    color: var(--vs-muted, #bdc9ca);
  }
  .preview svg {
    inline-size: 100%;
    block-size: 84px;
  }
  .preview path {
    fill: var(--vs-accent, #a3f4dc);
  }
  textarea {
    box-sizing: border-box;
    inline-size: 100%;
    padding: 8px 10px;
    border: 1px solid #ffffff2c;
    border-radius: 8px;
    background: #ffffff0d;
    color: inherit;
    font: inherit;
    resize: vertical;
  }
  .font {
    display: grid;
    gap: 8px;
  }
  .fields {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(130px, 1fr));
    gap: 10px;
    align-items: end;
  }
  .problem:empty {
    display: none;
  }
  .problem {
    color: #ffbba4;
  }
  .footer {
    justify-content: flex-end;
  }
  button:disabled {
    opacity: 0.45;
    cursor: default;
  }
</style>
