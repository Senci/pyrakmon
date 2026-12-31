import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { pathToFileURL } from "node:url";

const artifact = process.argv[2] ?? "build/pyrakmon/browser/index.html";
const screenshots = process.argv[3];
const dir = await mkdtemp(join(tmpdir(), "pyrakmon-identity-"));
const filename =
  "workshop-registration-panel-revised-template-with-alignment-marks-and-rounded-corners.svg";
const source =
  '<svg xmlns="http://www.w3.org/2000/svg" width="84mm" height="6cm" viewBox="12 -4 84 60"><rect id="test-panel" x="22" y="6" width="64" height="40" rx="4" fill="#238078"/></svg>';
const valid = join(dir, filename);
const invalid = join(dir, "unsupported.svg");
const unsupportedTag = "unsupported" + "-long-element-name".repeat(7);
await writeFile(valid, source);
await writeFile(
  invalid,
  `<svg xmlns="http://www.w3.org/2000/svg"><${unsupportedTag}/></svg>`,
);
if (screenshots) await mkdir(screenshots, { recursive: true });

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
let ws;
try {
  async function waitFor(get, label) {
    for (let i = 0; i < 100; i++) {
      const value = await get();
      if (value) return value;
      await delay(30);
    }
    throw Error(`Timed out: ${label}`);
  }
  const port = await waitFor(
    async () =>
      (
        await readFile(join(dir, "DevToolsActivePort"), "utf8").catch(() => "")
      ).split("\n")[0],
    "Chromium debug port",
  );
  const pages = await (
    await fetch(`http://127.0.0.1:${port}/json/list`)
  ).json();
  ws = new WebSocket(
    pages.find((page) => page.type === "page").webSocketDebuggerUrl,
  );
  await once(ws, "open");
  let id = 0;
  const pending = new Map();
  let picker;
  ws.addEventListener("message", (event) => {
    const message = JSON.parse(event.data);
    if (message.method === "Page.fileChooserOpened") picker = message.params;
    pending.get(message.id)?.(message);
    pending.delete(message.id);
  });
  async function send(method, params = {}) {
    const response = await new Promise((ok) => {
      pending.set(++id, ok);
      ws.send(JSON.stringify({ id, method, params }));
    });
    if (response.error) throw Error(`${method}: ${response.error.message}`);
    return response.result;
  }
  async function run(expression) {
    const { result, exceptionDetails } = await send("Runtime.evaluate", {
      expression,
      returnByValue: true,
      awaitPromise: true,
    });
    if (exceptionDetails)
      throw Error(result.description ?? exceptionDetails.text);
    return result.value;
  }
  const query = (selector) =>
    `document.querySelector(${JSON.stringify(selector)})`;
  const button = (label) => `button[aria-label="${label}"]`;
  async function click(selector) {
    const [x, y, hit] = await run(`(() => {
      const el = ${query(selector)};
      const r = el.getBoundingClientRect();
      const x = r.x + r.width / 2, y = r.y + r.height / 2;
      return [x, y, el.contains(document.elementFromPoint(x, y))];
    })()`);
    assert.ok(hit, `${selector} is reachable by pointer`);
    for (const type of ["mousePressed", "mouseReleased"]) {
      await send("Input.dispatchMouseEvent", {
        type,
        x,
        y,
        button: "left",
        clickCount: 1,
      });
    }
  }
  async function openSvg(path) {
    picker = undefined;
    await click(button("Open SVG"));
    const { backendNodeId } = await waitFor(
      () => picker,
      "Open SVG file chooser",
    );
    await send("DOM.setFileInputFiles", { backendNodeId, files: [path] });
  }
  async function key(key, code, windowsVirtualKeyCode, modifiers = 0) {
    for (const type of ["keyDown", "keyUp"]) {
      await send("Input.dispatchKeyEvent", {
        type,
        key,
        code,
        windowsVirtualKeyCode,
        modifiers,
        ...(type === "keyDown" && key === "Enter" ? { text: "\r" } : {}),
      });
    }
  }
  async function screenshot(name) {
    if (!screenshots) return;
    const { data } = await send("Page.captureScreenshot", { format: "png" });
    await writeFile(
      join(screenshots, `${name}.png`),
      Buffer.from(data, "base64"),
    );
  }
  const settle = () =>
    run(
      "new Promise(ok => requestAnimationFrame(() => requestAnimationFrame(() => ok(true))))",
    );
  const stage = "[data-pyrakmon-canvas]";
  const artwork = `${stage} .paper > svg`;
  const geometry = () =>
    run(`(() => {
    const bounds = (selector) => {const { x, y, width, height } = document.querySelector(selector).getBoundingClientRect(); return [x, y, width, height]};
    const svg = ${query(artwork)};
    return { canvas: bounds(${JSON.stringify(stage)}), paper: bounds(${JSON.stringify(`${stage} .paper`)}),
      attrs: ['width', 'height', 'viewBox'].map(n => svg.getAttribute(n)), shape: svg.querySelector('[id$=":test-panel"]').outerHTML };
  })()`);
  const failures = [];
  const evidence = {};
  await send("Page.enable");
  await send("Page.setInterceptFileChooserDialog", { enabled: true });
  for (const width of [400, 700, 1280]) {
    await send("Emulation.setDeviceMetricsOverride", {
      width,
      height: 760,
      deviceScaleFactor: 1,
      mobile: false,
    });
    const loaded = new Promise((ok) => {
      const handler = (event) => {
        if (JSON.parse(event.data).method !== "Page.loadEventFired") return;
        ws.removeEventListener("message", handler);
        ok();
      };
      ws.addEventListener("message", handler);
    });
    await send("Page.navigate", { url: pathToFileURL(resolve(artifact)).href });
    await loaded;
    await waitFor(
      () => run(`!!${query(button("Close guide"))}`),
      "startup guide",
    );
    await settle();
    await screenshot(`${width}-startup-guide`);
    assert.match(
      await run("document.querySelector('.quick-start').innerText"),
      /Open SVG.*toolbar.*drop an SVG/i,
      `${width}px startup guide explains how to open or drop an SVG`,
    );
    await click(button("Close guide"));
    await openSvg(valid);
    await waitFor(
      () => run(`!!${query(`${artwork} [id$=":test-panel"]`)}`),
      "imported SVG",
    );
    await settle();
    const imported = await geometry();
    assert.deepEqual(imported.attrs, ["84mm", "6cm", "12 -4 84 60"]);
    const identity = await run(`(() => {
      const metrics = (el) => {
        const {left, right, width} = el.getBoundingClientRect();
        return {text: el.textContent.trim(), visible: width > 0 && left >= 0 && right <= innerWidth, width, clipped: el.scrollWidth > el.clientWidth};
      };
      return {display: getComputedStyle(${query(".document")}).display, filename: metrics(${query(".document .filename")}), size: metrics(${query(".document .dimensions")})};
    })()`);
    await screenshot(`import-${width}`);
    console.log(
      `${width}px import: ${JSON.stringify({ identity, ...imported })}`,
    );
    assert.equal(identity.filename.text, filename);
    assert.equal(identity.size.text, "84mm × 6cm");
    if (
      !identity.filename.visible ||
      !identity.size.visible ||
      identity.size.clipped
    )
      failures.push(
        `${width}px: filename and physical dimensions must both be visible after Open SVG`,
      );
    else {
      const summary = "summary.filename";
      const hasDisclosure = await run(`!!${query(summary)}`);
      if (width < 800)
        assert.ok(
          hasDisclosure,
          "long compact filename has a keyboard disclosure",
        );
      if (hasDisclosure) {
        const { root } = await send("DOM.getDocument");
        const { nodeId } = await send("DOM.querySelector", {
          nodeId: root.nodeId,
          selector: summary,
        });
        const {
          nodes: [accessible],
        } = await send("Accessibility.getPartialAXTree", { nodeId });
        assert.equal(accessible.name.value, filename);
        assert.equal(accessible.role.value, "DisclosureTriangle");
        await run(`${query(button("Snap moves to grid"))}.focus()`);
        await key("Tab", "Tab", 9, 8);
        assert.ok(
          await run(
            `document.activeElement === ${query(summary)} && document.activeElement.matches(':focus-visible')`,
          ),
        );
        await key("Enter", "Enter", 13);
        await settle();
        assert.equal(await run(`${query(".document details")}.open`), true);
        const revealed = await run(`(() => {
          const el = ${query(".full-filename")}, r = el.getBoundingClientRect();
          return { text: el.textContent.trim(), visible: r.width > 0 && r.left >= 0 && r.right <= innerWidth && el.scrollWidth <= el.clientWidth };
        })()`);
        assert.deepEqual(revealed, { text: filename, visible: true });
        assert.deepEqual(
          await geometry(),
          imported,
          "opening filename disclosure does not move or shrink the board",
        );
        await screenshot(`filename-${width}`);
        await key(" ", "Space", 32);
        assert.equal(await run(`${query(".document details")}.open`), false);
      }
    }
    await openSvg(invalid);
    await waitFor(
      () =>
        run(
          `${query(".status-message")}.textContent.trim().startsWith('Error:')`,
        ),
      "unsupported SVG diagnostic",
    );
    await settle();
    assert.deepEqual(
      await geometry(),
      imported,
      "rejected import does not move or replace the artwork",
    );
    const diagnostic = await run(`(() => {
      const el = ${query(".status-message")}, range = document.createRange();
      range.selectNodeContents(el);
      return {text: el.textContent.trim(), unclipped: el.scrollWidth <= el.clientWidth && el.scrollHeight <= el.clientHeight,
        lines: range.getClientRects().length};
    })()`);
    assert.ok(diagnostic.text.endsWith(unsupportedTag));
    if (!diagnostic.unclipped || (width < 800 && diagnostic.lines < 2))
      failures.push(`${width}px: unsupported SVG diagnostic is clipped`);
    await screenshot(`diagnostic-${width}`);
    if (await run(`!!${query("summary.filename")}`)) {
      await click("summary.filename");
      assert.ok(
        await run(`(() => {
          const name = ${query(".full-filename")}.getBoundingClientRect();
          const error = ${query(".status-message")}.getBoundingClientRect();
          return name.height > 0 && name.bottom <= error.top;
        })()`),
        "expanded filename does not cover the diagnostic",
      );
      await click("summary.filename");
    }
    if (width === 1280) {
      await send("Page.setDownloadBehavior", {
        behavior: "allow",
        downloadPath: dir,
      });
      await click(button("Export SVG copy"));
      const copyName = filename.replace(/\.svg$/, "-edited.svg");
      const copy = join(dir, copyName);
      const exported = await waitFor(
        () => readFile(copy, "utf8").catch(() => null),
        "downloaded SVG copy",
      );
      assert.doesNotMatch(
        exported,
        /data-pyrakmon-|full-filename|status-message/,
      );
      await openSvg(copy);
      await waitFor(
        () =>
          run(
            `${query(".filename")}.textContent.trim() === ${JSON.stringify(copyName)}`,
          ),
        "reopened SVG copy",
      );
      await settle();
      assert.deepEqual(
        await geometry(),
        imported,
        "SVG round trip preserves units and geometry",
      );
    }
    evidence[width] = { imported, identity, diagnostic };
  }
  assert.equal(await readFile(valid, "utf8"), source);
  if (screenshots)
    await writeFile(
      join(screenshots, "metrics.json"),
      JSON.stringify(evidence, null, 2),
    );
  assert.deepEqual(failures, []);
  console.log("PASS: Open SVG document identity at 400, 700 and 1280 px");
} finally {
  ws?.close();
  chrome.kill();
  await exited;
  await rm(dir, {
    recursive: true,
    force: true,
    maxRetries: 5,
    retryDelay: 100,
  });
}
