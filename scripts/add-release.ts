/**
 * scripts/add-release.ts
 *
 * Extracts a frappe/marketplace-compatible release entry from a local checkout
 * or remote git branch using @lubusin/frappe-extract and appends it to
 * apps/<name>.json.
 *
 * Usage:
 *   npm run brewery:add-release -- <app-name> [--branch <branch>] [--channel stable|beta|nightly] [--dir <local-path>]
 */

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import {
  extractFrappeDependencies,
  extractInitVersion,
  extractPyprojectVersion,
  getCurrentBranch,
  getHeadCommit,
  getRemoteDefaultBranch,
  getRemoteTags,
  systemGitRunner,
} from "../packages/extract/src/index.js";
import type { AppRelease, AppReleaseManifest } from "../shared/types.js";
import { APPS_DIR, readAppsRegistry, readJson } from "./schema.js";
import { validateReleaseManifest } from "./validate.js";

const RELEASE_BRANCH_PATTERN = /^(?:main|master|version-\d+(?:\.\d+)?|v-?\d+(?:\.\d+)?)$/i;

/**
 * Determine candidate release branches for a Frappe app repository.
 * Includes `main`, `master`, `version-*`, `v-*` / `v*`, and any non-`develop`
 * branches declared in `install_branches`.
 */
export function getReleaseBranches(
  branchNames: string[],
  defaultBranch?: string,
  installBranches?: Record<string, string>,
): string[] {
  const candidates = new Set<string>();

  if (installBranches) {
    for (const [version, branch] of Object.entries(installBranches)) {
      if (version !== "develop" && branch && branch !== "develop") {
        candidates.add(branch);
      }
    }
  }

  for (const branch of branchNames) {
    if (RELEASE_BRANCH_PATTERN.test(branch)) {
      candidates.add(branch);
    }
  }

  if (defaultBranch && defaultBranch !== "develop") {
    candidates.add(defaultBranch);
  }

  if (candidates.size === 0 && defaultBranch) {
    candidates.add(defaultBranch);
  }

  return [...candidates];
}

const STABLE_SEMVER_TAG = /^v?(\d+)\.(\d+)\.(\d+)$/;

/**
 * Pick the highest stable semver tag (`v?major.minor.patch`) per major line.
 * Prerelease tags (`-alpha`, `-beta`, `-rc`, `-dev`) are ignored.
 */
export function selectLatestTagsByMajor(tags: string[]): string[] {
  const bestByMajor = new Map<
    number,
    { tag: string; major: number; minor: number; patch: number }
  >();

  for (const tag of tags) {
    const match = tag.trim().match(STABLE_SEMVER_TAG);
    if (!match) continue;
    const major = Number(match[1]);
    const minor = Number(match[2]);
    const patch = Number(match[3]);
    const prev = bestByMajor.get(major);
    if (
      !prev ||
      minor > prev.minor ||
      (minor === prev.minor && patch > prev.patch)
    ) {
      bestByMajor.set(major, { tag, major, minor, patch });
    }
  }

  return [...bestByMajor.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([, entry]) => entry.tag);
}

/**
 * Match a semver release tag to the most appropriate owning branch.
 */
export function matchBranchForTag(
  tag: string,
  branchNames: string[],
  defaultBranch?: string,
): string {
  const available = new Set(branchNames);
  const match = tag.trim().match(STABLE_SEMVER_TAG);
  if (match) {
    const major = match[1];
    for (const candidate of [`version-${major}`, `v-${major}`, `v${major}`]) {
      if (available.has(candidate)) return candidate;
    }
  }
  for (const fallback of ["main", "master", defaultBranch]) {
    if (fallback && fallback !== "develop" && (available.has(fallback) || fallback === defaultBranch)) {
      return fallback;
    }
  }
  return defaultBranch || "main";
}

export interface ExtractReleaseOptions {
  appName: string;
  dir: string;
  branch?: string;
  channel?: "stable" | "beta" | "nightly";
  fallbackFrappeCore?: string;
}

