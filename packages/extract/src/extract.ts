import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { randomUUID } from "node:crypto";
import {
  getCurrentBranch,
  getRemoteBranches,
  getRemoteDefaultBranch,
  systemGitRunner,
} from "./git.js";
import { findIconLocation, formatIcon } from "./icons.js";
import {
  detectLicenseFromText,
  extractPyprojectLicense,
  extractPyprojectName,
  extractRepoNameFromSource,
  normalizeLicense,
  parseHooks,
  toSlug,
  tryParseGitHubRepoUrl,
} from "./parse.js";
import type {
  ExtractDirectoryOptions,
  ExtractedAppInfo,
  ExtractGitOptions,
  ExtractLocalOptions,
} from "./types.js";

function readFirstExisting(dir: string, relativePaths: string[]): string | null {
  for (const rel of relativePaths) {
    const fullPath = path.join(dir, rel);
    if (fs.existsSync(fullPath)) {
      return fs.readFileSync(fullPath, "utf8");
    }
  }
  return null;
}

/**
 * Discover the Python package directory containing `hooks.py`.
 */
export function discoverAppName(
  dir: string,
  fallbackName: string,
  pyprojectContent: string | null,
): string {
  try {
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    for (const entry of entries) {
      if (
        entry.isDirectory() &&
        !entry.name.startsWith(".") &&
        fs.existsSync(path.join(dir, entry.name, "hooks.py"))
      ) {
        return entry.name;
      }
    }
  } catch {
    // Fall through to pyproject/fallback discovery
  }

  if (fs.existsSync(path.join(dir, "hooks.py")) && pyprojectContent) {
    const pyName = extractPyprojectName(pyprojectContent);
    if (pyName) {
      return pyName.replace(/-/g, "_");
    }
  }

  return fallbackName.replace(/-/g, "_");
}

function formatFallbackTitle(appName: string): string {
  return appName
    .replace(/_/g, " ")
    .replace(/-/g, " ")
    .replace(/\b\w/g, (letter) => letter.toUpperCase());
}

/**
 * Extract Frappe app metadata from an already-checked-out local directory.
 */
export function extractFromDirectory(
  dir: string,
  options: ExtractDirectoryOptions = {},
): ExtractedAppInfo {
  const fallbackName = options.fallbackName ?? path.basename(dir);
  const branch = options.branch || "main";
  const iconMode = options.iconMode ?? "path";

  const pyprojectContent = readFirstExisting(dir, ["pyproject.toml"]);
  const discoveredName = discoverAppName(dir, fallbackName, pyprojectContent);
  const hooksContent =
    readFirstExisting(dir, [`${discoveredName}/hooks.py`, "hooks.py"]) ?? "";

  const hooks = parseHooks(hooksContent, discoveredName);
  // Always prefer the real Python package directory containing hooks.py so
  // `bench install-app <name>` imports `<name>.hooks` reliably (e.g. `frappe/lms`
  // has `lms/hooks.py` even when `app_name = "frappe_lms"`).
  const hasPackageDir = fs.existsSync(path.join(dir, discoveredName, "hooks.py"));
  const canonicalName = hasPackageDir ? discoveredName : (hooks.appName || discoveredName);
  const slug = toSlug(canonicalName);
  const title = hooks.title || formatFallbackTitle(canonicalName);
  const description = hooks.description || "";

  // License precedence: hooks.py -> pyproject.toml -> LICENSE* file
  let license = normalizeLicense(hooks.license);
  if (!license && pyprojectContent) {
    license = normalizeLicense(extractPyprojectLicense(pyprojectContent));
  }
  if (!license) {
    const licenseContent = readFirstExisting(dir, [
      "LICENSE",
      "LICENSE.md",
      "LICENSE.txt",
      "license.txt",
    ]);
    if (licenseContent) {
      license = detectLicenseFromText(licenseContent);
    }
  }

  const iconLocation = findIconLocation(canonicalName, dir, hooksContent);
  const icon = formatIcon(iconLocation, dir, iconMode, {
    repoRef: options.repoRef,
    branch,
  });

  return {
    name: canonicalName,
    slug,
    title,
    description,
    license,
    requiredApps: hooks.requiredApps,
    iconPath: iconLocation,
    icon,
    branch,
    hooksContent,
    pyprojectContent,
  };
}

/**
 * Extract Frappe app metadata from a local directory, detecting the current git branch.
 */
export async function extractFromLocal(
  localPath: string,
  options: ExtractLocalOptions = {},
): Promise<ExtractedAppInfo> {
  if (!fs.existsSync(localPath)) {
    throw new Error(`Local path does not exist: ${localPath}`);
  }

  const git = options.git ?? systemGitRunner;
  let branch = options.defaultBranch || "main";
  try {
    const detected = await getCurrentBranch(localPath, git);
    if (detected) {
      branch = detected;
    }
  } catch {
    // Ignore git errors for non-git local directories
  }

  return extractFromDirectory(localPath, {
    fallbackName: path.basename(localPath),
    branch,
    iconMode: options.iconMode ?? "path",
  });
}

/**
 * Extract Frappe app metadata from a remote git repository (git-first, no API calls).
 */
export async function extractFromGit(
  repoUrl: string,
  options: ExtractGitOptions = {},
): Promise<ExtractedAppInfo> {
  const git = options.git ?? systemGitRunner;
  const cwd = options.cwd ?? process.cwd();
  const repoRef = tryParseGitHubRepoUrl(repoUrl) ?? undefined;
  const iconMode = options.iconMode ?? (repoRef ? "raw-url" : "path");
  const fallbackName = repoRef?.repo ?? extractRepoNameFromSource(repoUrl);

  const tmpDir = path.join(os.tmpdir(), `frappe-extract-${randomUUID()}`);

  try {
    let defaultBranch = await getRemoteDefaultBranch(repoUrl, git, cwd);

    let branches: string[] | undefined;
    try {
      branches = await getRemoteBranches(repoUrl, git, cwd);
    } catch {
      // Non-fatal: continue with clone
    }

    const cloneResult = await git(["clone", "--depth", "1", repoUrl, tmpDir], cwd);
    if (cloneResult.exitCode !== 0) {
      throw new Error(
        `Failed to clone repository ${repoUrl}:\n${cloneResult.stderr || cloneResult.stdout}`,
      );
    }

    if (!defaultBranch) {
      defaultBranch = await getCurrentBranch(tmpDir, git);
    }

    const info = extractFromDirectory(tmpDir, {
      fallbackName,
      branch: defaultBranch || "main",
      iconMode,
      repoRef,
    });
    if (branches) {
      info.branches = branches;
    }

    if (options.onCheckout) {
      await options.onCheckout(tmpDir, info);
    }

    return info;
  } finally {
    if (fs.existsSync(tmpDir)) {
      await fs.promises.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
    }
  }
}
