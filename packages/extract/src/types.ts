export interface GitResult {
  exitCode: number;
  stdout: string;
  stderr: string;
}

/**
 * Pluggable git command runner so callers can use system git (CLI/CI)
 * or bundled git such as dugite (Electron desktop apps).
 */
export type GitRunner = (args: string[], cwd: string) => Promise<GitResult>;

export type IconMode = "path" | "raw-url" | "embed" | "none";

export interface ParsedHooks {
  appName: string | null;
  title: string | null;
  description: string | null;
  license: string | null;
  requiredApps: string[];
  logo: string | null;
}

export interface BranchCompatibility {
  branch: string;
  versions: string[];
  source: "branch-name" | "dependency" | "ci" | "topic" | "fallback";
  score: number;
}

export interface RepoRef {
  owner: string;
  repo: string;
}

export interface ExtractedAppInfo {
  /** Python package name (snake_case), e.g. "frappe_crm" */
  name: string;
  /** URL-friendly slug (kebab-case), e.g. "frappe-crm" */
  slug: string;
  /** Human-readable app title */
  title: string;
  /** Short app description (from hooks.py, or optional fallback) */
  description: string;
  /** Detected license string if found */
  license: string | null;
  /** Required Frappe apps (always includes "frappe") */
  requiredApps: string[];
  /** Relative path to icon file inside the repo/directory, if found */
  iconPath: string | null;
  /** Formatted icon value according to `iconMode` (relative path, raw URL, or data URI) */
  icon: string | null;
  /** Detected git branch (default branch for remote, current branch for local) */
  branch: string;
  /** All remote branch names (when queried from git) */
  branches?: string[];
  /** Raw contents of hooks.py (for downstream consumers) */
  hooksContent: string;
  /** Raw contents of pyproject.toml if present */
  pyprojectContent: string | null;
}

export interface ExtractDirectoryOptions {
  fallbackName?: string;
  branch?: string;
  iconMode?: IconMode;
  /** Required only when iconMode is "raw-url" */
  repoRef?: RepoRef;
}

export interface ExtractGitOptions {
  /** Custom git command runner (defaults to system `git`) */
  git?: GitRunner;
  /** Icon output format. Defaults to "raw-url" for GitHub URLs, "path" otherwise. */
  iconMode?: IconMode;
  /** Optional custom working directory for git commands that do not inspect a checkout */
  cwd?: string;
  /** Optional callback to inspect the cloned directory before cleanup */
  onCheckout?: (dir: string, info: ExtractedAppInfo) => Promise<void> | void;
}

export interface ExtractLocalOptions {
  /** Custom git command runner (defaults to system `git`) */
  git?: GitRunner;
  /** Icon output format. Defaults to "path". */
  iconMode?: IconMode;
  /** Fallback branch name if git branch detection fails */
  defaultBranch?: string;
}

export interface GitHubFallbackMeta {
  description?: string | null;
  license?: string | null;
  homepage?: string | null;
  topics?: string[];
  defaultBranch?: string | null;
}

export type ReleaseChannel = "stable" | "beta" | "nightly";

export interface AppRelease {
  version: string;
  branch: string;
  commit: string;
  frappe_core: string;
  dependencies?: Record<string, string>;
  channel: ReleaseChannel;
}

export interface LatestReleaseRef {
  version: string;
  commit: string;
}

export interface DerivedCompatibility {
  frappeVersions: string[];
  minFrappeVersion: string;
  installBranches: Record<string, string>;
  frappeCoreByBranch: Record<string, string>;
  latestByBranch: Record<string, LatestReleaseRef>;
  requiredApps: string[];
}
