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
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  extractReleaseFromDirectory,
  extractReleaseFromRemote,
  getReleaseBranches,
  getRemoteTags,
  matchBranchForTag,
  selectLatestTagsByMajor,
} from "../packages/extract/src/index.js";
import type { AppRelease, AppReleaseManifest } from "../shared/types.js";
import { APPS_DIR, readAppsRegistry, readJson } from "./schema.js";
import { validateReleaseManifest } from "./validate.js";

export {
  extractReleaseFromDirectory,
  getReleaseBranches,
  matchBranchForTag,
  selectLatestTagsByMajor,
};

export interface ExtractReleaseOptions {
  appName: string;
  dir: string;
  branch?: string;
  channel?: "stable" | "beta" | "nightly";
  fallbackFrappeCore?: string;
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
  const release = await extractReleaseFromRemote({
    appName: options.appName,
    repoUrl: options.repoUrl,
    ref: options.ref,
    branch: options.branch,
    channel: options.channel,
    fallbackFrappeCore: options.fallbackFrappeCore,
  });

  const { added } = await appendReleaseToManifest(options.appName, release, {
    replaceSameVersionBranch: options.replaceSameVersionBranch,
  });
  return { added, release };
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
  const fallbackFrappeCore = undefined;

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
