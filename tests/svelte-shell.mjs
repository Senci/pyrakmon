import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { tmpdir } from "node:os";
import { preview } from "vite";
const dir = await mkdtemp(join(tmpdir(), "svelte-shell-"));
const server = await preview({
  configFile: false,
  build: { outDir: resolve("build/svelte-shell-test") },
  preview: { host: "127.0.0.1", port: 0 },
});
const chrome = spawn(
  "chromium",
  [
    "--headless",
    "--disable-frame-rate-limit",
    "--disable-gpu",
    "--remote-debugging-port=0",
    `--user-data-dir=${dir}`,
    "--window-size=1280,800",
    "about:blank",
  ],
  { stdio: "ignore" },
);
const exited = once(chrome, "exit");
let ws;
try {
  let port;
  for (let i = 0; i < 100 && !port; i++) {
    try {
      [port] = (await readFile(join(dir, "DevToolsActivePort"), "utf8")).split(
        "\n",
      );
    } catch {
      await delay(40);
    }
  }
  assert.ok(port, "Chromium debug port");
  const targets = await (
    await fetch(`http://127.0.0.1:${port}/json/list`)
  ).json();
  ws = new WebSocket(
    targets.find((x) => x.type === "page").webSocketDebuggerUrl,
  );
  await once(ws, "open");
  let id = 0;
  const pending = new Map();
  ws.addEventListener("message", (e) => {
    const m = JSON.parse(e.data);
    if (pending.has(m.id)) {
      pending.get(m.id)(m);
      pending.delete(m.id);
    }
  });
  async function send(method, params = {}) {
    const r = await new Promise((ok) => {
      pending.set(++id, ok);
      ws.send(JSON.stringify({ id, method, params }));
    });
    if (r.error) throw Error(r.error.message);
    return r.result;
  }
  async function run(expression) {
    const r = await send("Runtime.evaluate", {
      expression,
      returnByValue: true,
      awaitPromise: true,
    });
    if (r.exceptionDetails) throw Error(r.exceptionDetails.text);
    return r.result.value;
  }
  await send("Page.navigate", {
    url: `http://127.0.0.1:${server.httpServer.address().port}/svelte-shell.html`,
  });
  await delay(500);
  const rect = (sel) =>
    run(
      `(()=>{const r=document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect();return [r.x,r.y,r.width,r.height]})()`,
    );
  const bounds = await rect(".canvas");
  assert.deepEqual(bounds, await run("[0,0,innerWidth,innerHeight]"));
  const resize = (width) =>
    send("Emulation.setDeviceMetricsOverride", {
      width,
      height: 720,
      deviceScaleFactor: 1,
      mobile: false,
    });
  await resize(480);
  for (const side of ["left", "right"]) {
    const width = (await rect(".sidebar." + side))[2];
    assert.ok(width > 0 && width <= 190, "compact sidebar cap");
  }
  await resize(1280);
  await run(
    `document.querySelector('[aria-label="Collapse left sidebar"]').click()`,
  );
  assert.ok(
    await run(`!!document.querySelector('[aria-label="Open left sidebar"]')`),
  );
  await run(
    `document.querySelector('[aria-label="Open left sidebar"]').click()`,
  );
  assert.ok(
    await run(
      `!document.querySelector('.sidebar.left').classList.contains('closed')`,
    ),
  );
  const start = await rect(".guide");
  await send("Input.dispatchMouseEvent", {
    type: "mousePressed",
    x: start[0] + 30,
    y: start[1] + 20,
    button: "left",
    buttons: 1,
  });
  await send("Input.dispatchMouseEvent", {
    type: "mouseMoved",
    x: start[0] + 100,
    y: start[1] + 80,
    button: "left",
    buttons: 1,
  });
  await send("Input.dispatchMouseEvent", {
    type: "mouseReleased",
    x: start[0] + 100,
    y: start[1] + 80,
    button: "left",
    buttons: 0,
  });
  await delay(50);
  const end = await rect(".guide");
  assert.ok(end[0] > start[0] && end[1] > start[1], "guide drags");
  await resize(360);
  await delay(80);
  const [x, y, w, h] = await rect(".guide");
  assert.ok(
    x >= 0 && y >= 0 && x + w <= 360 && y + h <= 720,
    "guide remains reachable on resize",
  );
  await resize(1280);
  assert.equal(await run(`localStorage.getItem('pyrakmon.guide')`), "true");
  await run(`document.querySelector('.guide input[type="checkbox"]').click()`);
  await run(`document.querySelector('[aria-label="Close guide"]').click()`);
  assert.equal(
    await run(`document.activeElement.getAttribute('aria-label')`),
    "Open guide",
  );
  assert.equal(await run(`localStorage.getItem('pyrakmon.guide')`), "false");
  await run(
    `const input=document.querySelector('input[type=range]');input.value='64';input.dispatchEvent(new Event('input',{bubbles:true}))`,
  );
  await send("Page.reload");
  await delay(500);
  assert.equal(
    await run(`document.querySelector('input[type=range]').value`),
    "64",
  );
  assert.equal(await run(`!!document.querySelector('.guide')`), false);
  await run(`document.querySelector('[aria-label="Open guide"]').click()`);
  assert.ok(await run(`!!document.querySelector('.guide')`));
  console.log(
    "PASS shell: wide canvas bounds, compact sidebar cap, sidebar reopen, nonmodal guide drag, persisted startup preference, focus restoration",
  );
} finally {
  ws?.close();
  chrome.kill();
  await server.close();
  await exited;
  await rm(dir, {
    recursive: true,
    force: true,
    maxRetries: 5,
    retryDelay: 100,
  });
}
