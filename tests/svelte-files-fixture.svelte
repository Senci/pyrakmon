<script lang="ts">
  import { onMount, tick } from "svelte";
  import FileWorkflows from "../src/file-workflows/FileWorkflows.svelte";
  import { downloadSvgCopy } from "../src/file-workflows/workflows";
  import type { SvgCopy } from "../src/file-workflows/workflows";
  import type { SnapshotSelection } from "../src/document/selection";
  import {
    beginDraft,
    cancelDraft,
    createSession,
    undo,
    updateDraft,
  } from "../src/document/session";
  import { importDocument, readSnapshot } from "../src/document/svg";

  const source =
    '<svg xmlns="http://www.w3.org/2000/svg" width="40mm" height="3cm" viewBox="-5 0 40 30"><g transform="translate(3 4)"><path d="M1 2 L3 4"/><path d="M1 2 L3 4"/></g></svg>';
  let session = $state.raw(
    createSession(importDocument("initial.svg", source)),
  );
  let workflow: ReturnType<typeof FileWorkflows>;
  const copies: SvgCopy[] = [];
  const changes: string[] = [];
  let message = "";
  let preflightBeforeExport = $state(false);
  let selection: SnapshotSelection | undefined;
  const assert = (ok: unknown, detail: string) => {
    if (!ok) throw Error(detail);
  };
  const query = <T extends Element>(selector: string) =>
    document.querySelector<T>(selector)!;
  function button(label: string) {
    const item = [...document.querySelectorAll("button")].find(
      (item) => item.textContent?.replace(/\s+/g, " ").trim() === label,
    );
    if (!item) throw Error(`Missing button: ${label}`);
    return item;
  }
  const wait = async (test: () => boolean, detail: string) => {
    for (let i = 0; i < 100; i++) {
      if (test()) return;
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    throw Error(detail);
  };
  function drop(name: string, text: string) {
    const transfer = new DataTransfer();
    transfer.items.add(new File([text], name));
    const event = new DragEvent("drop", {
      dataTransfer: transfer,
      cancelable: true,
      bubbles: true,
    });
    query("#drop-stage").dispatchEvent(event);
    assert(event.defaultPrevented, "file drop prevents browser navigation");
  }
  onMount(() => {
    const result = query("#result");
    void (async () => {
      drop("nested.svg", source);
      await wait(
        () => session.committed.name === "nested.svg",
        "file drop imported",
      );
      const original = session;
      drop(
        "unsupported.svg",
        '<svg xmlns="http://www.w3.org/2000/svg"><image/></svg>',
      );
      await wait(
        () => message.includes("Unsupported SVG element: image"),
        "unsupported SVG diagnosed",
      );
      assert(
        session === original,
        "failed input leaves source and session unchanged",
      );
      drop("oversize.svg", " ".repeat(1_500_001));
      await wait(
        () => message.includes("SVG exceeds the 1.5 MB limit"),
        "oversize SVG diagnosed",
      );
      assert(
        session === original,
        "oversize input leaves source and session unchanged",
      );
      button("Export SVG copy").click();
      assert(
        copies[0]?.name === "nested-edited.svg",
        "SVG copy does not overwrite input",
      );
      const roundTrip = readSnapshot(
        importDocument("round-trip.svg", copies[0].text),
      );
      const attr = (name: string) => roundTrip.getAttribute(name);
      assert(
        attr("width") === "40mm" &&
          attr("height") === "3cm" &&
          attr("viewBox") === "-5 0 40 30",
        "physical round trip",
      );
      assert(
        roundTrip.querySelector("g")?.getAttribute("transform") ===
          "translate(3 4)" &&
          roundTrip.querySelector("path")?.getAttribute("d") === "M1 2 L3 4",
        "geometry round trip",
      );
      button("Document size").click();
      await tick();
      const preset = query<HTMLSelectElement>('[aria-label="Document preset"]');
      const width = query<HTMLInputElement>('[aria-label="Width"]');
      const height = query<HTMLInputElement>('[aria-label="Height"]');
      assert(
        width.value === "40" && height.value === "30",
        "mixed imported units normalized to mm",
      );
      preset.value = "falcon";
      preset.dispatchEvent(new Event("change", { bubbles: true }));
      await tick();
      assert(
        width.value === "400" && height.value === "415",
        "nominal Falcon preset",
      );
      button("Swap orientation").click();
      await tick();
      assert(
        width.value === "415" && height.value === "400" && preset.value === "",
        "orientation swaps dimensions only",
      );
      width.value = "420.5";
      width.dispatchEvent(new Event("input", { bubbles: true }));
      button("Resize canvas").click();
      await tick();
      const resized = readSnapshot(session.committed);
      assert(
        resized.getAttribute("width") === "420.5mm" &&
          resized.getAttribute("height") === "400mm" &&
          resized.getAttribute("viewBox") === "-5 0 420.5 400",
        "custom canvas retains physical scale and origin",
      );
      assert(
        resized.firstElementChild?.outerHTML ===
          roundTrip.firstElementChild?.outerHTML,
        "resize preserves artwork",
      );
      assert(
        undo(session).committed === original.committed,
        "one undo restores previous canvas",
      );
      button("Document size").click();
      await tick();
      const unit = query<HTMLSelectElement>('[aria-label="Units"]');
      unit.value = "cm";
      unit.dispatchEvent(new Event("change", { bubbles: true }));
      await tick();
      assert(
        width.value === "42.05" && height.value === "40",
        "unit change preserves physical dimensions",
      );
      const beforeBlank = session;
      width.value = "";
      width.dispatchEvent(new Event("input", { bubbles: true }));
      button("New blank").click();
      await tick();
      assert(
        session === beforeBlank &&
          query("dialog[open]").textContent?.includes(
            "between 0.01 and 100,000",
          ),
        "invalid blank rejected with diagnostic",
      );
      width.value = "42.05";
      width.dispatchEvent(new Event("input", { bubbles: true }));
      button("New blank").click();
      await tick();
      assert(
        session.committed.name === "untitled.svg" &&
          !readSnapshot(session.committed).firstElementChild,
        "new blank",
      );
      assert(
        undo(session).committed === beforeBlank.committed,
        "one undo restores artwork after blank",
      );
      session = undo(session);
      await tick();
      const preflightSource = session.committed;
      preflightBeforeExport = true;
      const draft = beginDraft(session);
      session = updateDraft(
        draft,
        draft.draft.token,
        importDocument("preview.svg", source.replace("40mm", "1px")),
      );
      await tick();
      button("Export SVG copy").click();
      await tick();
      const review = query("dialog[open]");
      assert(
        review.getAttribute("aria-label") === "Laser preflight" &&
          copies.length === 1,
        "preflight gates export when configured",
      );
      assert(
        review.textContent?.includes("420.5 × 400 mm") &&
          review.textContent.includes("2 open or unclosed candidates") &&
          review.textContent.includes("1 exact-geometry candidates"),
        "preflight sees committed size and geometry, not draft",
      );
      button("Select exact-geometry candidates 1").click();
      assert(
        selection?.snapshot === preflightSource &&
          selection.paths[0].join("/") === "0/1",
        "candidate selection is bound to the committed snapshot",
      );
      button("Export SVG copy").click();
      await tick();
      button("Select all open or unclosed candidates").click();
      assert(
        selection?.snapshot === preflightSource && selection.paths.length === 2,
        "all open candidates selected without touching the draft",
      );
      button("Export SVG copy").click();
      await tick();
      button("Export SVG copy anyway").click();
      assert(
        copies.length === 2 &&
          copies[1].text.includes("420.5mm") &&
          session.draft?.preview.name === "preview.svg",
        "explicit export uses committed SVG without changing draft",
      );
      session = cancelDraft(session, draft.draft.token);
      await tick();
      const beforeJob = session;
      button("Laser Prep").click();
      await tick();
      const prep = query("dialog[open]");
      assert(
        prep.textContent?.includes("Read-only linear XY preview") &&
          prep.textContent.includes("0,0") &&
          prep.textContent.includes("larger than the selected bed"),
        "nominal bed and coordinate limitations shown",
      );
      const bedWidth = query<HTMLInputElement>('[aria-label="Bed width (mm)"]');
      const bedHeight = query<HTMLInputElement>(
        '[aria-label="Bed height (mm)"]',
      );
      assert(
        bedWidth.value === "400" && bedHeight.value === "415",
        "default bed is nominal Falcon",
      );
      const loadJob = async (name: string, text: string) => {
        const input = query<HTMLInputElement>('[aria-label="G-code file"]');
        const transfer = new DataTransfer();
        transfer.items.add(new File([text], name));
        input.files = transfer.files;
        input.dispatchEvent(new Event("change", { bubbles: true }));
        const status = () => query("[data-job-status]").textContent ?? "";
        await wait(() => status().includes(name), `${name} read`);
        return status();
      };
      const modal = await loadJob(
        "modal.gc",
        "G21 G90\nG0 X10 Y10\nM4 S100\nG1 X20 Y20\nG91\nX5\nM5\nG20 G90\nG0 X2 Y1\nM2",
      );
      assert(
        modal.includes("4 moves") &&
          modal.includes("X 0 to 50.8, Y 0 to 25.4 mm") &&
          modal.includes("fit the selected bed"),
        "modal motion, units, origin and bounds",
      );
      assert(
        query('[data-plot="mark"]').getAttribute("d")?.includes("L25 -20") &&
          query('[data-plot="travel"]')
            .getAttribute("d")
            ?.includes("L50.8 -25.4"),
        "plot flips Y and separates marking from travel",
      );
      const unsupported = await loadJob(
        "unsupported.nc",
        "G0 X-1 Y0\nM3 S1\nG1 X401 Y416\nG2 X200 Y100 I1\nG1 X500",
      );
      assert(
        unsupported.includes("2 moves") &&
          unsupported.includes("outside the bed") &&
          unsupported.includes("assumed mm and absolute") &&
          unsupported.includes("partial preview: line 4"),
        "unsupported arcs stop at actual line; assumptions and out-of-bounds reported",
      );
      assert(
        !query('[data-plot="mark"]').getAttribute("d")?.includes("200"),
        "unsupported arc did not become a line",
      );
      const offset = await loadJob(
        "offset.gc",
        "G21 G90\nG1 X2\nG92 X0\nG1 X10",
      );
      assert(
        offset.includes("1 moves") &&
          offset.includes("partial preview: line 3") &&
          !offset.includes("fit the selected bed"),
        "offset stops prefix; no fit claim for incomplete job",
      );
      const tooLarge = await loadJob("oversize.gc", " ".repeat(2_000_001));
      assert(
        tooLarge.includes("limited to 2 MB") &&
          !document.querySelector("[data-plot]"),
        "rejected job clears the previous path",
      );
      bedHeight.value = "0";
      bedHeight.dispatchEvent(new Event("input", { bubbles: true }));
      await tick();
      assert(
        query("[data-job-status]").textContent?.includes(
          "Set a valid bed width and height",
        ) && !document.querySelector("[data-plot]"),
        "invalid bed clears plot",
      );
      assert(session === beforeJob, "viewer never mutates SVG");
      assert(
        changes.join(",") === "import,resize,blank",
        "host is notified only of successful changes with their intent",
      );
      query<HTMLDialogElement>("dialog[open]").close();
      result.textContent =
        "PASS: SVG drop/export, undoable dimensions, preflight and read-only G-code diagnostics/bounds";
    })().catch((error: Error) => {
      result.textContent = `FAIL: ${error.message}`;
    });
  });
</script>

<FileWorkflows
  bind:this={workflow}
  {session}
  {preflightBeforeExport}
  onSelect={(next) => (selection = next)}
  onSession={(next, change) => {
    session = next;
    changes.push(change);
  }}
  onExport={(copy) => {
    copies.push(copy);
  }}
  onStatus={(text) => (message = text)}
/>
<div
  id="drop-stage"
  role="region"
  aria-label="Canvas fixture"
  ondragover={(event) => workflow.dragOver(event)}
  ondrop={(event) => workflow.dropSvg(event)}
>
  Canvas
</div>
<button
  id="download-copy"
  type="button"
  onclick={() => downloadSvgCopy(copies[0])}
>
  Download first copy
</button>
