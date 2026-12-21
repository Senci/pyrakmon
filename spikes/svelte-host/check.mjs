import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const output = fileURLToPath(
  new URL("../../build/svelte-host/", import.meta.url),
);
assert.deepEqual(
  readdirSync(join(output, "hermes")),
  ["plugin.js"],
  "Hermes gets just one JS file",
);
assert.deepEqual(
  readdirSync(join(output, "browser")),
  ["index.html"],
  "preview has no sibling assets",
);
const profile = mkdtempSync(join(tmpdir(), "vector-svelte-"));
try {
  const result = spawnSync(
    "chromium",
    [
      "--headless",
      "--disable-gpu",
      `--user-data-dir=${profile}`,
      "--virtual-time-budget=1500",
      "--dump-dom",
      new URL(
        "../../build/svelte-host/browser/index.html?check",
        import.meta.url,
      ).href,
    ],
    { encoding: "utf8", timeout: 15000 },
  );
  assert.ifError(result.error);
  assert.equal(result.status, 0, result.stderr);
  assert.match(
    result.stdout,
    /data-check="pass"/,
    "SVG geometry changes and undoes, and the component unmounts",
  );
  console.log(
    "PASS: standalone SVG edit, undo, and unmount in Chromium; one artifact per host",
  );
} finally {
  rmSync(profile, { recursive: true, force: true, maxRetries: 3 });
}
