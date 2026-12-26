<script lang="ts">
  import { onMount, untrack } from "svelte";
  import { exportAse, importAse, maxAseSize } from "./ase";
  import {
    opacityFromPercent,
    resolveColor,
    resolveLab,
    type ColorModel,
  } from "./color";
  import type { ArtworkPaintPick, Paint, PaintTarget } from "./paint";
  import { gradientId } from "../document/gradients";
  import CmykConversion from "./cmyk/CmykConversion.svelte";
  import type { Conversion } from "./cmyk/convert";
  import type { PaletteRename } from "./global";
  import type { deriveDocumentPalette } from "./document-colors";
  import {
    canonicalHex,
    decodeRecent,
    promoteRecent,
    recentStorageKey,
  } from "./recent";
  import {
    decodeLibrary,
    decodePalette,
    encodeLibrary,
    encodePalette,
    maxJsonSize,
    seed,
    storageKey,
    type Palette,
    type Swatch,
  } from "./palettes";

  let {
    disabled,
    reason,
    selectionKey,
    fill,
    stroke,
    canSwap = true,
    onPaint,
    lastCmyk = $bindable(null),
    onPickArtwork,
    documentKey,
    documentPalettes,
    onDocumentPalettes,
    hasDocumentLinks,
    canDerive,
    onDerive,
    canLink,
    fillBinding,
    strokeBinding,
    onLink,
  }: {
    disabled: boolean;
    reason: string;
    selectionKey: string;
    fill: Paint;
    stroke: Paint;
    canSwap?: boolean;
    onPaint: (values: readonly (readonly [string, string])[]) => boolean;
    lastCmyk?: Conversion | null;
    onPickArtwork?: (pick: ArtworkPaintPick) => void;
    documentKey: object;
    documentPalettes: readonly Palette[];
    onDocumentPalettes: (
      palettes: readonly Palette[],
      rename?: PaletteRename,
    ) => void;
    hasDocumentLinks: (name: string) => boolean;
    canDerive: boolean;
    onDerive: (name: string) => ReturnType<typeof deriveDocumentPalette>;
    canLink: boolean;
    fillBinding?: string;
    strokeBinding?: string;
    onLink: (target: PaintTarget, palette?: string, swatch?: Swatch) => boolean;
  } = $props();
  const models = {
    hex: ["Hex", "#RRGGBB or #RRGGBBAA"],
    rgb: ["RGB", "R G B · 0–255"],
    hsl: ["HSL", "H° S% L% · numbers only"],
    gray: ["Grayscale", "Gray · 0–100"],
    oklch: ["OKLCH", "L% C H° · numbers only"],
    lab: ["Lab D50", "L* a* b*"],
  } as const;
  const labHelp =
    "L* 0–100; a* and b* −125 to 125. Out-of-gamut channels are clipped to sRGB, not print-proofed.";
  const labNotice = (hex: string, mapped: boolean) =>
    `${mapped ? "Out of gamut: clipped to sRGB" : "Resolved to sRGB"} · ${hex}`;
  let target = $state<PaintTarget>("fill");
  let cmykOpen = $state(false);
  let cmykContext = $derived({
    target,
    disabled: disabled || !canDerive,
    documentKey,
    selectionKey,
  });
  let current = $derived(target === "fill" ? fill : stroke);
  let binding = $derived(target === "fill" ? fillBinding : strokeBinding);
  let model = $state<ColorModel>("hex");
  let color = $state("");
  let opacity = $state("");
  let paintMessage = $state("");
  let application = $state.raw<Palette[]>([]);
  let scope = $state<"application" | "document">("application");
  let selected = $state(seed.name);
  let library = $derived(
    scope === "application" ? application : documentPalettes,
  );
  let options = $derived(
    scope === "application" ? [seed, ...library] : library,
  );
  let palette = $derived<Palette | undefined>(
    options.find((item) => item.name === selected) ?? options.at(0),
  );
  let editable = $derived(!!palette && palette !== seed);
  let paletteName = $state("");
  let search = $state("");
  let label = $state("");
  let swatchModel = $state<"hex" | "lab">("hex");
  let swatchColor = $state("");
  let swatchOpacity = $state("100");
  let editing = $state<number | null>(null);
  let paletteMessage = $state("");
  let storageProblem = $state("");
  let recent = $state.raw<string[]>([]);
  let recentProblem = $state("");
  let savedLibrary: string | null = null;
  let picker: HTMLInputElement;
  let asePicker: HTMLInputElement;
  let importRequest = 0;
  let visible = $derived(
    (palette?.swatches ?? []).flatMap((item, index) => {
      const term = search.trim().toLowerCase();
      return `${item.name.toLowerCase()} ${item.hex}`.includes(term)
        ? [
            {
              item,
              index,
              clipped: !!item.labD50 && resolveLab(...item.labD50).mapped,
            },
          ]
        : [];
    }),
  );

  onMount(() => {
    try {
      savedLibrary = localStorage.getItem(storageKey);
      if (savedLibrary !== null) application = decodeLibrary(savedLibrary);
    } catch (error) {
      storageProblem = `Application palettes could not be loaded. Stored data was left untouched. ${message(error)}`;
    }
    try {
      recent = decodeRecent(localStorage.getItem(recentStorageKey));
    } catch (error) {
      recentProblem = `Recent colors could not be loaded. ${message(error)}`;
    }
    return () => {
      importRequest++;
    };
  });

  let paintContext = $derived(`${target}:${selectionKey}`);
  let previousContext = "";
  $effect(() => {
    // Discard only the uncommitted UI draft, not the SVG literal.
    if (paintContext === previousContext) return;
    previousContext = paintContext;
    untrack(() => {
      color = opacity = paintMessage = "";
    });
  });

  function message(error: unknown) {
    return error instanceof Error ? error.message : String(error);
  }

  function applyColor(hex: string, alpha?: number, channel = target) {
    if (disabled) return false;
    const applied = onPaint(
      alpha === undefined
        ? [[channel, hex]]
        : [
            [channel, hex],
            [`${channel}-opacity`, String(alpha)],
          ],
    );
    if (applied && alpha !== 0 && canonicalHex(hex)) remember(hex);
    return applied;
  }

  function remember(hex: string) {
    try {
      // Merge picks from other editors without overwriting invalid data.
      const current = decodeRecent(localStorage.getItem(recentStorageKey));
      const next = promoteRecent(current, hex);
      if (current[0] !== hex)
        localStorage.setItem(recentStorageKey, JSON.stringify(next));
      recent = next;
      recentProblem = "";
    } catch (error) {
      recent = promoteRecent(recent, hex);
      recentProblem = `Recent colors are not being saved. ${message(error)}`;
    }
  }

  function applyInput(event: SubmitEvent) {
    event.preventDefault();
    if (disabled) return;
    try {
      const converted = resolveColor(model, color);
      const applied = applyColor(converted.hex, converted.alpha);
      paintMessage = !applied
        ? ""
        : converted.labD50
          ? labNotice(converted.hex, converted.mapped)
          : converted.mapped
            ? `Reduced chroma to fit sRGB · ${converted.hex}`
            : "";
    } catch (error) {
      paintMessage = message(error);
    }
  }

  function applyOpacity(event: SubmitEvent) {
    event.preventDefault();
    if (disabled) return;
    try {
      onPaint([[`${target}-opacity`, String(opacityFromPercent(opacity))]]);
      paintMessage = "";
      opacity = "";
    } catch (error) {
      paintMessage = message(error);
    }
  }

  function swap() {
    if (disabled) return;
    onPaint([
      ["fill", stroke.value],
      ["fill-opacity", stroke.opacity],
      ["stroke", fill.value],
      ["stroke-opacity", fill.opacity],
    ]);
    paintMessage = "";
  }

  function selectPalette(name: string) {
    selected = name;
    search = "";
    paletteName = "";
    paletteMessage = "";
    clearSwatch();
  }

  function persist(next: Palette[], after: () => void, rename?: PaletteRename) {
    try {
      if (scope === "document") {
        onDocumentPalettes(next, rename);
        after();
        return;
      }
      if (storageProblem)
        throw Error("Saving is disabled to protect existing palette data.");
      if (localStorage.getItem(storageKey) !== savedLibrary)
        throw Error(
          "Palettes changed in another editor. Reopen this panel before saving.",
        );
      const json = encodeLibrary(next);
      localStorage.setItem(storageKey, json);
      savedLibrary = json;
      application = decodeLibrary(json);
      after();
    } catch (error) {
      paletteMessage = message(error);
    }
  }

  function createPalette(copy: boolean) {
    const name = paletteName.trim();
    persist(
      [...library, { name, swatches: copy ? (palette?.swatches ?? []) : [] }],
      () => selectPalette(name),
    );
  }

  function createFromDocument() {
    if (!canDerive || scope !== "document") return;
    try {
      const name = paletteName.trim() || "Document colors";
      const { palette, skipped } = onDerive(name);
      persist([...library, palette], () => {
        selectPalette(name);
        paletteMessage = `Collected ${palette.swatches.length} colors.${skipped ? ` Skipped ${skipped} unsupported paint values.` : ""}`;
      });
    } catch (error) {
      paletteMessage = message(error);
    }
  }

  function renamePalette() {
    if (!editable || !palette) return;
    const name = paletteName.trim();
    persist(
      library.map((item) => (item === palette ? { ...item, name } : item)),
      () => selectPalette(name),
      { palette: palette.name, name },
    );
  }

  function updateSwatches(
    swatches: readonly Swatch[],
    rename?: PaletteRename,
    notice = "",
  ) {
    if (!editable) return;
    persist(
      library.map((item) => (item === palette ? { ...item, swatches } : item)),
      () => {
        clearSwatch();
        paletteMessage = notice;
      },
      rename,
    );
  }

  function clearSwatch() {
    editing = null;
    label = "";
    swatchModel = "hex";
    swatchColor = "";
    swatchOpacity = "100";
  }

  function editSwatch(index: number) {
    const item = palette?.swatches[index];
    if (!item) return;
    editing = index;
    label = item.name;
    swatchModel = item.labD50 ? "lab" : "hex";
    swatchColor = item.labD50?.join(" ") ?? item.hex;
    swatchOpacity = String(item.alpha * 100);
  }

  function saveSwatch(event: SubmitEvent) {
    event.preventDefault();
    if (!palette) return;
    try {
      const { hex, alpha, mapped, labD50 } = resolveColor(
        swatchModel,
        swatchColor,
      );
      const original = editing === null ? undefined : palette.swatches[editing];
      const value =
        alpha ??
        (original && swatchOpacity === String(original.alpha * 100)
          ? original.alpha
          : opacityFromPercent(swatchOpacity));
      const next = [...palette.swatches];
      next[editing ?? next.length] = {
        name: label,
        hex,
        alpha: value,
        ...(labD50 ? { labD50 } : {}),
      };
      updateSwatches(
        next,
        original
          ? { palette: palette.name, swatch: original.name, name: label.trim() }
          : undefined,
        labD50 ? labNotice(hex, mapped) : "",
      );
    } catch (error) {
      paletteMessage = message(error);
    }
  }

  function moveSwatch(index: number, step: number) {
    if (!palette) return;
    const next = [...palette.swatches];
    if (!next[index + step]) return;
    [next[index], next[index + step]] = [next[index + step], next[index]];
    updateSwatches(next);
  }

  async function importPalette(
    event: Event & { currentTarget: HTMLInputElement },
    ase = false,
  ) {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    if (!file) return;
    const source = documentKey;
    const destination = scope;
    const request = ++importRequest;
    const isCurrent = () =>
      request === importRequest &&
      scope === destination &&
      (scope !== "document" || documentKey === source);
    try {
      if (file.size > (ase ? maxAseSize : maxJsonSize))
        throw Error(
          ase
            ? "ASE: file exceeds 1 MiB."
            : "Palette JSON exceeds the 1 MB limit.",
        );
      const imported = ase
        ? importAse(
            new Uint8Array(await file.arrayBuffer()),
            file.name.replace(/\.ase$/i, ""),
          )
        : decodePalette(await file.text());
      if (!isCurrent()) return;
      persist([...library, imported], () => {
        selectPalette(imported.name);
        if (ase)
          paletteMessage = "Imported ASE as standalone 8-bit RGB swatches.";
      });
    } catch (error) {
      if (isCurrent()) paletteMessage = message(error);
    }
  }

  function exportPalette(ase = false) {
    if (!palette) return;
    try {
      const data = ase
        ? exportAse(
            palette,
            scope === "document" && hasDocumentLinks(palette.name),
          )
        : encodePalette(palette);
      const url = URL.createObjectURL(
        new Blob([data], {
          type: ase ? "application/octet-stream" : "application/json",
        }),
      );
      const link = document.createElement("a");
      link.href = url;
      link.download = `${palette.name.replace(/[^\p{L}\p{N}_. -]/gu, "_")}${ase ? ".ase" : ".palette.json"}`;
      document.body.append(link);
      try {
        link.click();
        if (ase) paletteMessage = "Requested ASE download.";
      } finally {
        link.remove();
        setTimeout(() => URL.revokeObjectURL(url), 30_000);
      }
    } catch (error) {
      paletteMessage = message(error);
    }
  }
  function showScope(next: typeof scope) {
    if (scope === next) return;
    importRequest++;
    scope = next;
    selectPalette(next === "application" ? seed.name : "");
  }

  $effect(() => {
    void documentKey;
    if (untrack(() => scope === "document" && editing !== null))
      untrack(clearSwatch);
  });
