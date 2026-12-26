<script module lang="ts">
  export type { InspectorPanel, InspectorProps } from "./types";
</script>

<script lang="ts">
  import { onDestroy, untrack } from "svelte";
  import {
    bindSelection,
    selectionPaths,
    type ElementPath,
  } from "../document/selection";
  import {
    beginDraft,
    cancelDraft,
    commitDocument,
    commitDraft,
    updateDraft,
    type DocumentSnapshot,
  } from "../document/session";
  import {
    artBox,
    nodeAt,
    readSnapshot,
    snapshotSVG,
    type MandalaOptions,
    type RepeatOptions,
  } from "../document/svg";
  import {
    changeProperties,
    exactPropertyKey,
    inheritedStroke,
    isLocked,
    patternAt,
    propertyFields,
  } from "./properties";
  import {
    defineGradient,
    pruneGradients,
    readGradient,
    type Gradient,
  } from "../document/gradients";
  import RangeField from "./RangeField.svelte";
  import PaintField from "./PaintField.svelte";
  import ColorSwatches from "../swatches/ColorSwatches.svelte";
  import type { Conversion } from "../swatches/cmyk/convert";
  import { deriveDocumentPalette } from "../swatches/document-colors";
  import { readPaint, type PaintTarget } from "../swatches/paint";
  import {
    validateDocumentPalettes,
    type Palette,
    type Swatch,
  } from "../swatches/palettes";
  import {
    bindingAttrs,
    bindPaint,
    canBindPaint,
    hasPaletteBindings,
    readBinding,
    updateBindings,
    type PaletteRename,
  } from "../swatches/global";
  import {
    artCenter,
    branching,
    mandalaCandidate,
    mandalaParams,
    radial,
    repeatCandidate,
    repeatDefaults,
    repeatParams,
  } from "./patterns";
  import type { InspectorPanel, InspectorProps } from "./types";

  let {
    session,
    selection,
    panel,
    onPanelChange,
    onUpdate,
    active = true,
    onEditSeed,
    onResetPivot,
    onPickArtwork,
    transform,
  }: InspectorProps = $props();
  const branchGroup = $props.id();
  const panels = [
    ["style", "Properties"],
    ["color", "Color & Swatches"],
    ["repeat", "Repeat"],
    ["mandala", "Mandala"],
  ] as const;
  let committed = $derived(session.committed);
  let root = $derived(readSnapshot(committed));
  let paths = $derived(selection ? selectionPaths(committed, selection) : null);
  let path = $derived(paths?.length === 1 ? paths[0] : undefined);
  let pathKey = $derived(
    paths?.length ? paths.map((item) => item.join(".")).join("|") : undefined,
  );
  let node = $derived(path ? nodeAt(root, path) : undefined);
  /** Two or more objects share paint edits; the document root has none. */
  let several = $derived(
    paths && paths.length > 1 && paths.every((item) => item.length)
      ? paths
          .map((item) => nodeAt(root, item))
          .filter((item): item is SVGElement => !!item)
      : null,
  );
  let locked = $derived(!!paths?.some((item) => isLocked(root, item)));
  let fields = $derived(node ? propertyFields(node) : []);
  let inherited = $derived(
    (node ?? several?.[0])
      ? inheritedStroke((node ?? several?.[0])!)
      : { width: 1, unit: "" },
  );
  let mixedWidth = $derived(
    !!several?.some((item) => {
      const { width, unit } = inheritedStroke(item);
      return width !== inherited.width || unit !== inherited.unit;
    }),
  );
  /** `null` when the selected objects have different authored paint. */
  function sharedPaint(target: PaintTarget) {
    const values = (node ? [node] : (several ?? [])).map(
      (item) => item.getAttribute(target) ?? "",
    );
    return values.every((value) => value === values[0]) ? values[0] : null;
  }
  function panelPaint(target: PaintTarget) {
    return several && sharedPaint(target) === null
      ? { literal: "Mixed", value: "Mixed", opacity: "Mixed" }
      : readPaint(node ?? several?.[0], target);
  }
  let paintable = $derived(!!several || fields.includes("fill"));
  let owned = $state.raw<{
    token: symbol;
    snapshot: DocumentSnapshot;
    key: string | undefined;
    panel: InspectorPanel;
  } | null>(null);
  let ownsCurrent = $derived(
    owned !== null &&
      owned.snapshot === committed &&
      owned.key === pathKey &&
      owned.panel === panel &&
      owned.token === session.draft?.token,
  );
  let free = $derived(active && (!session.draft || ownsCurrent));
  let strokeValue = $state<number | null>(null);
  let lastCmyk = $state.raw<Conversion | null>(null);
  let status = $state("");
  let lastRepeat = $state.raw<{
    snapshot: DocumentSnapshot;
    key: string;
    total: number;
  } | null>(null);
  let box = $derived(artBox(root));
  let repeatValues = $state<Partial<RepeatOptions>>({});
  let repetition = $derived({
    ...repeatDefaults,
    ...artCenter(box),
    ...repeatValues,
  });
  let repeatSpecs = $derived(repeatParams(box));
  let repeat = $derived(
    panel === "repeat" ? repeatCandidate(root, path, repetition) : null,
  );
  let liveRepeat = $state(true);
  let linked = $derived(
    panel === "mandala" && path ? patternAt(root, path) : null,
  );
  let mandalaSpecs = $derived(mandalaParams(box));
  let mandalaDefault = $derived({
    copies: 12,
    rings: 1,
    phase: 0,
    ratio: 0.7,
    twist: 15,
    ...artCenter(box),
  });
  let mandalaEdits = $state.raw<{
    base: DocumentSnapshot;
    key: string | undefined;
    options: MandalaOptions;
  } | null>(null);
  let mandalaOptions = $derived(
    mandalaEdits?.base === committed && mandalaEdits.key === pathKey
      ? mandalaEdits.options
      : (linked?.options ?? mandalaDefault),
  );
  let mandala = $derived(
    panel === "mandala" ? mandalaCandidate(root, path, mandalaOptions) : null,
  );

  export function cancel() {
    const token = owned?.token;
    owned = null;
    strokeValue = null;
    if (token && session.draft?.token === token)
      onUpdate(cancelDraft(session, token));
  }
  onDestroy(cancel);

  $effect(() => {
    if (owned && (!active || !ownsCurrent)) {
      untrack(cancel);
    }
  });
  $effect(() => {
    // Reset local edit state only when the host changes the editing context.
    const snapshot = committed,
      key = pathKey;
    strokeValue = null;
    status = "";
    if (
      panel !== "mandala" ||
      !active ||
      untrack(() => mandalaEdits?.base !== snapshot || mandalaEdits.key !== key)
    ) {
      mandalaEdits = null;
    }
  });

  function choosePanel(next: InspectorPanel) {
    if (next === panel) return;
    cancel();
    onPanelChange(next);
  }

  function report(error: unknown) {
    status = error instanceof Error ? error.message : String(error);
  }

  function preview(art: SVGSVGElement, ghosts?: readonly ElementPath[]) {
    if (!free) return;
    const next = session.draft ? session : beginDraft(session);
    const token = next.draft!.token;
    owned = { token, snapshot: committed, key: pathKey, panel };
    onUpdate(
      updateDraft(next, token, snapshotSVG(committed.name, art)),
      undefined,
      ghosts,
    );
  }

  function apply(art: SVGSVGElement, nextPaths: readonly ElementPath[]) {
    if (!free) return;
    const candidate = snapshotSVG(committed.name, art);
    const draft = session.draft;
    const next = draft
      ? commitDraft(updateDraft(session, draft.token, candidate), draft.token)
      : commitDocument(session, candidate);
    owned = null;
    strokeValue = null;
    onUpdate(next, bindSelection(next.committed, nextPaths));
    return next;
  }

  function setDocumentPalettes(
    input: readonly Palette[],
    rename?: PaletteRename,
  ) {
    if (!active || session.draft)
      throw Error("Finish or cancel the current edit first.");
    const palettes = validateDocumentPalettes(input);
    const art = readSnapshot(committed);
    updateBindings(art, palettes, rename);
    const next = commitDocument(session, {
      ...snapshotSVG(committed.name, art),
      palettes,
    });
    if (next !== session)
      onUpdate(
        next,
        selection ? bindSelection(next.committed, paths ?? []) : null,
      );
  }

  function setBinding(target: PaintTarget, palette?: string, swatch?: Swatch) {
    if (!path || !free || !canBindPaint(node)) return false;
    const art = readSnapshot(committed);
    const shape = nodeAt(art, path)!;
    if (palette && swatch) bindPaint(shape, target, palette, swatch);
    else shape.removeAttribute(bindingAttrs[target]);
    return !!apply(art, [path]);
  }

  function setProperty(key: string, value: string, finish = true) {
    return setProperties([[key, value]], finish);
  }

  function setProperties(
    values: readonly (readonly [string, string])[],
    finish = true,
  ) {
    if (!paths?.length || locked || !free) return false;
    try {
      const art = changeProperties(root, paths, values);
      status = "";
      if (finish) apply(art, paths);
      else preview(art);
      return true;
    } catch (error) {
      report(error);
      return false;
    }
  }

  function setGradient(target: PaintTarget, value: Gradient, finish: boolean) {
    if (!paths?.length || locked || !free) return;
    try {
      const art = root.cloneNode(true) as SVGSVGElement;
      const paint = defineGradient(art, paths, target, value);
      const painted = changeProperties(art, paths, [[target, paint]]);
      pruneGradients(painted);
      status = "";
      if (finish) apply(painted, paths);
      else preview(painted);
    } catch (error) {
      cancel();
      report(error);
    }
  }

  function setStroke(value: number, finish: boolean) {
    if (!paths?.length || locked || !free) return;
    if (!Number.isFinite(value) || value < 0) {
      cancel();
      if (!finish) strokeValue = value;
      status = "Enter a nonnegative stroke width.";
      return;
    }
    try {
      const art = changeProperties(root, paths, [
        ["stroke-width", `${value}${inherited.unit}`],
      ]);
      status = "";
      if (finish) apply(art, paths);
      else {
        strokeValue = value;
        preview(art);
      }
    } catch (error) {
      cancel();
      report(error);
    }
  }

  function resetStroke() {
    if (!paths?.length || locked || !free) return;
    try {
      apply(changeProperties(root, paths, [["stroke-width", ""]]), paths);
    } catch (error) {
      report(error);
    }
  }

  function showRepeat() {
    status = "";
    lastRepeat = null;
    const candidate = repeat?.value;
    if (!liveRepeat || !candidate) cancel();
    else preview(candidate.svg, candidate.ghosts);
  }

  function setRepeat(values: Partial<RepeatOptions>) {
    if (!free) return;
    repeatValues = { ...repeatValues, ...values };
    showRepeat();
  }

  function resetRepeat(key: keyof RepeatOptions) {
    if (!free) return;
    delete repeatValues[key];
    showRepeat();
  }

  export function applyRepeat() {
    const candidate = repeat?.value;
    if (!candidate || !free || panel !== "repeat") return false;
    const applied = apply(candidate.svg, [candidate.last]);
    if (applied)
      lastRepeat = {
        snapshot: applied.committed,
        key: candidate.last.join("."),
        total: candidate.total,
      };
    return !!applied;
  }

  function setMandala(key: keyof MandalaOptions, value: number) {
    if (!free || !path) return;
    status = "";
    mandalaEdits = {
      base: committed,
      key: pathKey,
      options: { ...mandalaOptions, [key]: value },
    };
    const candidate = mandala?.value;
    if (candidate) preview(candidate.svg);
    else cancel();
  }

  function applyMandala() {
    const candidate = mandala?.value;
    if (!candidate || !free) return;
    apply(candidate.svg, [candidate.path]);
    mandalaEdits = null;
  }

  function editSeed() {
    if (!linked || !free) return;
    const token = owned?.token;
    owned = null;
    mandalaEdits = null;
    const next = token ? cancelDraft(session, token) : session;
    onUpdate(next, bindSelection(next.committed, [linked.seed]));
    onPanelChange("style");
    onEditSeed?.();
  }
