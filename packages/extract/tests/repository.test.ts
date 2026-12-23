import assert from "node:assert/strict";
import test from "node:test";
import { parseRepoUrl } from "../src/index.js";

test("parses canonical GitHub repository URLs", () => {
  assert.deepEqual(parseRepoUrl("https://github.com/frappe/erpnext"), {
    owner: "frappe",
    repo: "erpnext",
  });
  assert.deepEqual(parseRepoUrl("https://github.com/frappe/frappe.git/"), {
    owner: "frappe",
    repo: "frappe",
  });
});

test("rejects non-repository and option-like URLs", () => {
  for (const url of [
    "file:///tmp/app",
    "https://example.com/frappe/erpnext",
    "https://github.com/frappe/erpnext/issues",
    "https://github.com/frappe/erpnext?tab=readme",
    "https://github.com/--upload-pack=touch%20/tmp/pwned/repo",
  ]) {
    assert.throws(() => parseRepoUrl(url), /Invalid GitHub URL/);
  }
});
