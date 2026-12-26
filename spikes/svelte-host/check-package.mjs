// Acceptance run of the committed hermes-plugin/ package on an unpatched Hermes Desktop.
// bash scripts/with-private-display.sh node spikes/svelte-host/check-package.mjs <hermes>/apps/desktop [screenshot-dir]
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import {
  cp,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rm,
  writeFile,
} from "node:fs/promises";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";

assert.ok(process.argv[2], "Pass a built Hermes checkout's apps/desktop.");
assert.ok(
  process.env.PYRAKMON_PRIVATE_DISPLAY === "1" && !process.env.WAYLAND_DISPLAY,
  "Use scripts/with-private-display.sh.",
);
const desktop = resolve(process.argv[2]);
const shots = process.argv[3] && resolve(process.argv[3]);
const require = createRequire(join(desktop, "package.json"));
const { chromium } = require("@playwright/test");
// Reusing a sandbox home skips Hermes' first-start downloads. Never pass a real one.
const reused = process.env.PYRAKMON_SANDBOX_HOME;
const root = reused
  ? resolve(reused)
  : await mkdtemp(join(tmpdir(), "pyrakmon-package-"));
const home = join(root, ".hermes");
const userData = await mkdtemp(join(tmpdir(), "pyrakmon-ud-"));
const downloads = join(userData, "exports");
const results = [];
let app, browser, page;

const model = createServer(async (request, response) => {
  let body = "";
  for await (const chunk of request) body += chunk;
  if (request.url.endsWith("/models")) {
    response.setHeader("content-type", "application/json");
    response.end(
      JSON.stringify({
        object: "list",
        data: [{ id: "mock-model", object: "model" }],
      }),
    );
    return;
  }
  const reply = (extra) => ({
    id: "mock",
    created: 0,
    model: "mock-model",
    ...extra,
  });
  if (body.includes('"stream":true') || body.includes('"stream": true')) {
    response.writeHead(200, { "content-type": "text/event-stream" });
    for (const [delta, finish_reason] of [
      [{ role: "assistant", content: "Mock reply." }, null],
      [{}, "stop"],
    ])
      response.write(
        `data: ${JSON.stringify(reply({ object: "chat.completion.chunk", choices: [{ index: 0, delta, finish_reason }] }))}\n\n`,
      );
    response.end("data: [DONE]\n\n");
    return;
  }
  response.setHeader("content-type", "application/json");
  response.end(
    JSON.stringify(
      reply({
        object: "chat.completion",
        choices: [
          {
            index: 0,
            message: { role: "assistant", content: "Mock reply." },
            finish_reason: "stop",
          },
        ],
      }),
    ),
  );
});

async function check(name, run) {
  try {
    const note = await run();
    results.push(["PASS", name, note ?? ""]);
  } catch (error) {
    results.push(["FAIL", name, error.message.split("\n")[0].slice(0, 220)]);
    if (shots)
      await page
        ?.screenshot({ path: join(shots, `fail-${results.length}.png`) })
        .catch(() => {});
  }
}
async function until(read, message, ms = 10000) {
  const end = Date.now() + ms;
  for (;;) {
    const value = await read();
    if (value) return value;
    if (Date.now() > end) throw Error(message);
    await delay(100);
  }
}

