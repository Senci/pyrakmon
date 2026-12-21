import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { tmpdir } from "node:os";
import { pathToFileURL } from "node:url";
const dir = await mkdtemp(join(tmpdir(), "svelte-shell-"));
const chrome = spawn(
  "chromium",
  [
    "--headless",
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
  const url = pathToFileURL(resolve("build/pyrakmon/browser/index.html")).href;
  for (const artifact of ["browser/index.html", "hermes/plugin.js"]) {
    const text = await readFile(`build/pyrakmon/${artifact}`, "utf8");
    assert.match(text, /Adam Platkevič/);
    assert.match(text, /Colin MacKenzie IV/);
  }
  await send("Page.enable");
  await send("Page.addScriptToEvaluateOnNewDocument", {
    source: `window.errors=[];addEventListener('error', e=>errors.push(e.message));addEventListener('unhandledrejection', e=>errors.push(String(e.reason)))`,
  });
  await send("Page.navigate", { url });
  const stage = "[data-pyrakmon-canvas]";
  const query = (selector) =>
    `document.querySelector(${JSON.stringify(selector)})`;
  const get = (selector, code) => run(`${query(selector)}?.${code}`);
  for (let i = 0; i < 60 && !(await get(stage, "dataset.tool")); i++)
    await delay(50);
  assert.equal(
    await get(stage, "dataset.tool"),
    "select",
    "production editor mounts",
  );
  assert.equal(
    await run(`document.activeElement.matches(${JSON.stringify(stage)})`),
    true,
    "new editor starts keyboard-ready",
  );
  assert.equal(
    await get('.layers [aria-pressed="true"]', "textContent.trim()"),
    "Mandala",
  );
  async function key(key, code, modifiers = 0, mode) {
    const windowsVirtualKeyCode =
      {
        Space: 32,
        Enter: 13,
        Delete: 46,
        Escape: 27,
        ArrowRight: 39,
        ShiftLeft: 16,
        ShiftRight: 16,
      }[code] ??
      (code.startsWith("Key")
        ? code.charCodeAt(3)
        : code.startsWith("Digit")
          ? code.charCodeAt(5)
          : 0);
    for (const type of mode ? [mode] : ["rawKeyDown", "keyUp"])
      await send("Input.dispatchKeyEvent", {
        type,
        key,
        code,
        modifiers,
        windowsVirtualKeyCode,
      });
  }
  const click = (label) =>
    run(`${query(`button[aria-label="${label}"]`)}.click()`);
  const tool = () => get(stage, "dataset.tool");
  await run(
    `(() => { const field=document.createElement('textarea'); ${query(stage)}.closest('.editor').append(field); field.value='xkeep me'; field.focus(); field.setSelectionRange(0,0); })()`,
  );
  await key("Delete", "Delete");
  assert.equal(
    await run(`document.activeElement.value`),
    "keep me",
    "Delete remains native in text fields",
  );
  await run(`document.activeElement.remove()`);
  await run(`${query(stage)}.focus()`);
  await key("Shift", "ShiftLeft", 8, "rawKeyDown");
  assert.match(await get(".status", "textContent"), /toggle selection.*45°/i);
  await key("Shift", "ShiftLeft", 0, "keyUp");
  assert.doesNotMatch(await get(".status .hints", "textContent"), /45°/);
  assert.equal(
    await get(
      '.toolbar button[aria-label="Pan tool"] svg path',
      "namespaceURI",
    ),
    "http://www.w3.org/2000/svg",
    "icon shapes render in the SVG namespace",
  );
  assert.equal(
    await get(
      '.toolbar button[aria-label="Pan tool"] svg',
      'getAttribute("aria-hidden")',
    ),
    "true",
    "tool buttons use decorative vector icons",
  );
  assert.equal(
    await get('.toolbar button[aria-label="Select tool"] kbd', "textContent"),
    "1",
    "tool shortcuts are discoverable",
  );
  assert.match(
    await get(".guide-content", "textContent"),
    /Try the rosette/,
    "startup guide gives an immediate editing action",
  );
  await click("Close guide");
  await click("Samples");
  assert.equal(
    await get('button[aria-label="Samples"]', "getAttribute('aria-expanded')"),
    "true",
  );
  await run(`${query(".samples button")}.focus()`);
  await key("Escape", "Escape");
  assert.equal(
    await get('button[aria-label="Samples"]', "getAttribute('aria-expanded')"),
    "false",
    "Escape dismisses Samples",
  );
  assert.equal(
    await run("document.activeElement?.getAttribute('aria-label')"),
    "Samples",
    "Samples restores focus",
  );
  await run(`${query(stage)}.focus()`);
  for (const [digit, id] of [
    ["2", "node"],
    ["3", "hand"],
    ["4", "rect"],
    ["5", "ellipse"],
    ["1", "select"],
  ]) {
    await key(digit, `Digit${digit}`);
    assert.equal(await tool(), id);
  }
  await key("a", "KeyA");
  assert.equal(
    await get('[aria-label="Left sidebar"]', "classList.contains('closed')"),
    true,
  );
  await key("a", "KeyA");
  await key("t", "KeyT");
  const editSeed = 'button[aria-label="Edit seed"]';
  const [seedX, seedY] = await run(`(() => {
    const target = ${query(editSeed)};
    target.scrollIntoView({ block: "center", inline: "nearest" });
    const r = target.getBoundingClientRect();
    return [Math.round(r.x + r.width / 2), Math.round(r.y + r.height / 2)];
  })()`);
  assert.ok(
    await run(
      `${query(editSeed)}.contains(document.elementFromPoint(${seedX}, ${seedY}))`,
    ),
    "Edit seed receives real pointer input after scrolling into view",
  );
  for (const type of ["mousePressed", "mouseReleased"])
    await send("Input.dispatchMouseEvent", {
      type,
      x: seedX,
      y: seedY,
      button: "left",
      clickCount: 1,
    });
  assert.ok(
    await run(`document.activeElement.matches(${JSON.stringify(stage)})`),
    "Edit seed restores keyboard focus to the canvas",
  );
  await key("2", "Digit2");
  assert.equal(
    await run(
      `document.querySelectorAll('[aria-label="Curve and node actions"] button > svg[aria-hidden="true"]').length`,
    ),
    9,
  );
  assert.ok(
    await run(
      `document.querySelectorAll('.layers button > svg[aria-hidden="true"]').length >= 7`,
    ),
  );
  await key("W", "KeyW", 8);
  await key("w", "KeyW");
  const seed = `${stage} .paper [data-vs-mandala] path`;
  const linkedPaths = () =>
    run(
      `Array.from(document.querySelectorAll(${JSON.stringify(seed)}), node => node.getAttribute('d'))`,
    );
  const linkedBefore = await linkedPaths();
  assert.ok(linkedBefore.length > 1, "linked edit has multiple instances");
  const start = await get(seed, "getAttribute('d')");
  assert.ok(start);
  await key("Shift", "ShiftRight", 8, "rawKeyDown");
  await key("ArrowRight", "ArrowRight", 8);
  await key("Shift", "ShiftRight", 0, "keyUp");
  const edited = await get(seed, "getAttribute('d')");
  assert.notEqual(edited, start, "shift-node nudge edits linked artwork");
  assert.deepEqual(
    await linkedPaths(),
    linkedBefore.map((d) => (d === start ? edited : d)),
  );
  await key("z", "KeyZ", 2);
  assert.deepEqual(await linkedPaths(), linkedBefore);
  assert.match(edited, /^M\s*70(?:\s|,)+60/);
  const focusStage = () => run(`${query(stage)}.focus()`);
  const pressText = (text) =>
    run(
      `Array.from(document.querySelectorAll('button')).find(b => b.textContent.trim() === ${JSON.stringify(text)}).click()`,
    );
  const artwork = `${stage} .paper > svg`;
  const artworkText = () => get(artwork, "outerHTML");
  const count = (selector) =>
    run(`document.querySelectorAll(${JSON.stringify(selector)}).length`);
  const currentLayer = () =>
    get('.layers [aria-pressed="true"]', "textContent.trim()");
  const dialog = (label) => `dialog[aria-label="${label}"]`;
  const opened = (label) => get(dialog(label), "open");
  await key("?", "Slash", 8);
  await pressText("Keyboard shortcuts");
  assert.match(await get(".guide", "textContent"), /Q \/ W/);
  await key("Escape", "Escape");
  assert.equal(
    await run(`document.activeElement.matches(${JSON.stringify(stage)})`),
    true,
  );

  await key("1", "Digit1");
  await key("Escape", "Escape");
  await key("w", "KeyW");
  assert.equal(await currentLayer(), "Outer-ring");
  await key("w", "KeyW");
  assert.equal(await currentLayer(), "Inner-ring");
  await key("q", "KeyQ");
  assert.equal(await currentLayer(), "Outer-ring");
  await key("s", "KeyS");
  assert.equal(
    await get('[aria-label="Right sidebar"]', "classList.contains('closed')"),
    true,
  );
  await key("r", "KeyR");
  await click("Preview copies"); // off
  await click("Preview copies"); // live preview in the actual canvas
  assert.equal(await count("[data-pyrakmon-ghost]"), 1);
  const downloads = join(dir, "downloads");
  await mkdir(downloads);
  await send("Page.setDownloadBehavior", {
    behavior: "allow",
    downloadPath: downloads,
  });
  async function waitFor(get, label) {
    for (let i = 0; i < 80; i++) {
      const value = await get();
      if (value) return value;
      await delay(30);
    }
    throw Error(`Timed out: ${label}`);
  }
  const exportedPath = join(downloads, "rosette-edited.svg");
  await focusStage();
  await key("e", "KeyE");
  const exported = await waitFor(async () => {
    try {
      return await readFile(exportedPath, "utf8");
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
    }
  }, "committed SVG download");
  const unchanged = await artworkText();
  // Repeat preview hides selection handles; the overlay still carries their stroke.
  const style = (selector, property) =>
    run(`getComputedStyle(${query(selector)})[${JSON.stringify(property)}]`);
  const workspaceColors = () =>
    Promise.all([
      style(stage, "backgroundColor"),
      style(stage, "backgroundImage"),
      style(`${stage} .paper`, "backgroundColor"),
      style(`${stage} .overlay`, "stroke"),
      style('.toolbar [aria-pressed="true"]', "color"),
      style('[aria-label="Inspector panels"] [aria-pressed="true"]', "color"),
    ]);
  const workflowColors = async () => {
    await click("Laser Prep");
    const colors = await Promise.all([
      style(dialog("Laser Prep"), "backgroundColor"),
      style(dialog("Laser Prep"), "color"),
    ]);
    await key("Escape", "Escape");
    return colors;
  };
  const originalColors = await workspaceColors();
  const originalWorkflow = await workflowColors();
  const artworkColor = await style(artwork, "color");
  await click("Settings");
  const hex = 'input[aria-label="Accent hex"]';
  assert.ok(
    await get(hex, "isConnected"),
    "settings exposes keyboard theme controls",
  );
  await pressText("Dusk");
  await run(
    `(()=>{const picker=document.querySelector('input[type=color][aria-label="Accent picker"]');picker.value='#aabbcc';picker.dispatchEvent(new Event('input',{bubbles:true}))})()`,
  );
  assert.equal(
    await get(hex, "value"),
    "#aabbcc",
    "native picker updates keyboard input",
  );
  const typeAccent = async (text) => {
    await run(`${query(hex)}.select()`);
    await send("Input.insertText", { text });
  };
  await typeAccent("#112");
  assert.match(await get(".theme-error", "textContent"), /Accent.*#RRGGBB/);
  await typeAccent("#121212");
  assert.match(await get(".theme-error", "textContent"), /contrast/i);
  await typeAccent("#ffcc77");
  assert.equal(
    await get('input[aria-label="Accent picker"]', "value"),
    "#ffcc77",
  );
  await pressText("Apply theme");
  const accent = () =>
    run(
      `getComputedStyle(document.querySelector('.toolbar [aria-pressed=true]')).color`,
    );
  assert.equal(await accent(), "rgb(255, 204, 119)");
  const themeDir = join(dir, "theme");
  await mkdir(themeDir);
  await send("Page.setDownloadBehavior", {
    behavior: "allow",
    downloadPath: themeDir,
  });
  assert.ok(
    await get("dialog[open] input[type=file]", "isConnected"),
    "import theme file",
  );
  await pressText("Export JSON");
  const json = await waitFor(
    () =>
      readFile(join(themeDir, "pyrakmon-theme.json"), "utf8").catch(() => null),
    "theme download",
  );
  const theme = JSON.parse(json);
  assert.equal(theme.version, 1);
  assert.equal(theme.colors.accent, "#ffcc77");
  const importTheme = async (text) => {
    const path = join(dir, "palette.json");
    await writeFile(path, text);
    const file = await send("DOM.querySelector", {
      nodeId: (await send("DOM.getDocument")).root.nodeId,
      selector: "dialog[open] input[type=file]",
    });
    await send("DOM.setFileInputFiles", { nodeId: file.nodeId, files: [path] });
  };
  for (const [text, pattern] of [
    ["{", /JSON/],
    [
      JSON.stringify({
        ...theme,
        colors: { ...theme.colors, accent: theme.colors.panel },
      }),
      /contrast/,
    ],
    [JSON.stringify({ ...theme, background: "red" }), /background/],
    [JSON.stringify({ ...theme, version: 2 }), /version/],
    [
      JSON.stringify({
        ...theme,
        colors: { ...theme.colors, fill: "#aaaaaa" },
      }),
      /fill/,
    ],
    [
      JSON.stringify({
        ...theme,
        colors: { ...theme.colors, accent: "url(test)" },
      }),
      /#RRGGBB/,
    ],
  ]) {
    await importTheme(text);
    await waitFor(
      async () => pattern.test(await get(".theme-error", "textContent")),
      `invalid theme ${text}`,
    );
    assert.equal(await accent(), "rgb(255, 204, 119)");
  }
  await pressText("Graphite");
  await pressText("Apply theme");
  assert.notEqual(await accent(), "rgb(255, 204, 119)");
  await importTheme(json);
  await waitFor(
    async () => (await get(hex, "value")) === "#ffcc77",
    "reimport",
  );
  await pressText("Apply theme");
  await pressText("Close settings");
  const changedColors = await workspaceColors();
  for (const [i, color] of changedColors.entries())
    assert.notEqual(
      color,
      originalColors[i],
      `workspace color ${i} follows theme`,
    );
  const changedWorkflow = await workflowColors();
  for (const [i, color] of changedWorkflow.entries())
    assert.notEqual(
      color,
      originalWorkflow[i],
      `workflow color ${i} follows theme`,
    );
  await click("Settings");
  const opacity = 'dialog[open] input[type="range"]';
  const panelBackground = await style(".sidebar.right", "backgroundColor");
  await run(`${query(opacity)}.focus()`);
  await send("Input.dispatchKeyEvent", {
    type: "rawKeyDown",
    key: "End",
    code: "End",
    windowsVirtualKeyCode: 35,
  });
  await send("Input.dispatchKeyEvent", {
    type: "keyUp",
    key: "End",
    code: "End",
    windowsVirtualKeyCode: 35,
  });
  assert.equal(await get(opacity, "value"), "92");
  await pressText("Close settings");
  assert.notEqual(
    await style(".sidebar.right", "backgroundColor"),
    panelBackground,
  );
  assert.equal(await artworkText(), unchanged);
  assert.equal(await style(artwork, "color"), artworkColor);
  await click("Export SVG copy");
  const themedSvg = await waitFor(
    () =>
      readFile(join(themeDir, "rosette-edited.svg"), "utf8").catch(() => null),
    "themed SVG",
  );
  assert.equal(themedSvg, exported, "theme does not change exported bytes");
  await send("Page.setDownloadBehavior", {
    behavior: "allow",
    downloadPath: downloads,
  });
  assert.match(exported, /width="120mm"/);
  assert.match(exported, /viewBox="0 0 120 120"/);
  assert.doesNotMatch(exported, /data-vs-|data-pyrakmon-|Outer-ring-copy/);
  assert.equal(
    await count("[data-pyrakmon-ghost]"),
    1,
    "Export does not mutate live draft",
  );
  const shapesWithGhost = await count(`${artwork} > *`);
  await key("Enter", "Enter");
  assert.equal(await count("[data-pyrakmon-ghost]"), 0);
  assert.equal(await count(`${artwork} > *`), shapesWithGhost);
  await key("z", "KeyZ");
  assert.equal(await count(`${artwork} > *`), shapesWithGhost - 1);
  assert.equal(await get('button[aria-label="Undo"]', "disabled"), true);

  // Real pointer events: Space temporarily pans (no history), then drawing shows a draft and one undo.
  await key("Escape", "Escape");
  const drag = async (type, x, y, modifiers = 0) =>
    send("Input.dispatchMouseEvent", {
      type,
      x,
      y,
      button: "left",
      buttons: type === "mouseReleased" ? 0 : 1,
      clickCount: 1,
      modifiers,
    });
  const [x, y] = await run(
    `(() => {const r = ${query(stage)}.getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2]})()`,
  );
  const position = () => get(`${stage} .paper`, "style.left");
  const pos = await position();
  await key(" ", "Space", 0, "rawKeyDown");
  assert.equal(
    await get(stage, "classList.contains('hand')"),
    true,
    "Space held on stage",
  );
  assert.equal(
    await run(
      `!!document.elementFromPoint(${x},${y})?.closest(${JSON.stringify(stage)})`,
    ),
    true,
    `canvas receives pointer at ${x},${y}`,
  );
  await drag("mousePressed", x, y);
  assert.equal(
    await get(stage, "classList.contains('panning')"),
    true,
    "stage captures Space drag",
  );
  await drag("mouseMoved", x + 45, y + 25);
  assert.notEqual(await position(), pos, "Space drag moves before release");
  await drag("mouseReleased", x + 45, y + 25);
  await key(" ", "Space", 0, "keyUp");
  assert.notEqual(await position(), pos);
  assert.equal(await get('button[aria-label="Undo"]', "disabled"), true);
  await key("f", "KeyF");
  assert.equal(await position(), pos);
  await key("4", "Digit4");
  const rects = () => count(`${artwork} > rect`);
  const n = await rects();
  await drag("mousePressed", x, y);
  await drag("mouseMoved", x + 37, y + 21);
  assert.equal(await rects(), n + 1);
  assert.equal(await get('button[aria-label="Undo"]', "disabled"), true);
  await drag("mouseReleased", x + 37, y + 21);
  assert.equal(await rects(), n + 1);
  const resize = '[data-handle="resize"][data-ix="1"][data-iy="1"]';
  const [rx, ry] = await run(
    `(() => {const r = ${query(resize)}.getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2]})()`,
  );
  const transform = () =>
    get(`${artwork} > rect:last-child`, 'getAttribute("transform")');
  await key("Shift", "ShiftLeft", 8, "rawKeyDown");
  await drag("mousePressed", rx, ry);
  await drag("mouseMoved", rx + 32, ry + 4);
  let scales = (await transform()).match(/scale\(([^ ]+) ([^)]+)\)/).slice(1);
  assert.equal(
    scales[0],
    scales[1],
    "held Shift constrains live resize even without mouse modifier flags",
  );
  await key("Shift", "ShiftLeft", 0, "keyUp");
  await drag("mouseMoved", rx + 34, ry + 6);
  scales = (await transform()).match(/scale\(([^ ]+) ([^)]+)\)/).slice(1);
  assert.notEqual(
    scales[0],
    scales[1],
    "Shift release removes the constraint during the same drag",
  );
  await drag("mouseReleased", rx + 34, ry + 6);
  await key("z", "KeyZ");
  assert.equal(await transform(), null);
  assert.equal(await rects(), n + 1);
  await key("z", "KeyZ");
  assert.equal(await rects(), n);

  assert.equal(await tool(), "select", "completed draw returns to Select");
  await key("4", "Digit4");
  await key("d", "KeyD");
  assert.equal(await opened("Document size"), true);
  await get('[aria-label="Width"]', "focus()");
  await key("5", "Digit5");
  assert.equal(await tool(), "rect", "numeric field owns key");
  await key("Escape", "Escape");
  assert.equal(await opened("Document size"), false);
  await focusStage();
  await key("G", "KeyG", 8);
  assert.equal(await opened("Laser Prep"), true);
  await key("Escape", "Escape");
  await focusStage();
  await key(",", "Comma");
  assert.equal(await opened("Settings"), true);
  const checkbox = (text) =>
    run(
      `Array.from(document.querySelectorAll('dialog[open] label')).find(l => l.textContent.trim() === ${JSON.stringify(text)}).querySelector('input').click()`,
    );
  await checkbox("Review laser preflight before export");
  await checkbox("Keyboard shortcuts enabled");
  await pressText("Close settings");
  await focusStage();
  await key("5", "Digit5");
  assert.equal(await tool(), "rect", "disabled shortcuts");
  await click("Open guide");
  await key("?", "Slash", 8);
  assert.ok(
    await get(".guide", "isConnected"),
    "disabled shortcuts also apply inside Guide",
  );
  await key("Escape", "Escape");
  await click("Export SVG copy");
  assert.equal(await opened("Laser preflight"), true);
  await key("Escape", "Escape");
  await click("Settings");
  await checkbox("Keyboard shortcuts enabled");
  await pressText("Close settings");
  await run(
    `(() => {const b=document.createElement('button');document.body.append(b);b.focus()})()`,
  );
  await key("5", "Digit5");
  assert.equal(await tool(), "rect", "keys outside editor do not dispatch");

  function drop(name, text) {
    return run(
      `(() => {const transfer = new DataTransfer(); transfer.items.add(new File([${JSON.stringify(text)}],${JSON.stringify(name)},{type:'image/svg+xml'})); ${query(stage)}.dispatchEvent(new DragEvent('drop',{bubbles:true,cancelable:true,dataTransfer:transfer}));})()`,
    );
  }
  const before = await artworkText();
  await drop(
    "unsupported.svg",
    '<svg xmlns="http://www.w3.org/2000/svg"><foreignObject/></svg>',
  );
  await waitFor(
    async () => (await get(".status", "textContent")).includes("Error:"),
    "unsupported SVG diagnostic",
  );
  assert.equal(await artworkText(), before);
  await drop("rosette-edited.svg", exported);
  await waitFor(
    async () =>
      (await get(".document", "textContent")).includes("rosette-edited.svg"),
    "reopen committed export",
  );
  assert.equal(await get(artwork, "getAttribute('width')"), "120mm");
  assert.equal(await count("[data-vs-mandala]"), 0);
  assert.equal(await count(`${artwork} > *`), shapesWithGhost - 1);
  assert.equal(await readFile(exportedPath, "utf8"), exported);
  const source =
    '<svg xmlns="http://www.w3.org/2000/svg" width="40mm" height="30mm" viewBox="12 -4 40 30"><rect x="20" y="0" width="5" height="4"/></svg>';
  const inputPath = join(dir, "untouched.svg");
  await writeFile(inputPath, source);
  const {
    root: { nodeId },
  } = await send("DOM.getDocument");
  const input = await send("DOM.querySelector", {
    nodeId,
    selector: 'input[type="file"][accept*=".svg"]',
  });
  assert.ok(input.nodeId);
  await send("DOM.setFileInputFiles", {
    nodeId: input.nodeId,
    files: [inputPath],
  });
  await waitFor(
    async () =>
      (await get(".document", "textContent")).includes("untouched.svg"),
    "SVG picker",
  );
  assert.equal(await get(artwork, "getAttribute('viewBox')"), "12 -4 40 30");
  assert.equal(await get('button[aria-label="Undo"]', "disabled"), true);
  assert.equal(await readFile(inputPath, "utf8"), source);
  await focusStage();
  await key("d", "KeyD");
  await pressText("Swap orientation");
  await pressText("Resize canvas");
  assert.equal(await get(artwork, "getAttribute('viewBox')"), "12 -4 30 40");
  assert.equal(await get(`${artwork} > rect`, "getAttribute('x')"), "20");
  await click("Undo");
  assert.equal(await get(artwork, "getAttribute('viewBox')"), "12 -4 40 30");
  await key("d", "KeyD");
  await pressText("New blank");
  assert.equal(await rects(), 0);
  await click("Undo");
  assert.equal(await rects(), 1);
  assert.equal(await get(artwork, "getAttribute('viewBox')"), "12 -4 40 30");
  assert.equal(await readFile(inputPath, "utf8"), source);
  // After undoing New blank, edit the recovered, offset-viewBox document.
  await focusStage();
  await key("1", "Digit1");
  await key("Escape", "Escape");
  await key("f", "KeyF");
  const recovered = await artworkText();
  const [cx, cy] = await run(
    `(() => {const r=${query(`${artwork} > rect`)}.getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2]})()`,
  );
  await drag("mousePressed", cx, cy);
  await drag("mouseMoved", cx + 35, cy + 18);
  assert.notEqual(await artworkText(), recovered, "live move after undo");
  await drag("mouseReleased", cx + 35, cy + 18);
  assert.notEqual(
    await artworkText(),
    recovered,
    "recovered shape is editable",
  );
  await key("z", "KeyZ");
  assert.equal(
    await artworkText(),
    recovered,
    "one Z restores recovered geometry",
  );
  assert.equal(await readFile(inputPath, "utf8"), source);
  const booleanSource =
    '<svg xmlns="http://www.w3.org/2000/svg" width="40mm" height="30mm" viewBox="12 -4 40 30"><rect id="back" x="22" y="4" width="12" height="10" fill="#234567" opacity="0.63"/><rect id="front" x="29" y="8" width="12" height="10" fill="#abcdef"/><path id="open" d="M22 18 L28 22" fill="none" stroke="black"/></svg>';
  await drop("boolean.svg", booleanSource);
  await waitFor(
    async () => await get(`${artwork} #front`, "isConnected"),
    "Boolean fixture",
  );
  await focusStage();
  await key("f", "KeyF");
  const clickShape = async (id, fraction, modifiers) => {
    const [px, py] = await run(
      `(() => {const r=${query(`${artwork} #${id}`)}.getBoundingClientRect();return [r.x+r.width*${fraction},r.y+r.height/2]})()`,
    );
    await drag("mousePressed", px, py, modifiers);
    await drag("mouseReleased", px, py, modifiers);
  };
  await clickShape("back", 0.25, 0);
  assert.equal(
    await currentLayer(),
    "back",
    "pointer selects the back operand",
  );
  await click("Properties");
  const fill = 'input[aria-label="fill"]';
  await run(`${query(fill)}.select()`);
  await send("Input.insertText", { text: "#314159" });
  await key("Enter", "Enter");
  const geometry = () =>
    run(
      `Array.from(${query(artwork)}.children, el => [el.localName, ...el.getAttributeNames().sort().map(key => [key, el.getAttribute(key)])])`,
    );
  const filled = await geometry();
  assert.equal(
    await get(`${artwork} #back`, "getAttribute('fill')"),
    "#314159",
  );
  await clickShape("front", 0.8, 8);
  const booleanGroup = '[aria-label="Boolean fill operations"]';
  assert.equal(
    await count(`${booleanGroup} button > svg[aria-hidden="true"]`),
    5,
  );
  assert.equal(
    await count(`${booleanGroup} button:enabled`),
    5,
    "all five Boolean commands are contextual",
  );
  const selectedLayers = '.layers button[aria-pressed="true"]';
  assert.equal(await count(selectedLayers), 2);
  await run(`${query(`${booleanGroup} button`)}.focus()`);
  assert.equal(
    await run("document.activeElement?.getAttribute('aria-label')"),
    "Add",
  );
  await key(" ", "Space");
  assert.match(await get(".status", "textContent"), /Add.*1.*selected.*Undo/i);
  const output = `${artwork} > path:not([id])`;
  assert.equal(await count(output), 1);
  assert.equal(await get(output, "getAttribute('fill')"), "#314159");
  assert.equal(await get(output, "getAttribute('opacity')"), "0.63");
  assert.equal(await count(selectedLayers), 1);
  await click("Export SVG copy");
  await pressText("Export SVG copy anyway");
  const booleanSvg = await waitFor(
    () =>
      readFile(join(downloads, "boolean-edited.svg"), "utf8").catch(() => null),
    "Boolean SVG download",
  );
  for (const pattern of [
    /width="40mm"/,
    /height="30mm"/,
    /viewBox="12 -4 40 30"/,
    /fill="#314159"/,
    /opacity="0\.63"/,
  ])
    assert.match(booleanSvg, pattern);
  assert.doesNotMatch(
    booleanSvg,
    /data-vs-|data-pyrakmon-|--vs-|#ffcc77|opacity="0\.92"/,
  );
  await click("Undo");
  assert.deepEqual(
    await geometry(),
    filled,
    "one Undo restores both operands without undoing Fill",
  );
  assert.equal(await count(selectedLayers), 2, "Undo reselects both operands");
  for (const command of ["Subtract", "Intersect", "Xor", "Divide"]) {
    await click(command);
    assert.match(
      await get(".status-message", "textContent"),
      new RegExp(`^${command}:.*Undo`),
    );
    assert.notDeepEqual(
      await geometry(),
      filled,
      `${command} changes the committed fills`,
    );
    assert.equal(
      await count(selectedLayers),
      await count(output),
      `${command} selects its outputs`,
    );
    assert.ok((await count(output)) > 0);
    await click("Undo");
    assert.deepEqual(await geometry(), filled, `one Undo restores ${command}`);
    assert.equal(await count(selectedLayers), 2);
  }
  await click("Undo");
  assert.equal(
    await get(`${artwork} #back`, "getAttribute('fill')"),
    "#234567",
  );
  assert.equal(await get('button[aria-label="Undo"]', "disabled"), true);
  await pressText("back");
  await clickShape("open", 0.5, 8);
  assert.equal(await count(selectedLayers), 2);
  const rejected = await geometry();
  assert.equal(await count(`${booleanGroup} button:disabled`), 5);
  assert.match(
    await get('[aria-label="Boolean geometry"]', "textContent"),
    /requires explicitly closed subpaths/i,
  );
  assert.deepEqual(await geometry(), rejected);
  assert.equal(await count(selectedLayers), 2);
  assert.equal(await get('button[aria-label="Undo"]', "disabled"), true);
  await drop("boolean-edited.svg", booleanSvg);
  await waitFor(
    async () => await get(output, "isConnected"),
    "Boolean export reopens",
  );
  for (const [attr, value] of [
    ["width", "40mm"],
    ["height", "30mm"],
    ["viewBox", "12 -4 40 30"],
  ])
    assert.equal(await get(artwork, `getAttribute('${attr}')`), value);
  assert.equal(await get(output, "getAttribute('fill')"), "#314159");
  assert.equal(await get(output, "getAttribute('opacity')"), "0.63");
  const groupedSource =
    '<svg xmlns="http://www.w3.org/2000/svg" width="40mm" height="3cm" viewBox="12 -4 40 30"><g id="shapes" transform="translate(20 2)" fill="#234567"><g transform="scale(2 1)"><rect id="base" x="1" y="2" width="5" height="8"/></g><g transform="translate(8 0)"><rect id="cutter" x="0" y="4" width="9" height="8" fill="#abcdef"/></g></g><circle id="unrelated" cx="45" cy="9" r="3"/></svg>';
  await drop("grouped.svg", groupedSource);
  await waitFor(
    async () => await get(`${artwork} #base`, "isConnected"),
    "grouped fixture",
  );
  const downloadGroup = async (label) => {
    const folder = join(dir, label);
    await mkdir(folder);
    await send("Page.setDownloadBehavior", {
      behavior: "allow",
      downloadPath: folder,
    });
    await pointerClick(button("Export SVG copy"));
    await pressText("Export SVG copy anyway");
    return waitFor(
      () =>
        readFile(join(folder, "grouped-edited.svg"), "utf8").catch(() => null),
      `${label} SVG download`,
    );
  };
  const groupBefore = await downloadGroup("group-before");
  await focusStage();
  await key("f", "KeyF");
  await clickShape("base", 0.25, 0);
  assert.equal(
    await currentLayer(),
    "shapes",
    "pointer selects just the group",
  );
  assert.equal(await count(selectedLayers), 1);
  assert.equal(await count(`${booleanGroup} button:enabled`), 5);
  await pointerClick(`${booleanGroup} ${button("Add")}`, true);
  const groupOutput = `${artwork} #shapes > g:first-child > path`;
  const assertGroupGeometry = async () => {
    assert.equal(await count(`${artwork} #shapes rect`), 0);
    assert.equal(await count(groupOutput), 1);
    assert.equal(await get(groupOutput, "getAttribute('fill')"), "#234567");
    assert.equal(
      await get(`${artwork} #unrelated`, "previousElementSibling.id"),
      "shapes",
    );
    assert.deepEqual(
      await run(`(() => {
        const path = ${query(groupOutput)}, svg = ${query(artwork)};
        const toLocal = path.getScreenCTM().inverse().multiply(svg.getScreenCTM());
        return [[24, 6], [36, 10], [35, 5]].map(([x,y]) =>
          path.isPointInFill(new DOMPoint(x,y).matrixTransform(toLocal)));
      })()`),
      [true, true, false],
      "union covers both transformed operands in root coordinates",
    );
  };
  await assertGroupGeometry();
  const groupAfter = await downloadGroup("group-after");
  assert.notEqual(groupAfter, groupBefore);
  assert.doesNotMatch(groupAfter, /data-vs-|data-pyrakmon-|#abcdef/);
  await pointerClick(button("Undo"));
  assert.equal(await currentLayer(), "shapes");
  assert.equal(await count(selectedLayers), 1);
  assert.equal(await get(button("Undo"), "disabled"), true);
  assert.equal(
    await downloadGroup("group-undo"),
    groupBefore,
    "one Undo restores identical export bytes",
  );
  await drop("grouped-edited.svg", groupAfter);
  await waitFor(
    async () => await get(groupOutput, "isConnected"),
    "reopen group export",
  );
  await assertGroupGeometry();
  for (const [attr, value] of [
    ["width", "40mm"],
    ["height", "3cm"],
    ["viewBox", "12 -4 40 30"],
  ])
    assert.equal(await get(artwork, `getAttribute('${attr}')`), value);

  for (const width of [1200, 768, 540, 360, 280]) {
    await run(`document.querySelector('.editor').style.width='${width}px'`);
    await run(
      "new Promise(ok=>requestAnimationFrame(()=>requestAnimationFrame(()=>ok(true))))",
    );
    const rows = await run(
      `Array.from(document.querySelectorAll('.toolbar button'), b=>Math.floor(b.getBoundingClientRect().top/10))`,
    );
    assert.equal(
      new Set(rows).size,
      width >= 560 ? 1 : 2,
      `toolbar rows at ${width}: ${rows}`,
    );
    assert.equal(new Set(rows.slice(5, 13)).size, 1, "actions stay together");
    if (width < 560)
      assert.equal(
        await run(
          "getComputedStyle(document.querySelector('.tool-group.actions')).borderLeftWidth",
        ),
        "0px",
      );
    if (width === 360) {
      assert.equal(
        await run(`document.querySelectorAll('.sidebar:not(.closed)').length`),
        0,
      );
      await click("Open left sidebar");
      await click("Open right sidebar");
      assert.equal(
        await run(`document.querySelectorAll('.sidebar:not(.closed)').length`),
        1,
      );
      assert.ok((await get(".right .panel", "clientWidth")) >= 260);
      await click("Collapse right sidebar");
    }
  }
  await run(`document.querySelector('.editor').style.width=''`);
  await send("Emulation.setDeviceMetricsOverride", {
    width: 390,
    height: 670,
    deviceScaleFactor: 1,
    mobile: false,
  });
  const bounds = await run(
    `(() => {const r = ${query(".toolbar")}.getBoundingClientRect(); return [r.left,r.right,innerWidth]})()`,
  );
  assert.ok(
    bounds[0] >= 0 && bounds[1] <= bounds[2] + 1,
    "toolbar reachable in compact viewport",
  );
  await send("Emulation.setDeviceMetricsOverride", {
    width: 280,
    height: 420,
    deviceScaleFactor: 1,
    mobile: false,
  });
  assert.ok(
    await run(
      `Array.from(document.querySelectorAll('.toolbar > button, .tool-group > button')).every(button => {const r = button.getBoundingClientRect();return r.left >= 0 && r.right <= innerWidth;})`,
    ),
    "individual tools stay reachable in a split pane",
  );
  await click("Settings");
  assert.ok(
    await run(
      `(()=>{const d=document.querySelector('dialog[open]');const close=Array.from(d.querySelectorAll('button')).find(b=>b.textContent.trim()==='Close settings');return d.scrollWidth<=d.clientWidth && close.getBoundingClientRect().bottom<=d.getBoundingClientRect().bottom})()`,
    ),
    "compact settings close is reachable without scrolling",
  );
  await pressText("Close settings");
  await click("Open guide");
  await waitFor(
    async () =>
      await run(
        `(() => {const guide = document.querySelector('.guide'); if (!guide) return false; const g = guide.getBoundingClientRect(), t = document.querySelector('.toolbar').getBoundingClientRect();return g.top >= t.bottom && g.bottom <= document.querySelector('.status').getBoundingClientRect().top;})()`,
      ),
    "guide stays between toolbar and footer in a short pane",
  );
  assert.deepEqual(await run("window.errors"), []);
  await run("window.beforeReload=true");
  await send("Page.reload");
  await waitFor(
    async () =>
      !(await run("window.beforeReload")) &&
      (await get(".guide", "isConnected")) &&
      (await accent()) === "rgb(255, 204, 119)",
    "persisted theme",
  );

  const screenshotDir = process.env.PYRAKMON_VIEWPORT_SCREENSHOTS;
  if (screenshotDir) await mkdir(screenshotDir, { recursive: true });
  const settleLayout = () =>
    run(
      "new Promise(ok=>requestAnimationFrame(()=>requestAnimationFrame(()=>ok(true))))",
    );
  async function pointerClick(selector, scroll = false) {
    const [px, py, hit] = await run(`(() => {
      const target = ${query(selector)};
      if (${scroll}) target.scrollIntoView({block:'nearest'});
      const r = target.getBoundingClientRect();
      const x = r.x + r.width / 2, y = r.y + r.height / 2;
      return [x, y, target.contains(document.elementFromPoint(x, y))];
    })()`);
    assert.ok(hit, `${selector} is reachable by pointer at ${px},${py}`);
    await drag("mousePressed", px, py);
    await drag("mouseReleased", px, py);
  }
  function button(label) {
    return `button[aria-label="${label}"]`;
  }
  const layoutFailures = [];
  const checkLayout = (pass, message) => {
    if (!pass) layoutFailures.push(message);
  };
  for (const width of [400, 700, 1280]) {
    await send("Emulation.setDeviceMetricsOverride", {
      width,
      height: 760,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await run("window.beforeReload=true");
    await send("Page.reload");
    await waitFor(
      async () =>
        !(await run("window.beforeReload")) &&
        (await get(".guide", "isConnected")),
      `${width}px fresh rosette`,
    );
    await pointerClick(button("Close guide"));
    await settleLayout();
    const openRail = async (side) => {
      const toggle = button(`Open ${side} sidebar`);
      if (await get(toggle, "isConnected")) await pointerClick(toggle);
    };
    await openRail("left");
    const petalLayer =
      '.layers button[title="Petal-seed"] + button[title="path"]';
    await pointerClick(petalLayer, true);
    assert.equal(await get(petalLayer, 'getAttribute("aria-pressed")'), "true");
    await openRail("right");
    await settleLayout();
    const petal = `${artwork} [id="Petal-seed"] > path`;
    const metrics = await run(`(() => {
      const paper = ${query(`${stage} .paper`)}.getBoundingClientRect();
      const r = ${query(petal)}.getBoundingClientRect();
      const x = r.x + r.width / 2, y = r.y + r.height / 2;
      const hit = document.elementFromPoint(x, y);
      return { x, y, hitCanvas: !!hit?.closest(${JSON.stringify(stage)}),
        paperWidth: Math.round(paper.width), openPanels: document.querySelectorAll('.sidebar:not(.closed)').length,
        zoomLabel: ${query(".zoom-controls span")}.textContent.trim() };
    })()`);
    if (screenshotDir) {
      const { data } = await send("Page.captureScreenshot", { format: "png" });
      await writeFile(
        join(screenshotDir, `petal-inspector-${width}.png`),
        Buffer.from(data, "base64"),
      );
    }
    console.log(`${width}px petal + Inspector: ${JSON.stringify(metrics)}`);
    checkLayout(metrics.hitCanvas, `${width}px: selected petal is occluded`);
    checkLayout(
      metrics.paperWidth >= 200,
      `${width}px: fitted artwork is only ${metrics.paperWidth}px wide`,
    );
    checkLayout(
      metrics.openPanels === (width < 800 ? 1 : 2),
      `${width}px: unexpected open sidebar count`,
    );
    checkLayout(
      metrics.zoomLabel === "Fit",
      `${width}px: default zoom should say Fit, not ${metrics.zoomLabel}`,
    );
    await pointerClick(button("Zoom in"));
    checkLayout(
      (await get(".zoom-controls span", "textContent.trim()")) ===
        "120% of fit",
      `${width}px: zoom should show 120% of fit`,
    );
    await pointerClick(button("Fit canvas"));
    if (metrics.hitCanvas) {
      const beforeEdit = await artworkText();
      const stroke = 'input[aria-label="Stroke width"]';
      await pointerClick(stroke, true);
      await run(`${query(stroke)}.select()`);
      await send("Input.insertText", { text: "0.7" });
      await key("Enter", "Enter");
      assert.equal(await get(petal, 'getAttribute("stroke-width")'), "0.7");
      await pointerClick(button("Undo"));
      assert.equal(
        await artworkText(),
        beforeEdit,
        "Undo restores the petal SVG",
      );
      await pointerClick(button("Pan tool"));
      const beforePan = await position();
      await drag("mousePressed", metrics.x, metrics.y);
      assert.ok(await get(stage, "classList.contains('panning')"));
      await drag("mouseMoved", metrics.x + 23, metrics.y + 13);
      await drag("mouseReleased", metrics.x + 23, metrics.y + 13);
      assert.notEqual(await position(), beforePan);
      assert.equal(
        await artworkText(),
        beforeEdit,
        "preview pan does not modify SVG",
      );
    }
    assert.deepEqual(await run("window.errors"), []);
  }
  assert.deepEqual(layoutFailures, []);
  console.log(
    "PASS: production editor: linked node editing, Repeat and transforms, workspace theme and SVG isolation, contextual Fill/Boolean/undo, physical-size SVG export/reopen, and compact layout",
  );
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
