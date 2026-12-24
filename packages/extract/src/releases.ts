import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { randomUUID } from "node:crypto";
import {
  getMinFrappeVersion,
  parseFrappeDependencyVersions,
} from "./compat.js";
import {
  getCurrentBranch,
  getHeadCommit,
  getRemoteDefaultBranch,
  getRemoteTags,
  systemGitRunner,
} from "./git.js";
import {
  extractFrappeDependencies,
  extractInitVersion,
  extractPyprojectVersion,
} from "./parse.js";
import type {
  AppRelease,
  DerivedCompatibility,
  GitRunner,
  LatestReleaseRef,
  ReleaseChannel,
} from "./types.js";

const RELEASE_BRANCH_PATTERN = /^(?:main|master|version-\d+(?:\.\d+)?|v-?\d+(?:\.\d+)?)$/i;
const STABLE_SEMVER_TAG = /^v?(\d+)\.(\d+)\.(\d+)$/;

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
    if (
      fallback &&
      fallback !== "develop" &&
      (available.has(fallback) || fallback === defaultBranch)
    ) {
      return fallback;
    }
  }
  return defaultBranch || "main";
}

export interface ExtractReleaseDirectoryOptions {
  appName: string;
  dir: string;
  branch?: string;
  channel?: ReleaseChannel;
  fallbackFrappeCore?: string;
  git?: GitRunner;
}

/**
 * Extract a single marketplace-compatible release entry from a local checkout directory.
 */
export async function extractReleaseFromDirectory(
  options: ExtractReleaseDirectoryOptions,
): Promise<AppRelease> {
  const { appName, dir, channel = "stable", git = systemGitRunner } = options;

  const commit = await getHeadCommit(dir, git);
  if (!commit) {
    throw new Error(`Could not resolve HEAD commit SHA in ${dir}`);
  }

  const branch = options.branch || (await getCurrentBranch(dir, git)) || "main";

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

  return {
    version,
    branch,
    commit,
    frappe_core: resolvedFrappeCore,
    ...(Object.keys(dependencies).length > 0 ? { dependencies } : {}),
    channel,
  };
}

export interface ExtractReleaseRemoteOptions {
  appName: string;
  repoUrl: string;
  /** Git branch or tag to check out */
  ref?: string;
  /** Branch name recorded in the release entry (defaults to `ref` or repo default) */
  branch?: string;
  channel?: ReleaseChannel;
  fallbackFrappeCore?: string;
  git?: GitRunner;
  cwd?: string;
}

/**
 * Shallow-clone a single git ref (branch or tag) and extract its release entry.
 */
export async function extractReleaseFromRemote(
  options: ExtractReleaseRemoteOptions,
): Promise<AppRelease> {
  const git = options.git ?? systemGitRunner;
  const cwd = options.cwd ?? process.cwd();
  const ref =
    options.ref ||
    options.branch ||
    (await getRemoteDefaultBranch(options.repoUrl, git, cwd)) ||
    "main";
  const branch = options.branch || ref;
  const tmpDir = path.join(os.tmpdir(), `frappe-release-${randomUUID()}`);

  try {
    const cloneResult = await git(
      ["clone", "--depth", "1", "--branch", ref, "--", options.repoUrl, tmpDir],
      cwd,
    );
    if (cloneResult.exitCode !== 0) {
      throw new Error(
        `Failed to clone ${options.repoUrl}@${ref}: ${cloneResult.stderr || cloneResult.stdout}`,
      );
    }

    return await extractReleaseFromDirectory({
      appName: options.appName,
      dir: tmpDir,
      branch,
      channel: options.channel,
      fallbackFrappeCore: options.fallbackFrappeCore,
      git,
    });
  } finally {
    if (fs.existsSync(tmpDir)) {
      await fs.promises.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
    }
  }
}

export interface ExtractReleasesGitOptions {
  appName: string;
  repoUrl: string;
  branchNames: string[];
  defaultBranch?: string;
  installBranches?: Record<string, string>;
  fallbackFrappeCore?: string;
  skipBranches?: Set<string>;
  git?: GitRunner;
  cwd?: string;
}

export interface ExtractedReleaseResult {
  source: "tag" | "branch";
  ref: string;
  release: AppRelease;
}

/**
 * Hybrid git-first release extraction: prefers the latest stable semver tag
 * per major line, then falls back to branch HEAD for uncovered release branches.
 */
