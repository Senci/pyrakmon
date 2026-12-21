import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync as read, writeFileSync as write } from "node:fs";

const output = new URL("../../src/swatches/cmyk/", import.meta.url);
const digest = (bytes) => createHash("sha256").update(bytes).digest("hex");
const wasmHash =
  "fc4e8563649831474539ca4456c9c842283f4292997ab65376c81a2c4b1d24a7";
const noticeHash =
  "8afcd725f3518f4978b9d55d2beeab1c37d3ebb1e908855a618c09c060bbcd42";

function check(wasm, notices) {
  assert.equal(digest(wasm), wasmHash, "WASM must match the audited prototype");
  assert.equal(
    digest(notices),
    noticeHash,
    "Linked-code notices must match the audited inputs",
  );
  const module = new WebAssembly.Module(wasm);
  assert.deepEqual(WebAssembly.Module.imports(module), []);
  const { exports } = new WebAssembly.Instance(module);
  assert.equal(exports.memory.buffer.byteLength, 4194304);
  assert.throws(() => exports.memory.grow(1), RangeError);
  exports._initialize();
  assert.equal(exports.engine_version(), 2200);
}

export function verifiedNotices() {
  const base64 = read(new URL("lcms-base64.txt", output), "utf8");
  const notices = read(new URL("NOTICES.txt", output), "utf8");
  const wasm = Buffer.from(base64, "base64");
  assert.equal(
    base64,
    wasm.toString("base64") + "\n",
    "Noncanonical WASM embedding",
  );
  check(wasm, notices);
  return notices;
}

if (process.argv[2] === "--bundle-lcms") {
  const wasm = read(".local/lcms.wasm");
  const notices =
    [
      "lcms2-2.20/LICENSE",
      "wasi-libc.LICENSE",
      "wasi-LICENSE-APACHE-LLVM",
      "wasi-LICENSE-APACHE",
      "wasi-LICENSE-MIT",
      "cloudlibc.LICENSE",
      "fts.COPYING",
      "musl.COPYRIGHT",
      "llvm.LICENSE",
    ]
      .map((path) => `${path}\n${read(`.local/${path}`, "utf8")}`)
      .concat(
        `dlmalloc notice\n${read(".local/dlmalloc.c", "utf8").split("\n").slice(1, 5).join("\n")}`,
      )
      .join("\n\n") + "\n";
  check(wasm, notices);
  const base64 = wasm.toString("base64") + "\n";
  if (process.argv[3] === "--write") {
    write(new URL("lcms-base64.txt", output), base64);
    write(new URL("NOTICES.txt", output), notices);
  }
  assert.equal(read(new URL("lcms-base64.txt", output), "utf8"), base64);
  assert.equal(verifiedNotices(), notices);
  console.log(
    `Verified ${wasm.length} WASM bytes (${wasmHash}) and linked-code notices (${noticeHash}).`,
  );
}
