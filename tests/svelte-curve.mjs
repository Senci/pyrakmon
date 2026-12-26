import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { pathToFileURL } from "node:url";

const dir = await mkdtemp(join(tmpdir(), "vector-svelte-curve-"));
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
let socket;
try {
  let port;
  for (let i = 0; i < 80 && !port; i++) {
    try {
      [port] = (await readFile(join(dir, "DevToolsActivePort"), "utf8")).split(
        "\n",
      );
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
      await delay(50);
    }
  }
  assert.ok(port, "Chromium opened its debugging port");
  const targets = await (
    await fetch(`http://127.0.0.1:${port}/json/list`)
  ).json();
  socket = new WebSocket(
    targets.find((target) => target.type === "page").webSocketDebuggerUrl,
  );
  await once(socket, "open");
  let id = 0;
  const pending = new Map();
  socket.addEventListener("message", (event) => {
    const reply = JSON.parse(event.data);
    if (reply.method === "Runtime.exceptionThrown")
      console.error(reply.params.exceptionDetails.exception?.description);
    if (!pending.has(reply.id)) return;
    pending.get(reply.id)(reply);
    pending.delete(reply.id);
  });
  async function send(method, params = {}) {
    const reply = await new Promise((resolve) => {
      pending.set(++id, resolve);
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
        reply.exceptionDetails.exception?.description ||
          reply.exceptionDetails.text,
      );
    return reply.result.value;
  }
  await send("Runtime.enable");
  await send("Page.navigate", { url: pathToFileURL(process.argv[2]).href });
  for (
    let i = 0;
    i < 50 && !(await run('!!document.querySelector("[data-curve-handle]")'));
    i++
  )
    await delay(50);
  const paths = () =>
    run(
      `Array.from(document.querySelectorAll('[data-linked-petal]'), n => n.getAttribute('d'))`,
    );
  const original = await paths();
  assert.equal(original.length, 12, "linked mandala editor is mounted");
  await run(`window.testSeed = document.querySelector('[data-linked-petal]')`);
  const click = (name) =>
    run(
      `Array.from(document.querySelectorAll('button')).find(b => b.textContent.trim() === ${JSON.stringify(name)}).click()`,
    );
  const point = () =>
    run(
      `(() => { const r = document.querySelector('[data-curve-handle]').getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`,
    );
  const mouse = (type, x, y, buttons) =>
    send("Input.dispatchMouseEvent", {
      type,
      x,
      y,
      buttons,
      ...(type === "mouseMoved" ? {} : { button: "left", clickCount: 1 }),
    });
  const drag = async () => {
    const [x, y] = await point();
    assert.ok(
      await run(
        `document.elementFromPoint(${x}, ${y})?.hasAttribute('data-curve-handle')`,
      ),
      "handle receives pointer input",
    );
    await mouse("mouseMoved", x, y, 0);
    await mouse("mousePressed", x, y, 1);
    await mouse("mouseMoved", x - 35, y + 22, 1);
    await delay(35);
    return [x - 35, y + 22];
  };
  const end = await drag();
  const moved = await paths();
  assert.notEqual(moved[0], original[0], "seed changes before release");
  assert.ok(
    moved.every((d) => d === moved[0]),
    "all linked paths update before release",
  );
  assert.ok(
    await run(
      `window.testSeed === document.querySelector('[data-linked-petal]')`,
    ),
    "the seed DOM node is not rebuilt",
  );
  await mouse("mouseReleased", ...end, 0);
  assert.deepEqual(await paths(), moved);
  await run(
    `void (URL.createObjectURL = blob => { window.testExport = blob.text(); return '#test'; }); HTMLAnchorElement.prototype.click = () => {};`,
  );
  await click("Export SVG");
  const exported =
    await run(`(async () => { const text = await window.testExport; const svg = new DOMParser().parseFromString(text, 'image/svg+xml'); const root = svg.documentElement;
    return {size: ['width', 'height', 'viewBox'].map(k => root.getAttribute(k)), paths: Array.from(root.querySelectorAll('path'), n => n.getAttribute('d')), clean: !/data-|editor-controls/.test(text)}; })()`);
  assert.deepEqual(exported, {
    size: ["120mm", "120mm", "0 0 120 120"],
    paths: moved,
    clean: true,
  });
  await click("Undo");
  assert.deepEqual(
    await paths(),
    original,
    "one undo restores the entire pattern",
  );
  assert.ok(
    await run(
      `Array.from(document.querySelectorAll('button')).find(b => b.textContent.trim() === 'Undo').disabled`,
    ),
  );
  const cancelled = await drag();
  assert.notDeepEqual(await paths(), original);
  await send("Input.dispatchKeyEvent", {
    type: "keyDown",
    key: "Escape",
    code: "Escape",
    windowsVirtualKeyCode: 27,
  });
  await mouse("mouseReleased", ...cancelled, 0);
  assert.deepEqual(await paths(), original, "Escape discards the drag");
  console.log(
    "PASS: Svelte linked Bézier drag, stable path DOM, physical SVG export, undo, and cancellation",
  );
} finally {
  socket?.close();
  chrome.kill();
  await exited;
  await rm(dir, { recursive: true, force: true, maxRetries: 3 });
}
