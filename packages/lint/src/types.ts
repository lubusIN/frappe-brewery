export interface LintBranchResult {
  /** Branch name (empty string or "default branch" when using repo default) */
  branch: string;
  /** True when clone, semgrep, and pip-audit all succeeded (or were safely skipped) */
  passed: boolean;
  /** True if git clone failed for this branch */
  cloneFailed?: boolean;
  semgrepPassed: boolean;
  semgrepOutput: string;
  pipAuditPassed: boolean;
  pipAuditSkipped: boolean;
  pipAuditOutput: string;
}

export interface LintResult {
  passed: boolean;
  branches: LintBranchResult[];
  /** Formatted Markdown report suitable for PR/issue comments */
  markdown: string;
}

export interface LintDirectoryOptions {
  /** Path to the cloned `frappe/semgrep-rules` repository (or its `rules/` directory) */
  rulesDir: string;
  /** Optional branch label used in the report */
  branch?: string;
  /** Optional progress logger */
  onLog?: (message: string) => void;
}

export interface LintRepositoryOptions {
  /** Git clone URL (e.g. https://github.com/owner/repo.git) */
  repoUrl: string;
  /** Branches to lint; empty/omitted lints the default branch */
  branches?: string[];
  /** Reuse an existing local clone of `frappe/semgrep-rules` */
  rulesDir?: string;
  /** If set, writes the formatted Markdown report to this file path */
  reportPath?: string;
  /** Optional progress logger */
  onLog?: (message: string) => void;
}
