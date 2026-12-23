import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import {
  formatLintReport,
  formatPipAuditTable,
  formatSemgrepTable,
  getSafePipAuditArgs,
} from "../src/index.js";

test("audits only dependency inputs that do not require pip resolution", () => {
  const directory = fs.mkdtempSync(
    path.join(os.tmpdir(), "frappe-lint-audit-test-"),
  );
  try {
    fs.writeFileSync(
      path.join(directory, "requirements.txt"),
      "frappe==15.0.0\nrequests>=2\n",
    );
    assert.equal(getSafePipAuditArgs(directory), null);

    fs.writeFileSync(
      path.join(directory, "requirements.txt"),
      "frappe==15.0.0\nrequests==2.32.4\n",
    );
    assert.deepEqual(getSafePipAuditArgs(directory), [
      "--requirement",
      path.join(directory, "requirements.txt"),
      "--no-deps",
      "--disable-pip",
    ]);
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

test("formats semgrep findings and strips temporary rules prefix", () => {
  const output = formatSemgrepTable(
    JSON.stringify({
      results: [
        {
          path: "app/api.py",
          check_id: "tmp.semgrep-rules.rules.security.sql-injection",
          extra: { message: "Avoid raw SQL" },
          start: { line: 42 },
        },
      ],
    }),
  );
  assert.match(output, /`app\/api\.py`/);
  assert.match(output, /`security\.sql-injection`/);
  assert.match(output, /Avoid raw SQL/);
  assert.match(output, /\| 42 \|/);
});

test("formats pip-audit vulnerabilities and clean reports", () => {
  const table = formatPipAuditTable(
    JSON.stringify({
      dependencies: [
        {
          name: "requests",
          version: "2.25.0",
          vulns: [{ id: "GHSA-1234", fix_versions: ["2.32.4"] }],
        },
      ],
    }),
  );
  assert.match(table, /`requests`/);
  assert.match(table, /`GHSA-1234`/);
  assert.match(table, /`2\.32\.4`/);

  const report = formatLintReport([
    {
      branch: "main",
      passed: true,
      semgrepPassed: true,
      semgrepOutput: JSON.stringify({ results: [] }),
      pipAuditPassed: true,
      pipAuditSkipped: true,
      pipAuditOutput: "",
    },
  ]);
  assert.match(report, /#### Branch: `main`/);
  assert.match(report, /✅ Passed/);
  assert.match(report, /⏭️ Skipped/);
});
