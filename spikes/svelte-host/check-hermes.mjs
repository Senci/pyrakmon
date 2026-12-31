import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import {
  copyFile,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rm,
} from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { setTimeout as delay } from "node:timers/promises";

assert.ok(
  process.argv[2],
  "Pass the path to a built Hermes Desktop checkout (apps/desktop).",
);
const desktop = resolve(process.argv[2]);
const curve = process.argv[3] === "--curve";
const editor = process.argv[3] === "--editor";
const legacy = process.argv[3] === "--legacy";
assert.ok(
  !(editor || legacy) ||
    (process.env.PYRAKMON_PRIVATE_DISPLAY === "1" &&
      /^:\d+$/.test(process.env.DISPLAY ?? "") &&
      !process.env.WAYLAND_DISPLAY),
  "Use scripts/with-private-display.sh for editor and legacy tests.",
);
const pluginId = legacy
  ? "vector-studio"
  : editor
    ? "pyrakmon"
    : curve
      ? "vector-studio-linked-curves"
      : "vector-studio-svelte-spike";
const artifact = editor ? "pyrakmon" : curve ? "svelte-curve" : "svelte-host";
const require = createRequire(join(desktop, "package.json"));
const { chromium } = require("@playwright/test");
const root = await mkdtemp(join(tmpdir(), "vector-hermes-"));
let app, browser;
try {
  const home = join(root, ".hermes");
  const pluginDir = join(home, "desktop-plugins", pluginId);
  await mkdir(pluginDir, { recursive: true });
  await copyFile(
    fileURLToPath(
      new URL(
        legacy
          ? "../../prototype/plugin.mjs"
          : `../../build/${artifact}/hermes/plugin.js`,
        import.meta.url,
      ),
    ),
    join(pluginDir, "plugin.js"),
  );
  const keep = [
    "PATH",
    "DISPLAY",
    "WAYLAND_DISPLAY",
    "XDG_RUNTIME_DIR",
    "DBUS_SESSION_BUS_ADDRESS",
    "XAUTHORITY",
    "LANG",
    "TMPDIR",
  ];
  const env = Object.fromEntries(
    keep
      .filter((key) => process.env[key])
      .map((key) => [key, process.env[key]]),
  );
  const userData = join(root, "user-data");
  app = spawn(
    require("electron"),
    [desktop, "--disable-gpu", "--remote-debugging-port=0"],
    {
      cwd: desktop,
      stdio: "ignore",
      env: {
        ...env,
        HOME: root,
        HERMES_HOME: home,
        HERMES_DESKTOP_USER_DATA_DIR: userData,
        HERMES_DESKTOP_IGNORE_EXISTING: "1",
        HERMES_DESKTOP_ISOLATED_BACKEND: "1",
        HERMES_DESKTOP_HERMES_ROOT: resolve(desktop, "../.."),
        HERMES_DESKTOP_APP_NAME: "HermesVectorStudioSpike",
        HERMES_DESKTOP_SKIP_QUIT_CONFIRM: "1",
        HERMES_DESKTOP_SKIP_PROTOCOL_REGISTRATION: "1",
      },
    },
  );
  let port;
  for (let i = 0; i < 100 && !port && app.exitCode === null; i++) {
    try {
      [port] = (
        await readFile(join(userData, "DevToolsActivePort"), "utf8")
      ).split("\n");
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
      await delay(100);
    }
  }
  assert.ok(
    port,
    `Hermes did not open an isolated debug port (exit ${app.exitCode}).`,
  );
  browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`);
  const [context] = browser.contexts();
  let page;
  for (let i = 0; i < 100 && !page; i++) {
    page = context
      .pages()
      .find((candidate) => /\/index\.html(?:$|[?#])/.test(candidate.url()));
    if (!page) await delay(100);
  }
  assert.ok(
    page,
    `Hermes workspace did not open: ${context
      .pages()
      .map((p) => p.url())
      .join(", ")}`,
  );
  page.on("pageerror", (error) => console.error(error.message));
  page.on("console", (message) => {
    if (
      /plugin|bootstrap|backend/i.test(message.text()) &&
      message.type() !== "debug"
    )
      console.error(message.text().slice(0, 400));
  });
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const heading = legacy
    ? page.locator(".vs-stage")
    : editor
      ? page.locator("[data-pyrakmon-canvas]")
      : page.getByRole("heading", {
          name: curve ? "Linked curves" : "Vector Studio · Svelte host check",
          exact: true,
        });
  const navigate = (hash) =>
    page.evaluate((next) => {
      location.hash = next;
    }, hash);
  // The isolated app has no configured provider; bypass its startup overlay for DOM clicks.
  const press = (name) =>
    page
      .getByRole("button", { name, exact: true })
      .first()
      .evaluate((button) => button.click(), undefined, { timeout: 15000 });
  async function open() {
    await press(
      legacy
        ? "Vector Studio"
        : editor
          ? "Pyrakmon"
          : curve
            ? "Pyrakmon · Linked curves"
            : "Vector Studio Svelte Check",
    );
    await heading.waitFor({ timeout: 30000 });
  }
  await open();
  async function remount() {
    await navigate("#/settings");
    await heading.waitFor({ state: "detached" });
    await open();
    assert.equal(await heading.count(), 1);
  }
  async function undoFromKeyboard(stage, paths, initial, edited) {
    await stage.evaluate((element) => element.focus());
    // Observe after Hermes' window-capture dispatcher but before the editor.
    await page.evaluate(() => {
      window.pyrakmonUndoChordClaimed = null;
      addEventListener(
        "keydown",
        function observe(event) {
          if (event.key.toLowerCase() !== "z" || !event.ctrlKey) return;
          window.pyrakmonUndoChordClaimed = event.defaultPrevented;
          removeEventListener("keydown", observe, true);
        },
        true,
      );
    });
    await page.keyboard.press("Control+z");
    const claimed = await page.evaluate(() => window.pyrakmonUndoChordClaimed);
    assert.equal(
      typeof claimed,
      "boolean",
      "Ctrl+Z keydown reached the renderer",
    );
    assert.deepEqual(await paths(), claimed ? edited : initial);
    if (!claimed) {
      await page.keyboard.press("w");
      await page.keyboard.press("Shift+ArrowRight");
      assert.deepEqual(await paths(), edited);
    }
    await page.keyboard.press("z");
    assert.deepEqual(await paths(), initial);
    return claimed;
  }
  if (editor || legacy) {
    const stage = heading;
    if (editor) {
      await press("Keyboard shortcuts");
      assert.equal(
        await page.locator(".guide kbd").filter({ hasText: /^Z$/ }).count(),
        1,
        "native Guide advertises editor-local Undo",
      );
      await press("Close guide");
    }
    await stage.evaluate((element) => element.focus());
    const petals = stage.locator(
      "[data-vs-mandala] > g > g > path:first-child",
    );
    const paths = () =>
      petals.evaluateAll((nodes) =>
        nodes.map((node) => node.getAttribute("d")),
      );
    const initial = await paths();
    assert.equal(initial.length, 12);
    await page.keyboard.press("t");
    await press("Edit seed");
    await page.keyboard.press("2");
    await page.keyboard.press("Shift+w");
    await page.keyboard.press("w");
    await page.keyboard.press("Shift+ArrowRight");
    const edited = await paths();
    assert.notEqual(edited[0], initial[0]);
    assert.ok(edited.every((path) => path === edited[0]));
    if (legacy) {
      const claimed = await undoFromKeyboard(stage, paths, initial, edited);
      console.log(
        `PASS: native legacy linked geometry/undo; Ctrl+Z ${claimed ? "claimed by Hermes" : "delivered to editor"}`,
      );
    } else {
      const cdp = await context.newCDPSession(page);
      const downloads = join(root, "downloads");
      await mkdir(downloads);
      await cdp.send("Page.setDownloadBehavior", {
        behavior: "allow",
        downloadPath: downloads,
      });
      await press("Export SVG copy");
      let exported;
      for (let i = 0; i < 80 && !exported; i++) {
        try {
          exported = await readFile(
            join(downloads, "rosette-edited.svg"),
            "utf8",
          );
        } catch (error) {
          if (error.code !== "ENOENT") throw error;
          await delay(50);
        }
      }
      assert.ok(exported, "Hermes downloaded the SVG copy");
      assert.match(exported, /width="120mm"/);
      assert.match(exported, /viewBox="0 0 120 120"/);
      assert.ok(exported.includes(edited[0]));
      assert.doesNotMatch(exported, /data-vs-|data-pyrakmon-/);
      const claimed = await undoFromKeyboard(stage, paths, initial, edited);
      console.log(
        `Native Ctrl+Z ${claimed ? "claimed by Hermes (Z is editor Undo)" : "delivered to editor"}`,
      );
      const exportedPath = join(downloads, "rosette-edited.svg");
      await page
        .locator('input[type="file"][accept*=".svg"]')
        .setInputFiles(exportedPath);
      await page
        .locator(".document summary")
        .getByText("rosette-edited.svg", { exact: true })
        .waitFor();
      assert.equal(
        await stage.locator(".paper svg").getAttribute("viewBox"),
        "0 0 120 120",
      );
      assert.equal(await petals.count(), 0);
      const reopenedPaths = await stage
        .locator(".paper path")
        .evaluateAll((nodes) => nodes.map((node) => node.getAttribute("d")));
      assert.ok(reopenedPaths.includes(edited[0]));
      assert.equal(await readFile(exportedPath, "utf8"), exported);
      await press("Samples");
      await press("Laser tag sample");
      assert.equal(await petals.count(), 0);

      // Hermes must leave the focused canvas its editing keys and clipboard.
      const markup = () =>
        stage.locator(".paper > svg").evaluate((svg) => {
          // The renderer reuses nodes, so root attribute order can differ.
          const root = Array.from(
            svg.attributes,
            (a) => `${a.name}=${a.value}`,
          );
          return `${root.sort().join(" ")}\n${svg.innerHTML}`;
        });
      const count = () => stage.locator(".paper > svg > *").count();
      const tag = await markup(),
        shapes = await count();
      await stage.evaluate((element) => element.focus());
      await page.keyboard.press("Control+a");
      await page.keyboard.press("ArrowRight");
      assert.notEqual(await markup(), tag, "nudge");
      await page.keyboard.press("z");
      assert.equal(await markup(), tag);
      await page.keyboard.press("Control+c");
      await page.keyboard.press("Control+v");
      await page.waitForFunction(
        (expected) =>
          document.querySelector("[data-pyrakmon-canvas] .paper > svg")
            .childElementCount > expected,
        shapes,
        { timeout: 5000 },
      );
      // Hermes denies installed fonts, so text must work from a font file.
      await stage.evaluate((element) => element.focus());
      await page.keyboard.press("Shift+T");
      await page
        .locator('dialog[aria-label="Add text"] input[type="file"]')
        .setInputFiles(
          fileURLToPath(
            new URL(
              "../../node_modules/@fontsource/inter/files/inter-latin-400-normal.woff",
              import.meta.url,
            ),
          ),
        );
      await page.keyboard.type("Tag");
      await page
        .locator('dialog[aria-label="Add text"] button:enabled', {
          hasText: "Add to drawing",
        })
        .click({ timeout: 10000 });
      await stage.locator('.paper [id$=":Tag"]').waitFor({ state: "attached" });
      // Foreign SVG needs the style frame, which the host's CSP must allow.
      await stage.evaluate((element) => {
        const data = new DataTransfer();
        data.setData(
          "text/plain",
          `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120"><style>@layer a{.k{fill:red}} .k{stroke:oklch(60% .2 30);stroke-width:calc(1px + 1px)}</style><defs><linearGradient id="g"><stop stop-color="#123456"/></linearGradient></defs><rect id="styled" class="k" width="9" height="9"/><rect id="inline" style="fill:url(#g);width:7px;height:5px"/></svg>`,
        );
        element.focus();
        element.dispatchEvent(
          new ClipboardEvent("paste", {
            bubbles: true,
            cancelable: true,
            clipboardData: data,
          }),
        );
      });
      await stage
        .locator('.paper [id$=":styled"]')
        .waitFor({ state: "attached" });
      assert.deepEqual(
        await stage.evaluate((element) => {
          const read = (id, ...names) =>
            names.map((name) =>
              element.querySelector(`.paper [id$=":${id}"]`).getAttribute(name),
            );
          return [
            ...read("styled", "fill", "stroke-width"),
            ...read("inline", "width", "height", "fill"),
          ];
        }),
        ["#ff0000", "2", "7", "5", "url(#gradient)"],
        "style sheets and inline styles resolve inside Hermes",
      );
      const pasted = await markup();
      await page.keyboard.press("Control+s");
      let project;
      for (let i = 0; i < 80 && !project; i++) {
        project = (await readdir(downloads)).find((name) =>
          name.endsWith(".pyrakmon.json"),
        );
        if (!project) await delay(50);
      }
      assert.ok(project, "Ctrl+S saves the project");

      await remount();
      assert.equal(await markup(), pasted, "route change keeps the artwork");
      await page.reload();
      // The host keeps the hash but shows its start screen; enter the route again.
      await navigate("#/settings");
      await open();
      assert.equal(await markup(), pasted, "window reload keeps the artwork");
      assert.deepEqual(errors, []);
      console.log(
        "PASS: native isolated Hermes integrated route, linked keyboard edit, physical SVG download/reopen, Undo, nudge, clipboard, text from a font file, styled SVG import, project save, and recovery across remount and reload",
      );
    }
  } else if (curve) {
    const petals = page.locator("[data-linked-petal]");
    const paths = () =>
      petals.evaluateAll((nodes) =>
        nodes.map((node) => node.getAttribute("d")),
      );
    const start = await paths();
    assert.equal(start.length, 12);
    const handle = page.locator("[data-curve-handle]");
    async function nudge(key) {
      await handle.evaluate((element) => element.focus());
      await page.keyboard.press(key);
    }
    await nudge("ArrowRight");
    const edited = await paths();
    assert.notEqual(edited[0], start[0]);
    assert.ok(edited.every((path) => path === edited[0]));
    await press("Undo");
    assert.deepEqual(await paths(), start);
    await nudge("ArrowDown");
    assert.notDeepEqual(await paths(), start);
    await remount();
    assert.deepEqual(await paths(), start);
    console.log(
      "PASS: native Hermes linked curve edit, undo, and route remount",
    );
  } else {
    const circle = page.locator('svg[aria-label="Sample artwork"] circle');
    assert.equal(
      await heading.evaluate((h) => getComputedStyle(h.parentElement).display),
      "grid",
    );
    const initial = await circle.getAttribute("cx");
    await press("Move right");
    assert.equal(await circle.getAttribute("cx"), "40");
    await press("Undo");
    assert.equal(await circle.getAttribute("cx"), initial);
    await press("Move right");
    await remount();
    assert.equal(await circle.getAttribute("cx"), initial);
    console.log(
      "PASS: Hermes disk loader, Svelte styles, SVG edit/undo, and navigation remount in isolated Electron",
    );
  }
} catch (error) {
  const page = browser
    ?.contexts()[0]
    ?.pages()
    .find((candidate) => /\/index\.html(?:$|[?#])/.test(candidate.url()));
  if (page)
    console.error(
      await page.evaluate(() => ({
        hash: location.hash,
        notification: document.body.innerText
          .split("\n")
          .filter((line) => /plugin|svelte|unsupported/i.test(line))
          .slice(0, 15),
      })),
    );
  throw error;
} finally {
  await browser?.close();
  if (app?.pid && app.exitCode === null && app.signalCode === null) {
    const exited = once(app, "exit");
    app.kill();
    await exited;
  }
  await rm(root, { recursive: true, force: true, maxRetries: 3 });
}
