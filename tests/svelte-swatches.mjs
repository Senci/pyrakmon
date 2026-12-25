import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import {
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { pathToFileURL } from "node:url";
import { sampleAse, sampleSwatches } from "./svelte-ase-fixture.mjs";

const dir = await mkdtemp(join(tmpdir(), "svelte-swatches-"));
const target = pathToFileURL(resolve("build/pyrakmon/browser/index.html")).href;
const chrome = spawn(
  "chromium",
  [
    "--headless",
    "--disable-gpu",
    "--remote-debugging-port=0",
    `--user-data-dir=${dir}`,
    "about:blank",
  ],
  { stdio: "ignore" },
);
const exited = once(chrome, "exit");
const selector = (text) => `document.querySelector(${JSON.stringify(text)})`;
const button = (label) =>
  `Array.from(document.querySelectorAll('button')).find(b => b.getClientRects().length && (b.getAttribute('aria-label') ?? b.textContent.trim()) === ${JSON.stringify(label)})`;
const canvas = "[data-pyrakmon-canvas]";
const artwork = `${canvas} .paper > svg`;
const fixture =
  '<svg xmlns="http://www.w3.org/2000/svg" width="40mm" height="30mm" viewBox="12 -4 40 30"><rect id="proof" x="20" y="0" width="20" height="15" fill="hsl(32, 90%, 50%)" stroke="ReD" stroke-width="2"/></svg>';
const evidence = process.env.PYRAKMON_SWATCH_EVIDENCE;
const file = join(dir, "paint.svg");
let socket;
try {
  await writeFile(file, fixture);
  async function waitFor(fn, label) {
    for (let i = 0; i < 100; i++) {
      const value = await fn();
      if (value) return value;
      await delay(35);
    }
    assert.fail(label);
  }
  const [port] = await waitFor(
    () =>
      readFile(join(dir, "DevToolsActivePort"), "utf8")
        .then((s) => s.split("\n"))
        .catch(() => null),
    "Chromium port",
  );
  const pages = await (
    await fetch(`http://127.0.0.1:${port}/json/list`)
  ).json();
  socket = new WebSocket(
    pages.find((page) => page.type === "page").webSocketDebuggerUrl,
  );
  await once(socket, "open");
  let id = 0;
  const pending = new Map();
  socket.addEventListener("message", (event) => {
    const reply = JSON.parse(event.data);
    pending.get(reply.id)?.(reply);
    pending.delete(reply.id);
  });
  async function send(method, params = {}) {
    const reply = await new Promise((ok) => {
      pending.set(++id, ok);
      socket.send(JSON.stringify({ id, method, params }));
    });
    if (reply.error) throw Error(reply.error.message);
    return reply.result;
  }
  async function run(expression) {
    const reply = await send("Runtime.evaluate", {
      expression,
      returnByValue: true,
      awaitPromise: true,
    });
    if (reply.exceptionDetails)
      throw Error(
        reply.exceptionDetails.exception?.description ??
          reply.exceptionDetails.text,
      );
    return reply.result.value;
  }
  await send("Emulation.setFocusEmulationEnabled", { enabled: true });
  async function click(expression) {
    const info = await run(
      `(()=>{const n=${expression};if(!n)return null;n.scrollIntoView({block:'nearest'});const r=n.getBoundingClientRect();const x=r.x+r.width/2,y=r.y+r.height/2;return [x,y,n.contains(document.elementFromPoint(x,y)),n.disabled]})()`,
    );
    assert.ok(
      info?.[2] && !info[3],
      `pointer can reach enabled ${expression}: ${info}`,
    );
    await clickAt(info);
  }
  async function clickAt([x, y]) {
    for (const type of ["mousePressed", "mouseReleased"])
      await send("Input.dispatchMouseEvent", {
        type,
        x,
        y,
        button: "left",
        clickCount: 1,
      });
  }
  async function key(key, windowsVirtualKeyCode, modifiers = 0) {
    for (const type of ["keyDown", "keyUp"])
      await send("Input.dispatchKeyEvent", {
        type,
        key,
        code: key.length === 1 ? `Key${key.toUpperCase()}` : key,
        windowsVirtualKeyCode,
        modifiers,
        ...(type === "keyDown" && key === "Enter" ? { text: "\r" } : {}),
      });
  }
  async function text(label, value) {
    await click(selector(`input[aria-label="${label}"]`));
    await key("a", 65, 2);
    await send("Input.insertText", { text: value });
  }
  async function lastOption(label) {
    const select = selector(`select[aria-label="${label}"]`);
    await run(`${select}.focus()`);
    await key("End", 35);
    return select;
  }
  async function files(query, path) {
    const { root } = await send("DOM.getDocument");
    const { nodeId } = await send("DOM.querySelector", {
      nodeId: root.nodeId,
      selector: query,
    });
    assert.ok(nodeId, query);
    await send("DOM.setFileInputFiles", { nodeId, files: [path] });
  }
  async function open(path, replaceEdited = false) {
    await files('input[type="file"][accept*="image/svg+xml"]', path);
    if (replaceEdited) {
      const discard = selector("dialog[open] .replacement-discard");
      await waitFor(() => run(`!!${discard}`), "guarded SVG reopen");
      await click(discard);
    }
    await waitFor(
      () =>
        run(
          `!!${selector(`${artwork} #proof`)} && ${selector(".document")}?.textContent.includes(${JSON.stringify(path.split("/").at(-1))})`,
        ),
      "SVG fixture opened",
    );
  }
  async function screen(name, element) {
    if (!evidence) return;
    await mkdir(evidence, { recursive: true });
    const clip =
      element &&
      (await run(
        `(()=>{const r=${selector(element)}.getBoundingClientRect();const x=Math.max(0,Math.floor(r.x)),y=Math.max(0,Math.floor(r.y));return {x,y,width:Math.min(innerWidth,Math.ceil(r.right))-x,height:Math.min(innerHeight,Math.ceil(r.bottom))-y,scale:1}})()`,
      ));
    const { data } = await send("Page.captureScreenshot", {
      format: "png",
      ...(clip ? { clip } : {}),
    });
    await writeFile(join(evidence, `${name}.png`), Buffer.from(data, "base64"));
  }
  const attr = (name) =>
    run(
      `${selector(`${artwork} #proof`)}.getAttribute(${JSON.stringify(name)})`,
    );
  const downloads = join(dir, "downloads");
  await mkdir(downloads);
  await send("Page.setDownloadBehavior", {
    behavior: "allow",
    downloadPath: downloads,
  });
  const downloaded = (name) =>
    waitFor(
      () => readFile(join(downloads, name), "utf8").catch(() => null),
      name,
    );
  await send("Emulation.setDeviceMetricsOverride", {
    width: 1280,
    height: 760,
    deviceScaleFactor: 1,
    mobile: false,
  });
  await send("Page.navigate", { url: target });
  await waitFor(() => run(`!!${selector(canvas)}`), "production editor mounts");
  // These flows reload to get the untouched starter; svelte-recovery.mjs covers reopening.
  await run(
    `localStorage.setItem('pyrakmon.editor.v1','{"recover":false}');window.beforeReload=true`,
  );
  await send("Page.reload");
  await waitFor(
    () => run(`!window.beforeReload&&!!${selector(canvas)}`),
    "editor without recovery",
  );
  if (await run(`!!${button("Close guide")}`))
    await click(button("Close guide"));
  await open(file);
  await click(selector('.layers [title="proof"]'));
  await click(button("Color & Swatches"));
  assert.equal(await attr("fill"), "hsl(32, 90%, 50%)");
  assert.equal(await attr("stroke"), "ReD");
  await click(button("Export SVG copy"));
  const before = await downloaded("paint-edited.svg");
  await rm(join(downloads, "paint-edited.svg"));
  await text("Search swatches", "blue-500");
  await click(button("Apply blue-500"));
  assert.equal(await attr("fill"), "#3b82f6");
  assert.equal(await attr("stroke"), "ReD");
  await click(button("Undo"));
  await click(button("Export SVG copy"));
  assert.equal(
    await downloaded("paint-edited.svg"),
    before,
    "one Undo restores literal SVG bytes",
  );
  await rm(join(downloads, "paint-edited.svg"));
  if (
    !(await run(
      `${selector('.layers [title="proof"]')}.getAttribute('aria-pressed') === 'true'`,
    ))
  )
    await click(selector('.layers [title="proof"]'));
  await click(button("Stroke"));
  await click(button("None"));
  assert.equal(await attr("stroke"), "none");
  await text("Color values", "#0f00");
  assert.equal(await run("document.activeElement.value"), "#0f00");
  await key("Enter", 13);
  assert.equal(await attr("stroke"), "#00ff00");
  assert.equal(await attr("stroke-opacity"), "0");
  assert.equal(await attr("fill"), "hsl(32, 90%, 50%)");
  await click(button("Export SVG copy"));
  const edited = await downloaded("paint-edited.svg");
  assert.match(edited, /width="40mm" height="30mm" viewBox="12 -4 40 30"/);
  assert.match(edited, /x="20" y="0" width="20" height="15"/);
  assert.doesNotMatch(edited, /data-vs|pyrakmon-palette/);
  await screen("color-swatches-desktop");
  await open(join(downloads, "paint-edited.svg"), true);
  await click(button("Export SVG copy"));
  assert.equal(
    await downloaded("paint-edited-edited.svg"),
    edited,
    "reopened SVG exports byte-for-byte",
  );
  await rm(join(downloads, "paint-edited-edited.svg"));
  if (evidence) await writeFile(join(evidence, "paint-edited.svg"), edited);
  await click(selector('.layers [title="proof"]'));
  await click(button("Fill"));
  await click(button("Swap"));
  assert.equal(await attr("fill"), "#00ff00");
  assert.equal(await attr("fill-opacity"), "0");
  assert.equal(await attr("stroke"), "hsl(32, 90%, 50%)");
  await click(button("Undo"));
  assert.equal(await attr("fill"), "hsl(32, 90%, 50%)");
  await click(selector('.layers [title="proof"]'));
  await lastOption("Color model");
  await key("ArrowUp", 38);
  await text("Color values", "70 0.4 40");
  await key("Enter", 13);
  assert.equal(await attr("fill"), "#ff682c");
  await text("Paint opacity (%)", "101");
  await key("Enter", 13);
  assert.equal(await attr("fill-opacity"), null);
  await text("Paint opacity (%)", "55");
  await key("Enter", 13);
  assert.equal(await attr("fill-opacity"), "0.55");
  await text("Palette name", "Tailwind study");
  await click(button("Duplicate palette"));
  await text("Search swatches", "blue-500");
  await click(button("Delete blue-500"));
  await click(button("Delete palette"));
  await text("Search swatches", "blue-500");
  assert.equal(
    await run(`!!${button("Apply blue-500")}`),
    true,
    "editing a copy does not change the seed",
  );
  await text("Palette name", "Studio");
  await click(button("New palette"));
  await text("Swatch name", "Purple");
  await text("Swatch hex", "#800080");
  await click(button("Save swatch"));
  await text("Swatch name", "Sea");
  await text("Swatch hex", "#039");
  await click(button("Save swatch"));
  await click(button("Edit Sea"));
  await text("Swatch name", "Sea glass");
  await click(button("Save swatch"));
  await click(button("Move Sea glass up"));
  await text("Palette name", "Workshop");
  await click(button("Rename palette"));
  await click(button("Export palette JSON"));
  const json = await downloaded("Workshop.palette.json");
  assert.deepEqual(
    JSON.parse(json).palette.swatches.map(({ name }) => name),
    ["Sea glass", "Purple"],
  );
  await click(button("Delete palette"));
  await files(
    'input[aria-label="Import palette JSON"]',
    join(downloads, "Workshop.palette.json"),
  );
  await waitFor(
    () =>
      run(
        `${selector('select[aria-label="Application palette"]')}.value === 'Workshop'`,
      ),
    "valid palette import",
  );
  const bad = join(dir, "bad.json");
  await writeFile(bad, json.replace('"version": 1', '"version": 2'));
  await files('input[aria-label="Import palette JSON"]', bad);
  await waitFor(
    () =>
      run(
        `document.querySelector('[aria-label="Color & Swatches panel"]').innerText.includes('Unsupported palette JSON')`,
      ),
    "invalid palette rejected",
  );
  await click(button("Delete Purple"));
  await send("Page.reload");
  await waitFor(() => run(`!!${button("Color & Swatches")}`), "editor reloads");
  if (await run(`!!${button("Close guide")}`))
    await click(button("Close guide"));
  await open(file);
  await click(selector('.layers [title="proof"]'));
  await click(button("Color & Swatches"));
  await run(`${selector('select[aria-label="Application palette"]')}.focus()`);
  await key("End", 35);
  await key("Enter", 13);
  assert.equal(
    await run(`${selector('select[aria-label="Application palette"]')}.value`),
    "Workshop",
  );
  assert.equal(await run(`!!${button("Apply Purple")}`), false);
  await send("Emulation.setDeviceMetricsOverride", {
    width: 400,
    height: 760,
    deviceScaleFactor: 1,
    mobile: false,
  });
  await run(
    "new Promise(ok=>requestAnimationFrame(()=>requestAnimationFrame(()=>ok(true))))",
  );
  if (!(await run(`!!${button("Apply Sea glass")}`)))
    await click(button("Open right sidebar"));
  await click(button("Apply Sea glass"));
  assert.equal(await attr("fill"), "#003399");
  assert.equal(await attr("stroke"), "ReD");
  await screen("color-swatches-split");
  for (const width of [400, 1280]) {
    await send("Emulation.setDeviceMetricsOverride", {
      width,
      height: 760,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await send("Page.navigate", { url: target });
    await waitFor(
      () => run(`!!${button("Editable project")}`),
      "project controls",
    );
    if (await run(`!!${button("Close guide")}`))
      await click(button("Close guide"));
    await open(file);
    if (await run(`!!${button("Open right sidebar")}`))
      await click(button("Open right sidebar"));
    await click(button("Color & Swatches"));
    const stored = await run(
      `localStorage.getItem('pyrakmon.swatches.application.v1')`,
    );
    await click(button("Document palettes"));
    await text("Palette name", "Project inks");
    await click(button("New palette"));
    await text("Swatch name", "Teal");
    await text("Swatch hex", "#028a");
    await key("Enter", 13);
    await click(button("Undo"));
    assert.equal(await run(`!!${button("Apply Teal")}`), false);
    await click(button("Redo"));
    assert.equal(await run(`!!${button("Apply Teal")}`), true);
    await text("Palette name", "Copy of inks");
    await click(button("Duplicate palette"));
    await text("Palette name", "Spare inks");
    await click(button("Rename palette"));
    await text("Swatch name", "Slate");
    await text("Swatch hex", "#333");
    await click(button("Save swatch"));
    await click(button("Move Slate up"));
    await click(button("Export palette JSON"));
    const spare = await downloaded("Spare inks.palette.json");
    assert.deepEqual(
      JSON.parse(spare).palette.swatches.map(({ name }) => name),
      ["Slate", "Teal"],
    );
    await click(button("Delete palette"));
    await files(
      'input[aria-label="Import palette JSON"]',
      join(downloads, "Spare inks.palette.json"),
    );
    await waitFor(
      () =>
        run(
          `${selector('select[aria-label="Document palette"]')}.value === 'Spare inks'`,
        ),
      "document palette JSON imported",
    );
    await files('input[aria-label="Import palette JSON"]', bad);
    await waitFor(
      () =>
        run(
          `${selector('[aria-label="Color & Swatches panel"]')}.innerText.includes('Unsupported palette JSON')`,
        ),
      "invalid document palette import is local",
    );
    assert.equal(
      await run(`${selector('select[aria-label="Document palette"]')}.value`),
      "Spare inks",
    );
    await click(button("Delete Slate"));
    assert.equal(await run(`!!${button("Apply Slate")}`), false);
    await click(button("Delete palette"));
    await rm(join(downloads, "Spare inks.palette.json"));
    assert.equal(
      await run(`localStorage.getItem('pyrakmon.swatches.application.v1')`),
      stored,
    );
    if (await run(`!!${button("Open left sidebar")}`))
      await click(button("Open left sidebar"));
    await click(selector('.layers [title="proof"]'));
    if (!(await run(`!!${button("Apply Teal")}`)))
      await click(button("Open right sidebar"));
    await click(button("Link Teal"));
    assert.equal(await attr("fill"), "#002288");
    assert.equal(await attr("stroke"), "ReD");
    await click(button("Stroke"));
    await click(button("Link Teal"));
    assert.equal(await attr("stroke"), "#002288");
    await click(button("Edit Teal"));
    await text("Swatch name", "Tide");
    await text("Swatch hex", "#0a6c");
    await click(button("Save swatch"));
    assert.equal(await attr("fill"), "#00aa66");
    assert.equal(await attr("stroke"), "#00aa66");
    assert.equal(await attr("stroke-opacity"), "0.8");
    await click(button("Undo"));
    assert.equal(await attr("fill"), "#002288");
    assert.equal(await attr("stroke"), "#002288");
    await click(button("Undo"));
    assert.equal(await attr("stroke"), "ReD");
    await click(button("Fill"));
    await click(button("Delete Teal"));
    assert.equal(
      await attr("fill"),
      "#002288",
      "deleting a swatch keeps its last resolved fill",
    );
    assert.equal(await attr("data-vs-global-fill"), null);
    await click(button("Undo"));
    assert.ok(await attr("data-vs-global-fill"));
    assert.equal(await run(`${button("Redo")}.disabled`), false);
    await screen(`document-palettes-${width}`);
    const filename = "paint.pyrakmon.json";
    const downloadPath = join(downloads, filename);
    await click(button("Editable project"));
    await click(button("Save project"));
    const saved = await downloaded(filename);
    const envelope = JSON.parse(saved);
    assert.deepEqual(
      envelope.palettes.map((p) => p.name),
      ["Project inks"],
    );
    assert.match(
      envelope.artwork,
      /width="40mm" height="30mm" viewBox="12 -4 40 30"/,
    );
    assert.match(envelope.artwork, /x="20" y="0" width="20" height="15"/);
    const badProject = join(dir, "invalid.pyrakmon.json");
    const invalidUtf8 = join(dir, "invalid-utf8.pyrakmon.json");
    const invalidBytes = Buffer.from(
      JSON.stringify({ ...envelope, name: "!invalid.svg" }),
    );
    invalidBytes[invalidBytes.indexOf("!invalid.svg")] = 255;
    await writeFile(invalidUtf8, invalidBytes);
    await files('input[aria-label="Open project file"]', invalidUtf8);
    await waitFor(
      () =>
        run(
          `document.querySelector('dialog[aria-label="Editable project"] [role="status"]')?.textContent.includes('valid UTF-8')`,
        ),
      "local invalid UTF-8 error",
    );
    await writeFile(badProject, JSON.stringify({ ...envelope, palettes: [] }));
    await files('input[aria-label="Open project file"]', badProject);
    await waitFor(
      () =>
        run(
          `document.querySelector('dialog[aria-label="Editable project"] [role="status"]')?.textContent.includes('Invalid project global paint reference')`,
        ),
      "local dangling binding error",
    );
    assert.equal(await attr("fill"), "#002288");
    assert.equal(
      await run(
        `!!document.querySelector('.replacement-discard')?.closest('dialog[open]')`,
      ),
      false,
    );
    await screen(
      `project-rejected-${width}`,
      'dialog[aria-label="Editable project"]',
    );
    await rm(downloadPath);
    await click(button("Save project"));
    assert.equal(
      await downloaded(filename),
      saved,
      "rejection leaves artwork and palettes byte-exact",
    );
    const bomProject = join(dir, "utf8-bom.pyrakmon.json");
    await writeFile(
      bomProject,
      `\uFEFF${JSON.stringify({ ...envelope, name: "Épreuve.svg" })}`,
    );
    await files('input[aria-label="Open project file"]', bomProject);
    await waitFor(
      () =>
        run(
          `!!document.querySelector('.replacement-discard')?.closest('dialog[open]')`,
        ),
      "guarded project reopen",
    );
    await click(button("Cancel"));
    assert.equal(await attr("fill"), "#002288");
    assert.equal(
      await run(`!!${button("Unlink fill")}`),
      true,
      "bound shape still selected",
    );
    await click(button("Redo"));
    assert.equal(await attr("data-vs-global-fill"), null);
    await click(button("Undo"));
    assert.ok(await attr("data-vs-global-fill"));
    await click(button("Undo"));
    assert.equal(await attr("fill"), "hsl(32, 90%, 50%)");
    await click(button("Editable project"));
    await files('input[aria-label="Open project file"]', downloadPath);
    await waitFor(
      () =>
        run(
          `!!document.querySelector('.replacement-discard')?.closest('dialog[open]')`,
        ),
      "guarded project reopen after Undo",
    );
    await click(button("Discard and open"));
    assert.equal(await attr("fill"), "#002288");
    assert.equal(await run(`${button("Undo")}.disabled`), true);
    await rm(downloadPath);
    await click(button("Editable project"));
    await click(button("Save project"));
    assert.equal(
      await downloaded(filename),
      saved,
      "project re-save is byte identical",
    );
    await click(button("Close project"));
    await click(button("Edit Teal"));
    await text("Swatch hex", "#fff");
    await click(button("Save swatch"));
    assert.equal(await attr("fill"), "#ffffff", "reopened fill is still bound");
    assert.equal(await attr("stroke"), "ReD");
    await click(button("Undo"));
    await rm(join(downloads, "paint-edited.svg"));
    await click(button("Export SVG copy"));
    const plain = await downloaded("paint-edited.svg");
    assert.match(plain, /fill="#002288"/);
    assert.doesNotMatch(plain, /data-vs-|Project inks|pyrakmon/);
    await open(join(downloads, "paint-edited.svg"));
    assert.equal(await attr("fill"), "#002288");
    assert.equal(await attr("data-vs-global-fill"), null);
    assert.deepEqual(
      await run(
        `${selector('select[aria-label="Document palette"]')} ? [...${selector('select[aria-label="Document palette"]')}.options].map(option=>option.value) : []`,
      ),
      [""],
    );
    await click(button("Export SVG copy"));
    assert.equal(await downloaded("paint-edited-edited.svg"), plain);
    await rm(join(downloads, "paint-edited-edited.svg"));
    if (evidence) {
      await writeFile(join(evidence, `paint-${width}.pyrakmon.json`), saved);
      await writeFile(join(evidence, `paint-${width}.svg`), plain);
    }
    await rm(downloadPath);
  }
  const recentKey = "pyrakmon.swatches.recent.v1";
  const storedRecent = () =>
    run(`JSON.parse(localStorage.getItem('${recentKey}'))`);
  const panelText = (text) =>
    run(
      `${selector('[aria-label="Color & Swatches panel"]')}.textContent.includes(${JSON.stringify(text)})`,
    );
  async function showColor() {
    if (await run(`!!${button("Open right sidebar")}`))
      await click(button("Open right sidebar"));
    if (!(await run(`!!${selector('[aria-label="Color & Swatches panel"]')}`)))
      await click(button("Color & Swatches"));
  }
  for (const width of [400, 1280]) {
    await send("Emulation.setDeviceMetricsOverride", {
      width,
      height: 760,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await send("Page.navigate", { url: target });
    await waitFor(() => run(`!!${selector(canvas)}`), "11C editor mounts");
    if (await run(`!!${button("Close guide")}`))
      await click(button("Close guide"));
    const stem = `derived-${width}`;
    const source = join(dir, `${stem}.svg`);
    await writeFile(
      source,
      `<svg xmlns="http://www.w3.org/2000/svg" width="40mm" height="30mm" viewBox="12 -4 40 30" fill="none">
      <g fill="#AbC" stroke="ReD" stroke-opacity="50%">
        <rect id="proof" x="20" y="0" width="20" height="15" fill="inherit"/>
      </g>
      <rect x="12" y="0" width="5" height="5" fill="rgb(170 187 204)" stroke="rgba(255, 0, 0, .5)"/>
      <line x1="12" y1="16" x2="32" y2="16" fill="yellow" stroke="rgb(0 0 255 / 50%)" stroke-opacity=".5"/>
      <rect x="12" y="8" width="5" height="5" fill="hsl(120, 100%, 50%)" stroke="#ABC8"/>
      <rect x="12" y="18" width="5" height="5" fill="Black"/>
      <rect width="3" height="3" fill="currentColor" stroke="notacolor"/>
      <rect width="3" height="3" fill="CanvasText" stroke="orange" stroke-opacity="bad"/>
      <rect width="3" height="3" fill="transparent" stroke="blue" stroke-opacity="0"/>
    </svg>`,
    );
    await open(source);
    await showColor();
    const app = await run(
      "localStorage.getItem('pyrakmon.swatches.application.v1')",
    );
    assert.equal(await run(`!!${button("Create from document")}`), false);
    await click(button("Document palettes"));
    const exportName = `${stem}-edited.svg`;
    await click(button("Export SVG copy"));
    const unchanged = await downloaded(exportName);
    await rm(join(downloads, exportName));
    await run(`document.addEventListener('click', e => {
      if (e.target.closest('button')?.textContent.trim() === 'Create from document') document.body.dataset.deriveTrusted = String(e.isTrusted);
    })`);
    await click(button("Create from document"));
    assert.equal(await run("document.body.dataset.deriveTrusted"), "true");
    assert.ok(
      await panelText(
        "Collected 6 colors. Skipped 4 unsupported paint values.",
      ),
    );
    await screen(`11c-derived-${width}`);
    await click(button("Undo"));
    assert.equal(
      await run(`${selector('select[aria-label="Document palette"]')}.value`),
      "",
    );
    await click(button("Redo"));
    assert.equal(
      await run(`${selector('select[aria-label="Document palette"]')}.value`),
      "Document colors",
    );
    await click(button("Export SVG copy"));
    assert.equal(
      await downloaded(exportName),
      unchanged,
      "derive, Undo and Redo leave SVG bytes alone",
    );
    await rm(join(downloads, exportName));
    await click(button("Editable project"));
    await click(button("Save project"));
    const projectName = `${stem}.pyrakmon.json`;
    const project = await downloaded(projectName);
    const parsed = JSON.parse(project);
    assert.equal(parsed.artwork, unchanged);
    assert.deepEqual(
      parsed.palettes.map(({ name }) => name),
      ["Document colors"],
    );
    assert.deepEqual(
      parsed.palettes[0].swatches.map(({ hex, alpha }) => [hex, alpha]),
      [
        ["#aabbcc", 1],
        ["#ff0000", 0.5],
        ["#0000ff", 0.25],
        ["#00ff00", 1],
        ["#aabbcc", 136 / 255],
        ["#000000", 1],
      ],
    );
    assert.equal(
      await run("localStorage.getItem('pyrakmon.swatches.application.v1')"),
      app,
    );
    await click(button("Close project"));

    if (await run(`!!${button("Open left sidebar")}`))
      await click(button("Open left sidebar"));
    await click(selector('.layers [title="proof"]'));
    await showColor();
    await click(button("Stroke"));
    for (const value of ["#ABC", "#765432", "#aabbcc", "bad"]) {
      await text("Color values", value);
      await key("Enter", 13);
    }
    assert.ok(await panelText("Enter #RGB"));
    const recent = await storedRecent();
    assert.deepEqual(recent.slice(0, 2), ["#aabbcc", "#765432"]);
    assert.equal(recent.filter((hex) => hex === "#aabbcc").length, 1);
    await text("Color values", "#0000");
    await key("Enter", 13);
    assert.equal(await attr("stroke-opacity"), "0");
    await click(button("None"));
    assert.deepEqual(await storedRecent(), recent);
    await send("Page.reload");
    await waitFor(() => run(`!!${selector(canvas)}`), "11C editor reloads");
    if (await run(`!!${button("Close guide")}`))
      await click(button("Close guide"));
    await open(source);
    if (await run(`!!${button("Open left sidebar")}`))
      await click(button("Open left sidebar"));
    await click(selector('.layers [title="proof"]'));
    await showColor();
    await click(button("Stroke"));
    const recentButton = button("Apply recent #765432");
    assert.ok(await run(`!!${recentButton}`));
    await click(recentButton);
    assert.equal(await attr("stroke"), "#765432");
    assert.equal(
      await attr("stroke-opacity"),
      null,
      "recent color keeps inherited paint opacity",
    );
    assert.equal(await attr("fill"), "inherit");
    assert.equal((await storedRecent())[0], "#765432");
    await screen(`11c-recent-${width}`);
    await click(button("Undo"));
    await click(button("Export SVG copy"));
    assert.equal(
      await downloaded(exportName),
      unchanged,
      "Undo of a recent pick restores SVG bytes",
    );
    await rm(join(downloads, exportName));
    await click(button("Editable project"));
    await files(
      'input[aria-label="Open project file"]',
      join(downloads, projectName),
    );
    await waitFor(
      () => run(`!${selector('dialog[aria-label="Editable project"][open]')}`),
      "derived project finishes reading before inspecting the replacement guard",
    );
    if (
      await run(
        `!!document.querySelector('.replacement-discard')?.closest('dialog[open]')`,
      )
    )
      await click(button("Discard and open"));
    await showColor();
    await click(button("Document palettes"));
    await waitFor(
      () => run(`!!${button("Apply #000000 · 6")}`),
      "derived palette reopened from the editable project",
    );
    if (evidence) {
      await writeFile(join(evidence, projectName), project);
      await writeFile(join(evidence, `${stem}-unchanged.svg`), unchanged);
    }
    console.log(
      `PASS: Stage 11C trusted Chromium at ${width}×760: persisted recent colors, one-step Undo, ordered derived palette, unchanged SVG, editable project reopen`,
    );
  }
  for (const [label, shapes, expected] of [
    [
      "unsupported",
      '<rect id="proof" width="1" height="1" fill="currentColor"/>',
      "No eligible solid fill or stroke colors. Skipped 1 unsupported paint values.",
    ],
    [
      "overflow",
      Array.from(
        { length: 129 },
        (_, i) =>
          `<rect ${i === 0 ? 'id="proof"' : ""} width="1" height="1" fill="#${i.toString(16).padStart(6, "0")}"/>`,
      ).join(""),
      "Document colors are limited to 128 distinct paints. No palette was created.",
    ],
  ]) {
    const source = join(dir, `${label}.svg`);
    await writeFile(
      source,
      `<svg xmlns="http://www.w3.org/2000/svg" width="40mm" height="30mm" viewBox="0 0 40 30">${shapes}</svg>`,
    );
    await open(source);
    await showColor();
    await click(button("Document palettes"));
    const recent = await storedRecent();
    await click(button("Create from document"));
    assert.ok(await panelText(expected));
    assert.equal(await run(`${button("Undo")}.disabled`), true);
    assert.equal(
      await run(`${selector('select[aria-label="Document palette"]')}.value`),
      "",
    );
    assert.deepEqual(await storedRecent(), recent);
  }
  console.log(
    "PASS: Stage 11C unsupported-only and over-limit derivation leave palette library, history and recents untouched",
  );
  for (const width of [400, 1280]) {
    await send("Emulation.setDeviceMetricsOverride", {
      width,
      height: 760,
      deviceScaleFactor: 1,
      mobile: false,
    });
    const stem = `lab-${width}`;
    const labFile = join(dir, `${stem}.svg`);
    await writeFile(
      labFile,
      fixture.replace(
        'stroke-width="2"',
        'stroke-width="2" fill-opacity="0.42" stroke-opacity="0.21"',
      ),
    );
    await send("Page.navigate", { url: target });
    await waitFor(() => run(`!!${selector(canvas)}`), "Lab editor mounts");
    if (await run(`!!${button("Close guide")}`))
      await click(button("Close guide"));
    await open(labFile);
    await click(button("Export SVG copy"));
    const initial = await downloaded(`${stem}-edited.svg`);
    await rm(join(downloads, `${stem}-edited.svg`));
    if (await run(`!!${button("Open left sidebar")}`))
      await click(button("Open left sidebar"));
    await click(selector('.layers [title="proof"]'));
    await showColor();
    const paintModel = await lastOption("Color model");
    assert.equal(await run(`${paintModel}.value`), "lab");
    const priorRecent = await storedRecent();
    await text("Color values", "51.2345 -13.6271 16.2401");
    await key("Enter", 13);
    assert.equal(await attr("fill"), "#6a805d");
    assert.equal(await attr("fill-opacity"), "0.42");
    await text("Color values", "56.03 32.3 -88.58");
    await key("Enter", 13);
    assert.equal(await attr("fill"), "#5978ff");
    assert.equal(await attr("fill-opacity"), "0.42");
    assert.equal(await attr("stroke"), "ReD");
    assert.equal(await attr("stroke-opacity"), "0.21");
    const recent = await storedRecent();
    assert.deepEqual(
      recent,
      [
        "#5978ff",
        "#6a805d",
        ...priorRecent.filter((hex) => hex !== "#5978ff" && hex !== "#6a805d"),
      ].slice(0, 12),
      "Lab object edits store only canonical sRGB hex, newest first",
    );
    assert.ok(await run(`!!${button("Apply recent #5978ff")}`));
    const status = '#paint-lab-help ~ [role="status"]';
    assert.match(
      await run(`${selector(status)}.textContent`),
      /clipped to sRGB · #5978ff/,
    );
    await run(`${selector(status)}.scrollIntoView({block:'center'})`);
    await screen(`${stem}-clipping`);
    await text("Color values", "50 0 126");
    await key("Enter", 13);
    assert.match(await run(`${selector(status)}.textContent`), /requires L\*/);
    assert.equal(await attr("fill"), "#5978ff");
    assert.deepEqual(await storedRecent(), recent);
    await run(`${selector(status)}.scrollIntoView({block:'center'})`);
    await screen(`${stem}-rejected`);
    await click(button("Undo"));
    assert.equal(await attr("fill"), "#6a805d");
    await click(button("Undo"));
    await click(button("Export SVG copy"));
    assert.equal(
      await downloaded(`${stem}-edited.svg`),
      initial,
      "Lab Undo restores literal artwork bytes",
    );
    await rm(join(downloads, `${stem}-edited.svg`));
    await click(button("Document palettes"));
    await text("Palette name", "Lab inks");
    await click(button("New palette"));
    await text("Swatch name", "Wide blue");
    await lastOption("Swatch color model");
    await text("Swatch Lab values", "56.03 32.3 -88.58");
    await text("Swatch opacity (%)", "35");
    await click(button("Save swatch"));
    assert.deepEqual(
      await storedRecent(),
      recent,
      "saving a swatch is not a pick",
    );
    await click(button("Link Wide blue"));
    assert.equal(await attr("fill"), "#5978ff");
    assert.equal(await attr("fill-opacity"), "0.35");
    await click(button("Export palette JSON"));
    const palette = await downloaded("Lab inks.palette.json");
    const swatch = {
      name: "Wide blue",
      hex: "#5978ff",
      alpha: 0.35,
      labD50: [56.03, 32.3, -88.58],
    };
    assert.deepEqual(JSON.parse(palette).palette.swatches, [swatch]);
    await rm(join(downloads, "Lab inks.palette.json"));
    await click(button("Editable project"));
    await click(button("Save project"));
    const projectPath = join(downloads, `${stem}.pyrakmon.json`);
    const project = await downloaded(`${stem}.pyrakmon.json`);
    assert.deepEqual(JSON.parse(project).palettes[0].swatches, [swatch]);
    await files('input[aria-label="Open project file"]', projectPath);
    await waitFor(
      () =>
        run(
          `!!document.querySelector('.replacement-discard')?.closest('dialog[open]')`,
        ),
      "guarded Lab project reopen",
    );
    await click(button("Discard and open"));
    await click(button("Edit Wide blue"));
    const labInput = selector('input[aria-label="Swatch Lab values"]');
    assert.equal(await run(`${labInput}.value`), "56.03 32.3 -88.58");
    await run(`${labInput}.scrollIntoView({block:'center'})`);
    await screen(`${stem}-source-reopen`);
    await text("Swatch Lab values", "51.2345 -13.6271 16.2401");
    await click(button("Save swatch"));
    assert.equal(
      await attr("fill"),
      "#6a805d",
      "the reopened swatch is still linked",
    );
    assert.equal(await attr("fill-opacity"), "0.35");
    await click(button("Undo"));
    assert.equal(await attr("fill"), "#5978ff");
    await click(button("Export SVG copy"));
    const svgPath = join(downloads, `${stem}-edited.svg`);
    const svg = await downloaded(`${stem}-edited.svg`);
    assert.match(svg, /width="40mm" height="30mm" viewBox="12 -4 40 30"/);
    assert.match(svg, /x="20" y="0" width="20" height="15"/);
    assert.match(
      svg,
      /fill="#5978ff" stroke="ReD" stroke-width="2" fill-opacity="0.35" stroke-opacity="0.21"/,
    );
    assert.doesNotMatch(svg, /data-vs-|labD50|Lab inks/);
    await open(svgPath);
    await click(button("Export SVG copy"));
    assert.equal(
      await downloaded(`${stem}-edited-edited.svg`),
      svg,
      "Lab-derived plain SVG reexports byte-for-byte",
    );
    if (evidence) {
      await writeFile(join(evidence, `${stem}.svg`), svg);
      await writeFile(join(evidence, `${stem}.pyrakmon.json`), project);
      await writeFile(join(evidence, `${stem}.palette.json`), palette);
      await writeFile(
        join(evidence, `${stem}.recent.json`),
        JSON.stringify(recent),
      );
    }
    await screen(`${stem}-svg-reopen`);
  }
  if (evidence) {
    await writeFile(join(evidence, "Workshop.palette.json"), json);
    await send("Page.navigate", {
      url: pathToFileURL(join(downloads, "paint-edited.svg")).href,
    });
    await waitFor(
      () =>
        run(
          "document.documentElement.namespaceURI === 'http://www.w3.org/2000/svg'",
        ),
      "export renders as standalone SVG",
    );
    await screen("exported-svg-chromium");
  }
  console.log(
    "PASS: Chromium 400/1280: palette isolation, invalid import atomicity, D50 Lab clipping and validation, sRGB recents, source coordinates, project save/reopen, Undo/Redo, and physical SVG export/reopen",
  );
  const externalRequests = [];
  socket.addEventListener("message", ({ data }) => {
    const event = JSON.parse(data);
    if (
      event.method === "Network.requestWillBeSent" &&
      /^https?:/.test(event.params.request.url)
    )
      externalRequests.push(event.params.request.url);
  });
  await send("Network.enable");
  for (const width of [400, 1280]) {
    await send("Emulation.setDeviceMetricsOverride", {
      width,
      height: 760,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await send("Page.navigate", { url: target });
    await waitFor(
      () => run(`!!${selector(canvas)}`),
      "eyedropper editor mounts",
    );
    if (await run(`!!${button("Close guide")}`))
      await click(button("Close guide"));
    const stem = `eyedropper-${width}`;
    const source = join(dir, `${stem}.svg`);
    const art = `<svg xmlns="http://www.w3.org/2000/svg" width="84mm" height="6cm" viewBox="-20 10 140 100">
      <rect id="proof" x="-10" y="28" width="16" height="14" fill="#fedcba" stroke="#087650" stroke-opacity=".75"/>
      <rect x="22" y="26" width="64" height="40" fill="red"/>
      <g transform="translate(46 32)" opacity=".5"><rect width="62" height="28" fill="blue" fill-opacity="50%"/></g>
      <path d="M52 74 H100" fill="none" stroke="#00aa66" stroke-width="3" vector-effect="non-scaling-stroke"/>
      <rect x="-30" y="50" width="10" height="14" fill="orange"/>
    </svg>`;
    await writeFile(source, art);
    await open(source);
    const pickButton = button("Pick artwork color");
    const status = (text) =>
      waitFor(
        () =>
          run(
            `${selector(".status-message")}.textContent.includes(${JSON.stringify(text)})`,
          ),
        text,
      );
    const focus = (expression) =>
      waitFor(
        () => run(`document.activeElement === ${expression}`),
        `focus: ${expression}`,
      );
    const chooseProof = async () => {
      if (await run(`!!${button("Open left sidebar")}`))
        await click(button("Open left sidebar"));
      await click(selector('.layers [title="proof"]'));
      await showColor();
    };
    const pick = async () => {
      await click(pickButton);
      await focus(selector(canvas));
    };
    const at = (x, y) =>
      run(`(() => {
        const p = new DOMPoint(${x}, ${y}).matrixTransform(${selector(artwork)}.getScreenCTM());
        if (!document.elementFromPoint(p.x, p.y)?.closest(${JSON.stringify(canvas)})) throw Error('Pick point not on canvas');
        return [p.x, p.y];
      })()`);
    const download = async (name, remove = true) => {
      await click(button("Export SVG copy"));
      const svg = await downloaded(name);
      if (remove) await rm(join(downloads, name));
      return svg;
    };
    const noEdit = async () => {
      assert.equal(await run(`${button("Undo")}.disabled`), true);
      assert.equal(await attr("fill"), "#fedcba");
      assert.equal(await attr("stroke"), "#087650");
    };
    await chooseProof();
    const name = `${stem}-edited.svg`;
    const before = await download(name);
    const recent = await storedRecent();
    await run(`${button("None")}.focus()`);
    await key("Tab", 9);
    await focus(pickButton);
    await key("Enter", 13);
    await focus(selector(canvas));
    await status("Click artwork to pick Fill");
    await screen(`${stem}-armed`);
    await key("Escape", 27);
    await focus(pickButton);
    await status("Artwork pick canceled");
    await screen(`${stem}-canceled`);
    await noEdit();

    // Cancel after rasterization starts but before its result can be committed.
    await run(`(() => {
      const decode = Image.prototype.decode;
      Image.prototype.decode = async function () {
        const ready = decode.call(this);
        await new Promise(resolve => { window.finishPickDecode = resolve; });
        return ready;
      };
      window.restorePickDecode = () => { Image.prototype.decode = decode; };
    })()`);
    await pick();
    await clickAt(await at(55, 45));
    await waitFor(
      () => run("!!window.finishPickDecode"),
      "pick decoding is pending",
    );
    await key("Escape", 27);
    await focus(pickButton);
    await run("window.finishPickDecode(); window.restorePickDecode();");
    await noEdit();

    await pick();
    await clickAt(await at(110, 82));
    await status("transparent");
    await focus(pickButton);
    await pick();
    const rotate = await run(`(() => {
      const handle = ${selector(`${canvas} [data-handle="rotate"]`)};
      const {x, y, width, height} = handle.getBoundingClientRect();
      return [x + width/2, y + height/2];
    })()`);
    await clickAt(rotate);
    await status("transparent");
    await focus(pickButton);
    await screen(`${stem}-overlay-refused`);
    await pick();
    await clickAt(await at(-25, 55));
    await status("Outside the artboard");
    await focus(pickButton);
    await noEdit();
    assert.equal(
      await download(name),
      before,
      "refusals and canceled decode leave exact SVG bytes",
    );
    assert.deepEqual(await storedRecent(), recent);

    await pick();
    await run(`(() => {
      const chat = document.createElement('textarea'); chat.id = 'eyedropper-chat';
      chat.style = 'position:fixed;top:0;left:0;z-index:9999';
      chat.addEventListener('keydown', e => { if (e.key === 'Escape') chat.dataset.escaped = String(e.isTrusted && !e.defaultPrevented); });
      document.body.append(chat);
    })()`);
    const chat = selector("#eyedropper-chat");
    await click(chat);
    await key("Escape", 27);
    await key("z", 90);
    assert.equal(await run(`${chat}.dataset.escaped`), "true");
    await focus(chat);
    await status("Artwork pick canceled");
    await run(`${chat}.remove()`);
    await noEdit();

    const scaleBefore = await run(`${selector(artwork)}.getScreenCTM().a`);
    await click(button("Zoom in"));
    await showColor();
    await pick();
    assert.ok(
      (await run(`${selector(artwork)}.getScreenCTM().a`)) > scaleBefore * 1.19,
    );
    const [panX, panY] = await at(55, 45);
    for (const [type, x, y, buttons] of [
      ["mousePressed", panX, panY, 4],
      ["mouseMoved", panX + 18, panY + 13, 4],
      ["mouseReleased", panX + 18, panY + 13, 0],
    ])
      await send("Input.dispatchMouseEvent", {
        type,
        x,
        y,
        buttons,
        button: "middle",
        clickCount: 1,
      });
    const [x, y] = await at(55, 45);
    assert.ok(x > panX + 16 && y > panY + 11, "real pan changed artwork CTM");
    await run(
      `document.addEventListener('pointerdown', e => document.body.dataset.pickTrusted = String(e.isTrusted), { once: true, capture: true })`,
    );
    await clickAt([x, y]);
    await status("Picked Fill");
    assert.equal(await run("document.body.dataset.pickTrusted"), "true");
    assert.equal(await attr("fill"), "#bf0040");
    assert.equal(await attr("fill-opacity"), "1");
    assert.equal(await attr("stroke"), "#087650");
    assert.equal(await attr("stroke-opacity"), ".75");
    await screen(`${stem}-fill`);
    await click(button("Undo"));
    assert.equal(
      await download(name),
      before,
      "one Undo restores literal SVG bytes",
    );
    await noEdit();

    await pick();
    await clickAt(await at(74, 74));
    await status("Picked Fill");
    assert.equal(
      await attr("fill"),
      "#00aa66",
      "samples a rendered non-scaling source stroke",
    );
    await click(button("Undo"));
    await noEdit();

    await click(button("Stroke"));
    await pick();
    await clickAt(await at(98, 45));
    await status("Picked Stroke");
    assert.equal(await attr("stroke"), "#0000ff");
    assert.ok(
      Math.abs(Number(await attr("stroke-opacity")) - 64 / 255) < 0.000001,
    );
    assert.equal(await attr("fill"), "#fedcba");
    const edited = await download(name, false);
    assert.match(edited, /width="84mm" height="6cm" viewBox="-20 10 140 100"/);
    assert.match(edited, /x="-10" y="28" width="16" height="14"/);
    assert.doesNotMatch(edited, /data-pyrakmon|data-handle|data-vs-/);
    await screen(`${stem}-stroke`);
    await open(join(downloads, name), true);
    assert.equal(
      await download(`${stem}-edited-edited.svg`),
      edited,
      "reopened physical SVG reexports byte-for-byte",
    );
    await rm(join(downloads, name));
    if (evidence) {
      await writeFile(join(evidence, `${stem}-before.svg`), before);
      await writeFile(join(evidence, `${stem}-after.svg`), edited);
    }

    const unsupported = join(dir, `${stem}-unsupported.svg`);
    await writeFile(
      unsupported,
      art.replace('fill="red"', 'fill="currentColor"'),
    );
    await open(unsupported);
    await chooseProof();
    await pick();
    await clickAt(await at(55, 45));
    await status("Unsupported SVG paint");
    await focus(pickButton);
    await noEdit();
    await screen(`${stem}-unsupported`);
    console.log(
      `PASS: Stage 11 eyedropper trusted Chromium at ${width}×760: Fill/Stroke composite and alpha, CTM pan/zoom, refusal, Escape focus, adjacent chat, exact Undo and physical SVG reopen`,
    );
  }
  assert.deepEqual(
    externalRequests,
    [],
    "artwork pick workflows never request external resources",
  );

  for (const width of [400, 1280]) {
    const stem = `ase-${width}`;
    const app = `${stem}-app`;
    const doc = `${stem}-doc`;
    const input = 'input[aria-label="Import palette ASE"]';
    const application = selector('select[aria-label="Application palette"]');
    const documentPalette = selector('select[aria-label="Document palette"]');
    const storage = () =>
      run("localStorage.getItem('pyrakmon.swatches.application.v1')");
    const status = (text) => waitFor(() => panelText(text), text);
    const drawing = join(dir, `${stem}.svg`);
    const appFile = join(dir, `${app}.ase`);
    const docFile = join(dir, `${doc}.ase`);
    const malformed = join(dir, `${stem}-bad.ase`);
    const global = join(dir, `${stem}-global.ase`);
    const tooBig = join(dir, `${stem}-big.ase`);
    const original = sampleAse();
    const globalFlag = sampleAse();
    globalFlag.writeUInt16BE(0, globalFlag.length - 2);
    await Promise.all([
      writeFile(drawing, fixture),
      writeFile(appFile, original),
      writeFile(docFile, original),
      writeFile(malformed, original.subarray(0, -1)),
      writeFile(global, globalFlag),
      writeFile(tooBig, Buffer.alloc(1024 * 1024 + 1)),
    ]);
    await send("Emulation.setDeviceMetricsOverride", {
      width,
      height: 760,
      deviceScaleFactor: 1,
      mobile: false,
    });
    async function start() {
      await send("Page.navigate", { url: target });
      await waitFor(() => run(`!!${selector(canvas)}`), "ASE editor mounts");
      if (await run(`!!${button("Close guide")}`))
        await click(button("Close guide"));
      await open(drawing);
      await showColor();
    }
    async function exportBytes(name) {
      await click(button("Export palette ASE"));
      return waitFor(async () => {
        const bytes = await readFile(join(downloads, `${name}.ase`)).catch(
          () => null,
        );
        // Chromium can expose the final name before writing the bytes.
        return bytes && bytes.length >= original.length ? bytes : null;
      }, `${name}.ase download`);
    }
    async function refusal(reason) {
      const before = (await readdir(downloads)).sort();
      await click(button("Export palette ASE"));
      await status(reason);
      assert.deepEqual((await readdir(downloads)).sort(), before);
    }

    await start();
    const beforeApp = await storage();
    await files(input, malformed);
    await status("invalid block length");
    await files(input, tooBig);
    await status("exceeds 1 MiB");
    assert.equal(await storage(), beforeApp);
    await files(input, appFile);
    await status("Imported ASE as standalone 8-bit RGB swatches");
    assert.equal(await run(`${application}.value`), app);
    assert.deepEqual(
      JSON.parse(await storage()).palettes.find((p) => p.name === app).swatches,
      sampleSwatches,
    );
    await click(button("Export palette JSON"));
    assert.deepEqual(
      JSON.parse(await downloaded(`${app}.palette.json`)).palette.swatches,
      sampleSwatches,
    );
    const appBytes = await exportBytes(app);
    if (evidence) await writeFile(join(evidence, `${app}.ase`), appBytes);
    await start();
    await lastOption("Application palette");
    assert.equal(
      await run(`${application}.value`),
      app,
      "application ASE palette persists across reload",
    );
    const savedApp = await storage();
    await click(button("Document palettes"));
    await files(input, global);
    await status("global flag is not a Pyrakmon document paint link");
    assert.equal(await run(`${documentPalette}.value`), "");
    assert.equal(await run(`${button("Undo")}.disabled`), true);
    await run(
      `${button("Export palette ASE")}.scrollIntoView({block:'center'})`,
    );
    await screen(`${stem}-global-refusal`);
    await files(input, docFile);
    await status("Imported ASE as standalone 8-bit RGB swatches");
    assert.equal(await run(`${documentPalette}.value`), doc);
    await files(input, docFile);
    await status("Palette names must be distinct");
    assert.equal(
      await storage(),
      savedApp,
      "document import does not write application storage",
    );
    await click(button("Undo"));
    await showColor();
    if (await run(`!!${application}`)) await click(button("Document palettes"));
    assert.equal(
      await run(`${documentPalette}.value`),
      "",
      "one Undo removes all imported swatches",
    );
    await click(button("Redo"));
    await showColor();
    if (await run(`!!${application}`)) await click(button("Document palettes"));
    assert.equal(await run(`${documentPalette}.value`), doc);
    assert.equal(await attr("fill"), "hsl(32, 90%, 50%)");

    await click(button("Edit Dusk"));
    await text("Swatch opacity (%)", "50");
    await click(button("Save swatch"));
    await refusal("opacity cannot be exported");
    await click(button("Undo"));
    await showColor();
    if (await run(`!!${application}`)) await click(button("Document palettes"));
    if (await run(`!!${button("Open left sidebar")}`))
      await click(button("Open left sidebar"));
    await click(selector('.layers [title="proof"]'));
    await showColor();
    if (await run(`!!${application}`)) await click(button("Document palettes"));
    await click(button("Link Dusk"));
    await refusal("document paint links cannot be exported");
    assert.equal(await attr("fill"), "#2080df");
    await click(button("Unlink fill"));
    await click(button("Edit Dusk"));
    await text("Swatch hex", "#0c3456");
    await click(button("Save swatch"));
    const docBytes = await exportBytes(doc);
    assert.notDeepEqual(docBytes, appBytes);
    await run(
      `${button("Export palette ASE")}.scrollIntoView({block:'center'})`,
    );
    await screen(`${stem}-export`);

    await click(button("Editable project"));
    await click(button("Save project"));
    const projectName = `${stem}.pyrakmon.json`;
    const project = await downloaded(projectName);
    assert.deepEqual(JSON.parse(project).palettes, [
      {
        name: doc,
        swatches: [{ ...sampleSwatches[0], hex: "#0c3456" }, sampleSwatches[1]],
      },
    ]);
    await files(
      'input[aria-label="Open project file"]',
      join(downloads, projectName),
    );
    const discard = selector("dialog[open] .replacement-discard");
    await waitFor(
      () => run(`!!${discard}`),
      "ASE editable project reopen guard",
    );
    await click(discard);
    await showColor();
    if (await run(`!!${application}`)) await click(button("Document palettes"));
    await waitFor(
      () => run(`${documentPalette}.value === ${JSON.stringify(doc)}`),
      "reopened project ASE palette",
    );
    await click(button("Edit Dusk"));
    assert.equal(
      await run(`${selector('input[aria-label="Swatch hex"]')}.value`),
      "#0c3456",
    );
    await click(button("Cancel edit"));
    await rm(join(downloads, `${doc}.ase`));
    assert.deepEqual(
      await exportBytes(doc),
      docBytes,
      "reopened project exports the same ASE bytes",
    );
    if (evidence) await writeFile(join(evidence, `${doc}.ase`), docBytes);
    console.log(
      `PASS: Stage 11 ASE Chromium ${width}×760: application reload, atomic refusals, document Undo/Redo, linked/alpha export refusal, editable project reopen and actual ASE downloads`,
    );
  }
  if (process.env.PYRAKMON_CMYK === "1") {
    const { checkCmyk } = await import("./svelte-cmyk-check.mjs");
    await checkCmyk({
      target,
      canvas,
      dir,
      downloads,
      send,
      run,
      waitFor,
      click,
      selector,
      button,
      key,
      files,
      open,
      attr,
      downloaded,
      screen,
      showColor,
      storedRecent,
      externalRequests,
    });
  }
} finally {
  socket?.close();
  chrome.kill();
  await exited;
  await rm(dir, {
    recursive: true,
    force: true,
    maxRetries: 5,
    retryDelay: 100,
  });
}