try {
  await new Promise((done) => model.listen(0, "127.0.0.1", done));
  await rm(join(home, "plugins/pyrakmon"), { recursive: true, force: true });
  await rm(join(home, "desktop-plugins"), { recursive: true, force: true });
  await cp(
    fileURLToPath(new URL("../../hermes-plugin", import.meta.url)),
    join(home, "plugins/pyrakmon"),
    { recursive: true },
  );
  await writeFile(
    join(home, "config.yaml"),
    `plugins:
  enabled: [pyrakmon]
model:
  default: mock-model
  provider: mock
providers:
  mock:
    api: http://127.0.0.1:${model.address().port}/v1
    name: Mock
    api_mode: chat_completions
    key_env: MOCK_API_KEY
    models:
      mock-model: {}
    context_length: 64000
auxiliary:
  title_generation:
    enabled: false
`,
  );
  await writeFile(join(home, ".env"), "MOCK_API_KEY=unused\n");
  await writeFile(
    join(home, "ui-preferences.json"),
    JSON.stringify({
      generation: "g",
      revision: 1,
      values: {
        "hermes.desktop.guidance.v1": JSON.stringify({
          firstTimeSplash: "seen",
          renameSplash: "not_applicable",
        }),
      },
    }),
  );
  await mkdir(downloads);
  if (shots) await mkdir(shots, { recursive: true });
  app = spawn(
    require("electron"),
    [desktop, "--disable-gpu", "--remote-debugging-port=0"],
    {
      cwd: desktop,
      stdio: "ignore",
      env: {
        PATH: process.env.PATH,
        DISPLAY: process.env.DISPLAY,
        XDG_SESSION_TYPE: "x11",
        LANG: "C.UTF-8",
        TMPDIR: tmpdir(),
        HOME: root,
        HERMES_HOME: home,
        HERMES_DESKTOP_USER_DATA_DIR: userData,
        HERMES_DESKTOP_IGNORE_EXISTING: "1",
        HERMES_DESKTOP_ISOLATED_BACKEND: "1",
        HERMES_DESKTOP_HERMES_ROOT: resolve(desktop, "../.."),
        HERMES_DESKTOP_APP_NAME: "PyrakmonAcceptance",
        HERMES_DESKTOP_SKIP_QUIT_CONFIRM: "1",
        HERMES_DESKTOP_SKIP_PROTOCOL_REGISTRATION: "1",
      },
    },
  );
  const port = await until(
    () =>
      readFile(join(userData, "DevToolsActivePort"), "utf8").then(
        (text) => text.split("\n")[0],
        () => "",
      ),
    "Hermes opened no debug port",
    30000,
  );
  browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`);
  const [context] = browser.contexts();
  page = await until(
    () => context.pages().find((p) => /\/index\.html(?:$|[?#])/.test(p.url())),
    "Hermes opened no workspace",
    30000,
  );
  page.setDefaultTimeout(45000);
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await (
    await context.newCDPSession(page)
  ).send("Page.setDownloadBehavior", {
    behavior: "allow",
    downloadPath: downloads,
  });

  const stage = page.locator("[data-pyrakmon-canvas]");
  const art = stage.locator(".paper > svg");
  const markup = () => art.evaluate((node) => node.innerHTML);
  const size = () =>
    art.evaluate((node) =>
      ["width", "height", "viewBox"].map((n) => node.getAttribute(n)).join("|"),
    );
  const composer = page
    .locator('[data-slot="composer-root"] [contenteditable="true"]:visible')
    .first();
  const button = (name) =>
    page.getByRole("button", { name, exact: true }).first();
  const nav = page.locator("button.portal-nav-row", { hasText: "Pyrakmon" });
  const chats = page.locator("button.portal-nav-row", { hasText: /^Chats/ });
  const active = (tool) =>
    page
      .locator(`[data-pyrakmon-canvas][data-tool="${tool}"]`)
      .waitFor({ timeout: 3000 });
  const changed = (before) =>
    until(async () => (await markup()) !== before, "artwork unchanged", 3000);
  const same = (before, message) =>
    until(async () => (await markup()) === before, message, 3000);
  const at = async (dx, dy) => {
    const box = await stage.boundingBox();
    return [box.x + box.width / 2 + dx, box.y + box.height / 2 + dy];
  };
  async function drag(from, to) {
    await page.mouse.move(...(await at(...from)));
    await page.mouse.down();
    await page.mouse.move(...(await at(...to)), { steps: 6 });
    await page.mouse.up();
  }
  const dismiss = async () => {
    for (const name of ["No thanks", "Close guide"])
      if (await button(name).isVisible()) await button(name).click();
  };
  const shot = async (name) => {
    if (!shots) return;
    await page.mouse.move(640, 795);
    await delay(400);
    await page.screenshot({ path: join(shots, `${name}.png`) });
  };
  async function openFile(name, text) {
    const file = join(userData, name);
    await writeFile(file, text);
    await page
      .locator('input[type="file"][accept*=".svg"]')
      .first()
      .setInputFiles(file);
    const discard = page.getByRole("button", { name: "Discard and open" });
    await delay(400);
    if (await discard.isVisible()) await discard.click();
    await page.getByText(name, { exact: true }).first().waitFor();
  }

  // The composer mounts behind the connecting screen; a real click proves it is gone.
  await composer.click({ timeout: 300000 });
  await delay(6000); // first-start notices
  await dismiss();
  await button("Hermes Market").click();
  await page.getByText("Installed", { exact: false }).first().click();
  const toggle = page.getByRole("switch", { name: "Pyrakmon" });
  await toggle.waitFor();
  if ((await toggle.getAttribute("aria-checked")) !== "true")
    await toggle.click();

  await check("Sidebar entry opens the editor", async () => {
    await nav.click();
    await stage.waitFor();
    assert.match(page.url(), /#\/pyrakmon$/);
    await dismiss();
  });
  await check("Bundled samples and centred Laser Prep dialog", async () => {
    const sample = async (name) => {
      await button("Samples").click();
      await page.getByRole("button", { name, exact: true }).click();
      await stage.focus();
      await page.keyboard.press("f");
    };
    await sample("Curled Interlace");
    await shot("editor");
    await page.keyboard.press("t");
    await button("Edit seed").click();
    await shot("mandala-seed");
    await button("Laser Prep").click();
    await button("Example").click();
    const box = await page.locator("dialog[open]").first().boundingBox();
    const width = await page.evaluate(() => innerWidth);
    await shot("laser-prep");
    await page.keyboard.press("Escape");
    assert.ok(
      Math.abs(box.x * 2 + box.width - width) < 4,
      `dialog at x=${box.x}`,
    );
  });
  await openFile(
    "plate.svg",
    '<svg xmlns="http://www.w3.org/2000/svg" width="80mm" height="6cm" viewBox="0 0 80 60"><path d="M2 2h4" fill="none" stroke="#123456"/></svg>',
  );
  const blank = await markup();
  let drawn, moved;
  await check("Draw a rectangle (4, drag)", async () => {
    await stage.focus();
    await page.keyboard.press("4");
    await active("rect");
    await drag([-60, -40], [40, 40]);
    await changed(blank);
    drawn = await markup();
  });
  const selectedLayers = page.locator('.layers button[aria-pressed="true"]');
  await check("Select it by clicking (Esc, 1, click)", async () => {
    await page.keyboard.press("Escape");
    await until(async () => !(await selectedLayers.count()), "still selected");
    await page.keyboard.press("1");
    await active("select");
    await page.mouse.click(...(await at(-60, 0)));
    await until(async () => (await selectedLayers.count()) === 1, "no select");
  });
  await check("Move it by dragging its edge", async () => {
    await drag([-60, 0], [-30, 20]);
    await changed(drawn);
    moved = await markup();
  });
  await check("Z undoes, Shift+Z redoes", async () => {
    await page.keyboard.press("z");
    await same(drawn, "Z did not undo exactly");
    await page.keyboard.press("Shift+Z");
    await same(moved, "Shift+Z did not redo exactly");
  });
  await check("Undo and Redo toolbar buttons", async () => {
    await button("Undo").click();
    await same(drawn, "button did not undo");
    await button("Redo").click();
    await same(moved, "button did not redo");
    await stage.focus();
  });
  await check("Ctrl+Z on the canvas is harmless", async () => {
    await page.keyboard.press("Control+z");
    await delay(400);
    const after = await markup();
    assert.ok(after === moved || after === drawn);
    if (after === drawn) {
      await page.keyboard.press("Shift+Z");
      await same(moved, "redo");
      return "reached the editor";
    }
    return "taken by Hermes, artwork untouched";
  });
  await check("Delete removes it, Z restores it", async () => {
    await page.keyboard.press("Delete");
    await same(blank, "Delete did not remove the shape");
    await page.keyboard.press("z");
    await same(moved, "Z did not restore the shape");
  });
  await check("Pen path finishes with Enter", async () => {
    const before = await markup();
    await page.keyboard.press("p");
    await active("pen");
    await page.mouse.click(...(await at(-90, 60)));
    await page.mouse.click(...(await at(-50, 75)));
    await page.keyboard.press("Enter");
    await changed(before);
    await page.keyboard.press("z");
    await same(before, "one Undo removes the path");
    await page.keyboard.press("1");
  });
  await check("SVG export and reopen keep physical size", async () => {
    const before = await size();
    assert.equal(before, "80mm|6cm|0 0 80 60");
    const shapes = await art.locator("path,rect").count();
    await stage.focus();
    await page.keyboard.press("e");
    const name = await until(
      async () => (await readdir(downloads)).find((n) => n.endsWith(".svg")),
      "nothing downloaded",
    );
    await delay(300);
    const text = await readFile(join(downloads, name), "utf8");
    assert.doesNotMatch(text, /data-vs-|data-pyrakmon-/);
    await openFile("reopened.svg", text);
    assert.equal(await size(), before);
    assert.equal(await art.locator("path,rect").count(), shapes);
    return before.replaceAll("|", ", ");
  });
  await check("Window reload keeps the artwork", async () => {
    await stage.focus();
    await page.keyboard.press("5");
    await drag([10, 10], [50, 40]);
    await delay(200);
    const before = await markup();
    assert.match(before, /<ellipse/);
    await page.reload();
    // Hermes itself settles on the chat after a reload.
    await composer.click({ timeout: 90000 });
    await delay(3000);
    await nav.click();
    await stage.waitFor();
    await dismiss();
    assert.equal(await markup(), before);
    assert.equal(await size(), "80mm|6cm|0 0 80 60");
  });
  const kept = await markup();
  await check("Chat sends and answers after leaving the page", async () => {
    await chats.click();
    await stage.waitFor({ state: "detached" });
    await composer.click();
    await page.keyboard.type("hello 1 from chat");
    assert.match(await composer.innerText(), /hello 1 from chat/);
    await page.keyboard.press("Enter");
    await page.getByText("Mock reply.").first().waitFor({ timeout: 60000 });
  });

  await check("Opens beside the chat (restored split)", async () => {
    // The default 1.1.1 rail has no split menu; restore the state its classic
    // sidebar saves for "Open in split".
    await page.evaluate(() =>
      localStorage.setItem(
        "hermes.desktop.routeTiles.v1",
        JSON.stringify([{ path: "/pyrakmon", dir: "right" }]),
      ),
    );
    await page.reload();
    await stage.waitFor({ timeout: 90000 });
    await composer.click({ timeout: 90000 });
    await dismiss();
    assert.equal(await markup(), kept);
  });
  await check("Split: typing in chat stays in chat", async () => {
    await composer.click();
    await page.keyboard.type("45pz draft");
    assert.match(await composer.innerText(), /45pz draft/);
    assert.equal(await markup(), kept);
    assert.equal(await stage.getAttribute("data-tool"), "select");
  });
  const draft = await composer.innerText().catch(() => "");
  await check("Split: single keys on the canvas drive the editor", async () => {
    await stage.focus();
    for (const [key, tool] of [
      ["4", "rect"],
      ["2", "node"],
      ["3", "hand"],
      ["1", "select"],
    ]) {
      await page.keyboard.press(key);
      await active(tool);
    }
    await page.keyboard.press("5");
    await active("ellipse");
    await drag([-40, -30], [-10, 0]);
    await changed(kept);
    await page.keyboard.press("z");
    await same(kept, "Z did not undo in the split");
    assert.equal(await composer.innerText(), draft);
  });
  await check("Split: Enter finishes a Pen path", async () => {
    await stage.focus();
    await page.keyboard.press("p");
    await active("pen");
    await page.mouse.click(...(await at(-40, 50)));
    await page.mouse.click(...(await at(0, 60)));
    await page.keyboard.press("Enter");
    await changed(kept);
    assert.ok(
      await stage.evaluate((node) => node === document.activeElement),
      "canvas kept focus",
    );
    await page.keyboard.press("z");
    await same(kept, "Undo after Enter");
    assert.equal(await composer.innerText(), draft);
  });
  await check("Split: Escape returns to Select", async () => {
    await stage.focus();
    await page.keyboard.press("4");
    await page.keyboard.press("Escape");
    await active("select");
  });
  await check("Split: chat still sends afterwards", async () => {
    await composer.click();
    await page.keyboard.press("End");
    await page.keyboard.type(" again");
    await page.keyboard.press("Enter");
    await page.getByText("45pz draft again").first().waitFor();
    await until(
      async () => (await page.getByText("Mock reply.").count()) >= 2,
      "no second reply",
      60000,
    );
  });
  await check("Guide shows spaced tabs and numbered steps", async () => {
    await nav.click();
    await stage.first().waitFor();
    await stage.first().focus();
    if (!(await page.locator(".guide").first().isVisible()))
      await page.keyboard.press("?");
    const style = await page
      .locator(".quick-start")
      .first()
      .evaluate((node) => [
        getComputedStyle(node).listStyleType,
        getComputedStyle(
          node.closest(".guide").querySelector(".guide-tabs button"),
        ).paddingLeft,
      ]);
    assert.deepEqual(style, ["decimal", "8px"]);
    await shot("guide");
    await dismiss();
  });
  await check("No uncaught page errors", () => assert.deepEqual(errors, []));
} finally {
  console.log("| Result | Check | Note |\n| --- | --- | --- |");
  for (const row of results) console.log(`| ${row.join(" | ")} |`);
  if (page && shots)
    await page
      .screenshot({ path: join(shots, "last.png"), timeout: 20000 })
      .catch(() => {});
  await browser?.close().catch(() => {});
  if (app?.pid && app.exitCode === null && app.signalCode === null) {
    const exited = once(app, "exit");
    app.kill();
    await exited;
  }
  model.close();
  model.closeAllConnections();
  await rm(userData, { recursive: true, force: true, maxRetries: 3 });
  if (!reused) await rm(root, { recursive: true, force: true, maxRetries: 3 });
}
process.exit(
  results.length > 15 && results.every(([r]) => r === "PASS") ? 0 : 1,
);