</script>

{#snippet repeatControls(advanced: boolean)}
  {#each repeatSpecs.filter((spec) => !!spec.advanced === advanced) as spec (spec.key)}
    <RangeField
      {spec}
      value={repetition[spec.key]}
      disabled={!free}
      onInput={(value) => setRepeat({ [spec.key]: value })}
      onReset={() => resetRepeat(spec.key)}
    />
  {/each}
{/snippet}

{#snippet strokeWidth()}
  <RangeField
    spec={{
      label: "Stroke width",
      min: 0,
      max: Math.max(10, inherited.width * 2),
      step: 0.05,
      reset: inherited.width,
      unit: inherited.unit,
    }}
    value={strokeValue ?? inherited.width}
    disabled={locked || !free}
    onInput={(value) => setStroke(value, false)}
    onFinish={(value) => setStroke(value, true)}
    onCancel={cancel}
    onReset={resetStroke}
  />
{/snippet}

{#snippet paint(target: PaintTarget)}
  {const shared = $derived(sharedPaint(target))}
  <PaintField
    {target}
    initial={shared ?? ""}
    mixed={shared === null}
    disabled={locked || !free}
    commit={(value) => setProperty(target, value)}
    preview={(value) => setProperty(target, value, false)}
    gradient={readGradient(root, shared ?? "")}
    onGradient={(value, finish) => setGradient(target, value, finish)}
  />
{/snippet}

{#snippet mandalaControls(advanced: boolean)}
  {#each mandalaSpecs.filter((spec) => !!spec.advanced === advanced) as spec (spec.key)}
    <RangeField
      {spec}
      value={mandalaOptions[spec.key]}
      disabled={!free || !path?.length}
      onInput={(value) => setMandala(spec.key, value)}
      onReset={() => setMandala(spec.key, spec.reset)}
    />
  {/each}
{/snippet}

<section class="inspector" aria-label="Inspector" hidden={!active}>
  <nav aria-label="Inspector panels">
    {#each panels as [value, label] (value)}
      <button
        type="button"
        aria-label={label}
        aria-pressed={panel === value}
        onclick={() => choosePanel(value)}
      >
        {label}
      </button>
    {/each}
  </nav>

  {#if panel === "style"}
    {#if node && path && fields.length}
      <h2>
        {node.hasAttribute("data-vs-mandala")
          ? "Mandala"
          : node.id || (path.length ? node.localName : "Document")}
      </h2>
      {#if locked}<p>Generated copy: edit the linked seed instead.</p>{/if}
      {#if path.length}{@render transform?.(locked || !free)}{/if}
      {#if path.length && onResetPivot}
        <button
          type="button"
          aria-label="Reset transform origin"
          disabled={locked || !free}
          onclick={onResetPivot}
        >
          Reset transform origin
        </button>
      {/if}
      {#if path.length}
        {@render strokeWidth()}
      {/if}
      {#key pathKey}
        {#snippet field(key: string)}
          {const initial = $derived(node?.getAttribute(key) ?? "")}
          <label
            class={{
              wide: ["transform", "d", "points", "viewBox", "id"].includes(key),
            }}
          >
            {key}
            <input
              type="text"
              aria-label={key}
              value={initial}
              disabled={locked || !free}
              onchange={(event) => {
                const input = event.currentTarget;
                if (!setProperty(key, input.value)) input.value = initial;
              }}
              onkeydown={(event) =>
                exactPropertyKey(event, initial, (value) =>
                  setProperty(key, value),
                )}
            />
          </label>
        {/snippet}
        {#if fields.includes("fill")}
          {@render paint("fill")}
          {@render paint("stroke")}
        {/if}
        {const main = $derived(
          fields.filter(
            (key) =>
              ![
                "fill",
                "stroke",
                "transform",
                "d",
                "points",
                "viewBox",
                "preserveAspectRatio",
                "id",
              ].includes(key),
          ),
        )}
        {#if main.length}
          <section aria-label="Geometry" class="properties">
            <h3 class="wide">Geometry</h3>
            {#each main as key (key)}{@render field(key)}{/each}
          </section>
        {/if}
        <details>
          <summary>SVG attributes</summary>
          <div class="properties advanced">
            {#each fields.filter((key) => key !== "fill" && key !== "stroke" && !main.includes(key)) as key (key)}
              {@render field(key)}
            {/each}
          </div>
        </details>
      {/key}
    {:else if several}
      {#if locked}<p>Generated copy: edit the linked seed instead.</p>{/if}
      {@render transform?.(locked || !free)}
      {@render strokeWidth()}
      {#if mixedWidth}<p>Mixed widths. A new value applies to all.</p>{/if}
      {#key pathKey}
        {@render paint("fill")}
        {@render paint("stroke")}
      {/key}
    {:else}
      <p>Select the document or objects to edit their properties.</p>
    {/if}
  {:else if panel === "color"}
    <ColorSwatches
      disabled={!paintable || locked || !free}
      reason={locked
        ? "Generated copy: edit the linked seed instead."
        : !paintable
          ? "Select objects to edit their paint."
          : !free
            ? "Finish or cancel the current edit first."
            : ""}
      selectionKey={`${committed.name}:${pathKey ?? ""}`}
      fill={panelPaint("fill")}
      stroke={panelPaint("stroke")}
      canSwap={!several}
      onPaint={setProperties}
      bind:lastCmyk
      {onPickArtwork}
      documentKey={committed}
      documentPalettes={committed.palettes ?? []}
      onDocumentPalettes={setDocumentPalettes}
      hasDocumentLinks={(name) => hasPaletteBindings(root, name)}
      canDerive={active && !session.draft}
      onDerive={(name) => deriveDocumentPalette(root, name)}
      canLink={canBindPaint(node)}
      fillBinding={readBinding(node, "fill")?.join(" / ")}
      strokeBinding={readBinding(node, "stroke")?.join(" / ")}
      onLink={setBinding}
    />
  {:else if panel === "repeat"}
    <div class="actions">
      <button
        type="button"
        aria-label="Radial preset"
        disabled={!free}
        onclick={() => setRepeat(radial)}
      >
        Radial preset
      </button>
      <button
        type="button"
        aria-label="Branching preset"
        disabled={!free}
        onclick={() => setRepeat(branching)}
      >
        Branching preset
      </button>
    </div>
    {@render repeatControls(false)}
    <fieldset disabled={!free}>
      <legend>Branches</legend>
      <label>
        <input
          type="radio"
          name={branchGroup}
          aria-label="Single branch"
          checked={repetition.branches === 1}
          onchange={() => setRepeat({ branches: 1 })}
        /> Single branch
      </label>
      <label>
        <input
          type="radio"
          name={branchGroup}
          aria-label="Mirrored branches"
          checked={repetition.branches === 2}
          onchange={() => setRepeat({ branches: 2 })}
        /> Mirrored branches
      </label>
    </fieldset>
    <details>
      <summary aria-label="Advanced transforms">Advanced transforms</summary>
      <div class="advanced">
        {@render repeatControls(true)}
        <p>
          Offsets and pivots are in the selected object’s parent coordinates.
        </p>
      </div>
    </details>
    <p aria-live="polite">
      {repeat?.value
        ? `${repeat.value.total} ${repeat.value.total === 1 ? "copy" : "copies"} · ${liveRepeat ? "live preview" : "preview off"}`
        : repeat?.error}
    </p>
    <div class="actions">
      <button
        type="button"
        aria-pressed={liveRepeat}
        aria-label="Preview copies"
        disabled={!free}
        onclick={() => {
          liveRepeat = !liveRepeat;
          showRepeat();
        }}
      >
        Preview copies
      </button>
      <button
        type="button"
        class="primary"
        aria-label="Apply repeat"
        disabled={!free || !repeat?.value}
        onclick={applyRepeat}
      >
        Apply repeat
      </button>
    </div>
  {:else}
    <div class="actions" role="group" aria-label="Petals per ring presets">
      {#each [6, 8, 12] as count (count)}
        <button
          type="button"
          disabled={!free || !path?.length}
          aria-pressed={mandalaOptions.copies === count}
          onclick={() => setMandala("copies", count)}
        >
          {count} petals
        </button>
      {/each}
    </div>
    {@render mandalaControls(false)}
    <details>
      <summary aria-label="Advanced placement">Advanced placement</summary>
      <div class="advanced">
        {@render mandalaControls(true)}
        <p>Center coordinates are in the seed’s parent coordinates.</p>
      </div>
    </details>
    <p aria-live="polite">
      {mandala?.error ??
        (owned
          ? "Live preview · Apply to keep the pattern"
          : linked
            ? "Linked pattern · edit the seed to change every petal."
            : "Adjust any field to preview a pattern.")}
    </p>
    <div class="actions">
      {#if linked}
        <button
          type="button"
          aria-label="Edit seed"
          disabled={!free}
          onclick={editSeed}
        >
          Edit seed
        </button>
      {/if}
      <button
        type="button"
        class="primary"
        aria-label="Apply mandala"
        disabled={!free || !mandala?.value}
        onclick={applyMandala}
      >
        Apply mandala
      </button>
    </div>
  {/if}
  <p role="status">
    {status ||
      (panel === "repeat" &&
      lastRepeat?.snapshot === committed &&
      lastRepeat.key === pathKey
        ? `Added ${lastRepeat.total} ${lastRepeat.total === 1 ? "copy" : "copies"} · last copy selected`
        : "")}
  </p>
</section>

<style>
  .inspector {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 0.55rem;
    min-width: 0;
  }
  .inspector[hidden] {
    display: none;
  }
  nav {
    display: flex;
    flex-wrap: wrap;
    gap: 4px;
  }
  .actions {
    display: flex;
    flex-wrap: wrap;
    gap: 4px;
  }
  nav button,
  .actions button {
    flex: 1 1 auto;
  }
  fieldset {
    display: flex;
    flex-wrap: wrap;
    gap: 0.6rem;
    margin: 0;
    min-width: 0;
    padding: 3px 7px;
    border: 1px solid #aabfbb38;
    border-radius: 6px;
  }
  fieldset label {
    display: flex;
    align-items: center;
    min-height: 24px;
    overflow-wrap: anywhere;
  }
  input[type="radio"] {
    flex: none;
    inline-size: 24px;
    block-size: 24px;
    margin: 0;
    accent-color: var(--vs-accent, #a3f4dc);
  }
  details {
    border: 1px solid #aabfbb38;
    border-radius: 6px;
    padding: 4px 7px;
  }
  summary {
    cursor: pointer;
    min-block-size: 24px;
    line-height: 24px;
    overflow-wrap: anywhere;
  }
  .advanced {
    display: grid;
    gap: 0.4rem;
    margin-block-start: 0.4rem;
  }
  h2 {
    font-size: 1em;
    margin: 0;
    overflow-wrap: anywhere;
  }
  p {
    margin: 0;
    color: var(--vs-muted, #b4c0bf);
    overflow-wrap: anywhere;
  }
  p:empty {
    display: none;
  }
  .properties {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(6em, 100%), 1fr));
    gap: 0.4rem;
  }
  .wide {
    grid-column: 1 / -1;
  }
  h3 {
    font: inherit;
    font-weight: 600;
    margin: 0;
  }
  label {
    display: grid;
    gap: 2px;
    min-width: 0;
  }
  input,
  button {
    font: inherit;
    color: inherit;
    border: 1px solid #aabfbb38;
    background: #0a0d1066;
    border-radius: 5px;
  }
  input {
    min-width: 0;
    padding: 3px 4px;
  }
  input[type="text"],
  button {
    min-block-size: 24px;
  }
  button {
    padding: 3px 6px;
    overflow-wrap: anywhere;
  }
  button:not(:disabled):hover {
    background: color-mix(in srgb, var(--vs-accent, #a3f4dc) 9%, transparent);
  }
  button[aria-pressed="true"] {
    border-color: color-mix(
      in srgb,
      var(--vs-accent, #a3f4dc) 50%,
      transparent
    );
    color: var(--vs-accent, #a3f4dc);
    box-shadow: inset 0 -2px var(--vs-accent, #a3f4dc);
  }
  button.primary:not(:disabled) {
    border-color: color-mix(
      in srgb,
      var(--vs-accent, #a3f4dc) 50%,
      transparent
    );
    background: color-mix(in srgb, var(--vs-accent, #a3f4dc) 13%, transparent);
  }
  button.primary:not(:disabled):hover {
    background: color-mix(in srgb, var(--vs-accent, #a3f4dc) 20%, transparent);
  }
  button:disabled,
  input:disabled {
    opacity: 0.55;
  }
  :focus-visible {
    outline: 2px solid var(--vs-accent, #a3f4dc);
    outline-offset: 2px;
  }
</style>
