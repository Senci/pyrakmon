<script lang="ts">
  import { flushSync, onMount, tick } from "svelte";
  import Canvas from "../canvas/Canvas.svelte";
  import { sampleArtwork } from "../canvas/artwork-sample";
  import {
    gridStep,
    type LayoutOperation,
    type SelectionBounds,
  } from "../canvas/precision";
  import { paperUnit } from "../document/units";
  import TransformFields from "../inspector/TransformFields.svelte";
  import { editable, isHidden, type Point } from "../canvas/scene";
  import LayerList, { type Layer } from "./LayerList.svelte";
  import { cleanName, uniqueName } from "../document/names";
  import { changeProperties, isLocked } from "../inspector/properties";
  import {
    copyArtwork,
    looksLikeSvg,
    pasteArtwork,
  } from "../document/clipboard";
  import { groupSelection } from "../document/grouping";
  import {
    loadRecovery,
    recoveryKey,
    saveRecovery,
    type RecoveredDocument,
  } from "../document/recovery";
  import {
    applyObjectEdit,
    objectEditRefusal,
    type ObjectEdit,
  } from "../document/object-edits";
  import {
    bindSelection,
    selectionPaths,
    type ElementPath,
    type SnapshotSelection,
  } from "../document/selection";
  import {
    createSession,
    commitDocument,
    redo,
    undo,
    type DocumentSession,
    type DocumentSnapshot,
  } from "../document/session";
  import {
    generatedShapeAt,
    isSeedLeaf,
    setGeneratedShapeRemoved,
    type GeneratedShape,
  } from "../document/mandala-overrides";
  import {
    mandalaOmissions,
    mandalaOmitAttr,
    artBox,
    nodeAt,
    parseSVG,
    patternPath,
    readSnapshot,
    snapshotSVG,
  } from "../document/svg";
  import FileWorkflows from "../file-workflows/FileWorkflows.svelte";
  import {
    downloadSvgCopy,
    downloadProject,
    svgCopy,
    type FileChange,
    type SvgCopy,
  } from "../file-workflows/workflows";
  import BooleanControls from "../geometry/BooleanControls.svelte";
  import { applyExpandStroke } from "../geometry/stroke-command";
  import type { BooleanOperation } from "../geometry/operations";
  import {
    applyBooleanSelection,
    inspectBooleanSelection,
  } from "../geometry/svg-command";
  import Inspector, {
    type InspectorPanel,
  } from "../inspector/Inspector.svelte";
  import EditorShell from "../shell/EditorShell.svelte";
  import type { ArtworkPaintPick } from "../swatches/paint";
  import Icon from "../ui/Icon.svelte";
  import CoasterGallery from "./CoasterGallery.svelte";
  import {
    arrows,
    guideGroups,
    hostAlternatives,
    modLabel,
    objectCommands,
    shortcut,
    tools,
  } from "./commands";
  import { sample, samples } from "./samples";

  let {
    saveCopy = downloadSvgCopy,
    hostReservedKeys = false,
    hostYieldedKey = () => false,
    showCoasterGallery = false,
    confirmUnload = true,
  }: {
    saveCopy?: (copy: SvgCopy) => void;
    /** Hermes binds some chords itself; offer keys and menus it leaves alone. */
    hostReservedKeys?: boolean;
    /** The host prevented this keydown only to hand it to the editor. */
    hostYieldedKey?: (event: KeyboardEvent) => boolean;
    showCoasterGallery?: boolean;
    /** Ask before closing the page when edits could not be kept for next time. */
    confirmUnload?: boolean;
  } = $props();
  type Tool = (typeof tools)[number][0];
  const preferenceKey = "pyrakmon.editor.v1";
  const defaults = {
    grid: true,
    artboard: true,
    hints: true,
    shortcuts: true,
    preflight: false,
    recover: true,
    opacity: 56,
  };
  const toggles = [
    ["grid", "Show grid"],
    ["artboard", "Show artboard"],
    ["hints", "Show shortcut hints"],
    ["shortcuts", "Keyboard shortcuts enabled"],
    ["preflight", "Review laser preflight before export"],
    ["recover", "Reopen last artwork on start"],
  ] as const;
  let prefs = $state(loadPreferences());
  const initial = sample("rosette");
  let recovered: RecoveredDocument | null = null;
  let recoveryProblem = "";
  if (prefs.recover) {
    try {
      recovered = loadRecovery([sessionStorage, localStorage]);
    } catch (error) {
      recoveryProblem = `Could not reopen your last artwork: ${error instanceof Error ? error.message : String(error)}`;
    }
  }
  const startingSession = createSession(
    recovered?.snapshot ?? initial.snapshot,
  );
  let session = $state.raw(startingSession);
  let selection = $state.raw<SnapshotSelection | null>(
    recovered ? null : bindSelection(startingSession.committed, [initial.path]),
  );
  let tool = $state<Tool>("select");
  let snapToGrid = $state(false);
  const alignActions = [
    ["left", "Align left", "align-start-vertical"],
    ["center", "Align horizontal centers", "align-center-vertical"],
    ["right", "Align right", "align-end-vertical"],
    ["top", "Align top", "align-start-horizontal"],
    ["middle", "Align vertical centers", "align-center-horizontal"],
    ["bottom", "Align bottom", "align-end-horizontal"],
  ] as const;
  const gapActions = [
    ["horizontal", "Distribute horizontally", "align-horizontal-space-between"],
    ["vertical", "Distribute vertically", "align-vertical-space-between"],
  ] as const;
  let panel = $state<InspectorPanel>("style");
  let leftOpen = $state(true),
    rightOpen = $state(true);
  let compact = $state(false);
  let leftWidth = $state(0),
    rightWidth = $state(0),
    chromeHeight = $state(0);
  let canvas: ReturnType<typeof Canvas>;
  let shell: ReturnType<typeof EditorShell>;
  let inspector: ReturnType<typeof Inspector>;
  let files: ReturnType<typeof FileWorkflows>;
  import ThemeSettings from "../theme/ThemeSettings.svelte";
  import { restore } from "../theme/palette";
  let colors = $state(restore());
  let settings: HTMLDialogElement;
  let replacementDialog: HTMLDialogElement;
  let status = $state(
    recoveryProblem ||
      (recovered
        ? `Reopened ${recovered.snapshot.name} where you left off`
        : "SVG document"),
  );
  let statusError = $state(!!recoveryProblem);
  let artworkPick = $state.raw<{
    request: ArtworkPaintPick;
    snapshot: DocumentSnapshot;
    selection: SnapshotSelection;
    sampling: boolean;
  } | null>(null);
  let loadedSnapshot = $state.raw<DocumentSnapshot>(
    recovered?.edited ? { name: "", artwork: "" } : startingSession.committed,
  );
  let pendingReplacement = $state.raw<{
    session: DocumentSession;
    change: FileChange;
    selection: SnapshotSelection | null;
  } | null>(null);
  const hasUnexportedChanges = $derived(
    session.committed.artwork !== loadedSnapshot.artwork ||
      JSON.stringify(session.committed.palettes ?? []) !==
        JSON.stringify(loadedSnapshot.palettes ?? []),
  );
  let samplesOpen = $state(false);
  let samplesTrigger: HTMLButtonElement;
  let samplesMenu: HTMLSpanElement;
  type LinkedShapeTarget = GeneratedShape & { snapshot: DocumentSnapshot };
  let coasterGallery: ReturnType<typeof CoasterGallery>;
  let contextMenu = $state.raw<{
    x: number;
    y: number;
    returnTo: HTMLElement;
    linkedShape?: LinkedShapeTarget;
    linkedPattern?: { path: ElementPath; snapshot: DocumentSnapshot };
    generatedRow?: boolean;
  } | null>(null);
  let contextContainer = $state<HTMLDivElement>();
  let generatedPanel = $state<string>();
  let generatedSlot = $state(1);
  let generatedPicker = $state<HTMLSelectElement>();
  let space = $state(false);
  let shift = $state(false);
  let centerResize = $state(false);
  let drillDown = $state(false);
  const gestureHint = $derived.by(() => {
    if (tool === "pen") return space ? "Drag to pan" : "Pen Tool";
    if (space) return paths.length ? "Drag to move selection" : "Drag to pan";
    if (tool === "hand") return "Drag to pan";
    if (tool === "node")
      return shift
        ? "Click to toggle a node · Drag to extend selection"
        : "Drag nodes or handles · Shift to extend selection";
    if (tool !== "select")
      return shift
        ? "Drag to draw proportionally"
        : "Drag to draw · Shift for proportions";
    if (centerResize)
      return shift ? "Resize proportionally from center" : "Resize from center";
    if (drillDown) return "Click to select inside a group";
    if (shift)
      return "Click to toggle selection · Drag at 45° steps · Resize proportionally";
    return "Shift-click to toggle selection · Space-drag to move or pan";
  });
  let zoom = $state(1);
  let repeatPreview = $state.raw<{
    snapshot: DocumentSnapshot;
    paths: readonly ElementPath[];
  } | null>(null);
  let ghosts = $derived(
    repeatPreview && repeatPreview.snapshot === session.draft?.preview
      ? repeatPreview.paths
      : [],
  );
  function loadPreferences() {
    const next = { ...defaults };
    try {
      const stored = JSON.parse(localStorage.getItem(preferenceKey) ?? "{}");
      for (const [key] of toggles)
        if (typeof stored?.[key] === "boolean") next[key] = stored[key];
      if (
        typeof stored?.opacity === "number" &&
        Number.isFinite(stored.opacity)
      )
        next.opacity = Math.max(35, Math.min(92, stored.opacity));
    } catch {
      /* Unavailable or malformed preferences do not block editing. */
    }
    return next;
  }
  function savePreferences() {
    try {
      localStorage.setItem(preferenceKey, JSON.stringify(prefs));
    } catch {
      /* storage optional */
    }
  }
  function report(message: string, error = false) {
    status = message;
    statusError = error;
  }
  const committed = $derived(session.committed);
  let kept: DocumentSnapshot | null = startingSession.committed;
  let keepFailed = false;
  /** Keep committed artwork for the next start; previews never count. */
  function keepWork() {
    if (!prefs.recover || kept === session.committed) return;
    try {
      saveRecovery([sessionStorage, localStorage], {
        snapshot: session.committed,
        edited: hasUnexportedChanges,
      });
      kept = session.committed;
      keepFailed = false;
    } catch {
      if (!keepFailed)
        report(
          "This artwork can't be restored after closing. Save a project to keep it.",
          true,
        );
      keepFailed = true;
    }
  }
  $effect(() => {
    if (!prefs.recover) {
      try {
        localStorage.removeItem(recoveryKey);
        sessionStorage.removeItem(recoveryKey);
        kept = null; // Turning it on again has to save the current artwork.
      } catch {
        /* storage optional */
      }
      return;
    }
    if (kept === committed) return;
    const timer = setTimeout(keepWork, 400);
    return () => clearTimeout(timer);
  });
  /** Typed values commit when focus leaves; unfinished previews do not. */
  function leaveInspector() {
    const field = document.activeElement;
    if (
      field instanceof HTMLInputElement &&
      field.closest('[aria-label="Inspector"]')
    ) {
      field.blur();
      flushSync();
    }
    inspector?.cancel();
  }
  const root = $derived(readSnapshot(committed));
  const paths = $derived(
    selection ? (selectionPaths(committed, selection) ?? []) : [],
  );
  const selectionUndo = new WeakMap<
    DocumentSnapshot,
    { paths: readonly ElementPath[]; message: string }
  >();
  const selectionRedo = new WeakMap<
    DocumentSnapshot,
    SnapshotSelection | null
  >();
  let booleanFeedback = $state.raw<{
    selection: SnapshotSelection;
    message: string;
  } | null>(null);
  const booleanMessage = $derived(
    booleanFeedback &&
      booleanFeedback.selection === selection &&
      selection.snapshot === session.committed
      ? booleanFeedback.message
      : "",
  );
  const multiple = $derived(paths.length > 1);
  let bounds = $state.raw<SelectionBounds | null>(null);
  /** One ordinary group can combine its children; linked artwork never can. */
  const showBoolean = $derived.by(() => {
    const node = paths.length === 1 ? nodeAt(root, paths[0]) : null;
    return (
      !!booleanMessage ||
      (node?.localName === "g" &&
        !node.closest(linkedArtwork) &&
        !node.querySelector(linkedArtwork))
    );
  });
  const booleanEligibility = $derived(inspectBooleanSelection(root, paths));
  const layers = $derived.by(() => {
    const typeIcons = {
      svg: "file",
      g: "group",
      path: "spline",
      circle: "circle",
      ellipse: "oval",
      rect: "square",
      line: "line",
      polyline: "shape-2",
      polygon: "pentagon",
    } as const;
    const result: Layer[] = [];
    function walk(node: Element, path: ElementPath) {
      if (path.length && !editable(root, path)) return;
      result.push({
        path,
        icon: node.hasAttribute("data-vs-mandala")
          ? "flower"
          : (typeIcons[node.localName as keyof typeof typeIcons] ?? "file"),
        key: path.join("."),
        label: node.hasAttribute("data-vs-mandala")
          ? "Mandala"
          : path.length
            ? node.id || node.localName
            : "Document",
        name:
          path.length &&
          !node.hasAttribute("data-vs-mandala") &&
          !isLocked(root, path)
            ? node.id
            : null,
        hidden:
          path.length && !isLocked(root, path)
            ? node.getAttribute("display") === "none"
            : null,
        dimmed: isHidden(root, path),
        parent:
          node.hasAttribute("data-vs-mandala") ||
          Array.from(node.children).some((_, i) =>
            editable(root, [...path, i]),
          ),
      });
      if (node.hasAttribute("data-vs-mandala")) {
        const seed = node.firstElementChild?.firstElementChild;
        if (seed) walk(seed, [...path, 0, 0]);
      } else
        Array.from(node.children).forEach((child, i) =>
          walk(child, [...path, i]),
        );
    }
    walk(root, []);
    return result;
  });
  let layerList = $state<LayerList>();
  const mandalaPanels = $derived(
    layers.filter((layer) => layer.icon === "flower"),
  );
  const generatedGroup = $derived(
    nodeAt(
      root,
      mandalaPanels.find((layer) => layer.key === generatedPanel)?.path ?? [],
    ),
  );
  const generatedCount = $derived(
    generatedGroup?.hasAttribute("data-vs-mandala")
      ? generatedGroup.children.length - 1
      : 0,
  );
  const generatedShapes = $derived.by(() => {
    const result: { key: string; label: string; target: GeneratedShape }[] = [];
    const panel = mandalaPanels.find((layer) => layer.key === generatedPanel);
    if (!panel) return result;
    for (const layer of layers) {
      if (
        patternPath(root, layer.path)?.join(".") !== panel.key ||
        !isSeedLeaf(nodeAt(root, layer.path))
      )
        continue;
      result.push({
        key: layer.key,
        label: layer.label,
        target: { seedPath: layer.path, slot: generatedSlot },
      });
    }
    return result;
  });
  const selected = $derived(new Set(paths.map((path) => path.join("."))));
  const linkedArtwork = "[data-vs-mandala], [data-vs-instance]";
  const deleteRefusal = $derived.by(() => {
    if (session.draft) return "Finish the active edit before deleting.";
    if (!paths.length) return "Select artwork to delete.";
    for (const path of paths) {
      if (!path.length) return "The SVG root cannot be deleted.";
      const node = nodeAt(root, path);
      if (node?.closest(linkedArtwork) || node?.querySelector(linkedArtwork))
        return "Linked Mandala artwork is protected. Right-click a generated shape to remove it without unlinking.";
      if (!node || !editable(root, path))
        return "Only editable artwork can be deleted.";
    }
    return null;
  });
  // Preview eligibility with the same paint-order and linked-art rules as Ctrl+G.
  const renamable = $derived(
    paths.length === 1 && !session.draft
      ? layers.find(({ key, name }) => name !== null && selected.has(key))
      : undefined,
  );
  async function renameSelection() {
    if (!renamable) return;
    const { path } = renamable;
    leftOpen = true;
    await tick();
    void layerList?.rename(path);
  }
  const contextGroup = $derived(
    contextMenu ? groupSelection(session, selection) : null,
  );
  const contextObjectEdits = $derived(
    contextMenu
      ? objectCommands.map(([command, label, keys]) => ({
          command,
          label,
          keys,
          reason: session.draft
            ? "Finish the active edit first."
            : objectEditRefusal(root, paths, command),
        }))
      : [],
  );
  const dimensions = $derived(
    [root.getAttribute("width"), root.getAttribute("height")]
      .filter(Boolean)
      .join(" × "),
  );
  function cancelEdit() {
    cancelArtworkPick(false);
    canvas?.cancel();
    inspector?.cancel();
  }
  function focusCanvas() {
    canvas?.focus();
  }
  onMount(() => {
    focusCanvas();
    return () => {
      keepWork();
      artworkPick = null;
    };
  });
  function startArtworkPick(request: ArtworkPaintPick) {
    if (!selection || session.draft || canvas?.isGestureActive()) {
      report(
        "Finish or cancel the current edit before picking artwork color.",
        true,
      );
      return;
    }
    artworkPick = { request, snapshot: committed, selection, sampling: false };
    clearModifiers();
    focusCanvas();
    // The compact Inspector overlays the artboard rather than reserving space.
    if (compact) rightOpen = false;
    report(`Click artwork to pick ${pickTarget(request)} · Escape cancels`);
  }
  function pickTarget(request: ArtworkPaintPick) {
    return request.target === "fill" ? "Fill" : "Stroke";
  }
  function endArtworkPick(restoreFocus: boolean) {
    const request = artworkPick?.request;
    artworkPick = null;
    if (request && restoreFocus) {
      rightOpen = true;
      void tick().then(() => {
        const active = (app.getRootNode() as Document | ShadowRoot)
          .activeElement;
        if (active?.hasAttribute("data-pyrakmon-canvas"))
          request.trigger.focus({ preventScroll: true });
      });
    }
  }
  function cancelArtworkPick(restoreFocus: boolean) {
    if (!artworkPick) return;
    endArtworkPick(restoreFocus);
    report("Artwork pick canceled.");
  }
  async function pickArtwork(graphic: SVGSVGElement, point: Point) {
    const pick = artworkPick;
    if (!pick || pick.sampling) return;
    pick.sampling = true;
    try {
      const { hex, alpha } = await sampleArtwork(session, graphic, point);
      if (artworkPick !== pick) return;
      if (
        committed !== pick.snapshot ||
        selection !== pick.selection ||
        session.draft
      )
        throw Error("Artwork or selection changed. No color picked.");
      if (!pick.request.apply(hex, alpha))
        throw Error("Could not apply the picked paint.");
      report(
        `Picked ${pickTarget(pick.request)}: ${hex} · ${Math.round(alpha * 100)}% opacity`,
      );
    } catch (error) {
      if (artworkPick === pick)
        report(error instanceof Error ? error.message : String(error), true);
    } finally {
      if (artworkPick === pick) endArtworkPick(true);
    }
  }
  function setTool(next: Tool) {
    cancelEdit();
    tool = next;
    focusCanvas();
  }
  function selectLayers(next: readonly ElementPath[]) {
    cancelEdit();
    canvas?.select(next);
  }
  /** A row inside the selection acts on all of it, like dragging does. */
  function hideLayers(path: ElementPath, hide: boolean) {
    const targets = selected.has(path.join(".")) ? paths : [path];
    hideObjects(targets, hide);
  }
  function hideObjects(targets: readonly ElementPath[], hide: boolean) {
    if (
      session.draft ||
      canvas?.isGestureActive() ||
      !targets.length ||
      targets.some((path) => !path.length || isLocked(root, path))
    )
      return false;
    const before = paths;
    const next = commitDocument(
      session,
      snapshotSVG(
        committed.name,
        changeProperties(root, targets, [["display", hide ? "none" : ""]]),
      ),
    );
    if (next === session) return false;
    selectionUndo.set(next.committed, {
      paths: before,
      message: hide ? "Undid hide" : "Undid show",
    });
    session = next;
    selection = bindSelection(next.committed, before);
    report(
      hide
        ? "Hidden. The artwork stays in the file; show it again in Layers."
        : "Shown",
    );
    return true;
  }
  function renameLayer(path: ElementPath, text: string) {
    if (session.draft) return;
    const node = nodeAt(root, path);
    const wanted = text.trim() ? cleanName(text) : "";
    if (!node || wanted === null) {
      report("Names need at least one letter or number.", true);
      return;
    }
    const taken = new Set(
      Array.from(root.querySelectorAll("[id]"), (item) => item.id).filter(
        (id) => id !== node.id,
      ),
    );
    const name = wanted && uniqueName(wanted, taken);
    const before = paths;
    const next = commitDocument(
      session,
      snapshotSVG(
        committed.name,
        changeProperties(root, [path], [["id", name]]),
      ),
    );
    if (next === session) return;
    selectionUndo.set(next.committed, {
      paths: before,
      message: "Undid rename",
    });
    session = next;
    selection = bindSelection(next.committed, before);
    report(name ? `Renamed to ${name}` : "Name removed");
  }
  function showPanel(next: InspectorPanel) {
    if (panel !== next) inspector?.cancel();
    panel = next;
    rightOpen = true;
    focusCanvas();
  }
  function updateInspector(
    next: DocumentSession,
    nextSelection?: SnapshotSelection | null,
    preview?: readonly ElementPath[],
  ) {
    if (
      next.committed !== session.committed &&
      selection &&
      nextSelection &&
      selection.snapshot === session.committed
    )
      selectionUndo.set(next.committed, {
        paths: selection.paths,
        message: "Undid Inspector edit",
      });
    session = next;
    if (nextSelection !== undefined) selection = nextSelection;
    repeatPreview =
      preview && next.draft
        ? { snapshot: next.draft.preview, paths: preview }
        : null;
  }
  function installDocument(
    next: DocumentSession,
    change: FileChange,
    nextSelection: SnapshotSelection | null,
  ) {
    cancelEdit();
    if (change !== "resize") {
      loadedSnapshot = next.committed;
    }
    session = next;
    selection = nextSelection;
    repeatPreview = null;
    pendingReplacement = null;
  }
  function insertText(next: DocumentSession, added: SnapshotSelection) {
    selectionUndo.set(next.committed, { paths, message: "Undid text" });
    session = next;
    selection = added;
    setTool("select");
    report("Text added as an outline. Drag it, or set its place in Inspector.");
  }
  async function acceptDocument(next: DocumentSession, change: FileChange) {
    if (change !== "resize" && hasUnexportedChanges) {
      pendingReplacement = { session: next, change, selection: null };
      replacementDialog.showModal();
      return;
    }
    const prior = paths;
    await tick();
    installDocument(
      next,
      change,
      change === "resize" && prior.length
        ? bindSelection(next.committed, prior)
        : null,
    );
    if (change === "project") report("Editable project");
    await tick();
    canvas?.fit();
  }
  function loadSample(name: (typeof samples)[number]["id"]) {
    const next = sample(name);
    const nextSession = createSession(next.snapshot);
    const nextSelection = bindSelection(nextSession.committed, [next.path]);
    samplesOpen = false;
    if (hasUnexportedChanges) {
      pendingReplacement = {
        session: nextSession,
        change: "import",
        selection: nextSelection,
      };
      replacementDialog.showModal();
      return;
    }
    installDocument(nextSession, "import", nextSelection);
    canvas?.fit();
    focusCanvas();
    report("SVG document");
  }
  function exportCurrentCopy() {
    try {
      saveCopy(svgCopy(session));
    } catch (error) {
      report(error instanceof Error ? error.message : String(error), true);
    }
  }
  let replacementMessage = $state("");
  function saveCurrentProject() {
    try {
      downloadProject(session);
      replacementMessage = "Requested project download.";
    } catch (error) {
      replacementMessage =
        error instanceof Error ? error.message : String(error);
    }
  }
  function discardAndOpen() {
    const pending = pendingReplacement;
    if (!pending) return;
    replacementDialog.close();
    installDocument(pending.session, pending.change, pending.selection);
    void tick().then(() => {
      canvas?.fit();
      focusCanvas();
    });
    report(pending.change === "project" ? "Editable project" : "SVG document");
  }
  async function loadCoasterTemplate(name: string, svg: string) {
    cancelEdit();
    session = commitDocument(session, snapshotSVG(name, parseSVG(svg)));
    selection = null;
    report("Loaded coaster template · Undo restores the previous document");
    await tick();
    canvas?.fit();
    focusCanvas();
  }
  function runBoolean(operation: BooleanOperation) {
    const operands = selection;
    if (!operands || session.draft || canvas?.isGestureActive()) return;
    const result = applyBooleanSelection(session, operands, operation);
    if (result.status !== "applied") {
      booleanFeedback = { selection: operands, message: result.reason };
      report(result.reason, result.status === "rejected");
      return;
    }
    selectionUndo.set(result.session.committed, {
      paths: operands.paths,
      message: "Undid Boolean edit; operands selected",
    });
    session = result.session;
    selection = result.selection;
    const label = operation[0].toUpperCase() + operation.slice(1);
    const count = result.selection.paths.length;
    const message = count
      ? `${label}: ${count} ${count === 1 ? "result" : "results"} selected. Undo restores operands.`
      : `${label}: no filled area remains. Undo restores operands.`;
    booleanFeedback = { selection: result.selection, message };
    report(message);
    if (count < 2) focusCanvas();
  }
  function expandStroke() {
    const before = selection;
    if (!before) return;
    if (canvas?.isGestureActive()) {
      report("Finish or cancel the current edit first.", true);
      return;
    }
    const result = applyExpandStroke(session, before);
    if (result.status === "rejected") {
      report(result.reason, true);
      return;
    }
    selectionUndo.set(result.session.committed, {
      paths: before.paths,
      message: "Undid stroke expansion; original selection restored",
    });
    session = result.session;
    selection = result.selection;
    booleanFeedback = null;
    report(
      "Expanded stroke to closed fills. Undo restores the original artwork.",
    );
    focusCanvas();
  }
  function groupObjects(result = groupSelection(session, selection)) {
    const operands = selection;
    if (result.status === "rejected" || !operands) {
      if (result.status === "rejected") report(result.reason, true);
      return;
    }
    selectionUndo.set(result.session.committed, {
      paths: operands.paths,
      message: "Undid grouping; original objects selected",
    });
    session = result.session;
    selection = result.selection;
    booleanFeedback = null;
    report(
      `Grouped ${operands.paths.length} objects. Undo restores the original selection.`,
    );
    focusCanvas();
  }
  function editObjects(command: ObjectEdit, fromLayers: boolean) {
    if (canvas?.isGestureActive()) return;
    const operands = selection;
    const result = applyObjectEdit(session, operands, command);
    if (result.reason !== undefined) {
      report(result.reason, true);
      return;
    }
    if (!operands) return;
    const message =
      command === "duplicate"
        ? "Duplicated selection"
        : command === "ungroup"
          ? "Ungrouped selection"
          : "Changed stacking order";
    selectionUndo.set(result.session.committed, {
      paths: operands.paths,
      message: `Undid ${command === "duplicate" ? "duplicate" : command === "ungroup" ? "ungroup" : "stacking change"}; original selection restored`,
    });
    session = result.session;
    selection = result.selection;
    booleanFeedback = null;
    report(`${message}. Undo restores the original selection.`);
    if (!fromLayers) focusCanvas();
    else {
      void tick().then(() => {
        if (selection !== result.selection) return;
        const row = app.querySelector<HTMLButtonElement>(
          '.layers button[aria-pressed="true"]',
        );
        if (row?.getClientRects().length) row.focus();
        else focusCanvas();
      });
    }
  }
  function arrange(operation: LayoutOperation, label: string) {
    if (!selection || !canvas) return;
    const before = selection;
    const message = canvas.arrange(operation);
    if (message) {
      report(message);
      return;
    }
    selectionUndo.set(session.committed, {
      paths: before.paths,
      message: "Undid precision layout; original selection restored",
    });
    report(`${label} applied. Undo restores the original positions.`);
  }
  function transformSelection(map: DOMMatrix) {
    if (!canvas || !paths.length) return false;
    const before = paths;
    // Fields count from the artboard corner; SVG from the viewBox origin.
    const [x, y] = artBox(root);
    const message = canvas.transformSelection(
      new DOMMatrix().translate(x, y).multiply(map).translate(-x, -y),
    );
    if (message) {
      report(message, true);
      return false;
    }
    selectionUndo.set(session.committed, {
      paths: before,
      message: "Undid position and size change",
    });
    return true;
  }
  function deleteSelection() {
    const before = selection;
    if (!before || deleteRefusal || canvas?.isGestureActive()) return false;
    const count = paths.length;
    const nextRoot = readSnapshot(session.committed);
    const ordered = [...paths].sort((a, b) => {
      for (let i = 0; i < Math.min(a.length, b.length); i++)
        if (a[i] !== b[i]) return b[i] - a[i];
      return b.length - a.length;
    });
    for (const path of ordered) {
      let node: Element = nextRoot;
      for (const index of path) node = node.children[index];
      node.remove();
    }
    return commitDeletion(
      nextRoot,
      before,
      `Deleted ${count} ${count === 1 ? "object" : "objects"}.`,
    );
  }
  function showGeneratedShapes(path: ElementPath, slot = 1) {
    leftOpen = true;
    generatedPanel = path.join(".");
    generatedSlot = slot;
    void tick().then(() => {
      generatedPicker?.scrollIntoView({ block: "nearest" });
      generatedPicker?.focus({ preventScroll: true });
    });
  }
  function unlinkMandala(
    target: NonNullable<NonNullable<typeof contextMenu>["linkedPattern"]>,
  ) {
    if (
      !selection ||
      target.snapshot !== session.committed ||
      session.draft ||
      canvas?.isGestureActive()
    )
      return;
    const next = readSnapshot(session.committed);
    const group = nodeAt(next, target.path);
    if (!group?.hasAttribute("data-vs-mandala")) return;
    group.removeAttribute("data-vs-mandala");
    for (const instance of group.children)
      instance.removeAttribute("data-vs-instance");
    for (const leaf of group.querySelectorAll(`[${mandalaOmitAttr}]`))
      leaf.removeAttribute(mandalaOmitAttr);
    commitDeletion(
      next,
      selection,
      "Unlinked Mandala. Visible shapes stayed in place.",
    );
  }
  function changeGeneratedShape(target: LinkedShapeTarget, remove: boolean) {
    const before = selection;
    if (
      !before ||
      target.snapshot !== session.committed ||
      session.draft ||
      canvas?.isGestureActive()
    )
      return;
    const nextRoot = readSnapshot(session.committed);
    if (!setGeneratedShapeRemoved(nextRoot, target, remove)) return;
    commitDeletion(
      nextRoot,
      before,
      `${remove ? "Removed" : "Restored"} one generated shape. The Mandala is still linked.`,
    );
  }
  function commitDeletion(
    nextRoot: SVGSVGElement,
    before: SnapshotSelection,
    message: string,
  ) {
    const next = commitDocument(
      session,
      snapshotSVG(session.committed.name, nextRoot),
    );
    if (next === session) return false;
    selectionUndo.set(next.committed, {
      paths: before.paths,
      message: "Undid deletion; original selection restored",
    });
    session = next;
    selection = bindSelection(next.committed, []);
    booleanFeedback = null;
    report(`${message} Undo restores the original artwork and selection.`);
    focusCanvas();
    return true;
  }
  function openContextMenu(
    returnTo: HTMLElement,
    path?: ElementPath,
    point?: MouseEvent,
    exactPath?: ElementPath,
    rowTarget?: GeneratedShape,
  ) {
    if (canvas?.isGestureActive()) return;
    if (path && !session.draft && !selected.has(path.join(".")))
      canvas?.select([path]);
    const bounds = returnTo.getBoundingClientRect();
    const linkedShape = !session.draft
      ? (rowTarget ?? (exactPath && generatedShapeAt(root, exactPath)))
      : undefined;
    const targetPath =
      exactPath ??
      rowTarget?.seedPath ??
      path ??
      (paths.length === 1 ? paths[0] : undefined);
    const linkedPattern =
      !session.draft && targetPath && patternPath(root, targetPath);
    const menu = {
      x: point?.clientX ?? bounds.left + Math.min(bounds.width / 2, 20),
      y: point?.clientY ?? bounds.top + Math.min(bounds.height, 32),
      returnTo,
      linkedShape: linkedShape && {
        ...linkedShape,
        snapshot: session.committed,
      },
      linkedPattern: linkedPattern
        ? { path: linkedPattern, snapshot: session.committed }
        : undefined,
      generatedRow: !!rowTarget,
    };
    contextMenu = menu;
    clearModifiers();
    void tick().then(() => {
      if (contextMenu !== menu || !contextContainer) return;
      const { offsetWidth, offsetHeight } = contextContainer;
      contextContainer.style.left = `${Math.max(0, Math.min(menu.x, innerWidth - offsetWidth))}px`;
      contextContainer.style.top = `${Math.max(0, Math.min(menu.y, innerHeight - offsetHeight))}px`;
      (contextItems()[0] ?? contextContainer).focus();
    });
  }
  function contextItems() {
    return Array.from(
      contextContainer?.querySelectorAll<HTMLButtonElement>(
        "button:not(:disabled)",
      ) ?? [],
    );
  }
  function closeContextMenu(restoreFocus = true) {
    const target = contextMenu?.returnTo;
    contextMenu = null;
    if (restoreFocus) target?.focus({ preventScroll: true });
  }
  function contextKeyDown(event: KeyboardEvent) {
    if (event.key === "Tab") {
      closeContextMenu();
      return;
    }
    if (event.key === "Escape") {
      closeContextMenu();
    } else if (event.key === "Enter" || event.key === " ") {
      if (!event.repeat && event.target instanceof HTMLButtonElement)
        event.target.click();
    } else if (["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) {
      const items = contextItems();
      const current = items.indexOf(event.target as HTMLButtonElement);
      const step = event.key === "ArrowUp" ? -1 : 1;
      const next =
        event.key === "Home"
          ? 0
          : event.key === "End" || (current < 0 && step < 0)
            ? items.length - 1
            : (current + step + items.length) % items.length;
      items[next]?.focus();
    } else {
      // Do not run editor shortcuts while operating a menu.
      event.stopPropagation();
      return;
    }
    event.preventDefault();
    event.stopPropagation();
  }
  /** Let fields, dialogs and selected text keep the browser's own clipboard. */
  function ownsClipboard({ target }: ClipboardEvent) {
    return !(
      artworkPick ||
      !(target instanceof Element) ||
      target.closest(
        'input, select, textarea, [role="textbox"], dialog, [role="dialog"]',
      ) ||
      (target instanceof HTMLElement && target.isContentEditable)
    );
  }
  function copySelection(event: ClipboardEvent, cut: boolean) {
    if (!ownsClipboard(event) || getSelection()?.isCollapsed === false) return;
    if (session.draft || canvas?.isGestureActive()) return;
    if (cut && deleteRefusal) {
      report(deleteRefusal, true);
      return;
    }
    const text = copyArtwork(committed, paths);
    if (!text) {
      report("Select artwork to copy.");
      return;
    }
    event.clipboardData?.setData("text/plain", text);
    event.preventDefault();
    const label = `${paths.length} ${paths.length === 1 ? "object" : "objects"}`;
    if (cut) deleteSelection();
    report(
      `${cut ? "Cut" : "Copied"} ${label}. Paste keeps the position and physical size.`,
    );
  }
  async function pasteClipboard(event: ClipboardEvent) {
    if (!ownsClipboard(event) || !event.clipboardData) return;
    const source = session.committed;
    let text = event.clipboardData.getData("text/plain");
    const file = Array.from(event.clipboardData.files).find(
      ({ type }) => type === "image/svg+xml",
    );
    if (!looksLikeSvg(text) && !file) {
      report("The clipboard has no SVG artwork.");
      return;
    }
    event.preventDefault();
    cancelEdit();
    try {
      if (!looksLikeSvg(text) && file) text = await file.text();
      if (session.committed !== source || session.draft) return;
      const before = paths;
      const result = pasteArtwork(session, text);
      selectionUndo.set(result.session.committed, {
        paths: before,
        message: "Undid paste",
      });
      session = result.session;
      selection = result.selection;
      booleanFeedback = null;
      if (tool !== "select") tool = "select";
      report(
        `Pasted ${result.count} ${result.count === 1 ? "object" : "objects"} in place${result.omitted.length ? `, without ${result.omitted.join(", ")}` : ""}. Drag or use the arrow keys to move.`,
      );
      focusCanvas();
    } catch (error) {
      report(
        `Could not paste: ${error instanceof Error ? error.message : String(error)}`,
        true,
      );
    }
  }
  function undoEdit() {
    cancelEdit();
    const previousSelection = selectionUndo.get(session.committed);
    const next = undo(session);
    if (next !== session) {
      selectionRedo.set(
        session.committed,
        selection?.snapshot === session.committed ? selection : null,
      );
      session = next;
      if (previousSelection) {
        selection = bindSelection(next.committed, previousSelection.paths);
        booleanFeedback = null;
        report(previousSelection.message);
      } else report("Undid last change");
    }
    focusCanvas();
  }
  function redoEdit() {
    cancelEdit();
    const next = redo(session);
    if (next !== session) {
      session = next;
      selection = selectionRedo.get(next.committed) ?? null;
      booleanFeedback = null;
      report("Redid last change");
    }
    focusCanvas();
  }
  function openSize() {
    cancelEdit();
    files?.openDocumentSize();
  }
  function clearModifiers() {
    space = shift = centerResize = drillDown = false;
  }
  function readModifiers(event: KeyboardEvent) {
    shift = event.shiftKey;
    centerResize = event.ctrlKey || event.metaKey;
    drillDown = event.altKey;
  }
  function keyUp(event: KeyboardEvent) {
    if (event.code === "Space") space = false;
    readModifiers(event);
  }
  function keyDown(event: KeyboardEvent) {
    const target = event.target;
    const yielded = hostYieldedKey(event);
    if (
      (event.defaultPrevented && !yielded) ||
      event.isComposing ||
      !(target instanceof HTMLElement) ||
      target !== (app.getRootNode() as Document | ShadowRoot).activeElement
    )
      return;
    if (contextMenu && contextContainer?.contains(target)) {
      contextKeyDown(event);
      return;
    }
    if (samplesOpen && event.key === "Escape") {
      samplesOpen = false;
      samplesTrigger.focus();
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    const onStage = target.hasAttribute("data-pyrakmon-canvas");
    if (artworkPick && onStage) {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        cancelArtworkPick(true);
      }
      return;
    }
    const layerKey = target.dataset.layerPath;
    const generatedRow = target.dataset.generatedShape;
    const plain = !event.altKey && !event.ctrlKey && !event.metaKey;
    if (
      (onStage || layerKey !== undefined || generatedRow !== undefined) &&
      plain &&
      !event.repeat &&
      (event.key === "ContextMenu" || (event.shiftKey && event.key === "F10"))
    ) {
      event.preventDefault();
      event.stopPropagation();
      openContextMenu(
        target,
        layers.find((layer) => layer.key === layerKey)?.path,
        undefined,
        undefined,
        generatedShapes.find((shape) => shape.key === generatedRow)?.target,
      );
      return;
    }
    if (!prefs.shortcuts) return;
    const command = shortcut(event, onStage, yielded);
    if (onStage) readModifiers(event);
    const deleteKey = event.key === "Delete";
    const nodeDelete =
      tool === "node" && onStage && (deleteKey || event.key === "Backspace");
    if (
      plain &&
      !event.shiftKey &&
      !canvas?.isGestureActive() &&
      (nodeDelete ||
        (deleteKey &&
          tool !== "node" &&
          !target.isContentEditable &&
          !target.closest(
            'input, select, textarea, [role="textbox"], dialog, [role="dialog"]',
          )))
    ) {
      if (nodeDelete) {
        if (!event.repeat && !canvas?.nodeCommand("delete")) return;
      } else if (!event.repeat) {
        if (deleteRefusal) report(deleteRefusal, true);
        else deleteSelection();
      }
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    if (!command || canvas?.isGestureActive()) return;
    if (event.repeat && command !== "zoom" && command !== "nudge") {
      event.preventDefault();
      return;
    }
    let handled = true;
    switch (command) {
      case "select":
      case "node":
      case "hand":
      case "rect":
      case "ellipse":
      case "pen":
        setTool(command);
        break;
      case "step":
      case "stepObject": {
        inspector?.cancel();
        handled = !!canvas?.navigate(
          event.key.toLowerCase() === "q" ? -1 : 1,
          command === "stepObject",
        );
        if (handled)
          void tick().then(() =>
            app
              .querySelector('.layers button[aria-pressed="true"]')
              ?.scrollIntoView({ block: "nearest" }),
          );
        break;
      }
      case "layers":
        leftOpen = !leftOpen;
        focusCanvas();
        break;
      case "inspector":
        rightOpen = !rightOpen;
        focusCanvas();
        break;
      case "clear":
        cancelEdit();
        canvas?.select([]);
        setTool("select");
        break;
      case "corner":
      case "smooth":
      case "symmetric":
      case "toggle":
        handled = !!canvas?.nodeCommand(command);
        break;
      case "delete":
        handled = onStage && !!canvas?.nodeCommand(command);
        break;
      case "nudge": {
        const [dx, dy] = arrows[event.key as keyof typeof arrows];
        const amount = event.shiftKey ? 10 : 1;
        handled = !!canvas?.nudge(dx * amount, dy * amount);
        break;
      }
      case "selectAll":
        cancelEdit();
        canvas?.selectAll();
        break;
      case "hide":
        handled = hideObjects(
          paths,
          paths.some(
            (path) => nodeAt(root, path)?.getAttribute("display") !== "none",
          ),
        );
        break;
      case "rename":
        void renameSelection();
        break;
      case "text":
        files?.openText();
        break;
      case "save":
        files?.saveProjectCopy();
        break;
      case "undo":
        undoEdit();
        break;
      case "redo":
        redoEdit();
        break;
      case "group":
        groupObjects();
        break;
      case "duplicate":
      case "ungroup":
      case "forward":
      case "backward":
      case "front":
      case "back":
        editObjects(command, layerKey !== undefined);
        break;
      case "repeat":
      case "mandala":
        showPanel(command);
        break;
      case "apply":
        handled = rightOpen && panel === "repeat" && !!inspector?.applyRepeat();
        if (handled) focusCanvas();
        break;
      case "space":
        space = true;
        break;
      case "zoom":
        canvas?.zoomBy(event.key === "-" ? 1 / 1.2 : 1.2);
        break;
      case "fit":
        canvas?.fit();
        break;
      case "grid":
        prefs.grid = !prefs.grid;
        savePreferences();
        break;
      case "open":
        files?.openSvg();
        break;
      case "export":
        files?.exportSvg();
        break;
      case "size":
        openSize();
        break;
      case "laser":
        files?.openLaserPrep();
        break;
      case "settings":
        settings.showModal();
        break;
      case "guide":
        void shell?.toggleGuide();
        break;
    }
    if (handled) {
      event.preventDefault();
      event.stopPropagation();
    }
  }
  let app: HTMLDivElement;
</script>

<svelte:window
  onpagehide={keepWork}
  onbeforeunload={(event) => {
    if (!confirmUnload) return;
    keepWork();
    if (keepFailed && hasUnexportedChanges) event.preventDefault();
  }}
  onblur={() => {
    clearModifiers();
    cancelArtworkPick(false);
  }}
  onkeyup={keyUp}
  onpointerdown={(event) => {
    if (
      samplesOpen &&
      event.target instanceof Node &&
      !samplesMenu.contains(event.target)
    )
      samplesOpen = false;
    if (
      contextMenu &&
      event.target instanceof Node &&
      !(
        event.target instanceof Element && event.target.closest(".context-menu")
      )
    )
      closeContextMenu(false);
  }}
/>
<!-- svelte-ignore a11y_no_static_element_interactions (delegate keyboard shortcuts only inside the editor) -->
<div
  class="editor"
  style:--vs-panel={colors.panel}
  style:--vs-text={colors.text}
  style:--vs-muted={colors.muted}
  style:--vs-accent={colors.accent}
  style:--vs-canvas-accent={colors.accent}
  style:--vs-canvas-surface={colors.panel}
  style:--vs-canvas-ink={colors.text}
  style:--vs-canvas-muted={colors.muted}
  bind:this={app}
  onkeydown={keyDown}
  oncopy={(event) => copySelection(event, false)}
  oncut={(event) => copySelection(event, true)}
  onpaste={pasteClipboard}
  onfocusout={(event) => {
    if (
      contextMenu &&
      event.target instanceof Node &&
      contextContainer?.contains(event.target) &&
      !(
        event.relatedTarget instanceof Node &&
        contextContainer.contains(event.relatedTarget)
      )
    )
      closeContextMenu(false);
    if (
      !(event.relatedTarget instanceof Element) ||
      !event.relatedTarget.hasAttribute("data-pyrakmon-canvas")
    ) {
      clearModifiers();
      if (
        event.target instanceof Element &&
        event.target.hasAttribute("data-pyrakmon-canvas")
      )
        cancelArtworkPick(false);
    }
  }}
>
  {#snippet booleans()}
    <section class="tool-section" aria-label="Boolean geometry">
      <h3>Combine shapes</h3>
      <BooleanControls
        selectionCount={booleanEligibility.count}
        disabledReason={session.draft
          ? "Finish or cancel the current edit first."
          : booleanEligibility.reason}
        message={booleanMessage}
        onoperation={runBoolean}
      />
    </section>
  {/snippet}
  <EditorShell
    bind:this={shell}
    title="Pyrakmon"
    status={statusError ? `Error: ${status}` : status}
    embedded
    shortcuts={prefs.shortcuts}
    panelOpacity={prefs.opacity}
    bind:leftOpen
    bind:rightOpen
    bind:compact
    bind:leftWidth
    bind:rightWidth
    bind:chromeHeight
    {focusCanvas}
  >
    {#snippet toolbar()}
      <div class="tool-group" role="group" aria-label="Drawing tools">
        {#each tools as [id, label, icon, key] (id)}
          <button
            aria-label={label}
            aria-pressed={tool === id}
            title={`${label} (${key})`}
            onclick={() => setTool(id)}
          >
            <Icon name={icon} />
            {#if prefs.hints && prefs.shortcuts}<kbd aria-hidden="true">
                {key}
              </kbd>{/if}
          </button>
        {/each}
        <button
          aria-label="Add text"
          title="Add text (Shift T)"
          onclick={() => files?.openText()}
        >
          <Icon name="type" />
        </button>
      </div>
      <div
        class="tool-group actions"
        role="group"
        aria-label="Document actions"
      >
        <button
          aria-label="Undo"
          title="Undo (Z)"
          disabled={!session.history.length}
          onclick={undoEdit}
        >
          <Icon name="undo-2" />
        </button>
        <button
          aria-label="Redo"
          title="Redo (Shift Z)"
          disabled={!session.future.length}
          onclick={redoEdit}
        >
          <Icon name="redo-2" />
        </button>
        <button
          aria-label="Delete selection"
          title={deleteRefusal ?? "Delete selection (Delete)"}
          disabled={!!deleteRefusal}
          onclick={deleteSelection}
        >
          <Icon name="trash-2" />
        </button>
        <button
          aria-label="Repeat panel"
          title="Repeat (R)"
          aria-pressed={rightOpen && panel === "repeat"}
          onclick={() =>
            showPanel(rightOpen && panel === "repeat" ? "style" : "repeat")}
        >
          <Icon name="repeat-2" />
        </button>
        <span class="sample-menu" bind:this={samplesMenu}>
          <button
            bind:this={samplesTrigger}
            aria-label="Samples"
            aria-expanded={samplesOpen}
            title="Samples"
            onclick={() => (samplesOpen = !samplesOpen)}
          >
            <Icon name="images" />
          </button>
          {#if samplesOpen}<span class="samples">
              {#each samples as { id, label } (id)}
                <button onclick={() => loadSample(id)}>{label}</button>
              {/each}
              <button
                onclick={() => {
                  samplesTrigger.focus();
                  samplesOpen = false;
                  coasterGallery.show();
                }}
              >
                Mandala coasters
              </button>
            </span>{/if}
        </span>
        <button
          aria-label="Open SVG"
          title="Open SVG (Shift E)"
          onclick={() => files.openSvg()}
        >
          <Icon name="folder-open" />
        </button>
        <button
          aria-label="Editable project"
          title="Open or save editable project"
          onclick={() => files.openProjectDialog()}
        >
          <Icon name="save" />
        </button>
        <button
          aria-label="Document size"
          title="Document size (D)"
          onclick={openSize}
        >
          <Icon name="ruler-dimension-line" />
        </button>
        <button
          aria-label="Laser Prep"
          title="Read-only Laser Prep (Shift G)"
          onclick={() => files.openLaserPrep()}
        >
          <Icon name="crosshair" />
        </button>
        <button
          aria-label="Export SVG copy"
          title="Export SVG copy (E)"
          onclick={() => files.exportSvg()}
        >
          <Icon name="download" />
        </button>
        <button
          aria-label="Settings"
          title="Settings (,)"
          onclick={() => settings.showModal()}
        >
          <Icon name="settings" />
        </button>
      </div>
    {/snippet}
    {#snippet left()}
      <section class="layers" aria-label="Layers">
        <LayerList
          bind:this={layerList}
          {layers}
          {selected}
          documentName={committed.name}
          onSelect={selectLayers}
          onRename={renameLayer}
          onHide={hideLayers}
          onContext={openContextMenu}
        />
        {#each mandalaPanels as layer (layer.key)}
          <button
            type="button"
            class="generated-toggle"
            aria-label={`Generated shapes for ${layer.label}`}
            aria-expanded={generatedPanel === layer.key}
            onclick={() => {
              if (generatedPanel === layer.key) generatedPanel = undefined;
              else showGeneratedShapes(layer.path);
            }}
          >
            <Icon name="flower" size={15} />
            <span>Generated shapes</span>
          </button>
          {#if generatedPanel === layer.key && generatedCount}
            <section class="generated-shapes" aria-label="Generated shapes">
              <label>
                Generated copy
                <select
                  bind:this={generatedPicker}
                  aria-label="Generated copy"
                  bind:value={generatedSlot}
                >
                  {#each Array.from({ length: generatedCount }, (_, index) => index + 1) as slot (slot)}
                    <option value={slot}>Copy {slot + 1}</option>
                  {/each}
                </select>
              </label>
              {#each generatedShapes as shape (shape.key)}
                {const removed = $derived(
                  mandalaOmissions(
                    nodeAt(root, shape.target.seedPath)!,
                  ).includes(generatedSlot),
                )}
                <button
                  type="button"
                  title={`${shape.label}${removed ? " (removed)" : ""}`}
                  data-generated-shape={shape.key}
                  aria-haspopup="menu"
                  disabled={!!session.draft}
                  onclick={(event) =>
                    openContextMenu(
                      event.currentTarget,
                      undefined,
                      undefined,
                      undefined,
                      shape.target,
                    )}
                  oncontextmenu={(event) => {
                    if (event.defaultPrevented) return;
                    event.preventDefault();
                    openContextMenu(
                      event.currentTarget,
                      undefined,
                      event,
                      undefined,
                      shape.target,
                    );
                  }}
                >
                  <span>{shape.label}{removed ? " (removed)" : ""}</span>
                </button>
              {/each}
            </section>
          {/if}
        {/each}
      </section>
    {/snippet}
    {#snippet right()}
      {#if multiple}
        <section class="tool-section" aria-label="Arrange">
          <h3>{paths.length} objects selected</h3>
          <div class="arrange">
            {#each alignActions as [operation, label, icon] (operation)}
              <button
                type="button"
                aria-label={label}
                title={label}
                disabled={!!session.draft}
                onclick={() => arrange(operation, label)}
              >
                <Icon name={icon} size={17} />
              </button>
            {/each}
            {#each gapActions as [operation, label, icon] (operation)}
              <button
                type="button"
                aria-label={label}
                title={`${label} with equal gaps (three or more objects)`}
                disabled={paths.length < 3 || !!session.draft}
                onclick={() => arrange(operation, label)}
              >
                <Icon name={icon} size={17} />
              </button>
            {/each}
          </div>
        </section>
        {@render booleans()}
      {/if}
      <Inspector
        bind:this={inspector}
        {session}
        {selection}
        {panel}
        active={rightOpen || !!artworkPick}
        onPanelChange={(value) => (panel = value)}
        onEditSeed={focusCanvas}
        onResetPivot={() => canvas?.resetPivot()}
        onPickArtwork={startArtworkPick}
        onUpdate={updateInspector}
      >
        {#snippet transform(disabled)}
          {#if bounds}
            <TransformFields
              {bounds}
              paper={paperUnit(root)}
              {disabled}
              onTransform={transformSelection}
            />
          {/if}
        {/snippet}
      </Inspector>
      {#if !multiple && showBoolean}{@render booleans()}{/if}
      {#if panel === "style" && paths.some((path) => path.length)}
        <section class="tool-section" aria-label="Stroke geometry">
          <button
            type="button"
            aria-label="Expand Stroke"
            title="Turn solid strokes on straight paths, circles and supported circular arcs into filled outlines"
            onclick={expandStroke}
          >
            Expand Stroke
          </button>
        </section>
      {/if}
    {/snippet}
    {#snippet guideContent()}
      {#each guideGroups as { group, entries } (group)}
        <h3>{group}</h3>
        <dl>
          {#each entries as { keys, label, command } (keys)}<div>
              <dt>{label}</dt>
              <dd>
                <kbd>
                  {(hostReservedKeys && hostAlternatives[command]) || keys}
                </kbd>
              </dd>
            </div>{/each}
        </dl>
      {/each}
    {/snippet}
    {#snippet footer()}
      <div class="document">
        <details>
          <summary class="filename">{session.committed.name}</summary>
          <div class="full-filename">{session.committed.name}</div>
        </details>
        <span class="dimensions">{dimensions}</span>
      </div>
      {#if prefs.hints && prefs.shortcuts && !artworkPick}<span
          class="hints"
          title={gestureHint}
        >
          {gestureHint}
        </span>{/if}
      <div class="zoom-controls">
        <button
          aria-label="Snap moves to grid"
          aria-pressed={snapToGrid}
          title={`Snap moves to the ${gridStep}-unit grid (hold Alt to bypass)`}
          onclick={() => (snapToGrid = !snapToGrid)}
        >
          <Icon name="magnet" size={14} />
        </button>
        <button aria-label="Zoom out" onclick={() => canvas.zoomBy(1 / 1.2)}>
          <Icon name="minus" size={14} />
        </button>
        <span title="Zoom relative to fit">
          {zoom === 1 ? "Fit" : `${Math.round(zoom * 100)}% of fit`}
        </span>
        <button aria-label="Zoom in" onclick={() => canvas.zoomBy(1.2)}>
          <Icon name="plus" size={14} />
        </button>
        <button aria-label="Fit canvas" onclick={() => canvas.fit()}>
          <Icon name="maximize" size={14} />
        </button>
      </div>
    {/snippet}
    <div
      class="viewport"
      role="presentation"
      ondragover={(event) => files.dragOver(event)}
      ondrop={(event) => files.dropSvg(event)}
      onpointerdowncapture={leaveInspector}
    >
      <Canvas
        bind:this={canvas}
        bind:session
        bind:selection
        bind:bounds
        bind:tool
        bind:zoom
        shortcuts={false}
        {hostYieldedKey}
        showPenHints={prefs.hints}
        grid={prefs.grid}
        {snapToGrid}
        artboard={prefs.artboard}
        leftInset={!compact && leftOpen ? leftWidth : 0}
        rightInset={!compact && rightOpen ? rightWidth : 0}
        topInset={compact ? 0 : chromeHeight}
        repeatGhosts={ghosts}
        temporaryPan={space}
        constrain={shift}
        {report}
        onPickArtwork={artworkPick ? pickArtwork : undefined}
        onContextTarget={(path, element, event, exactPath) =>
          openContextMenu(element, path, event, exactPath)}
      />
      {#if artworkPick}
        <div class="artwork-pick-hint" aria-hidden="true">
          Click artwork to pick {pickTarget(artworkPick.request)} · Escape cancels
        </div>
      {/if}
    </div>
  </EditorShell>
  <dialog
    bind:this={replacementDialog}
    aria-label="Unsaved SVG edits"
    onclose={() => {
      pendingReplacement = null;
      replacementMessage = "";
    }}
  >
    <h2>Replace edited document?</h2>
    <p>
      Your current artwork or document palettes have changes. Only an editable
      project keeps palettes.
    </p>
    <p>
      Exporting creates a browser download; it does not confirm that the file
      was saved.
    </p>
    <div class="replacement-actions">
      <button type="button" onclick={exportCurrentCopy}>
        Export current copy
      </button>
      <button type="button" onclick={saveCurrentProject}>
        Save current project
      </button>
      <button type="button" onclick={() => replacementDialog.close()}>
        Cancel
      </button>
      <button
        type="button"
        class="replacement-discard"
        onclick={discardAndOpen}
      >
        Discard and open
      </button>
    </div>
    {#if replacementMessage}<p role="status">{replacementMessage}</p>{/if}
  </dialog>
  <FileWorkflows
    bind:this={files}
    {session}
    onSession={acceptDocument}
    onSelect={(next) =>
      canvas?.select(selectionPaths(session.committed, next) ?? [])}
    onText={insertText}
    showControls={false}
    preflightBeforeExport={prefs.preflight}
    onStatus={report}
    onExport={saveCopy}
  />
  <CoasterGallery
    bind:this={coasterGallery}
    initiallyOpen={showCoasterGallery}
    onOpen={loadCoasterTemplate}
  />
  {#if contextMenu}
    <div
      bind:this={contextContainer}
      class="context-menu"
      role="menu"
      tabindex="-1"
      aria-label="Canvas and Layers actions"
    >
      {#if contextMenu.linkedShape}
        {const target = $derived(contextMenu.linkedShape)}
        {const leaf = $derived(
          target.snapshot === session.committed &&
            nodeAt(root, target.seedPath),
        )}
        {const removed = $derived(
          !!leaf && mandalaOmissions(leaf).includes(target.slot),
        )}
        {const action = $derived(
          removed ? "Restore generated shape" : "Remove generated shape",
        )}
        <button
          type="button"
          role="menuitem"
          tabindex="-1"
          aria-label={action}
          disabled={!leaf || !!session.draft}
          onclick={() => {
            const selectedTarget = target;
            const remove = !removed;
            closeContextMenu();
            changeGeneratedShape(selectedTarget, remove);
          }}
        >
          {action}
        </button>
      {/if}
      {#if contextMenu.linkedPattern && !contextMenu.generatedRow}
        {const target = $derived(contextMenu.linkedPattern)}
        <button
          type="button"
          role="menuitem"
          tabindex="-1"
          onclick={() => {
            const slot = contextMenu?.linkedShape?.slot;
            const selectedTarget = target;
            closeContextMenu(false);
            if (selectedTarget.snapshot === session.committed)
              showGeneratedShapes(selectedTarget.path, slot);
          }}
        >
          Manage generated shapes
        </button>
        <button
          type="button"
          role="menuitem"
          tabindex="-1"
          aria-label="Unlink Mandala"
          onclick={() => {
            const selectedTarget = target;
            closeContextMenu();
            unlinkMandala(selectedTarget);
          }}
        >
          Unlink Mandala
        </button>
      {/if}
      {#if !contextMenu.generatedRow}
        <button
          type="button"
          role="menuitem"
          tabindex="-1"
          aria-label="Delete selection"
          disabled={!!deleteRefusal}
          onclick={() => {
            closeContextMenu();
            deleteSelection();
          }}
        >
          Delete selection
        </button>
        {#if deleteRefusal && !contextMenu.linkedShape}<small
            role="presentation"
          >
            {deleteRefusal}
          </small>{/if}
        {#if renamable}
          <button
            type="button"
            role="menuitem"
            tabindex="-1"
            onclick={() => {
              closeContextMenu(false);
              void renameSelection();
            }}
          >
            Rename
            {#if prefs.shortcuts}<kbd>F2</kbd>{/if}
          </button>
        {/if}
        <button
          type="button"
          role="menuitem"
          tabindex="-1"
          disabled={contextGroup?.status !== "applied"}
          onclick={() => {
            const result = contextGroup;
            closeContextMenu();
            if (result?.status === "applied") groupObjects(result);
          }}
        >
          Group selection
        </button>
        {#if contextGroup?.status === "rejected"}<small role="presentation">
            {contextGroup.reason}
          </small>{/if}
        {#each contextObjectEdits as { command, label, keys, reason }, index (command)}
          <button
            type="button"
            role="menuitem"
            tabindex="-1"
            aria-label={label}
            disabled={!!reason}
            title={reason ?? undefined}
            onclick={() => {
              const fromLayers =
                contextMenu?.returnTo.dataset.layerPath !== undefined;
              closeContextMenu();
              editObjects(command, fromLayers);
            }}
          >
            {label}
            {#if prefs.shortcuts && !(hostReservedKeys && hostAlternatives[command])}<kbd>
                {modLabel}
                {keys}
              </kbd>{/if}
          </button>
          {#if reason && reason !== deleteRefusal && contextObjectEdits.findIndex((entry) => entry.reason === reason) === index}
            <small role="presentation">{reason}</small>
          {/if}
        {/each}
      {/if}
    </div>
  {/if}
  <dialog bind:this={settings} aria-label="Settings">
    <header>
      <h2>Settings</h2>
      <button onclick={() => settings.close()}>Close settings</button>
    </header>
    <div class="settings-grid">
      <section>
        <h3>Workspace</h3>
        <label>
          Panel opacity <input
            type="range"
            min="35"
            max="92"
            bind:value={prefs.opacity}
            oninput={savePreferences}
          />
        </label>
        {#each toggles as [id, label] (id)}
          <label>
            <input
              type="checkbox"
              bind:checked={prefs[id]}
              onchange={savePreferences}
            />
            {label}
          </label>
        {/each}
      </section>
      <ThemeSettings bind:colors />
    </div>
  </dialog>
</div>

<style>
  :global(dialog[aria-label="Unsaved SVG edits"]) {
    box-sizing: border-box;
    width: min(34rem, calc(100% - 24px));
    max-height: calc(100dvh - 24px);
    margin: auto;
    padding: 20px;
    border: 1px solid #ffffff30;
    border-radius: 12px;
    background: var(--vs-panel, #171d20);
    color: var(--vs-text, #eef0f4);
    box-shadow: 0 16px 64px #0009;
  }
  :global(dialog[aria-label="Unsaved SVG edits"]::backdrop) {
    background: #090a0bcc;
  }
  .replacement-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    margin-block-start: 16px;
  }
  .replacement-actions button {
    min-height: 40px;
    padding: 6px 12px;
  }
  .replacement-discard {
    margin-inline-start: auto;
  }
  .context-menu {
    position: fixed;
    z-index: 1000;
    display: grid;
    gap: 2px;
    width: min(230px, calc(100vw - 12px));
    max-height: calc(100vh - 12px);
    overflow: auto;
    top: 0;
    left: 0;
    padding: 5px;
    border: 1px solid #ffffff30;
    border-radius: 7px;
    background: var(--vs-panel);
    color: var(--vs-text);
    box-shadow: 0 6px 24px #0008;
  }
  .context-menu small {
    padding: 0 9px 5px;
  }
  .context-menu kbd {
    float: right;
    color: var(--vs-muted);
    font: inherit;
    font-size: 0.85em;
  }
  .context-menu button {
    min-height: 32px;
    padding: 5px 9px;
    border: 0;
    border-radius: 4px;
    background: transparent;
    color: inherit;
    text-align: left;
  }
  .context-menu button:focus-visible {
    outline: 2px solid var(--vs-accent);
  }
  .context-menu button:disabled {
    opacity: 0.5;
  }
  .context-menu button:not(:disabled):hover {
    background: #ffffff18;
  }
  .tool-section {
    display: grid;
    gap: 7px;
    padding-block: 12px;
    border-block-start: 1px solid #ffffff24;
  }
  :global(.inspector) + .tool-section {
    margin-block-start: 12px;
  }
  .tool-section:first-child {
    padding-block-start: 0;
    border-block-start: 0;
  }
  .tool-section h3 {
    margin: 0;
    font-size: inherit;
  }
  .tool-section :global(small) {
    color: var(--vs-muted);
  }
  .tool-section :global(p:empty) {
    display: none;
  }
  .tool-section button {
    min-height: 28px;
    padding: 3px;
    border: 1px solid #ffffff24;
    border-radius: 5px;
    background: #ffffff08;
    color: inherit;
    font: inherit;
    cursor: pointer;
  }
  .tool-section button:enabled:hover {
    border-color: var(--vs-accent);
    color: var(--vs-accent);
  }
  .tool-section button:disabled {
    opacity: 0.45;
    cursor: default;
  }
  .arrange {
    display: grid;
    grid-template-columns: repeat(8, minmax(0, 1fr));
    gap: 4px;
  }
  .arrange button {
    display: grid;
    place-items: center;
    padding: 0;
  }
  .zoom-controls button[aria-pressed="true"] {
    color: var(--vs-accent);
    box-shadow: inset 0 0 0 1px var(--vs-accent);
  }
  .tool-group {
    display: flex;
    flex-wrap: nowrap;
    justify-content: center;
    min-width: 0;
    align-items: center;
    gap: 2px;
  }
  .tool-group button {
    position: relative;
  }
  .tool-group kbd {
    position: absolute;
    right: 2px;
    bottom: 1px;
    font:
      9px ui-monospace,
      monospace;
    color: var(--vs-muted);
  }
  @container (min-width: 560px) {
    .tool-group.actions {
      border-left: 1px solid #ffffff24;
      padding-left: 6px;
    }
  }
  @container (width < 560px) {
    .tool-group {
      justify-content: space-between;
    }
    .tool-group.actions {
      grid-column: 1/-1;
      grid-row: 2;
    }
  }
  .zoom-controls button {
    display: inline-grid;
    place-items: center;
    min-width: 26px;
    min-height: 26px;
  }
  .editor,
  .viewport {
    width: 100%;
    height: 100%;
    position: relative;
  }
  .artwork-pick-hint {
    position: absolute;
    top: 8px;
    left: 50%;
    transform: translateX(-50%);
    max-width: calc(100% - 80px);
    width: max-content;
    pointer-events: none;
    padding: 4px 8px;
    border: 1px solid var(--vs-accent);
    border-radius: 6px;
    color: var(--vs-text);
    background: var(--vs-panel);
    text-align: center;
  }
  dialog h2 {
    font-size: 15px;
    margin: 0 0 8px;
  }
  .layers button {
    display: grid;
    grid-template-columns: 15px minmax(0, 1fr);
    align-items: center;
    gap: 7px;
    width: 100%;
    padding: 5px 6px 5px 20px;
    border: 0;
    border-radius: 6px;
    background: transparent;
    color: inherit;
    text-align: left;
  }
  .layers button span {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .layers button:hover {
    background: #ffffff10;
  }
  .document {
    display: flex;
    gap: 8px;
    min-width: 0;
    align-items: baseline;
    order: -1;
  }
  .document details {
    min-width: 0;
  }
  .filename {
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    color: var(--vs-text);
    font-weight: 600;
    cursor: pointer;
    list-style-position: inside;
    line-height: 24px;
  }
  .filename:focus-visible {
    outline: 2px solid var(--vs-accent);
    outline-offset: 2px;
  }
  .full-filename {
    position: absolute;
    inset-inline-start: 0;
    bottom: 100%;
    z-index: 1;
    max-width: min(100%, 36rem);
    padding: 8px 12px;
    border: 1px solid #ffffff24;
    background: var(--vs-panel);
    color: var(--vs-text);
    overflow-wrap: anywhere;
  }
  .dimensions {
    white-space: nowrap;
    font-variant-numeric: tabular-nums;
  }
  @container (width < 560px) {
    .document + .hints {
      display: none;
    }
  }
  .hints {
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    min-width: 0;
  }
  .zoom-controls {
    display: flex;
    gap: 5px;
    align-items: center;
    flex-shrink: 0;
  }
  .sample-menu {
    position: relative;
  }
  .samples {
    z-index: 1;
    position: absolute;
    top: 100%;
    left: 50%;
    transform: translateX(-50%);
    min-width: 126px;
    background: var(--vs-panel);
    border: 1px solid #ffffff24;
    border-radius: 8px;
    padding: 4px;
  }
  .samples button {
    display: block;
    text-align: left;
  }
  dl {
    margin: 0;
  }
  dl div {
    display: flex;
    justify-content: space-between;
    gap: 8px;
    margin-bottom: 4px;
  }
  dd {
    margin: 0;
    white-space: nowrap;
  }
  dialog {
    margin: auto;
    color: var(--vs-text);
    background: var(--vs-panel);
    border: 1px solid #ffffff40;
    border-radius: 12px;
    padding: 0 12px 12px;
    box-sizing: border-box;
    width: min(620px, calc(100% - 24px), calc(100cqw - 24px));
    max-width: none;
    max-height: 90%;
    font:
      14px system-ui,
      sans-serif;
    accent-color: var(--vs-accent);
    color-scheme: dark;
  }
  .editor {
    container-type: inline-size;
  }
  .settings-grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(245px, 100%), 1fr));
    gap: 20px;
    margin-bottom: 16px;
  }
  dialog :global(button) {
    border: 1px solid #ffffff40;
    border-radius: 6px;
    color: inherit;
    background: #ffffff0b;
    min-height: 34px;
    padding: 4px 9px;
    cursor: pointer;
    font: inherit;
    font-size: 13px;
  }
  dialog :global(button:disabled) {
    opacity: 0.5;
    cursor: default;
  }
  dialog :global(button:hover) {
    border-color: var(--vs-accent);
  }
  dialog :global(:focus-visible) {
    outline: 2px solid var(--vs-accent);
    outline-offset: 1px;
  }
  dialog header {
    position: sticky;
    top: 0;
    background: var(--vs-panel);
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 8px 0;
    margin-bottom: 14px;
    border-bottom: 1px solid #ffffff30;
    z-index: 1;
  }
  dialog h2,
  dialog h3 {
    margin: 0;
  }
  dialog label {
    display: block;
    margin: 14px 0;
  }
  dialog::backdrop {
    background: #0008;
  }
  @container (max-width: 800px) {
    .document {
      flex: 1 0 50%;
    }
  }
</style>
