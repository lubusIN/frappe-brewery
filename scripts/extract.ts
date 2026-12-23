/**
 * scripts/extract.ts
 *
 * Auto-extraction helper: given a GitHub repo URL, extracts metadata via
 * @lubusin/frappe-extract (git-first, GitHub API only as fallback/enrichment)
 * and writes a draft app JSON to apps/<slug>.json.
 *
 * Usage:
 *   npm run brewery:extract [--force] [--embed-icon] <https://github.com/owner/repo | --all>
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "url";
import {
  addDevelopInstallBranch,
  type BranchCompatibility,
  extractFromGit,
  getMinFrappeVersion,
  inspectDirectoryCompatibility,
  normalizeLicense,
  parseRepoUrl,
  selectInstallBranches,
} from "../packages/extract/src/index.js";
import type { AppRelease } from "../shared/types.js";
import {
  appendReleaseToManifest,
  extractReleaseFromDirectory,
  syncHybridReleasesForApp,
} from "./add-release.js";
import { inspectBranchCompatibility } from "./compatibility.js";
import { formatApp } from "./format-apps.js";
import {
  APPS_DIR,
  getAllowedFrappeVersions,
  getAllowedLicenses,
  readAppsRegistry,
  writeAppsRegistry,
} from "./schema.js";
import { githubFetch } from "./github.js";

// ──────────────────────────────────────────────
// Types
// ──────────────────────────────────────────────
interface GitHubRepo {
  name: string;
  description: string | null;
  topics: string[];
  license: { spdx_id: string } | null;
  default_branch: string;
  homepage: string | null;
  stargazers_count: number;
  forks_count: number;
}

interface GitHubRelease {
  tag_name: string;
  published_at: string;
}

export interface ExtractAppOptions {
  writeToFile?: boolean;
  force?: boolean;
  embedIcon?: boolean;
}

// ──────────────────────────────────────────────
// Helpers
// ──────────────────────────────────────────────
function detectFrappeVersions(topics: string[]): string[] {
  const versions: string[] = [];

  for (const topic of topics) {
    const match = topic.match(/^(?:frappe-v|v)(\d+)$/);
    if (match) {
      const v = match[1];
      if (getAllowedFrappeVersions().includes(v) && !versions.includes(v)) {
        versions.push(v);
      }
    }
  }

  return versions;
}

function detectLicense(raw: string | null | undefined): string {
  return normalizeLicense(raw, getAllowedLicenses()) ?? "other";
}

async function detectInstallBranchesAsync(
  owner: string,
  repo: string,
  topicVersions: string[],
  branchNames: string[],
  defaultBranch: string,
  localDefaultEvidence?: BranchCompatibility[],
): Promise<{
  installBranches: Record<string, string>;
  validFrappeVersions: string[];
  warnings: string[];
}> {
  const candidates = new Set(
    branchNames.filter(
      (branch) =>
        branch === defaultBranch ||
        ["main", "master", "develop"].includes(branch) ||
        /^(?:version-|v)\d+$/i.test(branch) ||
        /^(?:frappe-v?|version-)\d+$/i.test(branch),
    ),
  );
  candidates.add(defaultBranch);

  const remoteCandidates = [...candidates].filter(
    (branch) => !(branch === defaultBranch && localDefaultEvidence),
  );

  const evidence = [
    ...(localDefaultEvidence ?? []),
    ...(
      await Promise.all(
        remoteCandidates.map((branch) =>
          inspectBranchCompatibility(
            owner,
            repo,
            branch,
            getAllowedFrappeVersions(),
          ),
        ),
      )
    ).flat(),
  ];
  const warnings: string[] = [];
  let installBranches = selectInstallBranches(
    evidence,
    getAllowedFrappeVersions(),
    defaultBranch,
  );

  if (Object.keys(installBranches).length === 0 && topicVersions.length > 0) {
    const topicEvidence: BranchCompatibility[] = [
      {
        branch: defaultBranch,
        versions: topicVersions,
        source: "topic",
        score: 20,
      },
    ];
    installBranches = selectInstallBranches(
      topicEvidence,
      getAllowedFrappeVersions(),
      defaultBranch,
    );
    warnings.push(
      "Compatibility came only from GitHub topics; review install_branches.",
    );
  }

  if (Object.keys(installBranches).length === 0) {
    const latestVersion = getAllowedFrappeVersions().filter(
      (version) => version !== "develop",
    ).at(-1)!;
    installBranches = { [latestVersion]: defaultBranch };
    warnings.push(
      `No Frappe compatibility declaration was found; ${defaultBranch} was tentatively mapped to Frappe ${latestVersion}.`,
    );
  }

  installBranches = addDevelopInstallBranch(
    installBranches,
    branchNames,
    defaultBranch,
  );

  return {
    installBranches,
    validFrappeVersions: getAllowedFrappeVersions().filter(
      (version) => installBranches[version],
    ),
    warnings,
  };
}

function detectPrimaryCategory(
  topics: string[],
  categories: string[],
): string {
  const topicSet = new Set(topics.map((t) => t.toLowerCase()));
  if (topicSet.has("compliance") || topicSet.has("tax") || topicSet.has("gst")) {
    return "Compliance";
  }
  if (
    topicSet.has("developer-tools") ||
    topicSet.has("developer") ||
    topicSet.has("devtools") ||
    categories.includes("Developer Tools")
  ) {
    return "Developer Tools";
  }
  if (topicSet.has("integration") || topicSet.has("integrations")) {
    return "Integrations";
  }
  if (topicSet.has("extension") || topicSet.has("extensions")) {
    return "Extensions";
  }
  if (
    categories.length === 1 &&
    categories[0] === "Utilities"
  ) {
    return "Utilities";
  }
  return "Applications";
}

function topicsToCategories(topics: string[]): string[] {
  // Values MUST match the allowed categories in app.schema.json
  const map: Record<string, string> = {
    crm: "CRM & Support",
    support: "CRM & Support",
    helpdesk: "CRM & Support",
    hr: "Human Resources",
    hrms: "Human Resources",
    payroll: "Human Resources",
    accounting: "Accounting & Finance",
    finance: "Accounting & Finance",
    erpnext: "Business & Operations",
    manufacturing: "Business & Operations",
    operations: "Business & Operations",
    pos: "E-Commerce & Retail",
    retail: "E-Commerce & Retail",
    healthcare: "Industry Specific",
    education: "Industry Specific",
    lms: "Industry Specific",
    integration: "Utilities",
    payments: "Accounting & Finance",
    payment: "Accounting & Finance",
    reports: "Analytics & AI",
    analytics: "Analytics & AI",
    bi: "Analytics & AI",
    ai: "Analytics & AI",
    "developer-tools": "Developer Tools",
    developer: "Developer Tools",
    ecommerce: "E-Commerce & Retail",
    "e-commerce": "E-Commerce & Retail",
    utilities: "Utilities",
    utility: "Utilities",
    theme: "Website & Themes",
    website: "Website & Themes",
    marketing: "Marketing",
    mobile: "Mobile",
  };
  const found = new Set<string>();
  for (const topic of topics) {
    if (map[topic]) found.add(map[topic]);
  }
  return found.size > 0 ? Array.from(found) : ["Utilities"];
}

// ──────────────────────────────────────────────
// Main
// ──────────────────────────────────────────────
export async function extractApp(
  repoUrl: string,
  writeToFile: boolean = true,
  force: boolean = false,
  options: Pick<ExtractAppOptions, "embedIcon"> = {},
) {
  if (!repoUrl) {
    throw new Error("Repository URL is required");
  }

  console.log(`\n🔍 Extracting metadata from ${repoUrl}…\n`);

  const { owner, repo } = parseRepoUrl(repoUrl);
  const iconMode = options.embedIcon ? "embed" : "raw-url";

  // 1. Git-first extraction (no API rate limits)
  console.log(`📥 Cloning repository via git...`);
  let defaultBranchEvidence: BranchCompatibility[] = [];
  const checkoutResult: { release: AppRelease | null; warning: string | null } =
    { release: null, warning: null };
  const gitInfo = await extractFromGit(repoUrl, {
    iconMode,
    onCheckout: async (dir, info) => {
      defaultBranchEvidence = inspectDirectoryCompatibility(
        dir,
        info.branch,
        getAllowedFrappeVersions(),
      );
      try {
        checkoutResult.release = await extractReleaseFromDirectory({
          appName: info.name,
          dir,
          branch: info.branch,
          channel: info.branch === "develop" ? "nightly" : "stable",
          fallbackFrappeCore: "__FALLBACK__",
        });
      } catch (err: any) {
        checkoutResult.warning = err.message;
      }
    },
  });

  const branchNames = gitInfo.branches ?? [];
  const defaultBranch = gitInfo.branch;

  // 2. GitHub API only as fallback/enrichment (gracefully degrades if rate-limited)
  let repoData: GitHubRepo | null = null;
  try {
    repoData = (await githubFetch(`/repos/${owner}/${repo}`)) as GitHubRepo | null;
  } catch (err: any) {
    console.warn(
      `⚠️  GitHub API unavailable (falling back to git-only metadata): ${err.message}`,
    );
  }

  let latestRelease: GitHubRelease | null = null;
  if (repoData) {
    try {
      const releases = (await githubFetch(
        `/repos/${owner}/${repo}/releases?per_page=1`,
      )) as GitHubRelease[] | null;
      latestRelease = releases?.[0] ?? null;
    } catch {
      // Optional enrichment
    }
  }

  const appName = gitInfo.name;
  const title = gitInfo.title;
  const description =
    gitInfo.description ||
    repoData?.description ||
    `A Frappe app from ${owner}/${repo}`;
  const license = detectLicense(gitInfo.license ?? repoData?.license?.spdx_id);

  const topics = repoData?.topics ?? [];
  let frappeVersions = detectFrappeVersions(topics);
  const {
    installBranches,
    validFrappeVersions,
    warnings: compatibilityWarnings,
  } = await detectInstallBranchesAsync(
    owner,
    repo,
    frappeVersions,
    branchNames,
    defaultBranch,
    defaultBranchEvidence,
  );
  frappeVersions = validFrappeVersions;
  const minFrappeVersion = getMinFrappeVersion(frappeVersions);
  const requiredApps = gitInfo.requiredApps;
  const categories = topicsToCategories(topics).slice(0, 4);
  const category = detectPrimaryCategory(topics, categories);
  const tags = topics
    .filter((t) => !["frappe", "erpnext", "python"].includes(t))
    .slice(0, 4);

  const manifestPath = path.join(APPS_DIR, `${appName}.json`);
  const registry = readAppsRegistry();
  const existingIndex = registry.findIndex((entry) => entry.name === appName);
  const existing = existingIndex >= 0 ? registry[existingIndex] : undefined;

  let existingScreenshots: string[] = [];
  if (writeToFile && existing) {
    if (!force) {
      console.warn(`⚠️  ${appName} already exists in apps.json — NOT overwriting.`);
      console.warn(
        `   Re-run with --force or edit apps.json manually first.`,
      );
      return existing;
    }
    if (Array.isArray(existing?.screenshots)) {
      existingScreenshots = existing.screenshots;
    }
  }

  const today = new Date().toISOString().slice(0, 10);

  const app = formatApp({
    name: appName,
    title,
    description: description.slice(0, 500),
    repo: `https://github.com/${owner}/${repo}`,
    logo_url: gitInfo.icon || "",
    website: repoData?.homepage ?? existing?.website ?? "",
    documentation: existing?.documentation ?? "",
    categories,
    category,
    stars: repoData?.stargazers_count ?? existing?.stars ?? 0,
    releases: `apps/${appName}.json`,
    license,
    frappe_versions: frappeVersions,
    min_frappe_version: minFrappeVersion,
    install_branches: installBranches,
    required_apps: requiredApps,
    tags,
    install_commands: [
      `bench get-app ${owner === "frappe" ? repo : repoUrl}`,
      `bench --site [site-name] install-app ${appName}`,
      `bench --site [site-name] migrate`,
      `bench restart`,
    ],
    ...(existing?.demo ? { demo: existing.demo } : {}),
    ...(existingScreenshots.length > 0
      ? { screenshots: existingScreenshots }
      : {}),
    meta: {
      source: "extracted",
      verified: existing?.meta?.verified ?? false,
      status: existing?.meta?.status ?? "active",
      added_at: existing?.meta?.added_at ?? today,
      ...(existing ? { updated_at: today } : {}),
    },
  });

  if (writeToFile) {
    if (existingIndex >= 0) {
      registry[existingIndex] = app;
    } else {
      registry.push(app);
    }
    writeAppsRegistry(registry);

    if (!fs.existsSync(manifestPath)) {
      fs.writeFileSync(
        manifestPath,
        `${JSON.stringify({ name: appName, releases: [] }, null, 2)}\n`,
      );
      console.log(`✅ Created: apps/${appName}.json`);
    }

    if (checkoutResult.release) {
      const release: AppRelease = { ...checkoutResult.release };
      if (release.frappe_core === "__FALLBACK__") {
        release.frappe_core = `>=${minFrappeVersion}`;
      }
      const { added } = await appendReleaseToManifest(appName, release);
      if (added) {
        console.log(
          `✅ Added release: ${appName} ${release.version} (${release.commit.slice(0, 7)})`,
        );
      }
    } else if (checkoutResult.warning) {
      console.warn(
        `⚠️  Skipped initial release entry for ${appName}: ${checkoutResult.warning}`,
      );
    }

    // Hybrid sync: prefer latest stable semver tags per major line, then fall
    // back to uncovered release branches (main, master, version-*, v-*, etc.).
    const { results: releaseResults, warnings: releaseWarnings } =
      await syncHybridReleasesForApp({
        appName,
        repoUrl: `https://github.com/${owner}/${repo}`,
        branchNames,
        defaultBranch,
        installBranches,
        fallbackFrappeCore: `>=${minFrappeVersion}`,
        skipBranches: checkoutResult.release
          ? new Set([defaultBranch])
          : undefined,
      });

    for (const item of releaseResults) {
      if (item.added) {
        console.log(
          `✅ Added release: ${appName} (${item.source}:${item.ref} → ${item.release.branch}) ${item.release.version} (${item.release.commit.slice(0, 7)})`,
        );
      }
    }
    for (const warning of releaseWarnings) {
      console.warn(`⚠️  Release sync warning for ${appName}: ${warning}`);
    }

    console.log(`✅ Updated: apps.json (${appName})`);
    console.log(`\n📝 Please review and fill in:`);
    console.log(`   • description (currently auto-extracted)`);
    console.log(`   • frappe_versions (if topics didn't include them)`);
    console.log(`   • category and categories (may need adjustment)`);
    console.log(`   • logo_url and screenshots`);
    console.log(`   • website and documentation`);
    for (const warning of compatibilityWarnings) {
      console.warn(`   ⚠ ${warning}`);
    }
    console.log(`\nThen run: npm run brewery:validate`);

    if (latestRelease) {
      console.log(
        `\n📦 Latest release: ${latestRelease.tag_name} (${latestRelease.published_at.slice(0, 10)})`,
      );
    }
  }

  return app;
}

export async function extractAllApps(
  force: boolean = false,
  options: Pick<ExtractAppOptions, "embedIcon"> = {},
) {
  const entries = readAppsRegistry();

  let succeeded = 0;
  let failed = 0;

  for (const data of entries) {
    if (!data.repo) {
      console.warn(`⚠️  Skipping ${data.name ?? "(unknown)"}: missing repo URL`);
      failed++;
      continue;
    }

    try {
      await extractApp(data.repo, true, force, options);
      succeeded++;
    } catch (err: any) {
      console.error(`❌ Failed to extract ${data.name}: ${err.message}`);
      failed++;
    }
  }

  console.log(`\nDone: ${succeeded} succeeded, ${failed} failed.`);
  if (failed > 0) {
    process.exitCode = 1;
  }
}

export async function main() {
  const args = process.argv.slice(2);
  const force = args.includes("--force") || args.includes("-f");
  const all = args.includes("--all");
  const embedIcon =
    args.includes("--embed-icon") || args.includes("--embed-icons");
  if (all) {
    await extractAllApps(force, { embedIcon });
    return;
  }
  const repoUrl = args.find((arg) => !arg.startsWith("-"));
  if (!repoUrl) {
    console.error(
      "Usage: npm run brewery:extract [--force] [--embed-icon] <https://github.com/owner/repo | --all>",
    );
    process.exit(1);
  }
  await extractApp(repoUrl, true, force, { embedIcon });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    console.error("❌", err.message);
    process.exit(1);
  });
}
