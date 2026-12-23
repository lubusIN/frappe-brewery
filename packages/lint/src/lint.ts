import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { formatLintReport } from "./format.js";
import { getSafePipAuditArgs } from "./pip-audit.js";
import type {
  LintBranchResult,
  LintDirectoryOptions,
  LintRepositoryOptions,
  LintResult,
} from "./types.js";

const DEFAULT_RULES_REPO = "https://github.com/frappe/semgrep-rules.git";

/**
 * Shallow-clone the official `frappe/semgrep-rules` repository.
 */
export function cloneSemgrepRules(
  targetDir: string,
  rulesRepoUrl = DEFAULT_RULES_REPO,
): string {
  execFileSync("git", ["clone", "--depth", "1", rulesRepoUrl, targetDir], {
    stdio: "ignore",
  });
  return path.join(targetDir, "rules");
}

function resolveRulesPath(rulesDir: string): string {
  const nested = path.join(rulesDir, "rules");
  return fs.existsSync(nested) ? nested : rulesDir;
}

/**
 * Run Semgrep and safe `pip-audit` checks against an already checked-out
 * Frappe app directory.
 */
export function lintDirectory(
  projectDir: string,
  options: LintDirectoryOptions,
): LintBranchResult {
  const log = options.onLog ?? (() => {});
  const branch = options.branch ?? "";
  const rulesPath = resolveRulesPath(options.rulesDir);

  let semgrepOutput = "";
  let semgrepPassed = true;
  try {
    log("   Running semgrep...");
    semgrepOutput = execFileSync(
      "semgrep",
      [
        "scan",
        "--config",
        rulesPath,
        "--config",
        "r/python.lang.correctness",
        "--json",
        "--quiet",
        "--error",
      ],
      {
        cwd: projectDir,
        encoding: "utf-8",
        stdio: ["ignore", "pipe", "pipe"],
      },
    );
  } catch (err: unknown) {
    const e = err as { stdout?: string; stderr?: string; message?: string };
    semgrepOutput = e.stdout || e.stderr || e.message || "";
    semgrepPassed = false;
  }

  let pipAuditOutput = "";
  let pipAuditPassed = true;
  const pipAuditArgs = getSafePipAuditArgs(projectDir);
  const pipAuditSkipped = !pipAuditArgs;

  if (pipAuditArgs) {
    try {
      log("   Running pip-audit without dependency resolution...");
      pipAuditOutput = execFileSync(
        "pip-audit",
        ["--desc", "on", "--format", "json", ...pipAuditArgs],
        {
          cwd: projectDir,
          encoding: "utf-8",
          stdio: ["ignore", "pipe", "pipe"],
        },
      );
      pipAuditPassed = true;
    } catch (err: unknown) {
      const e = err as { stdout?: string; stderr?: string; message?: string };
      pipAuditOutput = e.stdout || e.stderr || e.message || "";
      const combined =
        `${e.stdout || ""}\n${e.stderr || ""}\n${e.message || ""}`.toLowerCase();
      if (combined.includes("no dependencies found")) {
        pipAuditPassed = true;
      } else {
        pipAuditPassed = false;
      }
    }
  }

  return {
    branch,
    passed: semgrepPassed && pipAuditPassed,
    semgrepPassed,
    semgrepOutput,
    pipAuditPassed,
    pipAuditSkipped,
    pipAuditOutput,
  };
}

/**
 * Clone one or more branches of a Frappe app repository and run Semgrep +
 * safe `pip-audit` checks on each branch.
 */
export function lintRepository(options: LintRepositoryOptions): LintResult {
  const log = options.onLog ?? console.log;
  const uniqueBranches = new Set<string>(options.branches ?? []);
  if (uniqueBranches.size === 0) {
    uniqueBranches.add("");
  }

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "frappe-linter-"));
  const branchResults: LintBranchResult[] = [];
  let overallFailed = false;

  try {
    let rulesDir = options.rulesDir;
    if (!rulesDir) {
      log("📥 Downloading Frappe semgrep rules...");
      const clonedRulesDir = path.join(tmpDir, "semgrep-rules");
      cloneSemgrepRules(clonedRulesDir);
      rulesDir = clonedRulesDir;
    }

    let branchIndex = 0;
    for (const branch of uniqueBranches) {
      const branchLabel = branch || "default branch";
      log(`\n⏳ Linting branch: ${branchLabel}`);
      const branchDir = path.join(tmpDir, `app-${branchIndex++}`);

      try {
        const cloneArgs = ["clone", "--depth", "1"];
        if (branch) cloneArgs.push("--branch", branch);
        cloneArgs.push("--", options.repoUrl, branchDir);
        execFileSync("git", cloneArgs, { stdio: "ignore" });
      } catch {
        console.error(`❌ Failed to clone branch ${branchLabel}`);
        branchResults.push({
          branch,
          passed: false,
          cloneFailed: true,
          semgrepPassed: false,
          semgrepOutput: "",
          pipAuditPassed: false,
          pipAuditSkipped: true,
          pipAuditOutput: "",
        });
        overallFailed = true;
        continue;
      }

      const result = lintDirectory(branchDir, {
        rulesDir,
        branch,
        onLog: log,
      });
      if (!result.passed) {
        overallFailed = true;
      }
      branchResults.push(result);
    }
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }

  const markdown = formatLintReport(branchResults);
  if (options.reportPath) {
    fs.writeFileSync(options.reportPath, markdown);
  }

  return {
    passed: !overallFailed,
    branches: branchResults,
    markdown,
  };
}
