import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { verifiedNotices } from "../scripts/cmyk/assemble.mjs";

const digest = (bytes, encoding = "hex") =>
  createHash("sha256").update(bytes).digest(encoding);

export async function checkCmyk({
  target,
  canvas,
  dir,
  downloads,
  send,
  run,
  waitFor,
  click,
  selector,
  button,
  key,
  files,
  open,
  attr,
  downloaded,
  screen,
  showColor,
  storedRecent,
  externalRequests,
}) {
  const oracle = await readFile(process.env.PYRAKMON_CMYK_ORACLE);
  assert.equal(
    digest(oracle),
    "b7d2180db05c0d2c1907ba8c6a4004e501c6a0260dba97f37e6b24bc37fd13ce",
  );
  const { vectors } = JSON.parse(oracle);
  assert.equal(vectors.length, 28);
  const local = process.env.PYRAKMON_CMYK_TEST_DIR;
  const profileNames = [...new Set(vectors.map((row) => row.profile))];
  const html = await readFile(new URL(target), "utf8");
  const plugin = await readFile("build/pyrakmon/hermes/plugin.js", "utf8");
  const base64 = (
    await readFile("src/swatches/cmyk/lcms-base64.txt", "utf8")
  ).trim();
  const notices = verifiedNotices().replaceAll("*/", "* /");
  // Rolldown normalizes comment whitespace; compare every non-whitespace token.
  const normalize = (value) => value.trim().replace(/\s+/g, " ");
  for (const artifact of [html, plugin]) {
    assert.ok(
      normalize(artifact).includes(normalize(notices)),
      "all linked-code notices retained",
    );
    assert.equal(
      artifact.split(base64).length,
      2,
      "exactly one audited WASM payload",
    );
    for (const name of profileNames) {
      const profile = await readFile(join(local, name));
      assert.equal(
        digest(profile),
        vectors.find((row) => row.profile === name).sha256,
      );
      assert.ok(!Buffer.from(artifact).includes(profile));
      assert.ok(!artifact.includes(profile.toString("base64")));
    }
  }
  const sameSize = join(dir, "wrong-under-matching-name", profileNames[0]);
  // Deliberately keep size and basename identical without copying a profile.
  await mkdir(join(dir, "wrong-under-matching-name"));
  await writeFile(
    sameSize,
    Buffer.alloc((await readFile(join(local, profileNames[0]))).length),
  );
  const oversized = join(dir, "oversize.icc");
  await writeFile(oversized, Buffer.alloc(131073));
  const markup =
    '<svg xmlns="http://www.w3.org/2000/svg" width="84mm" height="6cm" viewBox="-20 10 140 100"><rect id="proof" x="-10" y="28" width="16" height="14" fill="#fedcba" stroke="#087650" stroke-opacity=".75"/><rect id="other" x="35" y="30" width="20" height="12" fill="#abc123"/></svg>';
  const summary = "summary";
  const summaryButton = `Array.from(document.querySelectorAll('${summary}')).find(e => e.textContent.trim() === 'CMYK display conversion')`;
  const form =
    "details:has(> summary):has(input[placeholder='C M Y K · 0–100'])";
  const panel = selector(form);
  const input = (query) => `${panel}?.querySelector(${JSON.stringify(query)})`;
  const convertButton = button("Convert to display sRGB");
  const resultQuery = '[aria-label="Last CMYK conversion"]';
  const result = selector(resultQuery);
  const apply = (label) => button(`Apply CMYK result to ${label}`);
  const status = (pattern) =>
    waitFor(
      () =>
        run(
          `${input('[role="status"]')}?.textContent.includes(${JSON.stringify(pattern)})`,
        ),
      pattern,
    );
  const compact = async (label) => {
    if (await run(`!!${button(label)}`)) await click(button(label));
  };
  const pickLayer = async (id) => {
    await compact("Open left sidebar");
    await click(selector(`.layers [title="${id}"]`));
    await showColor();
  };
  const showPanel = async () => {
    await click(summaryButton);
    await waitFor(
      () =>
        run(
          `!!${convertButton} && !${convertButton}.disabled && !${convertButton}.closest('fieldset').disabled`,
        ),
      "local CMYK ready",
    );
  };
  const options = async (index, address) => {
    await run(`${panel}.querySelectorAll('select')[${address}].focus()`);
    await key("Home", 36);
    for (let i = 0; i <= index; i++) await key("ArrowDown", 40);
  };
  const fileInput = 'details input[accept=".icc,.icm"]';
  const cm = async (value) => {
    await click(input('input[type="text"]'));
    await key("a", 65, 2);
    await send("Input.insertText", { text: value });
  };
  const download = async (name, keep = false) => {
    await click(button("Export SVG copy"));
    const svg = await downloaded(name);
    if (!keep) await rm(join(downloads, name));
    return svg;
  };
  const sessionLocal = () => run("Object.values(localStorage).join(' ')");
  await send("Network.emulateNetworkConditions", {
    offline: true,
    latency: 0,
    downloadThroughput: 0,
    uploadThroughput: 0,
  });

  for (const width of [400, 1280]) {
    const stem = `physical-${width}`;
    await send("Emulation.setDeviceMetricsOverride", {
      width,
      height: 760,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await send("Page.navigate", { url: target });
    await waitFor(() => run(`!!${selector(canvas)}`), "CMYK editor mounts");
    await compact("Close guide");
    const source = join(dir, `${stem}.svg`);
    await writeFile(source, markup);
    await open(source);
    await pickLayer("proof");
    const name = `${stem}-edited.svg`;
    const before = await download(name);
    const recent = await storedRecent();
    assert.equal(
      await run(`!!${summaryButton} && !${convertButton}`),
      true,
      "opt-in starts closed",
    );
    await showPanel();
    assert.deepEqual(
      await run(
        `Array.from(${panel}.querySelectorAll('select,input')).map(e => e.value)`,
      ),
      ["", "", "", ""],
    );
    await cm("0 0 0 0");
    await click(convertButton);
    await status("Select a supported profile identity");
    await options(0, 0);
    await click(convertButton);
    await status("Select a supported rendering intent");
    await options(0, 1);
    await click(convertButton);
    await status("Select a local ICC profile file");
    assert.equal(await run(`!!${result}`), false);
    let maxError = 0;
    for (const [profileIndex, profile] of profileNames.entries()) {
      await options(profileIndex, 0);
      await files(fileInput, join(local, profile));
      for (const intent of [0, 1]) {
        await options(intent, 1);
        for (const row of vectors.filter(
          (v) => v.profile === profile && v.intent === intent,
        )) {
          await cm(row.cmyk_pct.join(" "));
          await click(convertButton);
          await status("Converted to display sRGB");
          const parsed = await run(
            `Array.from(${result}.querySelectorAll('strong,p')).map(n=>n.textContent)`,
          );
          const expected =
            "#" +
            row.srgb_255
              .map((v) => Math.round(v).toString(16).padStart(2, "0"))
              .join("");
          assert.equal(parsed[0], expected);
          assert.equal(parsed[1], `CMYK (%): ${row.cmyk_pct.join(" ")}`);
          assert.equal(
            parsed[2],
            `${row.profile} · ${intent === 0 ? "Perceptual" : "Media-relative colorimetric"}`,
          );
          assert.equal(parsed[3], `Profile SHA-256: ${row.sha256}`);
          const channels = parsed[4].split(": ")[1].split(", ").map(Number);
          assert.equal(channels.length, 3);
          const error = Math.max(
            ...channels.map((v, i) => Math.abs(v - row.srgb_255[i])),
          );
          assert.ok(
            error < 0.002,
            `${row.profile}/${intent}/${row.cmyk_pct}: ${error}`,
          );
          maxError = Math.max(maxError, error);
        }
      }
    }
    assert.deepEqual(
      await storedRecent(),
      recent,
      "preview does not promote recents",
    );
    assert.equal(await attr("fill"), "#fedcba");
    assert.equal(await attr("stroke"), "#087650");
    assert.equal(await run(`${button("Undo")}.disabled`), true);
    await screen(`cmyk-${width}-oracle`);

    const stale = async (label = "Fill") =>
      assert.equal(
        await run(`${apply(label)}.disabled`),
        true,
        `no stale ${label} apply`,
      );
    const fresh = async () => {
      await click(convertButton);
      await status("Converted to display sRGB");
    };
    await click(button("Stroke"));
    await stale("Stroke");
    await click(button("Fill"));
    await stale();
    await fresh();
    await cm("101 0 0 0");
    await stale();
    await click(convertButton);
    await status("Enter four CMYK percentages");
    await cm("100 0 0 0");
    await options(0, 0);
    await stale();
    await click(convertButton);
    await status("Unsupported or mismatched ICC profile bytes");
    await files(fileInput, sameSize);
    await click(convertButton);
    await status("Unsupported or mismatched ICC profile bytes");
    await stale();
    await screen(`cmyk-${width}-denied`);
    await files(fileInput, oversized);
    await click(convertButton);
    await status("ICC file size outside bounds");
    await files(fileInput, join(local, profileNames[0]));
    await fresh();
    await pickLayer("other");
    await stale();
    await pickLayer("proof");
    await stale();

    // Hold the real file read across an input change to exercise the async guard.
    await run(
      `(() => { const read = File.prototype.arrayBuffer; File.prototype.arrayBuffer = function () { File.prototype.arrayBuffer = read; return new Promise(resolve => { window.releaseIcc = () => resolve(read.call(this)); }); }; })()`,
    );
    await click(convertButton);
    await waitFor(() => run("!!window.releaseIcc"), "pending ICC read");
    await cm("30 10 20 40");
    await run("window.releaseIcc(); delete window.releaseIcc");
    await stale();
    await fresh();
    await click(button("None"));
    await stale();
    await click(button("Undo"));
    await stale();
    assert.equal(await download(name), before);

    await fresh();
    const fillHex = await run(`${result}.querySelector('strong').textContent`);
    await click(apply("Fill"));
    await status("Applied");
    assert.equal(await attr("fill"), fillHex);
    assert.equal(await attr("stroke"), "#087650");
    assert.equal((await storedRecent())[0], fillHex);
    await click(button("Undo"));
    assert.equal(
      await download(name),
      before,
      "one Undo restores literal SVG bytes",
    );
    await stale();
    await click(button("Stroke"));
    await fresh();
    await click(apply("Stroke"));
    assert.equal(await attr("stroke"), fillHex);
    assert.equal(await attr("stroke-opacity"), ".75");
    assert.equal(await attr("fill"), "#fedcba");
    await screen(`cmyk-${width}-applied`);
    await click(button("Editable project"));
    await click(button("Save project"));
    const project = await downloaded(`${stem}.pyrakmon.json`);
    assert.ok(project.includes(fillHex));
    for (const content of [project, await sessionLocal()])
      assert.doesNotMatch(content, /FOGRA|CMYK|e22b6867d931269c/i);
    await click(button("Close project"));
    const applied = await download(name, true);
    assert.match(applied, /width="84mm" height="6cm" viewBox="-20 10 140 100"/);
    assert.match(applied, /x="-10" y="28" width="16" height="14"/);
    assert.doesNotMatch(applied, /FOGRA|CMYK|data-pyrakmon/i);
    await open(join(downloads, name), true);
    await pickLayer("proof");
    assert.equal(await attr("stroke"), fillHex);
    assert.equal(await download(`${stem}-edited-edited.svg`), applied);
    if (!(await run(`!!${result}`))) await showPanel();
    assert.equal(
      await run(`${result}.querySelector('strong').textContent`),
      fillHex,
      "last provenance survives reopen in the same editor session",
    );
    await stale((await run(`!!${apply("Stroke")}`)) ? "Stroke" : "Fill");
    await screen(`cmyk-${width}-reopen`);
    console.log(
      `PASS CMYK Chromium ${width}×760 offline: 28 vectors, max error ${maxError}, denials, stale applies, Fill/Stroke, SVG Undo and reopen`,
    );
  }

  const script = html.match(/<script type="module">([\s\S]*)<\/script>/)[1];
  const policy = `default-src 'none'; script-src 'sha256-${digest(script, "base64")}'; style-src 'unsafe-inline'; connect-src 'none'; form-action 'none'`;
  const blocked = join(dir, "policy-blocks-wasm.html");
  await writeFile(
    blocked,
    html.replace(
      '<meta charset="utf-8">',
      `<meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${policy}">`,
    ),
  );
  await send("Page.navigate", { url: pathToFileURL(blocked).href });
  await waitFor(
    () => run(`!!${selector(canvas)}`),
    "editor mounts without WASM permission",
  );
  await compact("Close guide");
  await showColor();
  await click(summaryButton);
  await status("CMYK unavailable. Little CMS could not initialize");
  assert.equal(
    await run(`${convertButton}.closest('fieldset').disabled`),
    true,
  );
  assert.equal(await run(`${apply("Fill")}.disabled`), true);
  assert.equal(await run(`!!${result}`), false);
  await screen("cmyk-policy-blocked");
  assert.deepEqual(externalRequests, [], "no runtime HTTP(S) requests");
  console.log(
    "PASS CMYK artifacts: pinned payload, complete notices, no ICC profile, no requests, unchanged fail-closed CSP behavior",
  );
}
