<script lang="ts">
  import { untrack } from "svelte";
  import Icon from "../ui/Icon.svelte";
  import type { IconName } from "../ui/icons";
  import {
    bindSelection,
    selectionPaths,
    type ElementPath,
    type SnapshotSelection,
  } from "../document/selection";
  import {
    amendDocument,
    beginDraft,
    cancelDraft,
    commitDocument,
    commitDraft,
    updateDraft,
    visibleDocument,
    type DocumentSession,
    type DocumentSnapshot,
  } from "../document/session";
  import {
    artBox,
    curveText,
    dragCurve,
    elementCount,
    nodeAt,
    parseCurve,
    readSnapshot,
    snapshotSVG,
    splitCurve,
    type CurveSegment,
  } from "../document/svg";
  import {
    artworkHit,
    exactHitPath,
    client,
    difference,
    editable,
    graphics,
    inverse,
    isHidden,
    key,
    nearbyStroke,
    prefix,
    project,
    regenerate,
    render,
    rounded,
    svgNS,
    tags,
    type Point,
  } from "./scene";

  import {
    boxPoint,
    corners,
    pointList,
    resizeSpec,
    resizeCursor,
    resizeStops,
    rotateSpec,
  } from "./transform";
  import {
    artworkBounds,
    envelope,
    gridStep,
    layoutOffsets,
    prependTransform,
    snapPoint,
    translate,
    type LayoutOperation,
    type SelectionBounds,
  } from "./precision";

  import {
    moveAnchors,
    nearestSegment,
    nodeActions,
    nodeCommands,
    nodeOverlay,
    type NodeCommand,
  } from "./nodes";
  import { incoming, penAnchorLimit, penSegments, type PenAnchor } from "./pen";

  const nodeIcons = {
    corner: "angle",
    smooth: "spline",
    symmetric: "vector-bezier-2",
    midpoint: "git-commit-horizontal",
    delete: "point-off",
    toggle: "vector-triangle",
    reverse: "arrow-left-right",
    break: "scissors",
    join: "link",
  } satisfies Record<NodeCommand, IconName>;

  interface Props {
    session: DocumentSession;
    selection?: SnapshotSelection | null;
    /** Output: the selection's geometry box in user units from the artboard corner. */
    bounds?: SelectionBounds | null;
    tool?: "select" | "node" | "hand" | "rect" | "ellipse" | "pen";
    grid?: boolean;
    snapToGrid?: boolean;
    artboard?: boolean;
    leftInset?: number;
    rightInset?: number;
    topInset?: number;
    zoom?: number;
    nodeControls?: boolean;
    repeatGhosts?: readonly ElementPath[];
    constrain?: boolean;
    shortcuts?: boolean;
    /** The host prevented this keydown only to hand it to the editor. */
    hostYieldedKey?: (event: KeyboardEvent) => boolean;
    showPenHints?: boolean;
    temporaryPan?: boolean;
    report?: (message: string) => void;
    onPickArtwork?: (graphic: SVGSVGElement, point: Point) => void;
    onContextTarget?: (
      path: ElementPath,
      stage: HTMLElement,
      event: MouseEvent,
      exactPath?: ElementPath,
    ) => void;
  }
  let {
    session = $bindable(),
    selection = $bindable(null),
    bounds = $bindable(null),
    tool = $bindable("select"),
    grid = true,
    snapToGrid = false,
    artboard = true,
    leftInset = 0,
    rightInset = 0,
    topInset = 0,
    zoom = $bindable(1),
    nodeControls = true,
    repeatGhosts = [],
    constrain = false,
    shortcuts = true,
    hostYieldedKey = () => false,
    showPenHints = true,
    temporaryPan = false,
    report = () => {},
    onPickArtwork,
    onContextTarget,
  }: Props = $props();
  let stage: HTMLDivElement;
  let graphic: SVGSVGElement;
  let overlay: SVGSVGElement;
  let measureGraphic = $state<SVGSVGElement>();
  let lastVisible: DocumentSnapshot | undefined;
  let pivot = $state.raw<{
    snapshot: DocumentSnapshot;
    path: string;
    point: Point;
  } | null>(null);
  let fixed = $state.raw<Point | null>(null);
  let snapGuide = $state.raw<Point | null>(null);
  let gridMap = $state.raw<DOMMatrixReadOnly | null>(null);
  const guidePoint = $derived(
    gridMap && snapGuide && project(gridMap, snapGuide),
  );
  const instanceId = $props.id();
  const gridId = `pyrakmon-${instanceId}-snap-grid`;
  const artworkScope = `pyrakmon-${instanceId}`;
  type BoxOverlay = {
    outlines: { path: string; points: string }[];
    pivot: Point | null;
    rotate: Point | null;
    top: Point | null;
    handles: { p: Point; ix: number; iy: number; cursor: string }[];
  };
  let active = $state.raw<{
    snapshot: DocumentSnapshot;
    path: string;
    indices: readonly number[];
  } | null>(null);
  let handles = $state.raw<ReturnType<typeof nodeOverlay> | null>(null);
  const committedArt = $derived(readSnapshot(session.committed));
  const selected: readonly ElementPath[] = $derived(
    selection
      ? normalizeSelection(
          committedArt,
          selectionPaths(session.committed, selection) ?? [],
        )
      : [],
  );
  const nodePath = $derived(
    selected.length === 1 && selected[0].length ? selected[0] : null,
  );
  const activeIndices = $derived(
    nodePath &&
      active?.snapshot === session.committed &&
      active.path === key(nodePath)
      ? active.indices
      : [],
  );
  const activeIndex = $derived(activeIndices.at(-1) ?? -1);
  const nodeData = $derived.by(() => {
    const n = nodePath ? nodeAt(art, nodePath) : null;
    if (tool !== "node" || n?.localName !== "path")
      return {
        curve: null,
        unfilled: false,
        issue: "Select an SVG path or click one inside a group",
      };
    try {
      let fill: string | undefined;
      for (let layer: Element | null = n; layer; layer = layer.parentElement) {
        const value = layer.getAttribute("fill")?.trim().toLowerCase();
        if (value && value !== "inherit") {
          fill = value;
          break;
        }
      }
      return {
        curve: parseCurve(n.getAttribute("d") ?? ""),
        unfilled: fill === "none",
        issue: "",
      };
    } catch (error) {
      return {
        curve: null,
        unfilled: false,
        issue: error instanceof Error ? error.message : String(error),
      };
    }
  });
  const actions = $derived(
    nodeData.curve
      ? nodeActions(nodeData.curve, activeIndices, nodeData.unfilled)
      : null,
  );
  let boxes = $state.raw<BoxOverlay | null>(null);
  let pen = $state.raw<{
    base: DocumentSnapshot;
    anchors: readonly PenAnchor[];
  } | null>(null);
  let penMap = $state.raw<DOMMatrix | null>(null);
  const penCurve = $derived(penSegments(pen?.anchors ?? []));
  const penOverlay = $derived.by(() => {
    const map = penMap;
    if (!map || !pen) return null;
    const last = pen.anchors.at(-1);
    return {
      transform: `matrix(${map.a} ${map.b} ${map.c} ${map.d} ${map.e} ${map.f})`,
      anchors: pen.anchors.map(({ point }) => project(map, point)),
      tangent: last?.outgoing
        ? { a: project(map, incoming(last)), b: project(map, last.outgoing) }
        : null,
    };
  });
  let width = $state(0),
    height = $state(0);
  let space = $state(false),
    panning = $state(false);
  type MarqueeHits =
    | { kind: "objects"; hits: readonly ElementPath[] }
    | { kind: "nodes"; hits: readonly number[] };
  type Marquee = { a: Point; b: Point; crossing: boolean } & MarqueeHits;
  let marquee = $state.raw<Marquee | null>(null);
  const shownIndices = $derived(
    marquee?.kind === "nodes" ? marquee.hits : activeIndices,
  );
  let pan = $state<Point>({ x: 0, y: 0 });
  const gutterLeft = $derived(width >= 650 ? leftInset : 0);
  const gutterRight = $derived(width >= 650 ? rightInset : 0);
  const centerX = $derived((width + gutterLeft - gutterRight) / 2);
  const centerY = $derived((height + topInset) / 2);
  const visible = $derived(visibleDocument(session));
  const measureRepeat = $derived(foreignDraft() && repeatGhosts.length > 0);
  const art = $derived(readSnapshot(visible));
  const [artX, artY, artWidth, artHeight] = $derived(artBox(art));
  const scale = $derived(
    Math.min(
      Math.max(1, width - gutterLeft - gutterRight - 72) / artWidth,
      Math.max(1, height - topInset - 72) / artHeight,
    ) * zoom,
  );
  const remembered = new WeakMap<DocumentSnapshot, SnapshotSelection>();

  type Update = (e: PointerEvent) => void;
  interface Gesture {
    id: number;
    base: DocumentSnapshot;
    observedToken?: symbol;
    token?: symbol;
    paths?: readonly ElementPath[];
    update: Update;
    mode: Props["tool"];
    observedSelection?: SnapshotSelection | null;
    revert?: () => void;
    done?: () => void;
    modifiers?: (event: KeyboardEvent) => void;
  }
  let gesture: Gesture | null = null;

  $effect(() => {
    if (!graphic || !overlay) return;
    if (lastVisible !== visible) {
      render(graphic, art, artworkScope);
      lastVisible = visible;
    }
    // Inspector ghosts annotate the rendered draft only. Do not copy their state into SVG.
    for (const node of graphic.querySelectorAll("[data-pyrakmon-ghost]"))
      node.removeAttribute("data-pyrakmon-ghost");
    if (foreignDraft())
      for (const path of repeatGhosts)
        if (path.length)
          nodeAt(graphic, path)?.setAttribute("data-pyrakmon-ghost", "");
  });
  $effect(() => {
    if (measureRepeat && measureGraphic) {
      // Keep the committed bounds at the same CTM without fading/hiding live DOM
      // during pointer input. The measurement clone has no interactive IDs.
      const clean = committedArt.cloneNode(true) as SVGSVGElement;
      clean.removeAttribute("id");
      for (const node of clean.querySelectorAll("[id]"))
        node.removeAttribute("id");
      render(measureGraphic, clean, artworkScope);
    }
  });
  $effect(() => {
    if (!graphic || !overlay) return;
    // Viewport and visible geometry can change without altering selection paths.
    void [visible, scale, pan, centerX, centerY, width, height];
    bounds = measureSelection();
    const m = inverse(overlay);
    const artworkMatrix = snapToGrid && graphic.getScreenCTM();
    gridMap = m && artworkMatrix ? m.multiply(artworkMatrix) : null;
    const locked = foreignDraft();
    const rootMap = tool === "pen" ? graphic.getScreenCTM() : null;
    penMap = rootMap && m ? m.multiply(rootMap) : null;
    boxes =
      m && tool === "select" && (!locked || marquee)
        ? selectionOverlay(
            m,
            marquee?.kind === "objects" ? marquee.hits : selected,
            !marquee,
            boundsArtwork(),
          )
        : null;
    const map =
      m && nodePath && nodeData.curve && !locked
        ? graphics(graphic, nodePath)?.getScreenCTM()
        : null;
    handles =
      m && map && nodeData.curve
        ? nodeOverlay(
            nodeData.curve,
            m.multiply(map),
            marquee ? [] : activeIndices,
          )
        : null;
  });
  function measureSelection(): SelectionBounds | null {
    if (!selected.length || selected.some((path) => !path.length)) return null;
    const measured = artworkBounds(boundsArtwork(), selected);
    if (!measured) return null;
    const { left, top, right, bottom } = envelope(measured);
    return {
      x: left - artX,
      y: top - artY,
      width: right - left,
      height: bottom - top,
    };
  }
  function foreignDraft() {
    return !!session.draft && session.draft.token !== gesture?.token;
  }
  function boundsArtwork() {
    return measureRepeat && measureGraphic ? measureGraphic : graphic;
  }
  function rotationOrigin(path: ElementPath, b: DOMRect) {
    return pivot?.snapshot === session.committed && pivot.path === key(path)
      ? pivot.point
      : boxPoint(b, 0.5, 0.5);
  }
  function selectionOverlay(
    m: DOMMatrix,
    paths: readonly ElementPath[],
    showHandles: boolean,
    source: SVGSVGElement,
  ): BoxOverlay {
    const view: BoxOverlay = {
      outlines: [],
      handles: [],
      pivot: null,
      rotate: null,
      top: null,
    };
    for (const path of paths) {
      if (!path.length) continue;
      const n = graphics(source, path),
        screen = n?.getScreenCTM();
      if (!n || !screen || !inverse(n)) continue;
      const map = m.multiply(screen),
        b = n.getBBox();
      if (!b.width && !b.height) continue;
      view.outlines.push({
        path: key(path),
        points: pointList(corners(b, map)),
      });
      if (!showHandles || paths.length !== 1) continue;
      const top = project(map, boxPoint(b, 0.5, 0)),
        center = project(map, boxPoint(b, 0.5, 0.5));
      const delta = difference(top, center),
        l = Math.hypot(delta.x, delta.y);
      view.top = top;
      view.rotate = l
        ? { x: top.x + (20 * delta.x) / l, y: top.y + (20 * delta.y) / l }
        : { x: top.x, y: top.y - 20 };
      view.pivot = project(map, fixed ?? rotationOrigin(path, b));
      for (const [ix, iy] of resizeStops) {
        if ((!b.width && ix !== 0.5) || (!b.height && iy !== 0.5)) continue;
        view.handles.push({
          ix,
          iy,
          p: project(map, boxPoint(b, ix, iy)),
          cursor: resizeCursor(map, ix, iy),
        });
      }
    }
    return view;
  }
  export function resetPivot() {
    if (!gesture) pivot = null;
  }
  $effect(() => {
    const base = session.committed;
    const token = session.draft?.token;
    const mode = tool;
    const currentSelection = selection;
    untrack(() => {
      if (
        gesture &&
        (gesture.base !== base ||
          token !== gesture.observedToken ||
          (gesture.observedSelection !== undefined &&
            gesture.observedSelection !== currentSelection) ||
          mode !== gesture.mode)
      )
        finish(false);
      if (pen && (pen.base !== base || token || mode !== "pen")) pen = null;
      if (currentSelection && currentSelection.snapshot !== base)
        selection = remembered.get(base) ?? null;
      if (selection?.snapshot === base) remembered.set(base, selection);
    });
  });
  $effect(() => () => finish(false));

  export function fit() {
    if (!gesture) {
      zoom = 1;
      pan = { x: 0, y: 0 };
    }
  }
  export function zoomBy(factor: number, anchor?: Point) {
    if (gesture || !Number.isFinite(factor) || factor <= 0) return;
    const next = Math.min(20, Math.max(0.05, zoom * factor));
    const center = anchor ? stagePoint(anchor) : { x: centerX, y: centerY };
    const ratio = next / zoom;
    pan = {
      x: (pan.x + centerX - center.x) * ratio + center.x - centerX,
      y: (pan.y + centerY - center.y) * ratio + center.y - centerY,
    };
    zoom = next;
  }
  function stagePoint(p: Point) {
    const rect = stage.getBoundingClientRect();
    return {
      x: ((p.x - rect.left) * width) / (rect.width || 1),
      y: ((p.y - rect.top) * height) / (rect.height || 1),
    };
  }
  function wheel(e: WheelEvent) {
    e.preventDefault();
    if (gesture) return;
    const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? height : 1;
    if (e.ctrlKey || e.metaKey)
      zoomBy(
        Math.exp(Math.min(20, Math.max(-20, -e.deltaY * unit * 0.008))),
        client(e),
      );
    else
      pan = {
        x: pan.x - (e.shiftKey ? e.deltaY : e.deltaX) * unit,
        y: pan.y - (e.shiftKey ? 0 : e.deltaY) * unit,
      };
  }
  $effect(() => {
    stage?.addEventListener("wheel", wheel, { passive: false });
    const node = stage;
    return () => node?.removeEventListener("wheel", wheel);
  });
  export function focus() {
    stage?.focus({ preventScroll: true });
  }
  export function select(paths: readonly ElementPath[]) {
    if (gesture) finish(false);
    setSelection(normalizeSelection(committedArt, paths));
  }
  function normalizeSelection(
    root: SVGSVGElement,
    paths: readonly ElementPath[],
  ) {
    const resolved = paths.filter(
      (path) => !path.length || editable(root, path),
    );
    const distinct = resolved.filter(
      (path, i) =>
        !resolved.some(
          (parent, j) =>
            (parent.length < path.length || j < i) && prefix(parent, path),
        ),
    );
    return distinct;
  }
  function setSelection(paths: readonly ElementPath[]) {
    nudged = null;
    if (paths.length !== 1 || (active && active.path !== key(paths[0])))
      active = null;
    if (paths.length !== 1 || (pivot && pivot.path !== key(paths[0])))
      pivot = null;
    selection = bindSelection(session.committed, paths);
    remembered.set(session.committed, selection);
  }
  /** Last nudge result. A run of nudges on one selection is a single undo step. */
  let nudged: {
    snapshot: DocumentSnapshot;
    selection: SnapshotSelection | null;
  } | null = null;
  function commitNudge(root: SVGSVGElement, restore: () => void) {
    const next = snapshotSVG(session.committed.name, root);
    const before = session.history.at(-1);
    session =
      nudged?.snapshot === session.committed &&
      nudged.selection === selection &&
      session.history.length
        ? amendDocument(session, next)
        : commitDocument(session, next);
    // Nudged back to the start: that step is gone, so the next one is new.
    const undone = !session.history.length || session.committed === before;
    restore();
    nudged = undone ? null : { snapshot: session.committed, selection };
  }
  /** Move the selection along the document axes, in SVG user units. */
  export function nudge(dx: number, dy: number) {
    if (tool === "node") return nudgeNode(dx, dy);
    const paths = selected.filter((path) => !isHidden(committedArt, path));
    const kept = selected;
    if (
      gesture ||
      session.draft ||
      tool !== "select" ||
      !paths.length ||
      paths.some((path) => !path.length)
    )
      return false;
    const root = readSnapshot(session.committed);
    if (!movePaths(root, paths, () => ({ x: dx, y: dy }))) return false;
    commitNudge(root, () => setSelection(kept));
    return true;
  }
  export function selectAll() {
    if (gesture || session.draft) return false;
    if (tool === "node" && nodePath && handles?.anchors.length) {
      selectAnchors(
        nodePath,
        handles.anchors.map(({ index }) => index),
      );
      return true;
    }
    const paths = Array.from(committedArt.children, (_, i) => [i]).filter(
      (path) => editable(committedArt, path) && !isHidden(committedArt, path),
    );
    if (!paths.length) return false;
    if (tool !== "select") tool = "select";
    setSelection(paths);
    return true;
  }
  /** Translate each path by a document-space offset. `null` means unmeasurable. */
  function movePaths(
    root: SVGSVGElement,
    paths: readonly ElementPath[],
    offset: (index: number) => Point,
  ) {
    const toScreen = graphic.getScreenCTM();
    // Hidden artwork has no measurable coordinates, and nobody sees it move.
    if (!toScreen || paths.some((path) => isHidden(root, path))) return null;
    let changed = false;
    for (const [i, path] of paths.entries()) {
      const fromScreen = inverse(graphics(graphic, path.slice(0, -1)));
      if (!fromScreen) return null;
      const map = fromScreen.multiply(toScreen);
      changed =
        translate(
          root,
          path,
          difference(project(map, offset(i)), project(map, { x: 0, y: 0 })),
        ) || changed;
    }
    if (changed) regenerate(root, paths);
    return changed;
  }
  /** Apply one document-space transform to the selection, in one undo step. */
  export function transformSelection(map: DOMMatrixReadOnly) {
    if (gesture || session.draft) return "Finish the current edit first.";
    const toScreen = graphic.getScreenCTM();
    const paths = selected;
    if (!toScreen || !paths.length || paths.some((path) => !path.length))
      return "Select objects to transform.";
    const root = readSnapshot(session.committed);
    if (paths.some((path) => isHidden(root, path)))
      return "Show the hidden objects first.";
    let changed = false;
    for (const path of paths) {
      const fromScreen = inverse(graphics(graphic, path.slice(0, -1)));
      if (!fromScreen)
        return "Cannot transform objects in a collapsed coordinate system.";
      // Chromium's CTMs are SVGMatrix objects, which can't multiply a DOMMatrix.
      const { a, b, c, d, e, f } = fromScreen.multiply(toScreen);
      const toParent = new DOMMatrix([a, b, c, d, e, f]);
      changed =
        prependTransform(
          root,
          path,
          toParent.multiply(map).multiply(toParent.inverse()),
        ) || changed;
    }
    if (!changed) return null;
    regenerate(root, paths);
    session = commitDocument(
      session,
      snapshotSVG(session.committed.name, root),
    );
    setSelection(paths);
    return null;
  }
  export function isGestureActive() {
    return gesture !== null;
  }
  export function arrange(operation: LayoutOperation) {
    if (gesture || session.draft) return "Finish the current edit first.";
    const minimum =
      operation === "horizontal" || operation === "vertical" ? 3 : 2;
    if (selected.length < minimum || selected.some((path) => !path.length))
      return `Select at least ${minimum} objects.`;
    const boxes = artworkBounds(graphic, selected);
    if (!boxes) return "Could not measure the selected artwork.";
    const offsets = layoutOffsets(boxes, operation);
    if (!offsets)
      return "Not enough room for equal gaps between the outer objects.";
    const root = readSnapshot(session.committed);
    const paths = selected;
    const changed = movePaths(root, paths, (i) => offsets[i]);
    if (changed === null)
      return "Cannot arrange objects in a collapsed coordinate system.";
    if (!changed) return "The selection is already arranged.";
    session = commitDocument(
      session,
      snapshotSVG(session.committed.name, root),
    );
    setSelection(paths);
    return null;
  }
  export function cancel() {
    if (!gesture && !pen) return false;
    finish(false);
    pen = null;
    return true;
  }
  function begin(
    e: PointerEvent,
    draft: boolean,
    update: Update,
    extra: Partial<Gesture> = {},
  ) {
    if (draft && session.draft) return;
    stage.setPointerCapture(e.pointerId);
    const g: Gesture = {
      id: e.pointerId,
      base: session.committed,
      observedToken: session.draft?.token,
      mode: tool,
      update,
      ...extra,
    };
    gesture = g;
    if (draft) {
      const next = beginDraft(session);
      g.observedToken = g.token = next.draft.token;
      session = next;
    }
  }
  function preview(edit?: (root: SVGSVGElement) => void) {
    const g = gesture;
    if (!g?.token || g.token !== session.draft?.token) return;
    let candidate = g.base;
    if (edit) {
      const root = readSnapshot(g.base);
      edit(root);
      candidate = snapshotSVG(g.base.name, root);
    }
    session = updateDraft(session, g.token, candidate);
  }
  function finish(commit: boolean) {
    const g = gesture;
    if (!g) return;
    gesture = null;
    fixed = null;
    snapGuide = null;
    if (stage?.hasPointerCapture(g.id)) stage.releasePointerCapture(g.id);
    if (g.token && session.draft?.token === g.token) {
      session = commit
        ? commitDraft(session, g.token)
        : cancelDraft(session, g.token);
      if (commit && g.paths) {
        if (active?.snapshot === g.base)
          active = { ...active, snapshot: session.committed };
        if (pivot?.snapshot === g.base)
          pivot = { ...pivot, snapshot: session.committed };
        setSelection(g.paths);
      }
    }
    if (commit) g.done?.();
    else g.revert?.();
  }
  function update(e: PointerEvent) {
    if (gesture?.id !== e.pointerId) return;
    if (
      session.committed !== gesture.base ||
      gesture.observedToken !== session.draft?.token
    ) {
      finish(false);
      return;
    }
    try {
      gesture.update(e);
    } catch (error) {
      finish(false);
      report(error instanceof Error ? error.message : String(error));
    }
  }
  function release(e: PointerEvent) {
    if (gesture?.id !== e.pointerId) return;
    if (!stage.hasPointerCapture(e.pointerId)) {
      finish(false);
      return;
    }
    update(e);
    finish(true);
  }
  function lost(e: PointerEvent) {
    if (gesture?.id === e.pointerId) finish(false);
  }
  function down(e: PointerEvent) {
    if (gesture || (e.button !== 0 && e.button !== 1)) return;
    e.preventDefault();
    focus();
    if (onPickArtwork && e.button === 0) {
      if (e.isPrimary) onPickArtwork(graphic, client(e));
      return;
    }
    if (e.button === 1 || tool === "hand") {
      startPan(e);
      return;
    }
    if (space || temporaryPan) {
      const objects = selected.filter(
        (path) => path.length && !isHidden(committedArt, path),
      );
      if (tool === "pen" || !objects.length) startPan(e);
      else if (!session.draft) startMove(e, objects);
      return;
    }
    if (session.draft) {
      if (
        tool === "select" &&
        repeatGhosts.length &&
        !artworkHit(graphic, client(e), false)
      )
        startMarquee(e);
      return;
    }
    if (tool === "rect" || tool === "ellipse") {
      startDraw(e, tool);
      return;
    }
    if (tool === "pen") {
      startPen(e);
      return;
    }
    const handle =
      e.target instanceof Element
        ? e.target.closest<SVGElement>("[data-handle]")
        : null;
    if (handle && !(tool === "select" && e.altKey)) {
      if (tool === "select") startTransform(e, handle);
      if (tool === "node") startNode(e, handle);
      return;
    }
    const pick = artworkHit(graphic, client(e), tool === "node" || e.altKey);
    if (!pick) {
      if (tool === "select") startMarquee(e);
      else if (tool === "node" && nodePath && nodeData.curve)
        startNodeMarquee(e, nodePath, nodeData.curve);
      else setSelection([]);
      return;
    }
    const { path: hit, leaf } = pick;
    if (e.shiftKey && tool === "select") {
      const existing = selected.find((path) => prefix(path, hit));
      if (existing) {
        const remaining = selected.filter(
          (path) => key(path) !== key(existing),
        );
        startMove(e, selected, undefined, () => select(remaining));
      } else {
        select([...selected.filter((path) => path.length), hit]);
        startMove(e, selected);
      }
      return;
    }
    if (tool === "node") {
      if (!nodePath || key(nodePath) !== key(hit)) select([hit]);
      else if (e.shiftKey && nodeData.curve)
        startNodeMarquee(e, nodePath, nodeData.curve);
      if ("replica" in pick)
        report("Editing the linked seed. Changes update every copy.");
      return;
    }
    const current = selected.length === 1 ? selected[0] : null;
    if (
      !e.altKey &&
      !("replica" in pick) &&
      current?.length &&
      prefix(current, leaf) &&
      editable(graphic, leaf)
    ) {
      // Landing on a selected group can either move it or drill in. Keep
      // the group until release so a drag still transforms the entire group.
      startMove(e, selected, leaf);
      return;
    }
    if (!selected.some((path) => key(path) === key(hit))) select([hit]);
    startMove(e, selected, hit);
  }
  function selectAnchors(path: ElementPath, indices: readonly number[]) {
    nudged = null;
    active = { snapshot: session.committed, path: key(path), indices };
  }
  function startNode(e: PointerEvent, handle: SVGElement) {
    const path = nodePath,
      curve = nodeData.curve;
    if (!path || !curve) return;
    const m = inverse(graphics(graphic, path));
    if (!m) return;
    const index = Number(handle.dataset.index),
      slot = Number(handle.dataset.slot);
    const segment = curve[index];
    if (
      !segment ||
      !Number.isInteger(slot) ||
      slot < 0 ||
      slot + 1 >= segment.v.length
    )
      return;
    const p = client(e),
      start = project(m, p),
      previous = active;
    const anchorHit = handle.dataset.handle === "anchor";
    if (anchorHit && e.shiftKey) {
      selectAnchors(
        path,
        activeIndices.includes(index)
          ? activeIndices.filter((i) => i !== index)
          : [...activeIndices, index],
      );
      return;
    }
    const indices = activeIndices.includes(index) ? activeIndices : [index];
    if (anchorHit) selectAnchors(path, indices);
    let moved = false;
    begin(
      e,
      true,
      (event) => {
        const q = client(event);
        moved = Math.hypot(q.x - p.x, q.y - p.y) >= 1;
        if (!moved) {
          preview();
          return;
        }
        const d = difference(project(m, q), start);
        const next = anchorHit
          ? moveAnchors(curve, indices, { x: rounded(d.x), y: rounded(d.y) })
          : dragCurve(
              curve,
              { index, slot },
              rounded(segment.v[slot] + d.x),
              rounded(segment.v[slot + 1] + d.y),
            );
        preview((root) => writeCurve(root, path, next));
      },
      {
        paths: [path],
        done: () => {
          if (anchorHit && !moved) selectAnchors(path, [index]);
        },
        revert: () => {
          active = previous;
        },
      },
    );
  }
  function writeCurve(
    root: SVGSVGElement,
    path: ElementPath,
    curve: readonly CurveSegment[],
  ) {
    if (curve.some((s) => s.v.some((v) => !Number.isFinite(v))))
      throw Error("Curve coordinates are outside the editable range.");
    nodeAt(root, path)?.setAttribute("d", curveText(curve));
    regenerate(root, [path]);
  }
  function editNode(
    path: ElementPath,
    next: readonly CurveSegment[],
    indices: readonly number[],
  ) {
    const before = session.committed,
      root = readSnapshot(before);
    writeCurve(root, path, next);
    session = commitDocument(session, snapshotSVG(before.name, root));
    setSelection([path]);
    selectAnchors(path, indices);
  }
  export function nodeCommand(cmd: NodeCommand) {
    if (
      gesture ||
      session.draft ||
      tool !== "node" ||
      !nodePath ||
      !nodeData.curve ||
      !actions?.allowed[cmd]
    )
      return false;
    try {
      editNode(nodePath, ...actions.edit(cmd));
      return true;
    } catch (error) {
      report(error instanceof Error ? error.message : String(error));
      return false;
    }
  }
  function nudgeNode(dx: number, dy: number) {
    const path = nodePath,
      curve = nodeData.curve;
    if (
      gesture ||
      session.draft ||
      !path ||
      !curve ||
      !activeIndices.length ||
      !Number.isFinite(dx) ||
      !Number.isFinite(dy)
    )
      return false;
    try {
      const indices = activeIndices,
        root = readSnapshot(session.committed);
      writeCurve(root, path, moveAnchors(curve, indices, { x: dx, y: dy }));
      commitNudge(root, () => {
        setSelection([path]);
        selectAnchors(path, indices);
      });
      return true;
    } catch (error) {
      report(error instanceof Error ? error.message : String(error));
      return false;
    }
  }
  function insertAtPointer(event: MouseEvent) {
    if (
      gesture ||
      session.draft ||
      tool !== "node" ||
      !nodePath ||
      !nodeData.curve ||
      (event.target instanceof Element && event.target.closest("[data-handle]"))
    )
      return;
    const pick = artworkHit(graphic, client(event), true);
    const hit = pick?.path,
      m = pick?.element.getScreenCTM();
    if (!hit || key(hit) !== key(nodePath) || !m) return;
    try {
      const match = nearestSegment(nodeData.curve, m, client(event));
      if (!match) {
        report(
          "Double-click a line or Bézier segment away from its endpoints.",
        );
        return;
      }
      editNode(nodePath, splitCurve(nodeData.curve, match.index, match.t), [
        match.index,
      ]);
    } catch (error) {
      report(error instanceof Error ? error.message : String(error));
    }
  }
  export function navigate(direction: -1 | 1, objectsOnly = false) {
    if (gesture || session.draft) return false;
    function step<T>(items: readonly T[], i: number) {
      return items[
        i < 0
          ? direction > 0
            ? 0
            : items.length - 1
          : (i + direction + items.length) % items.length
      ];
    }
    if (
      !objectsOnly &&
      tool === "node" &&
      nodePath &&
      handles?.anchors.length
    ) {
      const a = step(
        handles.anchors,
        handles.anchors.findIndex((h) => h.index === activeIndex),
      );
      selectAnchors(nodePath, [a.index]);
      focus();
      return true;
    }
    const paths: ElementPath[] = [];
    function walk(node: Element, path: ElementPath) {
      if (path.length && !tags.has(node.localName)) return;
      if (path.length) paths.push(path);
      if (node.hasAttribute("data-vs-mandala")) {
        const seed = node.children[0]?.children[0];
        if (seed) walk(seed, [...path, 0, 0]);
      } else
        Array.from(node.children).forEach((child, i) =>
          walk(child, [...path, i]),
        );
    }
    walk(art, []);
    if (!paths.length) return false;
    select([
      step(
        paths,
        paths.findIndex(
          (path) => selected.length === 1 && key(path) === key(selected[0]),
        ),
      ),
    ]);
    focus();
    return true;
  }
  function startTransform(e: PointerEvent, handle: SVGElement) {
    const path = selected.length === 1 ? selected[0] : null;
    if (!path?.length) return;
    const node = graphics(graphic, path);
    if (!node) return;
    const p = client(e),
      origin = rotationOrigin(path, node.getBBox());
    if (handle.dataset.handle === "pivot") {
      const m = inverse(node);
      if (!m) return;
      const start = project(m, p),
        before = pivot;
      begin(
        e,
        false,
        (event) => {
          const d = difference(project(m, client(event)), start);
          pivot =
            d.x || d.y
              ? {
                  snapshot: session.committed,
                  path: key(path),
                  point: { x: origin.x + d.x, y: origin.y + d.y },
                }
              : before;
        },
        {
          revert: () => {
            pivot = before;
          },
        },
      );
      return;
    }
    const resize =
      handle.dataset.handle === "resize"
        ? resizeSpec(
            node,
            p,
            Number(handle.dataset.ix),
            Number(handle.dataset.iy),
          )
        : null;
    const spec =
      handle.dataset.handle === "rotate" ? rotateSpec(node, p, origin) : resize;
    if (!spec) return;
    begin(
      e,
      true,
      (event) => {
        const q = client(event);
        const center = event.ctrlKey || event.metaKey;
        if (resize) fixed = resize.anchor(center);
        const value =
          Math.hypot(q.x - p.x, q.y - p.y) >= 1
            ? spec.value(q, event.shiftKey || constrain, center)
            : null;
        preview(
          value
            ? (root) => {
                nodeAt(root, path)?.setAttribute("transform", value);
                regenerate(root, [path]);
              }
            : undefined,
        );
      },
      { paths: [path] },
    );
    fixed = resize?.anchor(e.ctrlKey || e.metaKey) ?? null;
  }
  function startPan(e: PointerEvent) {
    const start = stagePoint(client(e)),
      before = { ...pan };
    begin(
      e,
      false,
      (event) => {
        const delta = difference(stagePoint(client(event)), start);
        pan = { x: before.x + delta.x, y: before.y + delta.y };
      },
      {
        done: () => {
          panning = false;
        },
        revert: () => {
          panning = false;
          pan = before;
        },
      },
    );
    panning = true;
  }
  type Rect = Pick<DOMRect, "left" | "right" | "top" | "bottom">;
  function captureMarquee(
    e: PointerEvent,
    pick: (rect: Rect, crossing: boolean) => MarqueeHits,
    selectHits: (pending: Marquee | null) => void,
  ) {
    const start = client(e);
    begin(
      e,
      false,
      (event) => {
        const last = client(event);
        if (Math.hypot(last.x - start.x, last.y - start.y) < 3) {
          marquee = null;
          return;
        }
        const crossing = last.x < start.x;
        const rect = {
          left: Math.min(start.x, last.x),
          right: Math.max(start.x, last.x),
          top: Math.min(start.y, last.y),
          bottom: Math.max(start.y, last.y),
        };
        marquee = {
          ...pick(rect, crossing),
          a: stagePoint(start),
          b: stagePoint(last),
          crossing,
        };
      },
      {
        observedSelection: selection,
        revert: () => {
          marquee = null;
        },
        done: () => {
          const pending = marquee;
          marquee = null;
          if (pending || !e.shiftKey) selectHits(pending);
        },
      },
    );
  }
  function startMarquee(e: PointerEvent) {
    const previous = e.shiftKey ? selected.filter((path) => path.length) : [];
    captureMarquee(
      e,
      ({ left, top, right, bottom }, crossing) => {
        const artwork = boundsArtwork();
        function pick(
          node: Element,
          path: ElementPath,
          insideSeed = false,
        ): ElementPath[] {
          if (!tags.has(node.localName)) return [];
          const n = graphics(artwork, path);
          if (!n || !inverse(n)) return [];
          const r = n.getBoundingClientRect();
          if (!r.width && !r.height) return [];
          const contained =
            r.left >= left &&
            r.right <= right &&
            r.top >= top &&
            r.bottom <= bottom;
          const intersects =
            r.right >= left &&
            r.left <= right &&
            r.bottom >= top &&
            r.top <= bottom;
          if (!intersects) return [];

          // A complete linked pattern can be selected as a group. A partial
          // marquee tests only editable seed artwork, never faded replicas.
          if (node.hasAttribute("data-vs-mandala")) {
            if (contained) return [path];
            const seed = node.firstElementChild;
            return seed ? pick(seed, [...path, 0], true) : [];
          }
          if (insideSeed && node.localName === "g") {
            if (contained && !node.hasAttribute("data-vs-instance"))
              return [path];
            return Array.from(node.children).flatMap((child, i) =>
              pick(child, [...path, i], true),
            );
          }
          return contained || crossing ? [path] : [];
        }
        const hits = Array.from(committedArt.children).flatMap((node, i) =>
          pick(node, [i]),
        );
        return {
          kind: "objects",
          hits: normalizeSelection(committedArt, [...previous, ...hits]),
        };
      },
      (pending) => {
        if (pending?.kind === "objects") {
          setSelection(pending.hits);
          return;
        }
        const leaf = nearbyStroke(graphic, client(e));
        const current = selected.length === 1 ? selected[0] : null;
        select(
          leaf
            ? [
                e.altKey || (current?.length && prefix(current, leaf))
                  ? leaf
                  : leaf.slice(0, 1),
              ]
            : [],
        );
      },
    );
  }
  function startNodeMarquee(
    e: PointerEvent,
    path: ElementPath,
    curve: readonly CurveSegment[],
  ) {
    const map = graphics(graphic, path)?.getScreenCTM();
    if (!map) return;
    const { anchors } = nodeOverlay(curve, map);
    const previous = e.shiftKey ? activeIndices : [];
    captureMarquee(
      e,
      ({ left, top, right, bottom }) => {
        const hits = anchors
          .filter(
            ({ p }) =>
              p.x >= left && p.x <= right && p.y >= top && p.y <= bottom,
          )
          .map(({ index }) => index);
        return { kind: "nodes", hits: [...new Set([...previous, ...hits])] };
      },
      (pending) =>
        selectAnchors(path, pending?.kind === "nodes" ? pending.hits : []),
    );
  }
  function startPen(e: PointerEvent) {
    const before = pen;
    const anchors = before?.anchors ?? [];
    const start = client(e);
    const screen = graphic.getScreenCTM();
    const m = inverse(graphic);
    if (!screen || !m) return;
    const moved = (event: PointerEvent) =>
      Math.hypot(event.clientX - start.x, event.clientY - start.y) >= 3;
    if (anchors.length >= 2) {
      const first = project(screen, anchors[0].point);
      if (Math.hypot(first.x - start.x, first.y - start.y) <= 8) {
        let close = true;
        begin(
          e,
          false,
          (event) => {
            close = !moved(event);
          },
          {
            done: () => {
              if (close) finishPen(true);
            },
          },
        );
        return;
      }
    }
    if (!before && elementCount(graphic) >= 1500) {
      report("This editor supports up to 1,500 elements.");
      return;
    }
    if (anchors.length >= penAnchorLimit) {
      report("Pen anchor limit reached. Finish or close this path.");
      return;
    }
    const base = session.committed;
    const toArtwork = (p: Point) => {
      const { x, y } = project(m, p);
      return { x: rounded(x), y: rounded(y) };
    };
    const point = toArtwork(start);
    const updateAnchor = (event: PointerEvent) => {
      const outgoing = moved(event) ? toArtwork(client(event)) : undefined;
      pen = { base, anchors: [...anchors, { point, outgoing }] };
    };
    begin(e, false, updateAnchor, {
      revert: () => {
        pen = before;
      },
    });
    updateAnchor(e);
  }
  function finishPen(closed = false) {
    if (
      gesture ||
      session.draft ||
      pen?.base !== session.committed ||
      penCurve.length < 2
    )
      return;
    const curve = closed ? penSegments(pen.anchors, true) : penCurve;
    if (curve.some(({ v }) => v.some((n) => !Number.isFinite(n)))) {
      report("Curve coordinates are outside the editable range.");
      return;
    }
    const root = readSnapshot(session.committed);
    const path = [root.children.length];
    const shape = root.ownerDocument.createElementNS(svgNS, "path");
    shape.setAttribute("d", curveText(curve));
    shape.setAttribute("fill", "none");
    shape.setAttribute("stroke", "#82e9ce");
    shape.setAttribute("stroke-width", String(rounded(artBox(root)[2] / 340)));
    root.append(shape);
    pen = null;
    session = commitDocument(
      session,
      snapshotSVG(session.committed.name, root),
    );
    select([path]);
    tool = "node";
    focus();
    report(
      `${closed ? "Closed" : "Open"} path drawn. Drag nodes or handles to refine it.`,
    );
  }
  function startDraw(e: PointerEvent, kind: "rect" | "ellipse") {
    const m = inverse(graphic);
    if (!m) return;
    if (elementCount(graphic) >= 1500) {
      report("This editor supports up to 1,500 elements.");
      return;
    }
    const start = project(m, client(e));
    const path = [graphic.children.length];
    let drawn = false;
    begin(
      e,
      true,
      (event) => {
        const end = project(m, client(event));
        const dx = end.x - start.x,
          dy = end.y - start.y;
        const side = Math.max(Math.abs(dx), Math.abs(dy));
        const proportional = event.shiftKey || constrain;
        const w = proportional ? side : Math.abs(dx);
        const h = proportional ? side : Math.abs(dy);
        const x = start.x - (dx < 0 ? w : 0);
        const y = start.y - (dy < 0 ? h : 0);
        drawn =
          rounded(w / 2) > 0 &&
          rounded(h / 2) > 0 &&
          Math.hypot(e.clientX - event.clientX, e.clientY - event.clientY) >= 2;
        if (!drawn) {
          preview();
          return;
        }
        preview((root) => {
          const shape = root.ownerDocument.createElementNS(svgNS, kind);
          const attrs =
            kind === "rect"
              ? { x, y, width: w, height: h }
              : { cx: x + w / 2, cy: y + h / 2, rx: w / 2, ry: h / 2 };
          for (const [k, v] of Object.entries(attrs))
            shape.setAttribute(k, String(rounded(v)));
          shape.setAttribute("fill", "none");
          shape.setAttribute("stroke", "#82e9ce");
          shape.setAttribute(
            "stroke-width",
            String(rounded(artBox(root)[2] / 340)),
          );
          root.append(shape);
        });
      },
      {
        done: () => {
          if (drawn) {
            select([path]);
            tool = "select";
          }
        },
      },
    );
  }
  function startMove(
    e: PointerEvent,
    selection: readonly ElementPath[],
    hit?: ElementPath,
    onClick?: () => void,
  ) {
    let moved = false;
    // Hidden artwork stays put, though it remains selected.
    const paths = selection.filter((path) => !isHidden(committedArt, path));
    const origin = client(e);
    const artworkToScreen = graphic.getScreenCTM();
    const fromScreen = inverse(graphic);
    const boxes = snapToGrid && artworkBounds(graphic, paths);
    const box = boxes ? envelope(boxes) : null;
    const anchor = box ? { x: box.left, y: box.top } : null;
    const startInArtwork = fromScreen && project(fromScreen, origin);
    const gridOrigin = { x: artX, y: artY };
    const targets = paths.flatMap((path) => {
      const n = graphics(graphic, path);
      const parent = n?.parentElement;
      const matrix = inverse(
        parent instanceof SVGGraphicsElement ? parent : null,
      );
      return matrix && n
        ? [
            {
              path,
              matrix,
              start: project(matrix, origin),
            },
          ]
        : [];
    });
    if (!targets.length || targets.length !== paths.length) return;
    let lastPointer = e;
    function move(
      event: PointerEvent,
      modifiers: MouseEvent | KeyboardEvent = event,
    ) {
      const delta = difference(client(event), origin);
      snapGuide = null;
      if (Math.hypot(delta.x, delta.y) < 1) {
        preview();
        return;
      }
      const proportional =
        modifiers.shiftKey || (modifiers === event && constrain);
      if (proportional) {
        const step = Math.PI / 4;
        const angle = Math.round(Math.atan2(delta.y, delta.x) / step) * step;
        const x = Math.cos(angle),
          y = Math.sin(angle);
        const length = delta.x * x + delta.y * y;
        delta.x = length * x;
        delta.y = length * y;
      }
      let p = { x: origin.x + delta.x, y: origin.y + delta.y };
      if (
        anchor &&
        artworkToScreen &&
        fromScreen &&
        startInArtwork &&
        !modifiers.altKey &&
        !proportional
      ) {
        const d = difference(project(fromScreen, p), startInArtwork);
        const snapped = snapPoint(
          { x: anchor.x + d.x, y: anchor.y + d.y },
          gridOrigin,
        );
        snapGuide = snapped;
        const screenDelta = difference(
          project(artworkToScreen, snapped),
          project(artworkToScreen, anchor),
        );
        p = { x: origin.x + screenDelta.x, y: origin.y + screenDelta.y };
      }
      moved = true;
      preview((root) => {
        let changed = false;
        for (const target of targets) {
          changed =
            translate(
              root,
              target.path,
              difference(project(target.matrix, p), target.start),
            ) || changed;
        }
        if (changed) regenerate(root, paths);
      });
    }
    begin(
      e,
      true,
      (event) => {
        lastPointer = event;
        move(event);
      },
      {
        paths,
        modifiers: (event) => {
          if (
            anchor &&
            (event.key === "Alt" || event.key === "Shift") &&
            gesture?.token === session.draft?.token
          )
            move(lastPointer, event);
        },
        done: () => {
          if (!moved) {
            if (onClick) onClick();
            else if (hit && (paths.length > 1 || key(hit) !== key(paths[0])))
              select([hit]);
          }
        },
      },
    );
  }
  function keyboard(e: KeyboardEvent) {
    if (onPickArtwork) return;
    if (
      !e.defaultPrevented &&
      !e.isComposing &&
      e.key === "Escape" &&
      (e.target === stage || tool !== "pen") &&
      ((tool === "pen" && e.repeat) || cancel())
    ) {
      e.preventDefault();
      e.stopPropagation();
      return;
    }
    if (
      e.target === stage &&
      (!e.defaultPrevented || hostYieldedKey(e)) &&
      !e.isComposing &&
      !e.ctrlKey &&
      !e.metaKey &&
      !e.altKey &&
      !e.shiftKey &&
      tool === "pen" &&
      e.key === "Enter"
    ) {
      if (!e.repeat) finishPen();
      e.preventDefault();
      e.stopPropagation();
      return;
    }
    if (
      !shortcuts ||
      e.target !== stage ||
      e.ctrlKey ||
      e.metaKey ||
      e.altKey ||
      e.isComposing ||
      e.defaultPrevented
    )
      return;
    const k = e.key.toLowerCase(),
      shift = e.shiftKey || constrain;
    let handled = true;
    if (e.code === "Space") space = true;
    else if (k === "p" && !shift) {
      cancel();
      tool = "pen";
    } else if (["1", "2", "3", "4", "5"].includes(k)) {
      cancel();
      tool = (["select", "node", "hand", "rect", "ellipse"] as const)[
        Number(k) - 1
      ];
    } else if (k === "q" || k === "w")
      handled = navigate(k === "q" ? -1 : 1, shift);
    else if (k === "f") fit();
    else if (k === "+" || k === "=") zoomBy(1.2);
    else if (k === "-") zoomBy(1 / 1.2);
    else if (k === "escape") {
      select([]);
      tool = "select";
    } else if (k === "c") handled = nodeCommand(shift ? "smooth" : "corner");
    else if (k === "b") handled = nodeCommand(shift ? "symmetric" : "toggle");
    else if (k === "x" || k === "delete" || k === "backspace")
      handled = nodeCommand("delete");
    else {
      const d = shift ? 10 : 1;
      const offsets: Record<string, [number, number]> = {
        arrowleft: [-d, 0],
        arrowright: [d, 0],
        arrowup: [0, -d],
        arrowdown: [0, d],
      };
      handled = !!offsets[k] && nudge(...offsets[k]);
    }
    if (handled) {
      e.preventDefault();
      e.stopPropagation();
    }
  }
