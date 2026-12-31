import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { tmpdir } from "node:os";
import { preview } from "vite";
const dir = await mkdtemp(join(tmpdir(), "svelte-canvas-"));
const server = await preview({
  configFile: false,
  build: { outDir: resolve("build/svelte-canvas-test") },
  preview: { host: "127.0.0.1", port: 0 },
});
const chrome = spawn(
  "chromium",
  [
    "--headless",
    "--disable-frame-rate-limit",
    "--disable-gpu",
    "--disable-renderer-backgrounding",
    "--disable-backgrounding-occluded-windows",
    "--disable-frame-rate-limit",
    "--remote-debugging-port=0",
    `--user-data-dir=${dir}`,
    "--window-size=1280,800",
    "about:blank",
  ],
  { stdio: "ignore" },
);
const exited = once(chrome, "exit");
const trace = process.env.TRACE_CANVAS_POINTER === "1";
let ws;
let dumpPointerTrace;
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
  await once(ws, "open", { signal: AbortSignal.timeout(5000) });
  let id = 0;
  const pending = new Map();
  const exceptions = [];
  ws.addEventListener("message", (e) => {
    const m = JSON.parse(e.data);
    if (m.method === "Runtime.exceptionThrown")
      exceptions.push(
        m.params.exceptionDetails.exception?.description ??
          m.params.exceptionDetails.text,
      );
    if (pending.has(m.id)) {
      pending.get(m.id)(m);
      pending.delete(m.id);
    }
  });
  async function send(method, params = {}) {
    const timedOut = Error(`Timed out in ${method}: ${JSON.stringify(params)}`);
    const r = await new Promise((ok, reject) => {
      const requestId = ++id;
      const timer = setTimeout(() => {
        pending.delete(requestId);
        reject(timedOut);
      }, 30_000);
      pending.set(requestId, (reply) => {
        clearTimeout(timer);
        ok(reply);
      });
      ws.send(JSON.stringify({ id: requestId, method, params }));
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
    if (r.exceptionDetails)
      throw Error(
        r.exceptionDetails.exception?.description ?? r.exceptionDetails.text,
      );
    return r.result.value;
  }
  await send("Runtime.enable");
  await send("Page.navigate", {
    url: `http://127.0.0.1:${server.httpServer.address().port}/svelte-canvas.html`,
  });
  await send("Page.bringToFront");
  // Keep the headless test page focused while testing ordinary gestures. A
  // real browser blur cancels capture, even if focus returns before the move.
  await send("Emulation.setFocusEmulationEnabled", { enabled: true });

  for (let i = 0; i < 60 && !(await run("!!window.canvasTest")); i++)
    await delay(30);
  assert.ok(
    await run(`!!document.querySelector('[data-pyrakmon-canvas] [id$=":a"]')`),
    "canvas renders artwork",
  );
  await run(`addEventListener('pointermove', (e) => {
    window.__lastCanvasMove = [e.clientX, e.clientY];
  }, true)`);
  if (trace) {
    await run(`(() => {
      const label = el => el instanceof Element ?
        [el.localName, el.id, el.getAttribute('class'), el.getAttribute('data-handle'), el.closest('[data-vs-instance]')?.getAttribute('data-vs-instance')] : [];
      const events = [];
      const types = ['pointerdown', 'pointermove', 'pointerup', 'pointercancel', 'gotpointercapture', 'lostpointercapture'];
      for (const type of types) addEventListener(type, e => {
        const stage = e.target.closest?.('[data-pyrakmon-canvas]');
        events.push({ type, trusted: e.isTrusted, xy: [e.clientX, e.clientY], button: e.button, buttons: e.buttons,
          id: e.pointerId, target: label(e.target), hit: label(document.elementFromPoint(e.clientX, e.clientY)),
          stage: !!stage, captured: !!stage?.hasPointerCapture(e.pointerId), t: Math.round(e.timeStamp) });
        if (events.length > 32) events.shift();
      }, true);
      window.__pointerTrace = () => ({ events: events.splice(0),
        tool: document.querySelector('[data-pyrakmon-canvas]')?.dataset.tool,
        pending: [...document.querySelectorAll('[data-marquee-path]')].map(el => el.dataset.marqueePath) });
    })()`);
    dumpPointerTrace = async (label) =>
      console.log(label, JSON.stringify(await run("window.__pointerTrace()")));
  }
  const point = (id, x, y) =>
    run(
      `[...Object.values((()=>{const p=new DOMPoint(${x},${y}).matrixTransform(document.querySelector(${JSON.stringify(id)}).getScreenCTM());return {x:p.x,y:p.y}})())]`,
    );
  let mouseX, mouseY;
  const mouse = (type, x, y, buttons, modifiers = 0, clickCount = 1) => {
    [mouseX, mouseY] = [x, y];
    return send("Input.dispatchMouseEvent", {
      type,
      x,
      y,
      buttons,
      modifiers,
      button: type === "mouseMoved" && !buttons ? "none" : "left",
      clickCount,
    });
  };
  const press = async (key, code = key, windowsVirtualKeyCode) => {
    const params = {
      key,
      code,
      windowsVirtualKeyCode,
    };
    await send("Input.dispatchKeyEvent", { ...params, type: "keyDown" });
    await send("Input.dispatchKeyEvent", { ...params, type: "keyUp" });
  };
  const start = async ([x, y], modifiers = 0) => {
    await mouse("mousePressed", x, y, 1, modifiers);
    await frame();
  };
  const frame = () => delay(25);
  const move = async ([x, y], buttons = 1, modifiers = 0) => {
    if (x === mouseX && y === mouseY) return;
    await run("window.__lastCanvasMove = null");
    // CDP can drop/coalesce moves around pointer capture changes. Retry only
    // absolute, idempotent moves, and require a native event before asserting.
    let failed;
    for (let i = 0; i < 3; i++) {
      void mouse("mouseMoved", x, y, buttons, modifiers).catch((error) => {
        failed = error;
      });
      for (let j = 0; j < 8; j++) {
        await delay(15);
        if (failed) throw failed;
        if (
          await run(
            `!!window.__lastCanvasMove && Math.hypot(window.__lastCanvasMove[0]-(${x}),window.__lastCanvasMove[1]-(${y})) < 1`,
          )
        )
          return;
      }
    }
    assert.fail(`Native pointer move to ${x}, ${y} was not delivered`);
  };
  const end = async ([x, y], modifiers = 0) => {
    await mouse("mouseReleased", x, y, 0, modifiers);
    await frame();
  };
  const drag = async (a, b, modifiers = 0) => {
    await start(a, modifiers);
    await move(b);
    await end(b);
  };
  const state = () => run("canvasTest.state()");
  const undo = async () => {
    await run("canvasTest.undo()");
    await frame();
  };
  const near = (a, b, tolerance = 0.03) =>
    assert.ok(
      a.every((n, i) => Math.abs(n - b[i]) < tolerance),
      `${a} ≈ ${b}`,
    );
  const add = ([x, y], dx, dy) => [x + dx, y + dy];
  await run(
    "new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))))",
  );
  const a = await point('[id$=":a"]', 21, 20);
  const base = await state();
  await drag(a, a);
  assert.deepEqual(
    (await state()).selection,
    [[0]],
    "canvas selects the whole outer group",
  );
  await drag(a, a);
  assert.deepEqual(
    (await state()).selection,
    [[0, 0, 0]],
    "a second ordinary click selects the exact child of the selected group",
  );
  assert.equal((await state()).exported, base.exported);
  assert.equal((await state()).history, 0);
  await run("canvasTest.selectLayer([0])");
  await drag(a, a, 1);
  assert.deepEqual(
    (await state()).selection,
    [[0, 0, 0]],
    "Alt-click drills to the editable child",
  );
  await run("canvasTest.selectLayer([0,0])");
  assert.deepEqual(
    (await state()).selection,
    [[0, 0]],
    "explicit Layers paths retain nested groups",
  );
  await drag(a, a);
  assert.deepEqual(
    (await state()).selection,
    [[0, 0, 0]],
    "a selected nested group also drills down to its exact child",
  );
  const next = add(a, 31, 18);
  await drag(a, next);
  assert.deepEqual((await state()).selection, [[0, 0, 0]]);
  near(await point('[id$=":a"]', 21, 20), next);
  await undo();
  near(await point('[id$=":a"]', 21, 20), a);
  assert.equal((await state()).exported, base.exported);
  await run("canvasTest.selectLayer([0])");
  await start(a);
  await move(next);
  near(await point('[id$=":a"]', 21, 20), next);
  assert.equal((await state()).exported, base.exported, "draft must not leak");
  await press("Escape", "Escape", 27);
  await end(next);
  near(await point('[id$=":a"]', 21, 20), a);
  assert.equal((await state()).history, 0);
  await drag(a, next);
  near(await point('[id$=":a"]', 21, 20), next);
  assert.deepEqual(
    (await state()).selection,
    [[0]],
    "a drag moves the selected group without drilling in",
  );
  assert.equal((await state()).history, 1);
  await undo();
  near(await point('[id$=":a"]', 21, 20), a);
  assert.deepEqual((await state()).exported, base.exported);

  const pendingPaths = () =>
    run(
      `Array.from(document.querySelectorAll('[data-marquee-path]'), el=>el.dataset.marqueePath.split('.').map(Number))`,
    );
  await run(`document.body.style.setProperty('--vs-accent','#d19cff')`);
  const from = add(a, -60, -70),
    to = add(await point('[id$=":b"]', 86.5, 40), 65, 75);
  await start(from);
  await move(to);
  assert.deepEqual(
    await pendingPaths(),
    [[0], [1]],
    "pending marquee previews exactly the whole objects",
  );
  assert.equal(
    await run(
      `getComputedStyle(document.querySelector('[data-marquee-path]')).stroke`,
    ),
    "rgb(209, 156, 255)",
  );
  assert.equal(
    await run(`getComputedStyle(document.querySelector('[id$=":a"]')).fill`),
    "rgb(135, 206, 235)",
    "theme never recolors authored fill",
  );
  assert.deepEqual(
    (await state()).selection,
    [[0]],
    "drag preview does not publish selection yet",
  );
  assert.equal(
    await run(`document.querySelectorAll('[data-handle]').length`),
    0,
    "stale transform handles disappear",
  );
  await press("Escape", "Escape", 27);
  await end(to);
  assert.deepEqual(await pendingPaths(), []);
  assert.deepEqual(
    (await state()).selection,
    [[0]],
    "Escape retains original selection",
  );
  const b = await point('[id$=":b"]', 86.5, 40);
  const aboveB = add(b, 0, -85),
    belowB = add(b, 55, 75);
  await start(aboveB, 8);
  await move(belowB);
  assert.deepEqual(
    await pendingPaths(),
    [[0]],
    "left-to-right does not include a partially covered object",
  );
  await end(belowB);
  await start(belowB, 8);
  await move(aboveB);
  assert.deepEqual(
    await pendingPaths(),
    [[0], [1]],
    "right-to-left adds objects crossed, retaining old selection",
  );
  await end(aboveB);
  assert.deepEqual((await state()).selection, [[0], [1]]);
  await drag(from, to);
  assert.deepEqual(
    (await state()).selection,
    [[0], [1]],
    "marquee release selects the previewed whole objects",
  );
  await start(a);
  await move(next);
  near(await point('[id$=":a"]', 21, 20), next);
  near(await point('[id$=":b"]', 86.5, 40), add(b, 31, 18));
  await end(next);
  assert.equal((await state()).history, 1, "whole multiselection has one undo");
  await undo();
  near(await point('[id$=":a"]', 21, 20), a);
  near(await point('[id$=":b"]', 86.5, 40), b);
  await run('canvasTest.tool("hand")');
  await drag(a, next);
  near(await point('[id$=":a"]', 21, 20), next);
  await run("canvasTest.fit()");
  near(await point('[id$=":a"]', 21, 20), a);
  await send("Input.dispatchMouseEvent", {
    type: "mouseWheel",
    x: a[0],
    y: a[1],
    deltaX: 0,
    deltaY: -80,
    modifiers: 2,
  });
  near(await point('[id$=":a"]', 21, 20), a, 1.5);
  assert.ok(
    (await point('[id$=":b"]', 86.5, 40))[0] > b[0] + 10,
    "wheel zoom enlarges drawing",
  );
  await run("canvasTest.fit()");
  const outside = [940, 690];
  await drag(a, outside);
  near(await point('[id$=":a"]', 21, 20), outside, 0.2);
  await run("canvasTest.fit()");
  near(await point('[id$=":a"]', 21, 20), a);
  assert.equal((await state()).history, 0);
  const art = "[data-pyrakmon-canvas] .paper > svg";
  for (const [tool, attrs, expected, endpoint, modifiers] of [
    ["rect", ["x", "y", "width", "height"], [95, 58, 16, 15], [111, 73], 0],
    ["ellipse", ["cx", "cy", "rx", "ry"], [103, 65.5, 8, 7.5], [111, 73], 0],
    ["rect", ["x", "y", "width", "height"], [79, 58, 16, 16], [79, 73], 8],
    ["ellipse", ["cx", "cy", "rx", "ry"], [103, 50, 8, 8], [111, 43], 8],
  ]) {
    await run(`canvasTest.tool('${tool}')`);
    const from = await point(art, 95, 58),
      to = await point(art, ...endpoint);
    await start(from);
    await move(to, 1, modifiers);
    near(
      await run(
        `${JSON.stringify(attrs)}.map(attr=>+document.querySelector(${JSON.stringify(art + " > " + tool + ":last-child")}).getAttribute(attr))`,
      ),
      expected,
    );
    assert.equal((await state()).exported, base.exported);
    await end(to, modifiers);
    near(
      await run(
        `${JSON.stringify(attrs)}.map(attr=>+document.querySelector(${JSON.stringify(art + " > " + tool + ":last-child")}).getAttribute(attr))`,
      ),
      expected,
    );
    assert.equal((await state()).history, 1);
    assert.match(
      (await state()).exported,
      new RegExp(`<${tool}[^>]*stroke="#82e9ce"`),
    );
    await undo();
    assert.equal((await state()).exported, base.exported);
  }

  await run('canvasTest.tool("select")');
  await drag(a, a, 1);
  const handlePoint = (selector) =>
    run(
      `(()=>{const r=document.querySelector(${JSON.stringify(selector)})?.getBoundingClientRect();return r&&[r.x+r.width/2,r.y+r.height/2]})()`,
    );
  const resize = await handlePoint(
    '[data-handle="resize"][data-ix="1"][data-iy="1"]',
  );
  assert.ok(resize, "single selection shows a resize handle");
  const spaceKey = (type) =>
    send("Input.dispatchKeyEvent", {
      type,
      key: " ",
      code: "Space",
      windowsVirtualKeyCode: 32,
    });
  const still = await point('[id$=":b"]', 85, 38);
  await spaceKey("keyDown");
  await drag(still, add(still, 21, 12));
  await spaceKey("keyUp");
  near(await point('[id$=":a"]', 21, 20), add(a, 21, 12), 0.2);
  near(await point('[id$=":b"]', 85, 38), still, 0.2);
  await undo();
  await spaceKey("keyDown");
  await start(still);
  const angled = add(still, 40, 20);
  await mouse("mouseMoved", ...angled, 1, 8);
  await frame();
  near(await point('[id$=":a"]', 21, 20), add(a, 30, 30), 0.2);
  await mouse("mouseReleased", ...angled, 0, 8);
  await spaceKey("keyUp");
  await undo();
  near(await point('[id$=":a"]', 21, 20), a, 0.2);
  const cursor = await run(
    `getComputedStyle(document.querySelector('[data-handle="resize"][data-ix="1"][data-iy="1"]')).cursor`,
  );
  assert.match(cursor, /^(nwse|nesw)-resize$/);
  assert.match(
    await run(
      `getComputedStyle(document.querySelector('[data-handle="rotate"]')).cursor`,
    ),
    /^url/,
  );
  const fixed = await point('[id$=":a"]', 18, 16);
  const resized = await point('[id$=":a"]', 36, 37);
  await start(resize);
  await move(resized);
  near(await point('[id$=":a"]', 18, 16), fixed, 0.2);
  near(await point('[id$=":a"]', 30, 30), resized, 0.2);
  assert.equal((await state()).exported, base.exported);
  await press("Escape", "Escape", 27);
  await end(resized);
  near(await point('[id$=":a"]', 21, 20), a);
  assert.equal((await state()).history, 0, "cancelled resize adds no history");
  await drag(resize, resized);
  await undo();
  near(await point('[id$=":a"]', 21, 20), a);
  const flipped = await point('[id$=":a"]', 13, 35);
  await drag(resize, flipped);
  near(await point('[id$=":a"]', 18, 16), fixed, 0.2);
  near(await point('[id$=":a"]', 30, 30), flipped, 0.2);
  await undo();
  const center = await point('[id$=":a"]', 24, 23);
  const centered = await point('[id$=":a"]', 33, 37);
  await start(resize, 2);
  await move(centered, 1, 2);
  await frame();
  near(await point('[id$=":a"]', 24, 23), center, 0.2);
  await mouse("mouseReleased", ...centered, 0, 2);
  await frame();
  near(await point('[id$=":a"]', 30, 30), centered, 0.2);
  await undo();
  const pivot = await handlePoint('[data-handle="pivot"]');
  const movedPivot = await point('[id$=":a"]', 22, 27);
  await drag(pivot, movedPivot);
  near(await handlePoint('[data-handle="pivot"]'), movedPivot, 0.2);
  assert.equal((await state()).history, 0, "pivot is editor state");
  const rot = await handlePoint('[data-handle="rotate"]');
  const rotated = (p) =>
    run(
      `(()=>{const m=document.querySelector('[id$=":a"]').parentElement.getScreenCTM();const c=new DOMPoint(${movedPivot[0]},${movedPivot[1]}).matrixTransform(m.inverse());const q=new DOMPoint(${p[0]},${p[1]}).matrixTransform(m.inverse());const r=new DOMPoint(c.x-(q.y-c.y),c.y+(q.x-c.x)).matrixTransform(m);return [r.x,r.y]})()`,
    );
  const target = await rotated(rot),
    expected = await rotated(a);
  await start(rot);
  await move(target);
  near(await point('[id$=":a"]', 21, 20), expected, 0.2);
  near(await point('[id$=":a"]', 22, 27), movedPivot, 0.2);
  await end(target);
  assert.equal((await state()).history, 1);
  await undo();
  near(await point('[id$=":a"]', 21, 20), a);

  await press("2", "Digit2", 50);
  assert.equal(
    await run(`document.querySelector('[data-pyrakmon-canvas]').dataset.tool`),
    "node",
    "2 enters Node context",
  );
  const pathData = (sel = '[id$=":curve"]') =>
    run(`document.querySelector(${JSON.stringify(sel)}).getAttribute('d')`);
  const originalD = await pathData();
  const curveKnot = await point('[id$=":curve"]', 56, 73.222222);
  await drag(curveKnot, curveKnot);
  const getAnchor = (i) =>
    handlePoint(`[data-handle="anchor"][data-index="${i}"]`);
  const getControl = (i, s) =>
    handlePoint(`[data-handle="control"][data-index="${i}"][data-slot="${s}"]`);
  const activeAnchors = () =>
    run(
      `Array.from(document.querySelectorAll('[data-handle="anchor"].active'), el=>Number(el.dataset.index))`,
    );
  assert.deepEqual(
    await activeAnchors(),
    [],
    "entering a path does not implicitly select an anchor",
  );
  assert.equal(
    await getControl(1, 0),
    undefined,
    "tangents only appear for selected anchors",
  );
  const first = await getAnchor(0),
    second = await getAnchor(1);
  await drag(first, first);
  await drag(second, second, 8);
  assert.deepEqual(
    await activeAnchors(),
    [0, 1],
    "Shift-click adds a second anchor",
  );
  assert.equal(
    await run(
      `getComputedStyle(document.querySelector('[data-handle="anchor"].active')).fill`,
    ),
    "rgb(209, 156, 255)",
  );
  await drag(second, second, 8);
  assert.deepEqual(
    await activeAnchors(),
    [0],
    "Shift-click again removes the anchor",
  );
  const nodeFrom = add(first, -10, -12),
    nodeTo = add(second, 12, 12);
  await start(nodeFrom);
  await move(nodeTo);
  assert.deepEqual(
    await activeAnchors(),
    [0, 1],
    "anchor marquee shows its pending set",
  );
  await end(nodeTo);
  await start(second);
  const multiTarget = await point('[id$=":curve"]', 54, 75);
  await move(multiTarget);
  near(
    (await pathData())
      .match(/^M(.+) C(.+) L60 75/)
      .slice(1)
      .join(" ")
      .split(" ")
      .map(Number),
    [37, 75, 42, 65, 49, 65, 54, 75],
  );
  assert.equal((await state()).exported, base.exported);
  await press("Escape", "Escape", 27);
  await end(multiTarget);
  assert.deepEqual(await activeAnchors(), [0, 1]);
  assert.equal(await pathData(), originalD);
  await drag(second, multiTarget);
  assert.equal((await state()).history, 1);
  await undo();
  assert.equal(await pathData(), originalD);
  await drag(first, first);
  const ctrl = await getControl(1, 0);
  assert.ok(ctrl, "Bézier controls appear on the selected path");
  const movedCtrl = await point('[id$=":curve"]', 41, 59);
  await start(ctrl);
  await move(movedCtrl);
  near(
    (await pathData())
      .match(/C([^ ]+) ([^ ]+)/)
      .slice(1)
      .map(Number),
    [41, 59],
  );
  assert.equal((await state()).exported, base.exported);
  await run(`(()=>{const stage=document.querySelector('[data-pyrakmon-canvas]');
    const id=Array.from({length:16},(_,i)=>i).find(i=>stage.hasPointerCapture(i));
    if (id===undefined) throw Error('Stage did not capture the pointer');
    stage.releasePointerCapture(id);
  })()`);
  await move(movedCtrl);
  await end(movedCtrl);
  assert.equal(
    await pathData(),
    originalD,
    "lost pointer capture cancels the draft",
  );
  await drag(ctrl, movedCtrl);
  assert.equal((await state()).history, 1);
  await undo();
  assert.equal(await pathData(), originalD);
  const anchor = await getAnchor(1);
  await drag(anchor, anchor);
  const cmd = (label) =>
    run(`document.querySelector('button[aria-label="${label}"]').click()`);
  const arrow = async (key, code, modifiers = 0) => {
    await send("Input.dispatchKeyEvent", {
      type: "keyDown",
      key,
      code: key,
      windowsVirtualKeyCode: code,
      modifiers,
    });
    await send("Input.dispatchKeyEvent", {
      type: "keyUp",
      key,
      code: key,
      windowsVirtualKeyCode: code,
      modifiers,
    });
  };
  await arrow("ArrowRight", 39, 8);
  assert.match(
    await pathData(),
    /61 71 L60 75/,
    "Shift+arrow nudges ten path units",
  );
  await undo();
  await drag(anchor, anchor);
  await cmd("Smooth node");
  assert.match(await pathData(), / C[^C]+ C/);
  await cmd("Symmetric node");
  const curveNums = (await pathData())
    .match(/C([^C]+) C([^L]+)/)
    .slice(1)
    .map((s) => s.trim().split(" ").map(Number));
  near(
    [curveNums[0][2] + curveNums[1][0], curveNums[0][3] + curveNums[1][1]],
    [102, 142],
  );
  await cmd("Sharp node");
  assert.match(await pathData(), /51 71 51 71 C51 71 /);
  await cmd("Insert midpoint");
  assert.ok(await getAnchor(7));
  await cmd("Delete node");
  assert.equal(await getAnchor(7), undefined);
  await cmd("Close or open subpath");
  assert.match(await pathData(), / Z M76 86/);
  await cmd("Close or open subpath");
  assert.doesNotMatch(await pathData(), / Z /);
  assert.equal((await state()).history, 7);
  for (let i = 0; i < 7; i++) await undo();
  assert.equal(await pathData(), originalD);
  const disabled = (label) =>
    run(`document.querySelector('button[aria-label="${label}"]')?.disabled`);
  await drag(anchor, anchor);
  assert.equal(await disabled("Join coincident endpoints"), true);
  const bbox = () =>
    run(
      `(()=>{const {x,y,width,height}=document.querySelector('[id$=":curve"]').getBBox();return [x,y,width,height]})()`,
    );
  const curveBox = await bbox();
  await cmd("Reverse path direction");
  assert.equal(
    await pathData(),
    "M74 68 L60 75 L51 71 C46 61 39 61 34 71 M90 91 L85 85 L76 86",
  );
  near(await bbox(), curveBox);
  await undo();
  await press("w", "KeyW", 87);
  await press("w", "KeyW", 87);
  assert.deepEqual(
    await activeAnchors(),
    [1],
    "break targets the explicitly selected node",
  );
  assert.equal(await disabled("Break path at anchor"), false);
  await cmd("Break path at anchor");
  assert.equal(
    await pathData(),
    "M34 71 C39 61 46 61 51 71 M51 71 L60 75 L74 68 M76 86 L85 85 L90 91",
  );
  assert.equal(
    await disabled("Join coincident endpoints"),
    false,
    "both sides of the break become selected endpoints",
  );
  await cmd("Join coincident endpoints");
  assert.equal(
    await pathData(),
    "M34 71 C39 61 46 61 51 71 L60 75 L74 68 M76 86 L85 85 L90 91",
  );
  await undo();
  await undo();
  assert.equal((await state()).exported, base.exported);
  await mouse("mousePressed", ...curveKnot, 1, 0, 1);
  await mouse("mouseReleased", ...curveKnot, 0, 0, 1);
  await mouse("mousePressed", ...curveKnot, 1, 0, 2);
  await mouse("mouseReleased", ...curveKnot, 0, 0, 2);
  assert.match(
    await pathData(),
    /L5[56](?:\.\d+)? 7[23](?:\.\d+)? L60 75/,
    "double-click inserts at the pointer",
  );
  await undo();
  const repeatLimit = await run(
    `(()=>{const r=document.querySelector('[id$=":outer"]').getBoundingClientRect();return [r.right+8,r.bottom+8]})()`,
  );
  await run("canvasTest.ghost()");
  assert.equal(
    await run(
      `getComputedStyle(document.querySelector('[data-pyrakmon-ghost]')).opacity`,
    ),
    "0.52",
  );
  assert.equal(
    (await state()).exported,
    base.exported,
    "foreign repeat draft is excluded from export",
  );
  await press("1", "Digit1", 49);
  await start(add(a, -60, -70));
  assert.ok(
    await run(
      `document.querySelector('[id$=":outer"]').getBoundingClientRect().right > ${repeatLimit[0]}`,
    ),
    "fixture ghost extends the visible group bounds beyond the marquee",
  );
  await move(repeatLimit);
  assert.equal(
    await run(
      `getComputedStyle(document.querySelector('[data-pyrakmon-ghost]')).opacity`,
    ),
    "0.3",
  );
  assert.deepEqual(
    await pendingPaths(),
    [[0]],
    "a nested generated Repeat copy does not inflate the seed group's marquee bounds",
  );
  await press("Escape", "Escape", 27);
  await end(repeatLimit);
  assert.equal(
    await run(
      `getComputedStyle(document.querySelector('[data-pyrakmon-ghost]')).opacity`,
    ),
    "0.52",
  );
  await run("canvasTest.cancelGhost()");
  assert.ok(await run(`!document.querySelector('[data-pyrakmon-ghost]')`));
  await run("canvasTest.linked()");
  const paths = () =>
    run(
      `Array.from(document.querySelectorAll('[data-vs-instance] path'), node=>node.getAttribute('d'))`,
    );
  const copies = await paths();
  assert.equal(copies.length, 6);
  const copyKnot = await point('[data-vs-instance="1"] path', 56, 73.222222);
  await drag(copyKnot, copyKnot);
  assert.deepEqual(
    (await state()).selection,
    [[2]],
    "Select picks the whole linked pattern from a petal",
  );
  await run("canvasTest.selectLayer([2,0,0,0])");
  assert.deepEqual(
    (await state()).selection,
    [[2, 0, 0, 0]],
    "Layers can pick the nested petal group atomically",
  );
  const linkedExport = (await state()).exported;
  await start([15, 25]);
  await move(to);
  const replicaOpacity = () =>
    run(
      `getComputedStyle(document.querySelector('[data-vs-instance="1"]')).opacity`,
    );
  let opacity = await replicaOpacity();
  for (let i = 0; i < 20 && opacity !== "0.3"; i++) {
    await delay(15);
    opacity = await replicaOpacity();
  }
  assert.equal(opacity, "0.3", "marquee dims the generated replica");
  assert.equal(
    await run(
      `getComputedStyle(document.querySelector('[data-vs-instance="0"]')).opacity`,
    ),
    "1",
  );
  assert.equal((await state()).exported, linkedExport);
  await press("Escape", "Escape", 27);
  await end(to);
  const [seedStart, seedEnd] = await run(`(() => {
    const r = document.querySelector('[id$=":curve"]').getBoundingClientRect();
    return [[r.left - 4, r.top - 4], [r.right + 4, r.bottom + 4]];
  })()`);
  await dumpPointerTrace?.("Before linked seed marquee");
  if (trace) console.log("Linked seed marquee endpoints", seedStart, seedEnd);
  await start(seedStart);
  await move(seedEnd);
  await dumpPointerTrace?.("Linked seed marquee held");
  assert.deepEqual(
    await pendingPaths(),
    [[2, 0, 0, 0, 0]],
    "a box around one editable seed path previews that path, not the replica-expanded group",
  );
  await end(seedEnd);
  await dumpPointerTrace?.("Linked seed marquee released");
  assert.deepEqual((await state()).selection, [[2, 0, 0, 0, 0]]);
  assert.equal((await state()).exported, linkedExport);
  await run("canvasTest.selectLayer([2,0,0,0])");

  // Focus emulation must not suppress a deliberate focus change in the page.
  await run(`(() => {
    const button = document.createElement('button');
    button.id = 'outside-canvas';
    button.textContent = 'Outside the canvas';
    document.querySelector('main').append(button);
  })()`);
  const beforeBlur = await state();
  await start(seedStart);
  await move(seedEnd);
  assert.deepEqual(await pendingPaths(), [[2, 0, 0, 0, 0]]);
  await press("Tab", "Tab", 9);
  assert.equal(await run("document.activeElement.id"), "outside-canvas");
  assert.deepEqual(await pendingPaths(), [], "blur clears the seed preview");
  await end(seedEnd);
  assert.deepEqual(
    await state(),
    beforeBlur,
    "blur does not commit the marquee",
  );
  await run(`document.querySelector('#outside-canvas').remove()`);
  await run(`document.querySelector('[data-pyrakmon-canvas]').focus()`);

  await press("2", "Digit2", 50);
  assert.deepEqual(
    (await state()).selection,
    [[2, 0, 0, 0]],
    "2 does not silently choose a descendant of a selected group",
  );
  assert.ok(
    await run(
      `!!document.elementFromPoint(${b[0]},${b[1]}).closest('[data-vs-instance]')`,
    ),
    "fixture overlaps editable artwork with a generated replica",
  );
  await drag(b, b);
  assert.deepEqual(
    (await state()).selection,
    [[1]],
    "an overlapping replica does not steal the editable artwork hit",
  );
  await drag(copyKnot, copyKnot);
  assert.deepEqual(
    (await state()).selection,
    [[2, 0, 0, 0, 0]],
    "generated copy routes node edits to the seed",
  );
  assert.match(
    await run("document.body.dataset.canvasMessage"),
    /linked seed/i,
  );
  await press("w", "KeyW", 87);
  assert.deepEqual(
    await activeAnchors(),
    [0],
    "keyboard selects the redirected seed anchor before its control is used",
  );
  const linkedCtrl = await getControl(1, 0);
  const linkedEnd = add(linkedCtrl, -13, 15);
  await move(linkedCtrl, 0);
  await frame();
  await start(linkedCtrl);
  assert.ok(
    (await state()).draft,
    `linked control captures the pointer for an owned draft: ${await run(`document.elementFromPoint(${linkedCtrl[0]},${linkedCtrl[1]})?.outerHTML.slice(0,200)`)}`,
  );
  await move(linkedEnd);
  // Capture-phase input delivery can precede the reactive replica render.
  let during = await paths();
  for (let i = 0; i < 20 && during.every((d, j) => d === copies[j]); i++) {
    await delay(15);
    during = await paths();
  }
  assert.notDeepEqual(during, copies);
  assert.ok(during.every((d) => d === during[0]));
  assert.doesNotMatch((await state()).exported, /data-vs/);
  await end(linkedEnd);
  await undo();
  assert.deepEqual(await paths(), copies, "all linked copies undo together");
  const linkedSecond = await getAnchor(1);
  await press("w", "KeyW", 87);
  assert.deepEqual(
    await activeAnchors(),
    [0],
    "select the restored first linked anchor",
  );
  await drag(linkedSecond, linkedSecond, 8);
  assert.deepEqual(await activeAnchors(), [0, 1]);
  const grab = add(await getAnchor(1), 2, 0);
  await move(grab, 0);
  await frame();
  await start(grab);
  assert.ok(
    (await state()).draft,
    "linked anchor captures the pointer for an owned draft",
  );
  const targetGroup = add(grab, 22, -9);
  await move(targetGroup);
  const groupDraft = await paths();
  assert.ok(
    groupDraft.every((d) => d !== copies[0] && d === groupDraft[0]),
    JSON.stringify({
      groupDraft,
      previous: copies[0],
      pointer: await run("window.__lastCanvasMove"),
      message: await run("document.body.dataset.canvasMessage"),
    }),
  );
  assert.equal((await state()).exported, linkedExport);
  await end(targetGroup);
  assert.equal((await state()).history, 1);
  await undo();
  assert.deepEqual(await paths(), copies);
  const mixed = "M35 64 A12 7 28 0 1 54 67 L60 75 Z M70 82 L84 82 L80 90";
  await run(`canvasTest.curveVariant(${JSON.stringify(mixed)}, 'steelblue')`);
  await frame();
  const mixedBefore = await state(),
    mixedBounds = await bbox();
  const filled = await getAnchor(5);
  await drag(filled, filled);
  assert.equal(
    await disabled("Break path at anchor"),
    true,
    "breaking a filled open contour would change its fill",
  );
  const arcEnd = await getAnchor(1);
  await drag(arcEnd, arcEnd);
  assert.equal(
    await disabled("Smooth node"),
    true,
    "arc tangents are not rewritten as cubics",
  );
  await run(
    `document.querySelector('[aria-label="Reverse path direction"]').focus()`,
  );
  await press(" ", "Space", 32);
  await frame();
  assert.equal(
    await pathData(),
    "M60 75 L54 67 A12 7 28 0 0 35 64 Z M80 90 L84 82 L70 82",
  );
  near(await bbox(), mixedBounds);
  await undo();
  await press("w", "KeyW", 87);
  await press("w", "KeyW", 87);
  assert.deepEqual(
    await activeAnchors(),
    [1],
    "keyboard steps explicitly to the restored arc endpoint",
  );
  await cmd("Break path at anchor");
  assert.equal(
    await pathData(),
    "M54 67 L60 75 L35 64 A12 7 28 0 1 54 67 M70 82 L84 82 L80 90",
  );
  near(await bbox(), mixedBounds);
  assert.equal(await disabled("Join coincident endpoints"), false);
  await cmd("Join coincident endpoints");
  assert.match(await pathData(), /54 67 Z M70 82/);
  await undo();
  await undo();
  assert.equal((await state()).exported, mixedBefore.exported);

  await press("1", "Digit1", 49);
  await run(`canvasTest.curveVariant('M62 38 H95', 'none');
    const thinStyle = document.createElement('style');
    thinStyle.textContent = '[id$=":curve"] { stroke-width: .035; } [id$=":b"] { x: 86px; y: 38.3px; width: .5px; height: .4px; }';
    document.head.append(thinStyle);`);
  await frame();
  const thinBefore = await state();
  const thin = await point('[id$=":curve"]', 72, 38);
  const thinNear = add(thin, 0, 2);
  const preciseTarget = ([x, y]) =>
    run(`document.elementFromPoint(${x}, ${y})?.id.split(':').pop()`);
  assert.notEqual(await preciseTarget(thinNear), "curve");
  await drag([15, 25], [15, 25]);
  await drag(thinNear, thinNear);
  assert.deepEqual(
    (await state()).selection,
    [[2]],
    "near-miss selects a hairline",
  );
  const small = await point('[id$=":b"]', 86.25, 38.5);
  assert.equal(
    await preciseTarget(small),
    "b",
    "fixture has an exact tiny hit beside the hairline",
  );
  await drag(small, small);
  assert.deepEqual(
    (await state()).selection,
    [[1]],
    "an exact tiny object wins over a nearby stroke",
  );
  const thinFar = add(thin, 0, 7);
  await drag(thinFar, thinFar);
  assert.deepEqual(
    (await state()).selection,
    [],
    "stroke tolerance is bounded",
  );
  const marqueeEnd = add(a, -40, -40);
  await start(thinNear);
  await move(marqueeEnd);
  assert.deepEqual(
    await pendingPaths(),
    [[0], [2]],
    "dragging from a stroke near-miss still starts a crossing marquee",
  );
  await end(marqueeEnd);
  assert.deepEqual((await state()).selection, [[0], [2]]);
  assert.equal((await state()).exported, thinBefore.exported);
  assert.equal((await state()).history, 0);
  assert.deepEqual(exceptions, [], "no uncaught browser errors");
  console.log(
    "PASS canvas: live marquee and ghost hit priority, whole groups and drilldown, themed overlays, transforms, linked multi-anchor editing, exact path topology, export isolation, cancellation and undo",
  );
} catch (error) {
  await dumpPointerTrace?.("Canvas failure").catch(() => {});
  throw error;
} finally {
  ws?.close();
  chrome.kill("SIGKILL");
  server.httpServer.closeAllConnections();
  await server.close();
  await exited;
  await rm(dir, {
    recursive: true,
    force: true,
    maxRetries: 5,
    retryDelay: 100,
  });
}