export async function extractReleaseFromDirectory(
  options: ExtractReleaseOptions,
): Promise<AppRelease> {
  const { appName, dir, channel = "stable" } = options;

  const commit = await getHeadCommit(dir);
  if (!commit) {
    throw new Error(`Could not resolve HEAD commit SHA in ${dir}`);
  }

  const branch =
    options.branch || (await getCurrentBranch(dir)) || "main";

  const pyprojectPath = path.join(dir, "pyproject.toml");
  const pyproject = fs.existsSync(pyprojectPath)
    ? fs.readFileSync(pyprojectPath, "utf8")
    : "";

  let version = pyproject ? extractPyprojectVersion(pyproject) : null;
  if (!version) {
    const initPath = path.join(dir, appName, "__init__.py");
    if (fs.existsSync(initPath)) {
      version = extractInitVersion(fs.readFileSync(initPath, "utf8"));
    }
  }
  if (!version) {
    throw new Error(
      `Could not extract package version from pyproject.toml or ${appName}/__init__.py`,
    );
  }

  const { frappeCore, dependencies } = pyproject
    ? extractFrappeDependencies(pyproject)
    : { frappeCore: null, dependencies: {} };

  const resolvedFrappeCore = frappeCore ?? options.fallbackFrappeCore;
  if (!resolvedFrappeCore) {
    throw new Error(
      `Could not extract frappe_core constraint from [tool.bench.frappe-dependencies]`,
    );
  }

  const release: AppRelease = {
    version,
    branch,
    commit,
    frappe_core: resolvedFrappeCore,
    ...(Object.keys(dependencies).length > 0 ? { dependencies } : {}),
    channel,
  };

  return release;
}

export async function appendReleaseToManifest(
  appName: string,
  release: AppRelease,
  options: { replaceSameVersionBranch?: boolean } = {},
): Promise<{ added: boolean; manifestPath: string }> {
  const manifestPath = path.join(APPS_DIR, `${appName}.json`);
  const manifest: AppReleaseManifest = fs.existsSync(manifestPath)
    ? (readJson(manifestPath) as AppReleaseManifest)
    : { name: appName, releases: [] };

  const exactMatch = manifest.releases.some(
    (entry) =>
      entry.version === release.version && entry.commit === release.commit,
  );
  if (exactMatch) {
    return { added: false, manifestPath };
  }

  const sameVersionBranchIdx = manifest.releases.findIndex(
    (entry) =>
      entry.version === release.version && entry.branch === release.branch,
  );
  if (sameVersionBranchIdx >= 0) {
    if (!options.replaceSameVersionBranch) {
      return { added: false, manifestPath };
    }
    manifest.releases[sameVersionBranchIdx] = release;
  } else {
    manifest.releases.unshift(release);
  }

  const validation = validateReleaseManifest(manifest, appName);
  if (!validation.valid) {
    throw new Error(
      `Invalid release manifest for ${appName}:\n${validation.errors.join("\n")}`,
    );
  }

  fs.writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
  return { added: true, manifestPath };
}

export async function addReleaseFromRemote(options: {
  appName: string;
  repoUrl: string;
  /** Git branch or tag to check out */
  ref?: string;
  /** Branch name recorded in the manifest (defaults to `ref` or repo default) */
  branch?: string;
  channel?: "stable" | "beta" | "nightly";
  fallbackFrappeCore?: string;
  replaceSameVersionBranch?: boolean;
}): Promise<{ added: boolean; release: AppRelease }> {
  const ref =
    options.ref ||
    options.branch ||
    (await getRemoteDefaultBranch(options.repoUrl)) ||
    "main";
  const branch = options.branch || ref;
  const tmpDir = path.join(os.tmpdir(), `frappe-release-${randomUUID()}`);

  try {
    const cloneResult = await systemGitRunner(
      ["clone", "--depth", "1", "--branch", ref, "--", options.repoUrl, tmpDir],
      process.cwd(),
    );
    if (cloneResult.exitCode !== 0) {
      throw new Error(
        `Failed to clone ${options.repoUrl}@${ref}: ${cloneResult.stderr || cloneResult.stdout}`,
      );
    }

    const release = await extractReleaseFromDirectory({
      appName: options.appName,
      dir: tmpDir,
      branch,
      channel: options.channel,
      fallbackFrappeCore: options.fallbackFrappeCore,
    });

    const { added } = await appendReleaseToManifest(options.appName, release, {
      replaceSameVersionBranch: options.replaceSameVersionBranch,
    });
    return { added, release };
  } finally {
    if (fs.existsSync(tmpDir)) {
      await fs.promises.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
    }
  }
}

/**
 * Hybrid release sync: prefers latest stable semver git tag per major line
 * (immutable commit SHA), then falls back to branch HEAD for any uncovered
 * release branch (`main`, `master`, `version-*`, `v-*`, `install_branches`).
 */