</script>

<svelte:window
  onblur={() => {
    space = false;
    finish(false);
  }}
  onkeyup={(e) => {
    if (e.code === "Space") space = false;
  }}
/>
<!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions (the canvas is the keyboard focus surface for artwork editing) -->
<div
  data-pyrakmon-canvas
  data-tool={tool}
  data-marquee={marquee
    ? marquee.crossing
      ? "crossing"
      : "containment"
    : undefined}
  class={{
    grid: grid && !snapToGrid,
    panning,
    "picking-artwork": !!onPickArtwork,
    hand:
      tool === "hand" ||
      ((space || temporaryPan) &&
        (tool === "pen" || !selected.some((path) => path.length))),
    "moving-selection":
      tool !== "hand" &&
      tool !== "pen" &&
      (space || temporaryPan) &&
      selected.some((path) => path.length),
  }}
  role="application"
  aria-label="Vector canvas"
  tabindex="0"
  bind:this={stage}
  bind:clientWidth={width}
  bind:clientHeight={height}
  onpointerdown={down}
  oncontextmenu={(event) => {
    if (!onContextTarget || event.defaultPrevented) return;
    event.preventDefault();
    if (gesture || onPickArtwork) return;
    const hit = artworkHit(
      graphic,
      client(event),
      tool === "node" || event.altKey,
    );
    if (!hit) {
      // Handles can intercept a right-click on the selected shape.
      if (
        event.target instanceof Element &&
        event.target.closest(".overlay") &&
        selected.length === 1
      )
        onContextTarget(selected[0], stage, event);
      return;
    }
    const current = selected.find(
      (path) => path.length && prefix(path, hit.leaf),
    );
    const path = current ?? hit.path;
    if (editable(graphic, path)) {
      const exactPath =
        event.target instanceof SVGGeometryElement
          ? exactHitPath(graphic, event.target)
          : null;
      onContextTarget(path, stage, event, exactPath ?? undefined);
    }
  }}
  onpointermove={update}
  onpointerup={release}
  onpointercancel={lost}
  onlostpointercapture={lost}
  ondblclick={onPickArtwork ? undefined : insertAtPointer}
  onkeydown={(event) => {
    gesture?.modifiers?.(event);
    keyboard(event);
  }}
  onkeyup={(event) => gesture?.modifiers?.(event)}
  onblur={(e) => {
    if (
      !(e.relatedTarget instanceof Node) ||
      !stage.contains(e.relatedTarget)
    ) {
      space = false;
      finish(false);
    }
  }}
