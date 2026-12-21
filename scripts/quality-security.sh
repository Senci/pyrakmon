#!/usr/bin/env bash
set -euo pipefail

# Scan the committed Bun lockfile directly. Trivy must be installed locally or on PATH.
if ! command -v trivy >/dev/null 2>&1; then
  echo 'Trivy is required for check:security (install the official Trivy CLI).' >&2
  exit 127
fi

# Trivy can exit successfully with no supported files. Require a populated Bun report.
trivy fs --scanners vuln --include-dev-deps --severity HIGH,CRITICAL \
  --list-all-pkgs --format json --exit-code 1 bun.lock | node --input-type=module -e '
import { readFileSync } from "node:fs";
const report = JSON.parse(readFileSync(0, "utf8"));
const result = report.Results?.find(r => r.Type === "bun" && r.Target === "bun.lock");
if (!result?.Packages?.length) throw Error("Trivy did not scan Bun packages");
const findings = result.Vulnerabilities ?? [];
console.log(`bun.lock: ${result.Packages.length} packages, ${findings.length} HIGH/CRITICAL`);
for (const v of findings) console.error(v.PkgName, v.InstalledVersion, v.Severity, v.VulnerabilityID, v.FixedVersion);
if (findings.length) process.exitCode = 1;
'
