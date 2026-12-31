import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { pathToFileURL } from "node:url";

const dir = await mkdtemp(join(tmpdir(), "svelte-grouping-"));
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
async function waitFor(test, label) {
  for (let i = 0; i < 100; i++) {
    const value = await test();
    if (value) return value;
    await delay(30);
  }
  assert.fail(label);
}
try {
  const port = await waitFor(async () => {
    const text = await readFile(join(dir, "DevToolsActivePort"), "utf8").catch(
      () => "",
    );
    return text.split("\n")[0];
  }, "Chromium debug port");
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
  const stage = "[data-pyrakmon-canvas]";
  const artwork = `${stage} .paper > svg`;
  const query = (selector) =>
    `document.querySelector(${JSON.stringify(selector)})`;
  const key = async (letter, modifiers = 0) => {
    const upper = letter.toUpperCase();
    for (const type of ["rawKeyDown", "keyUp"])
      await send("Input.dispatchKeyEvent", {
        type,
        key: letter,
        code: `Key${upper}`,
        modifiers,
        windowsVirtualKeyCode: upper.charCodeAt(0),
      });
  };
  async function clickShape(id, modifiers = 0, fraction = 0.5) {
    const [x, y] = await run(
      `(() => {const r=${query(`${artwork} [id$=":${id}"]`)}.getBoundingClientRect();return [r.x+r.width*${fraction},r.y+r.height/2]})()`,
    );
    for (const type of ["mousePressed", "mouseReleased"])
      await send("Input.dispatchMouseEvent", {
        type,
        x,
        y,
        button: "left",
        clickCount: 1,
        modifiers,
      });
  }
  const selected = () =>
    run(
      `Array.from(document.querySelectorAll('.layers [aria-pressed="true"]'), n => n.textContent.trim())`,
    );
  const content = () => run(`${query(artwork)}.outerHTML`);
  const width = Number(process.env.GROUPING_WIDTH ?? 1280);
  await send("Emulation.setDeviceMetricsOverride", {
    width,
    height: 760,
    deviceScaleFactor: 1,
    mobile: false,
  });
  await send("Page.navigate", {
    url: pathToFileURL(
      resolve(process.argv[2] ?? "build/pyrakmon/browser/index.html"),
    ).href,
  });
  await waitFor(
    () => run(`${query(stage)}?.dataset.tool`),
    "production editor mounts",
  );
  await run(`${query('button[aria-label="Close guide"]').trim()}?.click()`);
  await run(`${query(stage)}.focus()`);
  await key("f");
  if (width >= 700) {
    const rosette = await content();
    await clickShape("Center", 8, 0);
    assert.deepEqual(await selected(), ["Center", "Mandala"]);
    await key("g", 2);
    assert.equal(
      await content(),
      rosette,
      "linked copy and original remain unchanged",
    );
    assert.match(await run(`${query(".status")}.textContent`), /linked/i);
  }
  const source =
    '<svg xmlns="http://www.w3.org/2000/svg" width="40mm" height="32mm" viewBox="-5 -3 80 64"><rect id="before" x="0" y="4" width="12" height="14"/><rect id="back" x="15" y="5" width="12" height="10" fill="navy" transform="translate(1 2)"/><g id="front" fill="orange" opacity="0.7" transform="translate(32 5)"><rect width="12" height="14"/></g><circle id="after" cx="58" cy="10" r="5"/></svg>';
  await run(
    `(() => {const transfer=new DataTransfer();transfer.items.add(new File([${JSON.stringify(source)}],'grouping.svg',{type:'image/svg+xml'}));${query(stage)}.dispatchEvent(new DragEvent('drop',{bubbles:true,cancelable:true,dataTransfer:transfer}));})()`,
  );
  await waitFor(
    () => run(`!!${query(`${artwork} [id$=":front"]`)}`),
    "grouping SVG loaded",
  );
  await run(`${query(stage)}.focus()`);
  await key("f");
  const original = await content();
  const geometry = () =>
    run(
      `['back','front'].map(id=>{const el=${query(artwork)}.querySelector('[id$=":'+id+'"]');const m=el.getCTM();return [el.outerHTML, m.a,m.b,m.c,m.d,m.e,m.f];})`,
    );
  const before = await geometry();
  const frontCenter = await run(`(() => {
    const r = ${query(`${artwork} [id$=":front"]`)}.getBoundingClientRect();
    return [r.x + r.width / 2, r.y + r.height / 2];
  })()`);
  async function pointer(type, [x, y], modifiers = 0, held = false) {
    await send("Input.dispatchMouseEvent", {
      type,
      x,
      y,
      modifiers,
      buttons: type === "mousePressed" || held ? 1 : 0,
      button: type === "mouseMoved" && !held ? "none" : "left",
      clickCount: 1,
    });
  }
  assert.deepEqual(await selected(), []);
  const [fx, fy] = frontCenter;
  const destination = [fx + 26, fy + 5];
  await pointer("mouseMoved", frontCenter, 8);
  await pointer("mousePressed", frontCenter, 8);
  await pointer("mouseMoved", destination, 8, true);
  const moved = await geometry();
  assert.ok(
    moved[1][5] > before[1][5],
    "Shift-drag moves an initially unselected object live",
  );
  assert.equal(
    moved[1][6],
    before[1][6],
    "Shift-drag locks to the horizontal axis",
  );
  assert.deepEqual(moved[0], before[0], "unselected sibling stays in place");
  await pointer("mouseReleased", destination, 8);
  assert.deepEqual(
    await geometry(),
    moved,
    "release commits the constrained move",
  );
  if (process.env.GROUPING_SCREENSHOT) {
    const { data } = await send("Page.captureScreenshot", { format: "png" });
    await writeFile(
      process.env.GROUPING_SCREENSHOT,
      Buffer.from(data, "base64"),
    );
  }
  await key("z");
  assert.equal(
    await content(),
    original,
    "one Z restores the constrained move",
  );
  await clickShape("front");
  await clickShape("back", 8);
  assert.deepEqual(
    await selected(),
    ["back", "front"],
    "reverse click selection",
  );
  await key("g", 2);
  assert.deepEqual(
    await selected(),
    ["g"],
    "Ctrl+G selects the resulting group",
  );
  assert.deepEqual(
    await run(
      `Array.from(${query(artwork)}.children, n=>n.id.split(':').pop()||n.localName)`,
    ),
    ["before", "g", "after"],
  );
  assert.deepEqual(
    await run(
      `Array.from(${query(`${artwork} > g`)}.children, n=>n.id.split(':').pop())`,
    ),
    ["back", "front"],
    "document order, not click order",
  );
  assert.deepEqual(
    await geometry(),
    before,
    "attributes, nested group and effective geometry unchanged",
  );
  await key("z");
  assert.equal(await content(), original, "one Z restores SVG");
  assert.deepEqual(
    await selected(),
    ["back", "front"],
    "one Z restores previous objects selected",
  );
  await clickShape("front", 8);
  await clickShape("after", 8);
  assert.deepEqual(await selected(), ["back", "after"]);
  await key("g", 2);
  assert.equal(
    await content(),
    original,
    "interleaved unselected artwork cannot change paint order",
  );
  assert.deepEqual(
    await selected(),
    ["back", "after"],
    "rejection leaves selection intact",
  );
  assert.match(await run(`${query(".status")}.textContent`), /paint order/i);
  assert.equal(
    await run(`${query('button[aria-label="Undo"]')}.disabled`),
    true,
    "rejection cannot create a history entry",
  );
  console.log(
    "PASS: Chromium grouping shortcut, stack order, geometry and Undo",
  );
} finally {
  socket?.close();
  chrome.kill();
  await exited;
  await rm(dir, { recursive: true, force: true, maxRetries: 3 });
}
