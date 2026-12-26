import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdir, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { pathToFileURL } from "node:url";
import { svelte } from "@sveltejs/vite-plugin-svelte";
import { build } from "vite";
import { svgCore } from "../scripts/svg-core.mjs";

const output = await build({
  configFile: false,
  plugins: [svelte(), svgCore()],
  build: {
    write: false,
    rolldownOptions: { input: "tests/svelte-files-entry.ts" },
  },
});
async function waitFor(get, label) {
  for (let i = 0; i < 80; i++) {
    const value = await get();
    if (value) return value;
    await delay(50);
  }
  throw Error(`Timed out: ${label}`);
}
async function readOrMissing(path) {
  try {
    return await readFile(path, "utf8");
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
}

const dir = await mkdtemp(join(tmpdir(), "svelte-files-"));
let chrome, socket;
try {
  const page = join(dir, "fixture.html");
  const profile = join(dir, "profile");
  const downloads = join(dir, "downloads");
  await mkdir(downloads);
  const script = output.output
    .find((item) => item.type === "chunk")
    .code.replace(/<\/script/gi, "<\\/script");
  const css = output.output
    .filter((item) => item.fileName.endsWith(".css"))
    .map((item) => item.source)
    .join("\n");
  await Bun.write(
    page,
    `<!doctype html><meta charset="utf-8"><style>${css}</style><main></main><pre id="result">FAIL: not run</pre><script type="module">${script}</script>`,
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
    { stdout: "ignore", stderr: "ignore", timeout: 25_000 },
  );
  const portFile = await waitFor(
    () => readOrMissing(join(profile, "DevToolsActivePort")),
    "DevTools port",
  );
  const targets = await (
    await fetch(`http://127.0.0.1:${portFile.split("\n")[0]}/json/list`)
  ).json();
  socket = new WebSocket(
    targets.find((target) => target.type === "page").webSocketDebuggerUrl,
  );
  await once(socket, "open");
  let id = 0;
  const pending = new Map();
  socket.addEventListener("message", (event) => {
    const response = JSON.parse(event.data);
    pending.get(response.id)?.(response);
  });
  socket.addEventListener("close", () => {
    for (const resolve of pending.values())
      resolve({ error: { message: "DevTools disconnected" } });
  });
  async function send(method, params = {}) {
    const key = ++id;
    const response = await new Promise((resolve) => {
      pending.set(key, resolve);
      socket.send(JSON.stringify({ id: key, method, params }));
    }).finally(() => pending.delete(key));
    if (response.error) throw Error(response.error.message);
    return response.result;
  }
  async function run(expression) {
    const response = await send("Runtime.evaluate", {
      expression,
      returnByValue: true,
    });
    if (response.exceptionDetails)
      throw Error(
        response.exceptionDetails.exception?.description ??
          response.exceptionDetails.text,
      );
    return response.result.value;
  }
  await send("Page.navigate", { url: pathToFileURL(page).href });
  const result = await waitFor(async () => {
    const text = await run('document.querySelector("#result")?.textContent');
    return text && text !== "FAIL: not run" && text;
  }, "browser fixture");
  assert.match(result, /^PASS:/);

  async function click(expression) {
    const [x, y] = await run(
      `(() => {const r = (${expression}).getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]})()`,
    );
    for (const type of ["mousePressed", "mouseReleased"]) {
      await send("Input.dispatchMouseEvent", {
        type,
        x,
        y,
        button: "left",
        clickCount: 1,
      });
    }
  }
  await click(
    'Array.from(document.querySelectorAll("button")).find(button => button.textContent.trim() === "Document size")',
  );
  assert.equal(
    await run(
      'document.querySelector("dialog[open]")?.getAttribute("aria-label")',
    ),
    "Document size",
  );
  for (const type of ["rawKeyDown", "keyUp"]) {
    await send("Input.dispatchKeyEvent", {
      type,
      key: "Escape",
      code: "Escape",
      windowsVirtualKeyCode: 27,
    });
  }
  await waitFor(
    () =>
      run(
        'document.querySelector("dialog[open]") === null && document.activeElement.textContent.trim() === "Document size"',
      ),
    "Escape closes modal and restores command focus",
  );

  const openDialog = 'document.querySelector("dialog[open]")';
  const button = (label, within = "document") =>
    `Array.from((${within}).querySelectorAll('button')).find(b => b.textContent.trim() === ${JSON.stringify(label)} || b.getAttribute('aria-label') === ${JSON.stringify(label)})`;
  async function pressEscape() {
    for (const type of ["rawKeyDown", "keyUp"]) {
      await send("Input.dispatchKeyEvent", {
        type,
        key: "Escape",
        code: "Escape",
        windowsVirtualKeyCode: 27,
      });
    }
  }
  const layoutFailures = [];
  const screenshots = process.env.PYRAKMON_FILE_SCREENSHOTS;
  if (screenshots) await mkdir(screenshots, { recursive: true });
  for (const [width, height] of [
    [360, 640],
    [1280, 800],
  ]) {
    await send("Emulation.setDeviceMetricsOverride", {
      width,
      height,
      deviceScaleFactor: 1,
      mobile: false,
    });
    for (const [command, label] of [
      ["Document size", "Document size"],
      ["Laser Prep", "Laser Prep"],
      ["Export SVG copy", "Laser preflight"],
    ]) {
      await click(button(command));
      await waitFor(
        () =>
          run(
            `${openDialog}?.getAttribute('aria-label') === ${JSON.stringify(label)}`,
          ),
        label,
      );
      if (label === "Laser Prep") {
        // The workflow regression above intentionally leaves a custom invalid bed.
        await run(`(() => {
          const preset = ${openDialog}.querySelector('select');
          preset.value = 'falcon';
          preset.dispatchEvent(new Event('change', { bubbles: true }));
        })()`);
        await click(button("Example", openDialog));
        assert.match(
          await run(`document.querySelector('[data-job-status]').textContent`),
          /Illustrative path/,
        );
        await run(`(() => {
          const input = document.querySelector('[aria-label="G-code file"]');
          const files = new DataTransfer();
          files.items.add(new File(['G21 G90\\nG1 X2'], 'long'.repeat(45) + '.gc'));
          input.files = files.files;
          input.dispatchEvent(new Event('change', { bubbles: true }));
        })()`);
        await waitFor(
          () =>
            run(
              `document.querySelector('[data-job-status]').textContent.includes('longlonglong')`,
            ),
          "long job filename",
        );
      }
      if (screenshots) {
        const { data } = await send("Page.captureScreenshot", {
          format: "png",
        });
        await Bun.write(
          join(
            screenshots,
            `${width}-${label.toLowerCase().replaceAll(" ", "-")}.png`,
          ),
          Buffer.from(data, "base64"),
        );
      }
      const metrics = await run(`(() => {
        const dialog = ${openDialog};
        const box = dialog.getBoundingClientRect();
        const control = dialog.querySelector('select, button');
        const header = dialog.querySelector('header');
        const before = header.getBoundingClientRect().top;
        const scroller = Array.from(dialog.querySelectorAll('*')).find(e =>
          /auto|scroll/.test(getComputedStyle(e).overflowY) && e.scrollHeight > e.clientHeight
        ) ?? dialog;
        scroller.scrollTop = scroller.scrollHeight;
        const after = header.getBoundingClientRect().top;
        const overflowing = [dialog, ...dialog.querySelectorAll('header, p, section')].filter(e => e.scrollWidth > e.clientWidth + 1).map(e => e.textContent.trim().slice(0, 40));
        return {
          left: box.left, right: box.right, height: box.height,
          overflowing, headerShift: Math.round(after - before),
          scrollOffset: scroller.scrollTop,
          colorScheme: getComputedStyle(control).colorScheme,
        };
      })()`);
      console.log(`${width}×${height} ${label}: ${JSON.stringify(metrics)}`);
      if (
        metrics.left < 8 ||
        metrics.right > width - 8 ||
        metrics.height > height - 16 ||
        metrics.overflowing.length ||
        metrics.headerShift ||
        (width === 360 && label === "Laser Prep" && !metrics.scrollOffset) ||
        metrics.colorScheme !== "dark"
      ) {
        layoutFailures.push(`${width}×${height} ${label}`);
      }
      if (label === "Laser Prep" && !metrics.headerShift) {
        await click(button("Close", openDialog));
      } else {
        await pressEscape();
      }
      assert.equal(
        await run(
          `${openDialog} === null && document.activeElement === ${button(command)}`,
        ),
        true,
        `${label} closes and restores command focus`,
      );
    }
  }
  assert.deepEqual(
    layoutFailures,
    [],
    "dialogs retain viewport gutters, readable dark controls and a visible close action when scrolled",
  );

  await send("Browser.setDownloadBehavior", {
    behavior: "allow",
    downloadPath: downloads,
  });
  await click('document.querySelector("#download-copy")');
  const downloaded = await waitFor(
    () => readOrMissing(join(downloads, "nested-edited.svg")),
    "SVG copy download",
  );
  assert.match(downloaded, /width="40mm" height="3cm" viewBox="-5 0 40 30"/);
  assert.match(downloaded, /<path d="M1 2 L3 4"/);
  console.log(`${result}; native keyboard focus and browser download`);
} finally {
  socket?.close();
  if (chrome) {
    chrome.kill();
    await chrome.exited;
  }
  await rm(dir, { recursive: true, force: true, maxRetries: 3 });
}
