import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { pathToFileURL } from "node:url";

const dir = await mkdtemp(join(tmpdir(), "svelte-pen-"));
const chrome = spawn(
  "chromium",
  [
    "--headless",
    "--disable-frame-rate-limit",
    "--disable-gpu",
    "--remote-debugging-port=0",
    `--user-data-dir=${dir}`,
    "about:blank",
  ],
  { stdio: "ignore" },
);
const exited = once(chrome, "exit");
let socket;
async function waitFor(test, label) {
  for (let i = 0; i < 100; i++) {
    const value = await test();
    if (value) return value;
    await delay(30);
  }
  assert.fail(label);
}
try {
  const [port] = (
    await waitFor(
      () => readFile(join(dir, "DevToolsActivePort"), "utf8").catch(() => null),
      "Chromium debug port",
    )
  ).split("\n");
  const targets = await (
    await fetch(`http://127.0.0.1:${port}/json/list`)
  ).json();
  socket = new WebSocket(
    targets.find((target) => target.type === "page").webSocketDebuggerUrl,
  );
  await once(socket, "open");
  let id = 0;
  const pending = new Map();
  socket.addEventListener("message", ({ data }) => {
    const reply = JSON.parse(data);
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
  const query = (selector) =>
    `document.querySelector(${JSON.stringify(selector)})`;
  const stage = "[data-pyrakmon-canvas]";
  const artwork = `${stage} .paper > svg`;
  const get = (selector, code) => run(`${query(selector)}?.${code}`);
  const button = (label) => `button[aria-label="${label}"]`;
  const key = async (key, code, windowsVirtualKeyCode, modifiers = 0) => {
    for (const type of ["rawKeyDown", "keyUp"])
      await send("Input.dispatchKeyEvent", {
        type,
        key,
        code,
        windowsVirtualKeyCode,
        modifiers,
      });
  };
  const mouse = (type, [x, y], down = type === "mousePressed") =>
    send("Input.dispatchMouseEvent", {
      type,
      x,
      y,
      button: "left",
      buttons: down ? 1 : 0,
      clickCount: 1,
    });
  const clickAt = async (p) => {
    await mouse("mousePressed", p);
    await mouse("mouseReleased", p);
  };
  const click = async (selector) => {
    const [x, y, hit] = await run(`(() => {
      const n = ${query(selector)};
      if (!n) throw Error('Missing ' + ${JSON.stringify(selector)});
      const r = n.getBoundingClientRect(), x = r.x + r.width / 2, y = r.y + r.height / 2;
      return [x, y, n.contains(document.elementFromPoint(x, y))];
    })()`);
    assert.ok(hit, `${selector} is reachable by real pointer`);
    await clickAt([x, y]);
  };
  const frame = () =>
    run(
      "new Promise(ok => requestAnimationFrame(() => requestAnimationFrame(() => ok(true))))",
    );
  const at = (x, y) =>
    run(`(() => {
    const p = new DOMPoint(${x}, ${y}).matrixTransform(${query(artwork)}.getScreenCTM());
    if (!document.elementFromPoint(p.x, p.y)?.closest(${JSON.stringify(stage)})) throw Error('Drawing point not on canvas');
    return [p.x, p.y];
  })()`);
  const input = join(dir, "pen.svg");
  await writeFile(
    input,
    '<svg xmlns="http://www.w3.org/2000/svg" width="84mm" height="6cm" viewBox="-20 10 140 100"><rect id="original" x="-14" y="16" width="10" height="10" fill="#287b73"/></svg>',
  );
  await send("Page.enable");
  await send("Page.addScriptToEvaluateOnNewDocument", {
    source:
      "window.errors=[];addEventListener('error', e=>errors.push(e.message));addEventListener('unhandledrejection', e=>errors.push(String(e.reason)))",
  });
  const open = async (path) => {
    await click(button("Open SVG"));
    const file = await send("DOM.querySelector", {
      nodeId: (await send("DOM.getDocument")).root.nodeId,
      selector: 'input[type="file"][accept*=".svg"]',
    });
    await send("DOM.setFileInputFiles", { nodeId: file.nodeId, files: [path] });
  };
  const evidence = process.env.PYRAKMON_PEN_SCREENSHOTS;
  if (evidence) await mkdir(evidence, { recursive: true });
  const screenshot = async (label) => {
    if (!evidence) return;
    await frame();
    const { data } = await send("Page.captureScreenshot", { format: "png" });
    await writeFile(
      join(evidence, `${label}.png`),
      Buffer.from(data, "base64"),
    );
  };
  const download = async (label, name = "pen-edited.svg") => {
    const folder = join(dir, label);
    await mkdir(folder);
    await send("Page.setDownloadBehavior", {
      behavior: "allow",
      downloadPath: folder,
    });
    await click(button("Export SVG copy"));
    const path = join(folder, name);
    const text = await waitFor(
      () => readFile(path, "utf8").catch(() => null),
      `${label} SVG download`,
    );
    return { path, text };
  };
  const anchor = '[data-handle="anchor"]';
  const control = '[data-handle="control"]';
  const count = (selector) =>
    run(`document.querySelectorAll(${JSON.stringify(selector)}).length`);
  const paths = `${artwork} > path`;
  const d = (i, normalize = false) =>
    get(
      `${paths}:nth-of-type(${i})`,
      normalize
        ? 'getAttribute("d").replace(/[-+]?\\d*\\.?\\d+(?:e[-+]?\\d+)?/gi, n => Math.round(n))'
        : 'getAttribute("d")',
    );
  const drawClick = async (x, y) => clickAt(await at(x, y));
  const holdDrag = async (x, y, toX, toY) => {
    const end = await at(toX, toY);
    await mouse("mousePressed", await at(x, y));
    await mouse("mouseMoved", end, true);
    return end;
  };
  for (const width of [400, 1280]) {
    await send("Emulation.setDeviceMetricsOverride", {
      width,
      height: 760,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await send("Page.navigate", {
      url: pathToFileURL(resolve("build/pyrakmon/browser/index.html")).href,
    });
    await waitFor(() => get(stage, "dataset.tool"), "Production editor mounts");
    await click(button("Close guide"));
    await open(input);
    await waitFor(
      () => get(`${artwork} [id$=":original"]`, "isConnected"),
      "Fixture opens",
    );
    await frame();
    const before = await get(artwork, "outerHTML");
    const baseline = await download(`baseline-${width}`);
    if (width === 400) await click(button("Pen Tool"));
    else {
      await run(`${query(stage)}.focus()`);
      await key("p", "KeyP", 80);
    }
    assert.equal(
      await get(button("Pen Tool"), 'getAttribute("aria-pressed")'),
      "true",
    );
    assert.equal(
      await count(`${button("Pen Tool")} svg circle`),
      1,
      "Lucide nib has a breather hole",
    );
    assert.match(await get(".pen-hint", "textContent"), /corner.*drag/i);
    await drawClick(12, 35);
    await key("Enter", "Enter", 13);
    assert.equal(
      await get(stage, "dataset.tool"),
      "pen",
      "One anchor cannot create a path",
    );
    await drawClick(50, 65);
    assert.equal(
      await get(artwork, "outerHTML"),
      before,
      "Draft is not committed artwork",
    );
    assert.match(await get(".pen-hint", "textContent"), /Enter.*Escape/i);
    await key("Enter", "Enter", 13);
    assert.equal(
      await get(stage, "dataset.tool"),
      "node",
      "Enter hands off to Node",
    );
    assert.equal(await d(1, true), "M12 35 L50 65");
    assert.equal(await count(anchor), 2);
    await key("z", "KeyZ", 90);
    assert.equal(
      await get(artwork, "outerHTML"),
      before,
      "One undo removes the whole path",
    );
    assert.equal(await get(button("Undo"), "disabled"), true);
    await key("p", "KeyP", 80);
    await drawClick(12, 35);
    await drawClick(50, 25);
    await drawClick(53, 65);
    await drawClick(12, 35);
    assert.equal(await d(1, true), "M12 35 L50 25 L53 65 Z");
    await key("z", "KeyZ", 90);
    assert.equal(await get(artwork, "outerHTML"), before);

    await key("p", "KeyP", 80);
    await drawClick(12, 33);
    const canceled = await holdDrag(40, 35, 55, 55);
    await key("Escape", "Escape", 27);
    await mouse("mouseReleased", canceled);
    assert.equal(
      await count(".pen-anchor"),
      0,
      "Escape cancels the entire path during drag",
    );
    assert.equal(await get(stage, "dataset.tool"), "pen");
    assert.equal(await get(artwork, "outerHTML"), before);
    assert.equal(await get(button("Undo"), "disabled"), true);

    await drawClick(12, 33);
    const end = await holdDrag(50, 47, 62, 53);
    assert.equal(
      await count(".pen-tangent"),
      1,
      "Drag shows handles before release",
    );
    assert.ok(
      await run(`(() => {
      const path = ${query(`${stage} .overlay > path`)};
      const p = path.getPointAtLength(0).matrixTransform(path.getScreenCTM());
      const r = ${query(".pen-anchor")}.getBoundingClientRect();
      return Math.hypot(p.x - r.x - r.width / 2, p.y - r.y - r.height / 2) < 1;
    })()`),
      "The rendered draft path starts at the displayed first anchor",
    );
    assert.equal(await get(artwork, "outerHTML"), before);
    await screenshot(`pen-drag-${width}`);
    await mouse("mouseReleased", end);
    assert.equal(
      await count(".pen-anchor"),
      2,
      "Pointer release retains the dragged anchor",
    );
    await drawClick(90, 75);
    assert.match(
      await get(".pen-hint", "textContent"),
      /first anchor.*Enter.*Escape/i,
    );
    assert.equal(
      (await download(`draft-${width}`)).text,
      baseline.text,
      "Export excludes the in-progress Pen path and overlays",
    );
    await run(`${query(stage)}.focus()`);
    await key("Enter", "Enter", 13);
    assert.equal(
      await d(1, true),
      "M12 33 C12 33 38 41 50 47 C62 53 90 75 90 75",
    );
    const openPath = await d(1);

    await key("p", "KeyP", 80);
    await mouse("mouseReleased", await holdDrag(10, 55, 22, 47));
    await drawClick(48, 77);
    await drawClick(92, 48);
    await key("+", "Equal", 187);
    await frame();
    // Close within the screen-space hit radius, not exactly on the first coordinate.
    const [sx, sy] = await at(10, 55);
    await clickAt([sx + 4, sy + 2]);
    assert.equal(
      await get(stage, "dataset.tool"),
      "node",
      "Clicking the first anchor closes and hands off",
    );
    assert.equal(
      await d(2, true),
      "M10 55 C22 47 48 77 48 77 L92 48 C92 48 -2 63 10 55 Z",
    );
    assert.equal(
      await count(anchor),
      3,
      "Closed cubic seam is one editable anchor",
    );
    assert.equal(await run(`${query(stage)} === document.activeElement`), true);
    await click(`${anchor}[data-index="0"]`);
    assert.equal(
      await count(control),
      2,
      "Node tool exposes both closing-seam handles",
    );
    await screenshot(`pen-closed-node-${width}`);
    const closedPath = await d(2);
    const committed = await get(artwork, "outerHTML");
    const exported = await download(`result-${width}`);
    assert.match(
      exported.text,
      /width="84mm" height="6cm" viewBox="-20 10 140 100"/,
    );
    assert.ok(exported.text.includes(`d="${openPath}"`));
    assert.ok(exported.text.includes(`d="${closedPath}"`));
    assert.doesNotMatch(
      exported.text,
      /data-pyrakmon|pen-anchor|pen-tangent|data-handle/,
    );
    await run(`${query(stage)}.focus()`);
    await key("ArrowRight", "ArrowRight", 39);
    assert.notEqual(
      await d(2),
      closedPath,
      "Node handoff allows a real keyboard edit",
    );
    await key("z", "KeyZ", 90);
    assert.equal(
      await get(artwork, "outerHTML"),
      committed,
      "Undo restores pre-Node geometry",
    );
    await key("z", "KeyZ", 90);
    assert.equal(
      await count(paths),
      1,
      "One Undo removes the complete closed path only",
    );
    assert.equal(await d(1), openPath);
    await key("z", "KeyZ", 90);
    assert.equal(
      await get(artwork, "outerHTML"),
      before,
      "One Undo removes the complete open path",
    );
    assert.equal(
      (await download(`undo-${width}`)).text,
      baseline.text,
      "Undo exports the original SVG byte for byte",
    );
    await click(button("Redo"));
    assert.equal(await d(1), openPath, "Redo button restores the open path");
    await key("Z", "KeyZ", 90, 10);
    assert.equal(await get(artwork, "outerHTML"), committed);
    assert.equal(
      (await download(`redo-${width}`)).text,
      exported.text,
      "Redo exports the edited SVG byte for byte",
    );
    await open(exported.path);
    const discard = "dialog[open] .replacement-discard";
    await waitFor(() => get(discard, "isConnected"), "guarded Pen reopen");
    await click(discard);
    await waitFor(
      () => count(paths).then((n) => n === 2),
      "Exported SVG reopens with both paths",
    );
    assert.equal(
      await get(artwork, "outerHTML"),
      committed,
      "Reopened artwork is identical",
    );
    assert.equal(await get(button("Redo"), "disabled"), true);
    assert.equal(
      (await download(`reopen-${width}`, "pen-edited-edited.svg")).text,
      exported.text,
    );
    if (evidence)
      await writeFile(
        join(evidence, `pen-roundtrip-${width}.svg`),
        exported.text,
      );
    assert.deepEqual(await run("window.errors"), []);
    console.log(
      `PASS ${width}×760: corners, live cubic drag, Enter, first-anchor close after zoom, Escape during drag, Node edit, byte-exact Undo/Redo, physical SVG export/reopen`,
    );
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