>
  <div
    class={["paper", { transparent: !artboard }]}
    style:left={`${centerX + pan.x}px`}
    style:top={`${centerY + pan.y}px`}
    style:width={`${artWidth * scale}px`}
    style:height={`${artHeight * scale}px`}
  >
    <svg bind:this={graphic} aria-label="SVG artwork"></svg>
    {#if measureRepeat}<div class="measure" aria-hidden="true">
        <svg bind:this={measureGraphic}></svg>
      </div>{/if}
  </div>
  <svg class="overlay" bind:this={overlay} aria-hidden="true">
    {#if penOverlay}
      <path
        d={curveText(penCurve)}
        transform={penOverlay.transform}
        vector-effect="non-scaling-stroke"
      />
      {#if penOverlay.tangent}
        {const { a, b } = $derived(penOverlay.tangent)}
        <line class="tangent pen-tangent" x1={a.x} y1={a.y} x2={b.x} y2={b.y} />
        <circle class="pen-control" cx={a.x} cy={a.y} r="3" />
        <circle class="pen-control" cx={b.x} cy={b.y} r="3" />
      {/if}
      {#each penOverlay.anchors as p, i (i)}
        <circle
          class={[
            "pen-anchor",
            { close: !i && penOverlay.anchors.length >= 2 },
          ]}
          cx={p.x}
          cy={p.y}
          r={i ? 3 : 6}
        >
          {#if !i && penOverlay.anchors.length >= 2}<title>
              Click to close the path
            </title>{/if}
        </circle>
      {/each}
    {/if}
    {#if gridMap && Math.min(Math.hypot(gridMap.a, gridMap.b), Math.hypot(gridMap.c, gridMap.d)) * gridStep >= 6}
      <defs>
        <pattern
          id={gridId}
          x={artX - gridStep / 2}
          y={artY - gridStep / 2}
          width={gridStep}
          height={gridStep}
          patternUnits="userSpaceOnUse"
          patternTransform={`matrix(${[gridMap.a, gridMap.b, gridMap.c, gridMap.d, gridMap.e, gridMap.f].join(" ")})`}
        >
          <circle
            class="snap-dot"
            cx={gridStep / 2}
            cy={gridStep / 2}
            r={1.3 /
              Math.max(
                Math.hypot(gridMap.a, gridMap.b),
                Math.hypot(gridMap.c, gridMap.d),
              )}
          />
        </pattern>
      </defs>
      <rect {width} {height} fill={`url(#${gridId})`} stroke="none" />
    {/if}
    {#if guidePoint}
      <path
        class="snap-guide"
        d={`M${guidePoint.x - 7} ${guidePoint.y}h14 M${guidePoint.x} ${guidePoint.y - 7}v14`}
      />
    {/if}
    {#if boxes}
      {#each boxes.outlines as outline (outline.path)}
        <polygon
          class={["selection", { pending: !!marquee }]}
          data-marquee-path={marquee ? outline.path : undefined}
          points={outline.points}
        />
      {/each}
      {#if boxes.rotate && boxes.top}
        <line
          x1={boxes.top.x}
          y1={boxes.top.y}
          x2={boxes.rotate.x}
          y2={boxes.rotate.y}
        />
        <circle
          data-handle="rotate"
          cx={boxes.rotate.x}
          cy={boxes.rotate.y}
          r="5"
        >
          <title>Rotate selection (Shift: 15°)</title>
        </circle>
      {/if}
      {#each boxes.handles as { p, ix, iy, cursor } (`${ix},${iy}`)}
        <rect
          data-handle="resize"
          data-ix={ix}
          data-iy={iy}
          style:cursor
          x={p.x - 4}
          y={p.y - 4}
          width="8"
          height="8"
        >
          <title>
            Resize selection (Shift: proportional; Ctrl or Command: from center)
          </title>
        </rect>
      {/each}
      {#if boxes.pivot}
        <g
          transform={`translate(${boxes.pivot.x} ${boxes.pivot.y})`}
          class="pivot"
        >
          <circle r="5" /><path d="M-8 0H8 M0 -8V8" />
          {#if !fixed}<circle data-handle="pivot" r="9">
              <title>Drag to change the rotation pivot</title>
            </circle>{/if}
        </g>
      {/if}
    {/if}
    {#if handles}
      {#each handles.lines as { a, b }, i (i)}
        <line class="tangent" x1={a.x} y1={a.y} x2={b.x} y2={b.y} />
      {/each}
      {#each handles.controls as { p, index, slot } (`${index}:${slot}`)}
        <circle
          data-handle="control"
          data-index={index}
          data-slot={slot}
          cx={p.x}
          cy={p.y}
          r="4.5"
        >
          <title>Bézier control point</title>
        </circle>
      {/each}
      {#each handles.anchors as { p, index, slot } (index)}
        <rect
          data-handle="anchor"
          data-index={index}
          data-slot={slot}
          class={{ active: shownIndices.includes(index) }}
          x={p.x - 4}
          y={p.y - 4}
          width="8"
          height="8"
        >
          <title>Path anchor</title>
        </rect>
      {/each}
    {/if}
  </svg>
  {#if snapToGrid}
    <span class="snap-indicator">Grid snap on · {gridStep} SVG units</span>
  {/if}
  {#if tool === "pen" && showPenHints && !onPickArtwork}
    <div class="pen-hint" role="status">
      {#if !pen}
        Click for a corner · Drag for handles
      {:else if pen.anchors.length < 2}
        Add another anchor · Escape to cancel
      {:else}
        Click first anchor to close · Enter to finish open · Escape to cancel
      {/if}
    </div>
  {/if}
  {#if tool === "node" && nodeControls && !foreignDraft() && !onPickArtwork}
    <div
      class="node-tools"
      role="group"
      aria-label="Curve and node actions"
      onpointerdown={(e) => e.stopPropagation()}
    >
      <span aria-live="polite">{actions?.label ?? nodeData.issue}</span>
      {#each nodeCommands as { id, label, help } (id)}
        <button
          type="button"
          aria-label={label}
          title={`${id === "toggle" ? (actions?.closed ? "Open path" : "Close path") : label} — ${help}`}
          disabled={!!marquee || !actions?.allowed[id]}
          onclick={() => {
            nodeCommand(id);
            focus();
          }}
        >
          <Icon
            name={id === "toggle" && actions?.closed
              ? "shape-2"
              : nodeIcons[id]}
            size={17}
          />
        </button>
      {/each}
      {#if nodeData.curve}<small>
          Sharp, Smooth and Symmetric change geometry once; handles stay
          independent.
        </small>{/if}
    </div>
  {/if}
  {#if marquee}
    <div
      class="marquee"
      style:left={`${Math.min(marquee.a.x, marquee.b.x)}px`}
      style:top={`${Math.min(marquee.a.y, marquee.b.y)}px`}
      style:width={`${Math.abs(marquee.b.x - marquee.a.x)}px`}
      style:height={`${Math.abs(marquee.b.y - marquee.a.y)}px`}
    ></div>
  {/if}
</div>

<style>
  [data-pyrakmon-canvas] {
    --canvas-accent: var(--vs-canvas-accent, var(--vs-accent, #a3f4dc));
    position: relative;
    isolation: isolate;
    width: 100%;
    height: 100%;
    min-width: 0;
    min-height: 0;
    overflow: hidden;
    touch-action: none;
    user-select: none;
    background: color-mix(
      in srgb,
      var(--vs-canvas-surface, #192222) 72%,
      black
    );
  }
  [data-pyrakmon-canvas]:focus-visible {
    outline: 2px solid var(--canvas-accent);
    outline-offset: -2px;
  }
  .grid {
    background-image: radial-gradient(
      color-mix(in srgb, var(--vs-canvas-muted, #a7bbb3) 24%, transparent) 1px,
      transparent 1px
    );
    background-size: 22px 22px;
  }
  .overlay {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    overflow: visible;
    pointer-events: none;
    fill: none;
    stroke: var(--canvas-accent);
  }
  .selection {
    stroke-dasharray: 4 3;
  }
  .snap-dot {
    stroke: none;
    fill: var(--canvas-accent);
    opacity: 0.55;
  }
  .snap-guide {
    stroke-width: 2;
    filter: drop-shadow(0 0 2px #000);
  }
  .snap-indicator {
    position: absolute;
    bottom: 10px;
    left: 50%;
    transform: translateX(-50%);
    border: 1px solid var(--canvas-accent);
    border-radius: 5px;
    padding: 3px 7px;
    background: var(--vs-canvas-surface, #192222);
    color: var(--canvas-accent);
    font-size: 11px;
    pointer-events: none;
    white-space: nowrap;
    z-index: 1;
  }
  .selection.pending {
    stroke-width: 2;
    stroke-dasharray: none;
    fill: color-mix(in srgb, var(--canvas-accent) 14%, transparent);
  }
  [data-handle] {
    pointer-events: all;
    fill: #152022;
    cursor: grab;
  }
  [data-handle="resize"] {
    cursor: crosshair;
  }
  .pivot {
    stroke: var(--canvas-accent);
  }
  [data-handle="pivot"] {
    fill: transparent;
    stroke: none;
  }
  .tangent {
    stroke: var(--canvas-accent);
    stroke-dasharray: 3 3;
  }
  [data-handle="control"] {
    fill: var(--canvas-accent);
    stroke: #152022;
  }
  [data-handle="anchor"].active {
    fill: var(--canvas-accent);
    stroke: #152022;
  }
  .pen-anchor {
    fill: var(--vs-canvas-surface, #192222);
  }
  .pen-control,
  .pen-anchor.close:hover {
    fill: var(--canvas-accent);
  }
  .pen-anchor.close {
    pointer-events: all;
    cursor: pointer;
  }
  .pen-hint {
    position: absolute;
    bottom: 12px;
    left: 50%;
    transform: translateX(-50%);
    width: max-content;
    max-width: calc(100% - 24px);
    box-sizing: border-box;
    padding: 5px 8px;
    border: 1px solid #536764;
    border-radius: 6px;
    background: var(--vs-canvas-surface, #192222);
    color: var(--vs-canvas-ink, #e7eeed);
    font:
      12px system-ui,
      sans-serif;
    text-align: center;
    pointer-events: none;
  }
  .node-tools {
    position: absolute;
    bottom: 12px;
    left: 50%;
    transform: translateX(-50%);
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: center;
    gap: 5px;
    width: max-content;
    max-width: calc(100% - 24px);
    box-sizing: border-box;
    padding: 6px;
    border: 1px solid #536764;
    border-radius: 8px;
    background: var(--vs-canvas-surface, #192222);
    color: var(--vs-canvas-ink, #e7eeed);
    font:
      12px system-ui,
      sans-serif;
  }
  .node-tools span {
    padding: 0 4px;
  }
  .node-tools button {
    display: grid;
    place-items: center;
    flex: none;
    width: 30px;
    height: 30px;
    font: inherit;
    color: inherit;
    background: color-mix(
      in srgb,
      var(--vs-canvas-surface, #192222) 72%,
      black
    );
    border: 1px solid #536764;
    border-radius: 4px;
    padding: 0;
  }
  .node-tools button:disabled {
    opacity: 0.45;
  }
  .node-tools button:focus-visible {
    outline: 2px solid var(--canvas-accent);
    outline-offset: 1px;
  }
  .node-tools small {
    flex-basis: 100%;
    text-align: center;
    color: var(--vs-canvas-muted, #b7c8c4);
  }
  .hand {
    cursor: grab;
  }
  .moving-selection {
    cursor: move;
  }
  [data-handle="rotate"] {
    cursor:
      url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='24' height='24' viewBox='0 0 24 24'%3E%3Cpath d='M4 11a8 8 0 1 1 5 8M4 5v6h6' fill='none' stroke='black' stroke-width='4' stroke-linecap='round' stroke-linejoin='round'/%3E%3Cpath d='M4 11a8 8 0 1 1 5 8M4 5v6h6' fill='none' stroke='white' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E")
        12 12,
      grab;
  }
  .panning {
    cursor: grabbing;
  }
  [data-tool="rect"],
  [data-tool="ellipse"],
  [data-tool="pen"]:not(.hand):not(.panning) {
    cursor: crosshair;
  }
  .picking-artwork:not(.panning),
  .picking-artwork:not(.panning) :global(*) {
    cursor: crosshair;
  }
  .marquee {
    position: absolute;
    pointer-events: none;
    box-sizing: border-box;
    border: 1px solid var(--canvas-accent);
    background: color-mix(in srgb, var(--canvas-accent) 14%, transparent);
  }
  [data-marquee="crossing"] .marquee {
    border-style: dashed;
  }
  .paper {
    position: absolute;
    transform: translate(-50%, -50%);
    outline: 1px solid
      color-mix(in srgb, var(--vs-canvas-muted, #a7bbb3) 32%, transparent);
    background: color-mix(
      in srgb,
      var(--vs-canvas-surface, #192222) 94%,
      white
    );
    box-shadow: 0 12px 45px #0005;
  }
  .paper.transparent {
    background: transparent;
    outline: 0;
    box-shadow: none;
  }
  .paper :global([data-pyrakmon-ghost]) {
    opacity: 0.52;
    pointer-events: none;
  }
  [data-marquee] .paper :global([data-pyrakmon-ghost]),
  [data-marquee]
    .paper
    :global([data-vs-instance]:not([data-vs-instance="0"])) {
    opacity: 0.3;
  }
  .measure {
    position: absolute;
    inset: 0;
    pointer-events: none;
    visibility: hidden;
  }
  .paper > :global(svg),
  .measure > :global(svg) {
    display: block;
    width: 100%;
    height: 100%;
    overflow: visible;
  }
</style>
