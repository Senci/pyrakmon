import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { pathToFileURL } from "node:url";
import { gzipSync } from "node:zlib";
import { svelte } from "@sveltejs/vite-plugin-svelte";
import { build } from "vite";
import { hermesImports, verifyArtifact } from "../scripts/host-artifact.mjs";
import { svgCore } from "../scripts/svg-core.mjs";

const notices = await readFile(
  new URL("../src/geometry/THIRD_PARTY_NOTICES.md", import.meta.url),
  "utf8",
);
const output = { codeSplitting: false, banner: `/*!\n${notices}*/` };
async function bundle(hermes, entry = "tests/svelte-boolean-entry.ts") {
  const result = await build({
    configFile: false,
    plugins: [
      svelte({ emitCss: false }),
      svgCore(),
      verifyArtifact(hermes, "Boolean fixture"),
    ],
    build: {
      write: false,
      lib: { entry, formats: ["es"], fileName: () => "boolean.js" },
      rolldownOptions: { external: hermes ? hermesImports : [], output },
    },
  });
  assert.equal(result[0].output.length, 1);
  return result[0].output[0];
}
const browser = await bundle(false);
const host = await bundle(true);
const core = await bundle(true, "src/geometry/fill.ts");
assert.equal(browser.fileName, "index.html");
assert.equal(host.fileName, "boolean.js");
for (const chunk of [host, core]) {
  assert.deepEqual(chunk.imports, []);
  assert.deepEqual(chunk.dynamicImports, []);
  assert.match(chunk.code, /Adam Platkevič/);
}
assert.match(browser.source, /<script type="module">/);
assert.match(browser.source, /Colin MacKenzie IV/);
const size = (text) =>
  `${Buffer.byteLength(text)} bytes (${gzipSync(text).length} gzip)`;
console.log(
  `Inline browser HTML ${size(browser.source)}; JS-only host-shaped fixture ${size(host.code)}; pure core JS ${size(core.code)}`,
);

async function until(get, label) {
  for (let i = 0; i < 80; i++) {
    const value = await get();
    if (value) return value;
    await delay(50);
  }
  throw Error(`Timed out: ${label}`);
}
const dir = await mkdtemp(join(tmpdir(), "svelte-boolean-"));
let chrome, ws;
try {
  const page = join(dir, "index.html");
  const profile = join(dir, "profile");
  await Bun.write(
    page,
    browser.source.replace("</main>", '</main><pre id="result">Loading</pre>'),
  );
  chrome = Bun.spawn(
    [
      "chromium",
      "--headless",
      "--disable-frame-rate-limit",
      "--disable-gpu",
      "--no-first-run",
      `--user-data-dir=${profile}`,
      "--remote-debugging-port=0",
      "about:blank",
    ],
    { stdout: "ignore", stderr: "ignore", timeout: 15_000 },
  );
  const port = await until(async () => {
    try {
      return (
        await readFile(join(profile, "DevToolsActivePort"), "utf8")
      ).split("\n")[0];
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
    }
  }, "DevTools port");
  const targets = await (
    await fetch(`http://127.0.0.1:${port}/json/list`)
  ).json();
  ws = new WebSocket(
    targets.find((target) => target.type === "page").webSocketDebuggerUrl,
  );
  await once(ws, "open");
  let id = 0;
  const pending = new Map();
  ws.addEventListener("message", (event) => {
    const message = JSON.parse(event.data);
    pending.get(message.id)?.(message);
  });
  ws.addEventListener("close", () => {
    for (const resolve of pending.values())
      resolve({ error: { message: "DevTools disconnected" } });
  });
  async function send(method, params = {}) {
    const key = ++id;
    try {
      const response = await new Promise((resolve) => {
        pending.set(key, resolve);
        ws.send(JSON.stringify({ id: key, method, params }));
      });
      if (response.error) throw Error(response.error.message);
      return response.result;
    } finally {
      pending.delete(key);
    }
  }
  async function run(expression) {
    const r = await send("Runtime.evaluate", {
      expression,
      returnByValue: true,
    });
    if (r.exceptionDetails)
      throw Error(
        r.exceptionDetails.exception?.description ?? r.exceptionDetails.text,
      );
    return r.result.value;
  }
  async function key(key, windowsVirtualKeyCode) {
    for (const type of ["keyDown", "keyUp"])
      await send("Input.dispatchKeyEvent", {
        type,
        key,
        code: key === " " ? "Space" : key,
        windowsVirtualKeyCode,
      });
  }
  await send("Page.navigate", { url: pathToFileURL(page).href });
  const text = (selector) =>
    run(`document.querySelector(${JSON.stringify(selector)})?.textContent`);
  const result = await until(async () => {
    const value = await text("#result");
    return value !== "Loading" && value;
  }, "fixture startup");
  assert.equal(result, "PASS");
  const before = await text("#export");
  await key("Tab", 9);
  assert.equal(
    await run("document.activeElement.getAttribute('aria-label')"),
    "Add",
  );
  await key(" ", 32);
  await until(async () => {
    const message = (await text('[role="status"]'))?.trim();
    if (message && message !== "Applied") throw Error(message);
    return (await text("#history")) === "1";
  }, "one undo entry");
  assert.ok(
    await run(
      'checkBooleanExport(document.querySelector("#export").textContent)',
    ),
  );
  assert.equal(
    await run('document.querySelector("[role=group] button").disabled'),
    true,
  );
  await run(
    'Array.from(document.querySelectorAll("button")).find(b => b.textContent === "Undo fixture").focus()',
  );
  await key(" ", 32);
  await until(async () => (await text("#history")) === "0", "undo");
  assert.equal(await text("#export"), before);
  await run(
    'Array.from(document.querySelectorAll("button")).find(b => b.textContent === "Select line fixture").focus()',
  );
  await key(" ", 32);
  await run('document.querySelector("[role=group] button").focus()');
  await key(" ", 32);
  await until(
    async () =>
      /Unsupported Boolean operand/.test(await text('[role="status"]')),
    "rejected UI command",
  );
  assert.equal(await text("#history"), "0");
  assert.equal(await text("#export"), before);
  console.log(
    "PASS: Chromium keyboard command, disabled multiselection controls, SVG fill/export round trip, undo and atomic rejections",
  );
} finally {
  ws?.close();
  chrome?.kill();
  await chrome?.exited;
  await rm(dir, { recursive: true, force: true, maxRetries: 3 });
}