export async function extractReleasesFromGit(
  options: ExtractReleasesGitOptions,
): Promise<{
  releases: AppRelease[];
  results: ExtractedReleaseResult[];
  warnings: string[];
}> {
  const git = options.git ?? systemGitRunner;
  const cwd = options.cwd ?? process.cwd();
  const results: ExtractedReleaseResult[] = [];
  const warnings: string[] = [];
  const coveredBranches = new Set<string>();

  // 1. Primary: latest stable semver tag per major line
  let tags: string[] = [];
  try {
    tags = selectLatestTagsByMajor(await getRemoteTags(options.repoUrl, git, cwd));
  } catch (err: unknown) {
    warnings.push(
      `could not list tags: ${err instanceof Error ? err.message : String(err)}`,
    );
  }

  for (const tag of tags) {
    const branch = matchBranchForTag(
      tag,
      options.branchNames,
      options.defaultBranch,
    );
    try {
      const release = await extractReleaseFromRemote({
        appName: options.appName,
        repoUrl: options.repoUrl,
        ref: tag,
        branch,
        channel: "stable",
        fallbackFrappeCore: options.fallbackFrappeCore,
        git,
        cwd,
      });
      coveredBranches.add(branch);
      results.push({ source: "tag", ref: tag, release });
    } catch (err: unknown) {
      warnings.push(
        `tag ${tag}: ${err instanceof Error ? err.message : String(err)}`,
      );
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
      const release = await extractReleaseFromRemote({
        appName: options.appName,
        repoUrl: options.repoUrl,
        ref: branch,
        branch,
        channel: branch === "develop" ? "nightly" : "stable",
        fallbackFrappeCore: options.fallbackFrappeCore,
        git,
        cwd,
      });
      results.push({ source: "branch", ref: branch, release });
    } catch (err: unknown) {
      warnings.push(
        `branch ${branch}: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }

  // Deduplicate by (version, branch) preserving insertion order (tags first)
  const seen = new Set<string>();
  const releases: AppRelease[] = [];
  for (const item of results) {
    const key = `${item.release.version}@${item.release.branch}`;
    if (seen.has(key)) continue;
    seen.add(key);
    releases.push(item.release);
  }

  return { releases, results, warnings };
}

function scoreReleaseForVersion(
  release: AppRelease,
  version: string,
  matchedCount: number,
): number {
  const branch = release.branch.trim().toLowerCase();
  const isExactBranch =
    branch === `version-${version}` ||
    branch === `v-${version}` ||
    branch === `v${version}`;

  if (isExactBranch) return 100;
  if (matchedCount === 1) return 80;
  if (matchedCount === 2) return 50;
  if (branch === "main" || branch === "master") return 30;
  return 20;
}

function compareReleaseVersion(a: string, b: string): number {
  const parse = (v: string): [number, number, number] => {
    const m = v.trim().match(/^v?(\d+)(?:\.(\d+))?(?:\.(\d+))?/i);
    return [Number(m?.[1] ?? 0), Number(m?.[2] ?? 0), Number(m?.[3] ?? 0)];
  };
  const [aMaj, aMin, aPat] = parse(a);
  const [bMaj, bMin, bPat] = parse(b);
  if (aMaj !== bMaj) return aMaj - bMaj;
  if (aMin !== bMin) return aMin - bMin;
  return aPat - bPat;
}

/**
 * Derive `frappeVersions`, `minFrappeVersion`, `installBranches`,
 * `frappeCoreByBranch`, `latestByBranch`, and `requiredApps` from release entries.
 *
 * Scores candidates per Frappe major version so exact/bounded releases
 * (e.g. `version-16` with `>=16.0.0,<17.0.0`) always beat open-ended legacy
 * releases (e.g. `version-14` with `>=14.0.0`).
 */
export function deriveCompatibilityFromReleases(
  releases: AppRelease[],
  allowedVersions: string[] = ["14", "15", "16", "develop"],
): DerivedCompatibility | null {
  if (releases.length === 0) return null;

  const stableVersions = allowedVersions.filter((v) => v !== "develop");
  const selected: Record<string, { branch: string; score: number; frappeCore: string }> = {};
  const frappeCoreByBranch: Record<string, string> = {};
  const latestByBranch: Record<string, LatestReleaseRef> = {};
  const requiredApps = new Set<string>(["frappe"]);

  for (const release of releases) {
    if (release.dependencies) {
      for (const dep of Object.keys(release.dependencies)) {
        requiredApps.add(dep);
      }
    }

    if (release.branch && release.frappe_core && !frappeCoreByBranch[release.branch]) {
      frappeCoreByBranch[release.branch] = release.frappe_core;
    }

    if (release.branch && release.version && release.commit) {
      const prev = latestByBranch[release.branch];
      if (!prev || compareReleaseVersion(release.version, prev.version) > 0) {
        latestByBranch[release.branch] = {
          version: release.version,
          commit: release.commit,
        };
      }
    }

    if (release.branch === "develop") {
      selected.develop = { branch: "develop", score: 100, frappeCore: release.frappe_core };
      continue;
    }

    const matchedVersions = parseFrappeDependencyVersions(
      release.frappe_core,
      stableVersions,
    );
    for (const version of matchedVersions) {
      const score = scoreReleaseForVersion(
        release,
        version,
        matchedVersions.length,
      );
      if (!selected[version] || score > selected[version].score) {
        selected[version] = { branch: release.branch, score, frappeCore: release.frappe_core };
      }
    }
  }

  const installBranches: Record<string, string> = {};
  for (const version of allowedVersions) {
    if (selected[version]) {
      installBranches[version] = selected[version].branch;
      if (selected[version].frappeCore) {
        frappeCoreByBranch[selected[version].branch] = selected[version].frappeCore;
      }
    }
  }

  const frappeVersions = allowedVersions.filter((v) => v in installBranches);
  if (frappeVersions.length === 0) return null;

  return {
    frappeVersions,
    minFrappeVersion: getMinFrappeVersion(frappeVersions),
    installBranches,
    frappeCoreByBranch,
    latestByBranch,
    requiredApps: [...requiredApps],
  };
}
