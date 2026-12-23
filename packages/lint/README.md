# `@lubusin/frappe-lint`

Shared Semgrep (`frappe/semgrep-rules`) and safe `pip-audit` linter for Frappe apps.

Requires `git`, `semgrep`, and optionally `pip-audit` to be available on `PATH`.

## Usage

### Lint a remote repository across branches

```ts
import { lintRepository } from "@lubusin/frappe-lint";

const result = lintRepository({
  repoUrl: "https://github.com/frappe/crm.git",
  branches: ["main", "develop"],
  reportPath: "linter_report.md",
});

if (!result.passed) {
  process.exitCode = 1;
}
```

### Lint a local checkout

```ts
import { cloneSemgrepRules, lintDirectory } from "@lubusin/frappe-lint";

const rulesDir = cloneSemgrepRules("/tmp/semgrep-rules");
const result = lintDirectory(".", { rulesDir, branch: "main" });
```