</script>

<section class="panel" aria-label="Color & Swatches panel">
  <fieldset {disabled}>
    <legend>Object paint</legend>
    <div class="row">
      <button
        type="button"
        aria-pressed={target === "fill"}
        onclick={() => (target = "fill")}
      >
        Fill
      </button>
      <button
        type="button"
        aria-pressed={target === "stroke"}
        onclick={() => (target = "stroke")}
      >
        Stroke
      </button>
      <button type="button" disabled={!canSwap} onclick={swap}>Swap</button>
      <button
        type="button"
        aria-pressed={current.value.trim().toLowerCase() === "none"}
        onclick={() => {
          applyColor("none");
          paintMessage = "";
        }}
      >
        None
      </button>
    </div>
    {#if onPickArtwork}
      <button
        type="button"
        onclick={(event) => {
          const channel = target;
          paintMessage = "";
          onPickArtwork({
            target: channel,
            trigger: event.currentTarget,
            apply: (hex, alpha) => applyColor(hex, alpha, channel),
          });
        }}
      >
        Pick artwork color
      </button>
    {/if}
    {#if reason}
      <small>{reason}</small>
    {:else}
      <small class="literal">
        {`${gradientId(current.value) ? "Gradient" : (current.literal ?? `Inherited/default: ${current.value}`)} · paint opacity ${current.opacity}`}
      </small>
    {/if}
    <label>
      Color model
      <select
        aria-label="Color model"
        bind:value={model}
        onchange={() => {
          color = "";
          paintMessage = "";
        }}
      >
        {#each Object.entries(models) as [key, [title]] (key)}<option
            value={key}
          >
            {title}
          </option>{/each}
      </select>
    </label>
    <form class="row fields" onsubmit={applyInput}>
      <input
        aria-label="Color values"
        aria-describedby={model === "lab" ? "paint-lab-help" : undefined}
        placeholder={models[model][1]}
        bind:value={color}
        required
      />
      <button type="submit">Apply color</button>
    </form>
    {#if model === "lab"}<small id="paint-lab-help">{labHelp}</small>{/if}
    <form class="row fields" onsubmit={applyOpacity}>
      <input
        aria-label="Paint opacity (%)"
        placeholder="Opacity · 0–100%"
        bind:value={opacity}
        inputmode="decimal"
        required
      />
      <button type="submit">Apply opacity</button>
    </form>
    {#if binding}<div class="row">
        <small>Linked to {binding}</small>
        <button type="button" {disabled} onclick={() => onLink(target)}>
          Unlink {target}
        </button>
      </div>{/if}
    <small role="status">{paintMessage}</small>
  </fieldset>

  {#if import.meta.env.PYRAKMON_CMYK === true}
    <details ontoggle={(event) => (cmykOpen = event.currentTarget.open)}>
      <summary>CMYK display conversion</summary>
      {#if cmykOpen}
        <CmykConversion
          context={cmykContext}
          bind:last={lastCmyk}
          onApply={(hex, channel) => applyColor(hex, undefined, channel)}
        />
      {/if}
    </details>
  {/if}

  <fieldset {disabled}>
    <legend>Recent colors</legend>
    {#if recent.length}
      <div class="recent">
        {#each recent as hex (hex)}
          <button
            type="button"
            aria-label={`Apply recent ${hex}`}
            title={`${hex} · keeps paint opacity`}
            onclick={() => {
              applyColor(hex);
              paintMessage = "";
            }}
          >
            <span class="chip" aria-hidden="true" style:background={hex}></span>
          </button>
        {/each}
      </div>
    {:else}
      <small>No recent colors yet.</small>
    {/if}
    <small role="status">{recentProblem}</small>
  </fieldset>

  <fieldset>
    <legend>Palette library</legend>
    <div class="row" role="group" aria-label="Palette scope">
      <button
        type="button"
        aria-pressed={scope === "application"}
        onclick={() => showScope("application")}
      >
        Application palettes
      </button>
      <button
        type="button"
        aria-pressed={scope === "document"}
        onclick={() => showScope("document")}
      >
        Document palettes
      </button>
    </div>
    <select
      aria-label={scope === "application"
        ? "Application palette"
        : "Document palette"}
      value={palette?.name ?? ""}
      disabled={!palette}
      onchange={(e) => selectPalette(e.currentTarget.value)}
    >
      {#each options as item (item.name)}<option value={item.name}>
          {item.name}
        </option>{:else}<option value="">No document palettes</option>{/each}
    </select>
    {#if palette === seed}<small>Read-only seed · duplicate to edit</small>{/if}
    {#if scope === "document"}<small>
        Saved with the editable project. Link a swatch to the selected shape’s
        fill or stroke; Apply copies the color once.
      </small>{/if}
    <input
      type="search"
      aria-label="Search swatches"
      placeholder="Search swatches"
      bind:value={search}
    />
    <div class="swatches" aria-label="Swatches">
      {#each visible as { item, index, clipped } (item.name)}
        <div class="swatch-row">
          <button
            type="button"
            class="swatch"
            aria-label={`Apply ${item.name}`}
            title={`${item.name} · ${item.hex} · ${Math.round(item.alpha * 100)}%${item.labD50 ? ` · Lab D50 ${item.labD50.join(" ")}${clipped ? " · clipped to sRGB" : ""}` : ""}`}
            {disabled}
            onclick={() => {
              applyColor(item.hex, item.alpha);
              paintMessage = item.labD50 ? labNotice(item.hex, clipped) : "";
            }}
          >
            <span class="chip" aria-hidden="true">
              <span style:background={item.hex} style:opacity={item.alpha}
              ></span>
            </span>
            <span>
              {item.name}{#if clipped}<br /><small>Clipped to sRGB</small>{/if}
            </span>
          </button>
          {#if editable && palette}
            <div class="row swatch-actions">
              {#if scope === "document"}
                <button
                  type="button"
                  aria-label={`Link ${item.name}`}
                  disabled={disabled || !canLink}
                  title={canLink
                    ? `Link ${target} to ${item.name}`
                    : "Select one ordinary shape to link its paint"}
                  onclick={() => {
                    if (onLink(target, palette?.name, item) && item.alpha !== 0)
                      remember(item.hex);
                  }}
                >
                  Link
                </button>
              {/if}
              <button
                type="button"
                aria-label={`Edit ${item.name}`}
                onclick={() => editSwatch(index)}
              >
                Edit
              </button>
              <button
                type="button"
                aria-label={`Move ${item.name} up`}
                disabled={index === 0}
                onclick={() => moveSwatch(index, -1)}
              >
                ↑
              </button>
              <button
                type="button"
                aria-label={`Move ${item.name} down`}
                disabled={index === palette.swatches.length - 1}
                onclick={() => moveSwatch(index, 1)}
              >
                ↓
              </button>
              <button
                type="button"
                aria-label={`Delete ${item.name}`}
                onclick={() =>
                  updateSwatches(
                    palette.swatches.filter((_, i) => i !== index),
                  )}
              >
                Delete
              </button>
            </div>
          {/if}
        </div>
      {:else}
        <small>
          {search.trim() ? "No matching swatches." : "No swatches yet."}
        </small>
      {/each}
    </div>

    {#if editable && palette}
      <form class="entry" onsubmit={saveSwatch}>
        <small>
          {editing === null
            ? "Add swatch"
            : `Editing ${palette.swatches[editing]?.name}`}
        </small>
        <label>
          Swatch color model
          <select
            aria-label="Swatch color model"
            bind:value={swatchModel}
            onchange={() => (swatchColor = "")}
          >
            <option value="hex">Hex</option>
            <option value="lab">Lab D50</option>
          </select>
        </label>
        <div class="row inputs">
          <input
            aria-label="Swatch name"
            placeholder="Swatch name"
            maxlength="64"
            bind:value={label}
            required
          />
          <input
            aria-label={swatchModel === "lab"
              ? "Swatch Lab values"
              : "Swatch hex"}
            aria-describedby={swatchModel === "lab"
              ? "swatch-lab-help"
              : undefined}
            placeholder={swatchModel === "lab" ? models.lab[1] : "#RRGGBB"}
            bind:value={swatchColor}
            required
          />
          <input
            aria-label="Swatch opacity (%)"
            placeholder="Opacity %"
            inputmode="decimal"
            bind:value={swatchOpacity}
            required
          />
        </div>
        {#if swatchModel === "lab"}<small id="swatch-lab-help">
            {labHelp}
          </small>{/if}
        <div class="row">
          <button type="submit">Save swatch</button>
          {#if editing !== null}<button type="button" onclick={clearSwatch}>
              Cancel edit
            </button>{/if}
        </div>
      </form>
    {/if}
    <input
      aria-label="Palette name"
      placeholder="New palette name"
      maxlength="64"
      bind:value={paletteName}
    />
    <div class="row">
      <button type="button" onclick={() => createPalette(false)}>
        New palette
      </button>
      {#if scope === "document"}
        <button
          type="button"
          disabled={!canDerive}
          onclick={createFromDocument}
        >
          Create from document
        </button>
      {/if}
      <button
        type="button"
        disabled={!palette}
        onclick={() => createPalette(true)}
      >
        Duplicate palette
      </button>
      <button type="button" disabled={!editable} onclick={renamePalette}>
        Rename palette
      </button>
      <button
        type="button"
        disabled={!editable}
        onclick={() =>
          persist(
            library.filter((item) => item !== palette),
            () => selectPalette(scope === "application" ? seed.name : ""),
          )}
      >
        Delete palette
      </button>
    </div>
    <div class="row">
      <input
        type="file"
        hidden
        accept=".json,application/json"
        aria-label="Import palette JSON"
        bind:this={picker}
        onchange={importPalette}
      />
      <button type="button" onclick={() => picker.click()}>
        Import palette JSON
      </button>
      <button
        type="button"
        disabled={!editable}
        onclick={() => exportPalette()}
      >
        Export palette JSON
      </button>
    </div>
    <div class="row">
      <input
        type="file"
        hidden
        accept=".ase"
        aria-label="Import palette ASE"
        bind:this={asePicker}
        onchange={(event) => importPalette(event, true)}
      />
      <button type="button" onclick={() => asePicker.click()}>
        Import palette ASE
      </button>
      <button
        type="button"
        disabled={!editable}
        onclick={() => exportPalette(true)}
      >
        Export palette ASE
      </button>
    </div>
    <small>
      ASE 1.0: flat, named RGB only. Import rounds to 8-bit RGB. Global and spot
      colors, groups, CMYK and Lab are not supported. Export requires opaque RGB
      swatches without document paint links.
    </small>
    <small role="status">
      {paletteMessage || (scope === "application" ? storageProblem : "")}
    </small>
  </fieldset>
</section>

<style>
  .panel,
  fieldset,
  label,
  .entry {
    display: grid;
    gap: 5px;
    min-width: 0;
  }
  fieldset {
    margin: 0;
    padding: 5px;
    border: 1px solid #aabfbb38;
    border-radius: 6px;
  }
  legend {
    font-weight: 600;
  }
  small {
    color: var(--vs-muted, #b4c0bf);
    overflow-wrap: anywhere;
  }
  small:empty {
    display: none;
  }
  .literal {
    white-space: pre-wrap;
  }
  .row {
    display: flex;
    flex-wrap: wrap;
    gap: 4px;
    min-width: 0;
  }
  .row button {
    flex: 1 1 auto;
  }
  .recent {
    display: flex;
    flex-wrap: wrap;
    gap: 4px;
  }
  .recent button {
    display: grid;
    place-items: center;
    min-width: 27px;
    padding: 3px;
  }
  .recent .chip {
    width: 18px;
  }
  .fields input,
  .inputs input {
    flex: 3 1 8rem;
  }
  .swatches {
    display: grid;
    gap: 3px;
    max-height: 12rem;
    overflow: auto;
    overscroll-behavior: contain;
  }
  .swatch-row {
    display: flex;
    flex-wrap: wrap;
    gap: 3px;
  }
  .swatch {
    display: flex;
    align-items: center;
    gap: 6px;
    text-align: left;
    flex: 1 1 6rem;
  }
  .swatch-actions {
    flex: 0 1 auto;
  }
  .chip {
    display: inline-grid;
    flex: 0 0 18px;
    height: 18px;
    background: repeating-conic-gradient(#888 0% 25%, #ddd 0% 50%) 0 0 / 8px 8px;
    border: 1px solid #aabfbb38;
    border-radius: 3px;
    overflow: hidden;
  }
  input,
  select,
  button {
    font: inherit;
    color: inherit;
    border: 1px solid #aabfbb38;
    background: #0a0d1066;
    border-radius: 5px;
    min-width: 0;
    min-height: 27px;
    padding: 3px 5px;
    overflow-wrap: anywhere;
  }
  button:not(:disabled):hover,
  button[aria-pressed="true"] {
    border-color: var(--vs-accent, #a3f4dc);
  }
  button:disabled {
    opacity: 0.55;
  }
  :focus-visible {
    outline: 2px solid var(--vs-accent, #a3f4dc);
    outline-offset: -2px;
  }
</style>
