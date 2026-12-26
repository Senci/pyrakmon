import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { tmpdir } from "node:os";
import { build, preview } from "vite";
import { svelte } from "@sveltejs/vite-plugin-svelte";
import { svgCore } from "../scripts/svg-core.mjs";

const dir = await mkdtemp(join(tmpdir(), "svelte-inspector-"));
const outDir = join(dir, "site");
const profile = join(dir, "profile");
let server, chrome, exited, ws;
try {
  await build({
    configFile: false,
    plugins: [svelte(), svgCore()],
    build: {
      outDir,
      emptyOutDir: false,
      rolldownOptions: { input: resolve("tests/svelte-inspector.html") },
    },
  });
  server = await preview({
    configFile: false,
    build: { outDir },
    preview: { host: "127.0.0.1", port: 0 },
  });
  chrome = spawn(
    "chromium",
    [
      "--headless",
      "--disable-frame-rate-limit",
      "--disable-gpu",
      "--remote-debugging-port=0",
      `--user-data-dir=${profile}`,
      "--window-size=1280,950",
      "about:blank",
    ],
    { stdio: "ignore" },
  );
  exited = once(chrome, "close");
  let port;
  for (let i = 0; i < 120 && !port; i++) {
    try {
      [port] = (
        await readFile(join(profile, "DevToolsActivePort"), "utf8")
      ).split("\n");
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
      await delay(50);
    }
  }
  assert.ok(port, "Chromium debug port");
  const targets = await (
    await fetch(`http://127.0.0.1:${port}/json/list`)
  ).json();
  ws = new WebSocket(
    targets.find((target) => target.type === "page").webSocketDebuggerUrl,
  );
  await once(ws, "open");
  let id = 0;
  const pending = new Map(),
    exceptions = [];
  ws.addEventListener("message", (event) => {
    const message = JSON.parse(event.data);
    if (message.method === "Runtime.exceptionThrown")
      exceptions.push(message.params.exceptionDetails);
    if (pending.has(message.id)) {
      pending.get(message.id)(message);
      pending.delete(message.id);
    }
  });
  async function send(method, params = {}) {
    const message = await new Promise((ok) => {
      pending.set(++id, ok);
      ws.send(JSON.stringify({ id, method, params }));
    });
    if (message.error) throw Error(message.error.message);
    return message.result;
  }
  async function run(expression) {
    const result = await send("Runtime.evaluate", {
      expression,
      returnByValue: true,
      awaitPromise: true,
    });
    if (result.exceptionDetails)
      throw Error(
        result.exceptionDetails.exception?.description ??
          result.exceptionDetails.text,
      );
    return result.result.value;
  }
  await send("Runtime.enable");
  await send("Page.navigate", {
    url: `http://127.0.0.1:${server.httpServer.address().port}/tests/svelte-inspector.html`,
  });
  for (
    let i = 0;
    i < 120 && !(await run("!!document.querySelector('#export')"));
    i++
  )
    await delay(50);

  const selector = (label) => JSON.stringify(`[aria-label="${label}"]`);
  const click = (label) =>
    run(
      `(document.querySelector(${selector(label)}) ?? Array.from(document.querySelectorAll('button')).find(b => b.textContent.trim() === ${JSON.stringify(label)})).click()`,
    );
  const exact = (label, value) =>
    run(
      `(()=>{const input=document.querySelector(${selector(label)}); input.value=${JSON.stringify(String(value))}; input.dispatchEvent(new Event('input',{bubbles:true}));})()`,
    );
  const commitField = (label) =>
    run(
      `document.querySelector(${selector(label)}).dispatchEvent(new Event('change', { bubbles: true }))`,
    );
  const data = (id) => run(`document.querySelector('#${id}').textContent`);
  const read = (id, expr) =>
    run(
      `(()=>{const root=new DOMParser().parseFromString(document.querySelector('#${id}').textContent,'image/svg+xml').documentElement;return ${expr};})()`,
    );
  const undo = () =>
    run(
      `Array.from(document.querySelectorAll('button')).find(b=>b.textContent.trim()==='Undo').click()`,
    );
  const key = async (value, code) => {
    await send("Input.dispatchKeyEvent", {
      type: "keyDown",
      key: value,
      code: value,
      windowsVirtualKeyCode: code,
    });
    await send("Input.dispatchKeyEvent", {
      type: "keyUp",
      key: value,
      code: value,
      windowsVirtualKeyCode: code,
    });
  };
  assert.ok(
    await run("!!document.querySelector('#export')"),
    "mount inspector",
  );
  const narrowAudit = () =>
    run(`(() => {
      const inspector = document.querySelector('[aria-label="Inspector"]');
      return [112, 166, 232].flatMap(width => {
        inspector.style.width = width + 'px';
        const area = inspector.getBoundingClientRect();
        return [...inspector.querySelectorAll('button, input, summary')].flatMap(control => {
          const box = control.getBoundingClientRect();
          if (!box.height) return [];
          const name = control.getAttribute('aria-label') || control.textContent.trim();
          const problems = [];
          if (box.left < area.left || box.right > area.right) problems.push('overflows');
          if (box.height < 24 || box.width < 24) problems.push('target below 24px');
          if (control.scrollWidth > control.clientWidth && control.tagName === 'BUTTON') problems.push('label clips');
          return problems.map(problem => width + 'px ' + name + ': ' + problem);
        });
      });
    })()`);
  assert.deepEqual(
    await narrowAudit(),
    [],
    "narrow Properties controls fit and are operable",
  );
  for (const [panel, advanced] of [
    ["Repeat", "Advanced transforms"],
    ["Mandala", "Advanced placement"],
  ]) {
    await click(panel);
    await click(advanced);
    assert.deepEqual(
      await narrowAudit(),
      [],
      `narrow ${panel} controls fit and are operable`,
    );
  }
  await click("Properties");
  await run(
    `document.querySelector('[aria-label="Inspector"]').style.width = ''`,
  );
  console.log(
    "PASS narrow Inspector: all three panels at 112, 166, and 232 CSS px",
  );
  assert.equal(
    await run(
      `document.querySelector(${selector("Reset transform origin")}).textContent.trim()`,
    ),
    "Reset transform origin",
    "pivot action uses the same visible and accessible label",
  );
  const [labelX, labelY] = await run(`(() => {
    const r = [...document.querySelectorAll('span, label')].find(e => e.textContent.trim() === 'Stroke width').getBoundingClientRect();
    return [r.x + r.width / 2, r.y + r.height / 2];
  })()`);
  for (const type of ["mousePressed", "mouseReleased"]) {
    await send("Input.dispatchMouseEvent", {
      type,
      x: labelX,
      y: labelY,
      button: "left",
      clickCount: 1,
    });
  }
  assert.equal(
    await run(`document.activeElement.getAttribute('aria-label')`),
    "Stroke width",
    "clicking the visible label focuses the exact input",
  );
  const accessible = await send("Accessibility.getFullAXTree");
  assert.equal(
    accessible.nodes.find(
      (node) =>
        node.role?.value === "spinbutton" &&
        node.name?.value === "Stroke width",
    )?.description?.value,
    "mm",
    "the exact field exposes its physical units",
  );
  await run(`document.activeElement.blur()`);
  console.log(
    "PASS labels: pivot text, exact-input pointer focus, and mm in Chromium accessibility tree",
  );
  const original = await data("export");
  await exact("x", 9);
  await commitField("x");
  await exact("fill", "blue");
  await run(`document.querySelector(${selector("fill")}).focus()`);
  await key("Enter", 13);
  assert.deepEqual(
    await read(
      "export",
      "[root.querySelector('rect').getAttribute('x'),root.querySelector('rect').getAttribute('fill'),root.getAttribute('width')]",
    ),
    ["9", "blue", "40mm"],
  );
  assert.equal(await data("history"), "2");
  await undo();
  assert.equal(
    await read("export", "root.querySelector('rect').getAttribute('x')"),
    "9",
  );
  await undo();
  assert.equal(
    await data("export"),
    original,
    "each property edit has its own Undo step",
  );
  await exact("fill", "url(https://example.invalid/paint)");
  await commitField("fill");
  assert.equal(await data("export"), original, "unsafe paint is rejected");
  await click("No fill");
  assert.equal(
    await read("export", "root.querySelector('rect').getAttribute('fill')"),
    "none",
  );
  await click("Inherit fill");
  assert.equal(
    await read("export", "root.querySelector('rect').hasAttribute('fill')"),
    false,
  );
  await undo();
  await undo();
  assert.equal(await data("export"), original, "fill changes undo separately");
  await exact("fill", "tomato");
  await commitField("fill");
  assert.equal(
    await run(`document.querySelector(${selector("Pick fill color")}).value`),
    "#ff6347",
    "named SVG colors match the swatch",
  );
  await undo();
  await exact("Pick fill color", "#527ea1");
  assert.equal(
    await read("visible", "root.querySelector('rect').getAttribute('fill')"),
    "#527ea1",
  );
  assert.equal(
    await data("export"),
    original,
    "live picker input is not yet exported",
  );
  await commitField("Pick fill color");
  assert.equal(
    await read("export", "root.querySelector('rect').getAttribute('fill')"),
    "#527ea1",
  );
  await undo();
  assert.equal(
    await data("export"),
    original,
    "one Undo restores the previous fill",
  );
  await run(`document.querySelector(${selector("fill")}).focus()`);
  await exact("fill", "green");
  await key("Escape", 27);
  assert.equal(
    await run(`document.querySelector(${selector("fill")}).value`),
    "red",
  );
  assert.equal(
    await data("export"),
    original,
    "Escape discards the unfinished field",
  );
  await click("Reset transform origin");
  assert.equal(await data("resets"), "1");

  await run(`document.querySelector(${selector("Stroke width")}).focus()`);
  await exact("Stroke width", 1.25);
  assert.equal(
    await read(
      "visible",
      "root.querySelector('rect').getAttribute('stroke-width')",
    ),
    "1.25mm",
  );
  assert.equal(await data("export"), original, "stroke preview never exports");
  await key("Escape", 27);
  assert.equal(
    await data("visible"),
    original,
    "Escape cancels the stroke preview",
  );
  await key("Tab", 9);
  assert.equal(
    await data("history"),
    "0",
    "blur after Escape does not reapply a canceled stroke",
  );
  await run(`document.querySelector(${selector("Stroke width")}).focus()`);
  await exact("Stroke width", 1.5);
  await key("Enter", 13);
  assert.equal(
    await read(
      "export",
      "root.querySelector('rect').getAttribute('stroke-width')",
    ),
    "1.5mm",
  );
  assert.equal(await data("history"), "1");
  const strokeRow = `document.querySelector(${selector("Stroke width slider")}).parentElement`;
  const [x, y] = await run(
    `(()=>{const r=(${strokeRow}).getBoundingClientRect();return [r.left+8,r.top+8]})()`,
  );
  await send("Input.dispatchMouseEvent", {
    type: "mouseWheel",
    x,
    y,
    deltaX: 0,
    deltaY: -120,
  });
  await delay(100);
  assert.equal(
    await read(
      "export",
      "root.querySelector('rect').getAttribute('stroke-width')",
    ),
    "1.55mm",
    "wheel steps across the whole row",
  );
  for (const clickCount of [1, 2]) {
    await send("Input.dispatchMouseEvent", {
      type: "mousePressed",
      x,
      y,
      button: "left",
      clickCount,
    });
    await send("Input.dispatchMouseEvent", {
      type: "mouseReleased",
      x,
      y,
      button: "left",
      clickCount,
    });
  }
  assert.equal(
    await data("export"),
    original,
    "row double-click removes the stroke override",
  );
  await undo();
  assert.equal(
    await read(
      "export",
      "root.querySelector('rect').getAttribute('stroke-width')",
    ),
    "1.55mm",
  );
  console.log(
    "PASS inspector: properties, units, invalid paint, stroke keyboard preview/undo, row wheel and double-click reset",
  );
  await undo();
  await undo();
  assert.equal(await data("export"), original);

  const [rx, ry, rw] = await run(
    `(()=>{const r=document.querySelector(${selector("Stroke width slider")}).getBoundingClientRect();return [r.left,r.top+r.height/2,r.width]})()`,
  );
  await send("Input.dispatchMouseEvent", {
    type: "mousePressed",
    x: rx + rw / 2,
    y: ry,
    button: "left",
    buttons: 1,
    clickCount: 1,
  });
  await send("Input.dispatchMouseEvent", {
    type: "mouseMoved",
    x: rx + rw * 0.75,
    y: ry,
    button: "left",
    buttons: 1,
  });
  assert.notEqual(await data("visible"), original);
  assert.equal(await data("export"), original);
  assert.equal(await data("history"), "0");
  await send("Input.dispatchMouseEvent", {
    type: "mouseReleased",
    x: rx + rw * 0.75,
    y: ry,
    button: "left",
    clickCount: 1,
  });
  assert.equal(
    await data("history"),
    "1",
    "native slider drag produces exactly one undo entry",
  );
  await undo();
  assert.equal(await data("export"), original);

  await click("Repeat");
  assert.deepEqual(
    await run(`(() => {
    const preview = document.querySelector(${selector("Preview copies")});
    const apply = document.querySelector(${selector("Apply repeat")});
    return [preview.textContent.trim(), preview.getAttribute('aria-pressed'), getComputedStyle(preview).boxShadow !== getComputedStyle(apply).boxShadow];
  })()`),
    ["Preview copies", "true", true],
    "pressed preview is visibly distinct from the primary action",
  );
  await click("Radial preset");
  assert.equal(
    await read("visible", "root.querySelectorAll('rect').length"),
    12,
  );
  await click("Branching preset");
  assert.equal(
    await read("visible", "root.querySelectorAll('rect').length"),
    31,
  );
  await click("Reset Rotation angle");
  assert.equal(
    await run(
      `document.querySelector(${selector("Rotation angle slider")}).valueAsNumber`,
    ),
    30,
  );
  await click("Advanced transforms");
  await run(
    `document.querySelector(${selector("Offset Y")}).focus();document.querySelector(${selector("Offset Y")}).select()`,
  );
  await send("Input.insertText", { text: "-" });
  await send("Input.insertText", { text: "2" });
  assert.equal(
    await run(`document.querySelector(${selector("Offset Y")}).valueAsNumber`),
    -2,
    "exact input preserves an in-progress negative keyboard entry",
  );
  await exact("Generations", 2);
  await exact("Rotation angle", 45);
  await exact("Scale", 0.5);
  await exact("Pivot X", 7);
  await exact("Pivot Y", 8);
  await exact("Offset X", 3);
  await exact("Offset Y", -2);
  await exact("Stroke step", 0.25);
  await click("Mirrored branches");
  assert.deepEqual(
    JSON.parse(await data("ghosts")),
    Array.from({ length: 6 }, (_, i) => [0, i + 1]),
  );
  assert.equal(
    await read("visible", "root.querySelectorAll('rect').length"),
    7,
  );
  assert.equal(
    await read(
      "visible",
      "root.querySelectorAll('rect')[1].getAttribute('transform')",
    ),
    "translate(-3 -2) translate(7 8) rotate(-45) scale(0.5) translate(-7 -8)",
  );
  assert.equal(
    await read(
      "visible",
      "root.querySelectorAll('rect')[5].getAttribute('stroke-width')",
    ),
    "1mm",
  );
  assert.equal(
    await data("export"),
    original,
    "Repeat draft is excluded from export",
  );
  await exact("Generations", 48);
  assert.equal(
    await data("visible"),
    original,
    "invalid options clear rather than retain the previous preview",
  );
  assert.equal(
    await run(`document.querySelector(${selector("Apply repeat")}).disabled`),
    true,
  );
  await exact("Generations", 2);
  await click("Preview copies");
  assert.equal(
    await data("visible"),
    original,
    "toggling live off clears only the draft",
  );
  await click("Preview copies");
  await click("Properties");
  assert.equal(
    await data("visible"),
    original,
    "switching panels dismisses Repeat preview",
  );
  await click("Repeat");
  await click("Apply repeat");
  assert.equal(await read("export", "root.querySelectorAll('rect').length"), 7);
  assert.equal(
    await read(
      "export",
      "new Set(Array.from(root.querySelectorAll('[id]'), n => n.id)).size",
    ),
    7,
  );
  assert.equal(await data("history"), "1");
  assert.equal(await data("selection"), "[[0,6]]");
  assert.equal(await data("ghosts"), "[]");
  await undo();
  assert.equal(await data("export"), original);
  console.log(
    "PASS Repeat: transform composition, mirrored generations, pivot, stroke step, validation, preview and single-step undo",
  );

  await click("Mandala");
  await click("6 petals");
  assert.equal(
    await read("visible", "root.querySelectorAll('rect').length"),
    6,
  );
  assert.equal(await data("export"), original, "symmetry preset only previews");
  await click("Advanced placement");
  await exact("Petals per ring", 4);
  await exact("Rings", 2);
  await exact("Pattern rotation", 10);
  await exact("Ring scale", 0.6);
  await exact("Ring twist", 22);
  await exact("Center X", 7);
  await exact("Center Y", 8);
  assert.equal(
    await read("visible", "root.querySelectorAll('rect').length"),
    8,
  );
  assert.equal(
    await read(
      "visible",
      "root.querySelector('[data-vs-instance=\"4\"]').getAttribute('transform')",
    ),
    "translate(7 8) rotate(32) scale(0.6) translate(-7 -8)",
  );
  assert.equal(await data("export"), original);
  await exact("Petals per ring", 48);
  await exact("Rings", 6);
  assert.equal(
    await data("visible"),
    original,
    "invalid linked pattern clears its preview",
  );
  assert.equal(
    await run(`document.querySelector(${selector("Apply mandala")}).disabled`),
    true,
  );
  await exact("Petals per ring", 4);
  await exact("Rings", 2);
  await click("Apply mandala");
  const linked = await data("export");
  assert.doesNotMatch(linked, /data-vs-/);
  assert.equal(await read("export", "root.querySelectorAll('rect').length"), 8);
  assert.deepEqual(
    await read(
      "export",
      "['width', 'height', 'viewBox'].map(key => root.getAttribute(key))",
    ),
    ["40mm", "3cm", "-5 0 40 30"],
  );
  assert.equal(await data("history"), "1");
  assert.equal(await data("selection"), "[[0,0]]");
  await exact("Rings", 3);
  assert.equal(
    await read("visible", "root.querySelectorAll('rect').length"),
    12,
  );
  assert.equal(
    await data("export"),
    linked,
    "linked regeneration never exports until applied",
  );
  await click("Apply mandala");
  assert.equal(
    await read("export", "root.querySelectorAll('rect').length"),
    12,
  );
  assert.equal(await data("history"), "2");
  await undo();
  assert.equal(
    await data("export"),
    linked,
    "one undo restores parameter edits",
  );

  await run(
    `Array.from(document.querySelectorAll('button')).find(b=>b.textContent.trim()==='Select generated copy').click()`,
  );
  await click("Repeat");
  assert.equal(
    await run(`document.querySelector(${selector("Apply repeat")}).disabled`),
    true,
  );
  await click("Properties");
  assert.equal(
    await run(
      `document.querySelector(${selector("fill")}).matches(':disabled')`,
    ),
    true,
  );
  await click("Mandala");
  await click("Edit seed");
  assert.equal(await data("selection"), "[[0,0,0,0]]");
  await exact("width", 9);
  await commitField("width");
  await exact("fill", "green");
  await commitField("fill");
  assert.equal(
    await read(
      "export",
      'root.querySelectorAll(\'rect[width="9"][fill="green"]\').length',
    ),
    8,
  );
  assert.equal(await data("history"), "3");
  await exact("Stroke width", 2.25);
  assert.equal(
    await read(
      "visible",
      "root.querySelectorAll('rect[stroke-width=\"2.25mm\"]').length",
    ),
    8,
  );
  assert.equal(
    await read("export", "root.querySelectorAll('rect[stroke-width]').length"),
    0,
  );
  await click("Mandala");
  assert.equal(
    await read("visible", "root.querySelectorAll('rect[stroke-width]').length"),
    0,
  );
  await undo();
  await undo();
  assert.equal(
    await data("export"),
    linked,
    "each seed change undoes across all instances",
  );
  await undo();
  assert.equal(
    await data("export"),
    original,
    "one undo removes the whole Mandala and restores its seed",
  );
  console.log(
    "PASS Mandala: parent-space ring transforms, guarded regeneration, linked seed and stroke edits, committed export and undo",
  );

  await exact("Petals per ring", 7);
  assert.equal(
    await read("visible", "root.querySelectorAll('rect').length"),
    7,
  );
  await click("Select root");
  assert.equal(
    await data("visible"),
    original,
    "external selection cancels owned draft",
  );
  await click("Select fixture seed");
  assert.equal(
    await run(
      `document.querySelector(${selector("Petals per ring")}).valueAsNumber`,
    ),
    12,
    "reselecting does not resurrect canceled parameters",
  );
  await exact("Petals per ring", 5);
  await click("Toggle Inspector");
  assert.equal(
    await data("visible"),
    original,
    "hiding Inspector cancels owned draft",
  );
  await click("External draft");
  await click("Toggle Inspector");
  await click("Properties");
  assert.equal(
    await run(
      `document.querySelector(${selector("fill")}).matches(':disabled')`,
    ),
    true,
  );
  assert.equal(
    await read("visible", "root.querySelector('rect').getAttribute('fill')"),
    "purple",
    "Inspector does not cancel a foreign gesture",
  );
  assert.equal(await data("export"), original);
  assert.deepEqual(exceptions, []);
  console.log(
    "PASS draft ownership: selection and sidebar cancellation do not touch foreign drafts",
  );
} finally {
  ws?.close();
  chrome?.kill();
  await server?.close();
  await exited;
  await rm(dir, {
    recursive: true,
    force: true,
    maxRetries: 5,
    retryDelay: 100,
  });
}
