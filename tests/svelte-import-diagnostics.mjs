import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { pathToFileURL } from "node:url";

const url = pathToFileURL(
  resolve(process.argv[2] ?? "build/pyrakmon/browser/index.html"),
).href;
const screenshots = process.argv[3] && resolve(process.argv[3]);
if (screenshots) await mkdir(screenshots, { recursive: true });
const dir = await mkdtemp(join(tmpdir(), "pyrakmon-import-"));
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
  async function waitFor(probe, description) {
    for (let i = 0; i < 100; i++) {
      const result = await probe();
      if (result) return result;
      await delay(40);
    }
    assert.fail(`Timed out waiting for ${description}`);
  }
  const port = await waitFor(async () => {
    try {
      return (await readFile(join(dir, "DevToolsActivePort"), "utf8")).split(
        "\n",
      )[0];
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
    }
  }, "Chromium debug port");
  const targets = await (
    await fetch(`http://127.0.0.1:${port}/json/list`)
  ).json();
  ws = new WebSocket(
    targets.find((x) => x.type === "page").webSocketDebuggerUrl,
  );
  await once(ws, "open", { signal: AbortSignal.timeout(5000) });
  let id = 0;
  const pending = new Map();
  let chooser;
  ws.addEventListener("message", (event) => {
    const message = JSON.parse(event.data);
    if (message.method === "Page.fileChooserOpened") chooser = message.params;
    pending.get(message.id)?.(message);
  });
  async function send(method, params = {}) {
    const requestId = ++id;
    const result = await new Promise((ok, reject) => {
      const timeout = setTimeout(
        () => reject(Error(`Timed out: ${method}`)),
        5000,
      );
      pending.set(requestId, (reply) => {
        clearTimeout(timeout);
        ok(reply);
      });
      ws.send(JSON.stringify({ id: requestId, method, params }));
    }).finally(() => pending.delete(requestId));
    if (result.error) throw Error(`${method}: ${result.error.message}`);
    return result.result;
  }
  async function run(expression) {
    const result = await send("Runtime.evaluate", {
      expression,
      returnByValue: true,
    });
    if (result.exceptionDetails)
      throw Error(
        result.exceptionDetails.exception?.description ??
          result.exceptionDetails.text,
      );
    return result.result.value;
  }
  async function click(label) {
    const [x, y] = await run(`(() => {
      const button = [...document.querySelectorAll('button')].find(el => el.getAttribute('aria-label') === ${JSON.stringify(label)});
      button.scrollIntoView({block:'nearest', inline:'nearest'});
      const r = button.getBoundingClientRect();
      return [r.x + r.width / 2, r.y + r.height / 2];
    })()`);
    for (const [type, buttons] of [
      ["mousePressed", 1],
      ["mouseReleased", 0],
    ]) {
      await send("Input.dispatchMouseEvent", {
        type,
        x,
        y,
        button: "left",
        buttons,
        clickCount: 1,
      });
    }
  }
  async function pick(file) {
    chooser = undefined;
    await click("Open SVG");
    const opened = await waitFor(() => chooser, "Open SVG file chooser");
    assert.equal(opened.mode, "selectSingle");
    assert.ok(opened.backendNodeId, "Chromium opened a file input picker");
    await send("DOM.setFileInputFiles", {
      backendNodeId: opened.backendNodeId,
      files: [file],
    });
  }
  const good = join(dir, "retained-artwork.svg");
  const bad = join(dir, "unsupported.svg");
  const ns = 'xmlns="http://www.w3.org/2000/svg"';
  await writeFile(
    good,
    `<svg ${ns} width="84mm" height="60mm" viewBox="0 0 84 60"><rect x="12" y="8" width="60" height="44" rx="8" fill="#5dd9bc"/><circle cx="42" cy="30" r="14" fill="#154c64"/></svg>`,
  );
  // A long element name exercises wrapping without relying on tooltips.
  const unsupported =
    "unsupported-embedded-artwork-with-a-custom-element-that-the-svg-importer-cannot-edit-or-round-trip";
  await writeFile(bad, `<svg ${ns}><${unsupported}/></svg>`);
  const reason = `Error: Unsupported SVG element: ${unsupported}`;
  const artwork = "document.querySelector('[data-pyrakmon-canvas] svg')";
  const status = "document.querySelector('.status-message')";
  const failures = [];
  await send("Page.enable");
  await send("Page.setInterceptFileChooserDialog", { enabled: true });
  for (const width of [400, 700, 1280]) {
    await send("Emulation.setDeviceMetricsOverride", {
      width,
      height: 760,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await send("Page.navigate", { url });
    await waitFor(() => run(`!!${artwork}`), "editor");
    if (
      await run(`!!document.querySelector('button[aria-label="Close guide"]')`)
    )
      await click("Close guide");
    await pick(good);
    await waitFor(
      () => run(`${artwork}?.getAttribute('width') === '84mm'`),
      "valid SVG import",
    );
    const snapshot = () =>
      run(`(() => {
      const svg = ${artwork};
      const r = svg.getBoundingClientRect();
      return [svg.outerHTML, [r.x, r.y, r.width, r.height]];
    })()`);
    const before = await snapshot();
    await pick(bad);
    await waitFor(
      () => run(`${status}?.textContent.trim().startsWith('Error:')`),
      "unsupported SVG diagnostic",
    );
    assert.deepEqual(
      await snapshot(),
      before,
      `${width}: artwork and its on-screen bounds survive rejection`,
    );
    const layout = await run(`(() => {
      const el = ${status};
      const bounds = el.getBoundingClientRect();
      const range = document.createRange();
      range.selectNodeContents(el);
      const lines = [...range.getClientRects()];
      return {
        text: el.textContent.trim(),
        live: !!el.closest('[role="status"]'),
        clipped: lines.some(r => r.left < Math.max(bounds.left, 0) - 0.5 ||
          r.right > Math.min(bounds.right, innerWidth) + 0.5 ||
          r.top < Math.max(bounds.top, 0) - 0.5 || r.bottom > Math.min(bounds.bottom, innerHeight) + 0.5),
        lines: new Set(lines.map(r => r.top)).size,
      };
    })()`);
    if (screenshots) {
      const { data } = await send("Page.captureScreenshot", { format: "png" });
      await writeFile(
        join(screenshots, `${width}.png`),
        Buffer.from(data, "base64"),
      );
    }
    assert.equal(layout.text, reason);
    assert.ok(layout.live, "error remains in the live status region");
    console.log(
      `${width}px: ${layout.clipped ? "CLIPPED" : "visible"}, ${layout.lines} line(s), artwork unchanged`,
    );
    if (layout.clipped) failures.push(width);
    await pick(good);
    await waitFor(
      () =>
        run(`${status} && !${status}.textContent.trim().startsWith('Error:')`),
      "diagnostic clears after a successful import",
    );
  }
  assert.deepEqual(
    failures,
    [],
    "The complete diagnostic must fit at every width",
  );
} finally {
  ws?.close();
  chrome.kill("SIGKILL");
  await exited;
  await rm(dir, {
    recursive: true,
    force: true,
    maxRetries: 5,
    retryDelay: 100,
  });
}
