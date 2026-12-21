import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
const preview = (...args) =>
  execFileSync(process.execPath, ["scripts/release-preview.mjs", ...args], {
    encoding: "utf8",
    stdio: "pipe",
  }).trim();
assert.equal(preview("none", "feat: integrate editor"), "1.0.0");
assert.equal(preview("1.2.3", "docs: guide", "chore: tidy"), "no release");
assert.equal(preview("1.2.3", "fix(svg): preserve units"), "1.2.4");
assert.equal(preview("1.2.3", "perf: draw faster"), "1.2.4");
assert.equal(preview("1.2.3", "fix: focus", "feat: add tool"), "1.3.0");
assert.equal(preview("1.2.3", "feat(io)!: replace format"), "2.0.0");
assert.equal(
  preview("1.2.3", "refactor: replace API\n\nBREAKING CHANGE: remove adapter"),
  "2.0.0",
);
assert.throws(() => preview("1.0.0-beta.1", "fix: typo"), /stable/);
console.log("PASS: local semantic-release preview");
