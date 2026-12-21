<script lang="ts">
  import {
    beginDraft,
    cancelDraft,
    createSession,
    updateDraft,
    undo as undoSession,
  } from "../src/document/session";
  import {
    exportDocument,
    importDocument,
    makeMandala,
    readSnapshot,
    repeatSVG,
    snapshotSVG,
  } from "../src/document/svg";
  import {
    bindSelection,
    type SnapshotSelection,
  } from "../src/document/selection";
  const file = `<svg xmlns="http://www.w3.org/2000/svg" width="120mm" height="100mm" viewBox="10 10 120 100">
    <g id="outer" transform="translate(12 8) skewX(13) scale(1.3 .8)"><g id="inner"><rect id="a" x="18" y="16" width="12" height="14" fill="skyblue" transform="rotate(12 24 23)"/></g></g>
    <rect id="b" x="80" y="33" width="13" height="14" fill="salmon"/>
    <path id="curve" d="M 34 71 C 39 61 46 61 51 71 L 60 75 L 74 68 M 76 86 L 85 85 L 90 91" fill="none" stroke="white"/>
  </svg>`;
  import Canvas from "../src/canvas/Canvas.svelte";
  const source = importDocument("nest.svg", file);
  let tool = $state<"select" | "node" | "hand" | "rect" | "ellipse">("select");
  let canvas: ReturnType<typeof Canvas>;
  let session = $state.raw(createSession(source));
  let repeatGhosts = $state.raw<readonly (readonly number[])[]>([]);
  let selection = $state.raw<SnapshotSelection | null>(null);
  Object.assign(window, {
    canvasTest: {
      state: () => ({
        exported: exportDocument(session),
        draft: session.draft?.preview.artwork,
        history: session.history.length,
        selection: selection?.paths,
      }),
      tool: (next: typeof tool) => (tool = next),
      selectLayer: (path: readonly number[]) => canvas.select([path]),
      fit: () => canvas.fit?.(),
      curveVariant: (data: string, fill: string) => {
        const art = readSnapshot(source);
        const path = art.children[2];
        path.setAttribute("d", data);
        path.setAttribute("fill", fill);
        session = createSession(snapshotSVG(source.name, art));
        selection = bindSelection(session.committed, [[2]]);
      },
      linked: () => {
        const art = readSnapshot(source);
        const ns = "http://www.w3.org/2000/svg";
        const group = art.ownerDocument.createElementNS(ns, "g");
        const petal = art.ownerDocument.createElementNS(ns, "g");
        petal.id = "petal";
        const block = art.ownerDocument.createElementNS(ns, "rect");
        for (const [k, v] of Object.entries({
          x: "52",
          y: "32",
          width: "12",
          height: "12",
          fill: "orange",
        }))
          block.setAttribute(k, v);
        const path = art.children[2];
        path.replaceWith(group);
        group.append(petal);
        petal.append(path, block);
        const { svg } = makeMandala(art, [2], {
          copies: 6,
          rings: 1,
          phase: 0,
          ratio: 0.7,
          twist: 15,
          cx: 70,
          cy: 64,
        });
        session = createSession(snapshotSVG(source.name, svg));
      },
      ghost: () => {
        const { svg, last } = repeatSVG(
          readSnapshot(session.committed),
          [0, 0, 0],
          {
            count: 1,
            angle: 0,
            scale: 1,
            x: 25,
            y: 3,
            cx: 0,
            cy: 0,
            strokeDelta: 0,
          },
        );
        const next = beginDraft(session);
        session = updateDraft(
          next,
          next.draft.token,
          snapshotSVG(source.name, svg),
        );
        repeatGhosts = [last];
      },
      cancelGhost: () => {
        if (session.draft) session = cancelDraft(session, session.draft.token);
      },
      undo: () => (session = undoSession(session)),
    },
  });
</script>

<Canvas
  bind:this={canvas}
  bind:session
  bind:selection
  bind:tool
  {repeatGhosts}
  report={(message) => {
    document.body.dataset.canvasMessage = message;
  }}
/>