export async function syncHybridReleasesForApp(options: {
  appName: string;
  repoUrl: string;
  branchNames: string[];
  defaultBranch?: string;
  installBranches?: Record<string, string>;
  fallbackFrappeCore?: string;
  skipBranches?: Set<string>;
}): Promise<{
  results: Array<{ source: "tag" | "branch"; ref: string; added: boolean; release: AppRelease }>;
  warnings: string[];
}> {
  const results: Array<{
    source: "tag" | "branch";
    ref: string;
    added: boolean;
    release: AppRelease;
  }> = [];
  const warnings: string[] = [];
  const coveredBranches = new Set<string>();

  // 1. Primary: latest stable semver tag per major line
  let tags: string[] = [];
  try {
    tags = selectLatestTagsByMajor(await getRemoteTags(options.repoUrl));
  } catch (err: any) {
    warnings.push(`could not list tags: ${err.message}`);
  }

  for (const tag of tags) {
    const branch = matchBranchForTag(
      tag,
      options.branchNames,
      options.defaultBranch,
    );
    try {
      const { added, release } = await addReleaseFromRemote({
        appName: options.appName,
        repoUrl: options.repoUrl,
        ref: tag,
        branch,
        channel: "stable",
        fallbackFrappeCore: options.fallbackFrappeCore,
        replaceSameVersionBranch: true,
      });
      coveredBranches.add(branch);
      results.push({ source: "tag", ref: tag, added, release });
    } catch (err: any) {
      warnings.push(`tag ${tag}: ${err.message}`);
    }
  }

  // 2. Fallback: branch HEAD for uncovered release branches
  const candidateBranches = getReleaseBranches(
    options.branchNames,
    options.defaultBranch,
    options.installBranches,
  ).filter(
    (branch) =>
      !coveredBranches.has(branch) && !options.skipBranches?.has(branch),
  );

  for (const branch of candidateBranches) {
    try {
      const { added, release } = await addReleaseFromRemote({
        appName: options.appName,
        repoUrl: options.repoUrl,
        ref: branch,
        branch,
        channel: branch === "develop" ? "nightly" : "stable",
        fallbackFrappeCore: options.fallbackFrappeCore,
      });
      results.push({ source: "branch", ref: branch, added, release });
    } catch (err: any) {
      warnings.push(`branch ${branch}: ${err.message}`);
    }
  }

  return { results, warnings };
}

function getFlagValue(args: string[], flag: string): string | undefined {
  const idx = args.indexOf(flag);
  if (idx === -1 || idx + 1 >= args.length) return undefined;
  return args[idx + 1];
}

async function main() {
  const args = process.argv.slice(2);
  const appName = args.find((arg) => !arg.startsWith("-"));
  if (!appName) {
    console.error(
      "Usage: npm run brewery:add-release -- <app-name> [--branch <branch>] [--channel stable|beta|nightly] [--dir <local-path>]",
    );
    process.exit(1);
  }

  const branch = getFlagValue(args, "--branch");
  const dir = getFlagValue(args, "--dir");
  const channel = (getFlagValue(args, "--channel") ?? "stable") as
    | "stable"
    | "beta"
    | "nightly";

  const app = readAppsRegistry().find((entry) => entry.name === appName);
  const fallbackFrappeCore = app?.min_frappe_version
    ? `>=${app.min_frappe_version}`
    : undefined;

  if (dir) {
    const release = await extractReleaseFromDirectory({
      appName,
      dir,
      branch,
      channel,
      fallbackFrappeCore,
    });
    const { added } = await appendReleaseToManifest(appName, release);
    console.log(
      added
        ? `✅ Added ${appName} ${release.version} (${release.commit.slice(0, 7)}) to apps/${appName}.json`
        : `→ ${appName} ${release.version} (${release.commit.slice(0, 7)}) already recorded`,
    );
    return;
  }

  if (!app?.repo) {
    throw new Error(
      `App "${appName}" not found in apps.json (or pass --dir <local-path>)`,
    );
  }

  const { added, release } = await addReleaseFromRemote({
    appName,
    repoUrl: app.repo,
    branch,
    channel,
    fallbackFrappeCore,
  });
  console.log(
    added
      ? `✅ Added ${appName} ${release.version} (${release.commit.slice(0, 7)}) to apps/${appName}.json`
      : `→ ${appName} ${release.version} (${release.commit.slice(0, 7)}) already recorded`,
  );
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    console.error("❌", err.message);
    process.exit(1);
  });
}
