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
  extractAppLogoFromHooks,
  extractCiFrappeVersions,
  extractDependencyFrappeVersions,
  extractFromGit,
  getFrappeVersionFromBranchName,
  normalizeLicense,
  parseRepoUrl,
  resolveAssetPath,
  selectInstallBranches,
  toSlug,
} from "../packages/extract/src/index.js";
import { getAllowedFrappeVersions, getAllowedLicenses } from "./schema.js";
import { githubFetch } from "./github.js";

export { extractAppLogoFromHooks, parseRepoUrl, resolveAssetPath, toSlug };

const ROOT = process.cwd();
const APPS_DIR = path.join(ROOT, "apps");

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

interface GitHubTree {
  tree: Array<{
    path: string;
    type: "blob" | "tree";
    size?: number;
  }>;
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

export async function fetchRawFile(
  owner: string,
  repo: string,
  branch: string,
  filePath: string,
): Promise<string | null> {
  try {
    const res = await fetch(
      `https://raw.githubusercontent.com/${owner}/${repo}/${branch}/${filePath}`,
    );
    return res.ok ? res.text() : null;
  } catch {
    return null;
  }
}

export async function inspectBranchCompatibility(
  owner: string,
  repo: string,
  branch: string,
  allowedVersions: string[],
): Promise<BranchCompatibility[]> {
  const evidence: BranchCompatibility[] = [];
  const namedVersion = getFrappeVersionFromBranchName(branch, allowedVersions);
  if (namedVersion) {
    evidence.push({
      branch,
      versions: [namedVersion],
      source: "branch-name",
      score: 100,
    });
  }

  const pyproject = await fetchRawFile(owner, repo, branch, "pyproject.toml");
  const dependencyVersions = pyproject
    ? extractDependencyFrappeVersions(pyproject, allowedVersions)
    : [];
  if (dependencyVersions.length > 0) {
    evidence.push({
      branch,
      versions: dependencyVersions,
      source: "dependency",
      score: 80,
    });
  }

  // CI is the best available signal for apps that do not declare Frappe as a
  // package dependency. Inspect only .github text files to keep API use bounded.
  if (dependencyVersions.length === 0 && !namedVersion) {
    let tree: GitHubTree | null = null;
    try {
      tree = (await githubFetch(
        `/repos/${owner}/${repo}/git/trees/${encodeURIComponent(branch)}?recursive=1`,
      )) as GitHubTree | null;
    } catch (err: any) {
      console.warn(
        `⚠️  Failed to fetch git tree for ${owner}/${repo}@${branch}: ${err.message}`,
      );
    }

    const ciPaths = (tree?.tree ?? [])
      .filter(
        (item) =>
          item.type === "blob" &&
          item.path.startsWith(".github/") &&
          /\.(?:ya?ml|sh)$/i.test(item.path) &&
          (item.size ?? 0) <= 200_000,
      )
      .slice(0, 30)
      .map((item) => item.path);

    const ciContents = await Promise.all(
      ciPaths.map((filePath) => fetchRawFile(owner, repo, branch, filePath)),
    );
    const ciVersions = new Set<string>();
    for (const content of ciContents) {
      if (!content) continue;
      for (const version of extractCiFrappeVersions(content, allowedVersions)) {
        ciVersions.add(version);
      }
    }
    if (ciVersions.size > 0) {
      evidence.push({
        branch,
        versions: [...ciVersions],
        source: "ci",
        score: 60,
      });
    }
  }

  return evidence;
}

async function detectInstallBranchesAsync(
  owner: string,
  repo: string,
  topicVersions: string[],
  branchNames: string[],
  defaultBranch: string,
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

  const evidence = (
    await Promise.all(
      [...candidates].map((branch) =>
        inspectBranchCompatibility(
          owner,
          repo,
          branch,
          getAllowedFrappeVersions(),
        ),
      ),
    )
  ).flat();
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

function detectMinFrappeVersion(frappeVersions: string[]): string {
  const stableVersions = frappeVersions
    .map((version) => Number(version))
    .filter(Number.isInteger);
  if (stableVersions.length === 0) return "16.0.0";
  const minV = stableVersions.sort((a, b) => a - b)[0];
  return `${minV}.0.0`;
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
  const gitInfo = await extractFromGit(repoUrl, { iconMode });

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
  const slug = gitInfo.slug;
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
  );
  frappeVersions = validFrappeVersions;
  const minFrappeVersion = detectMinFrappeVersion(frappeVersions);
  const requiredApps = gitInfo.requiredApps;
  const categories = topicsToCategories(topics).slice(0, 4);
  const tags = topics
    .filter((t) => !["frappe", "erpnext", "python"].includes(t))
    .slice(0, 4);

  const outputPath = path.join(APPS_DIR, `${slug}.json`);

  let existingScreenshots: string[] = [];
  if (writeToFile && fs.existsSync(outputPath)) {
    if (!force) {
      console.warn(`⚠️  ${slug}.json already exists — NOT overwriting.`);
      console.warn(
        `   Re-run with --force, edit manually, or delete ${outputPath} first.`,
      );
      return JSON.parse(fs.readFileSync(outputPath, "utf8"));
    }
    try {
      const existing = JSON.parse(fs.readFileSync(outputPath, "utf8"));
      if (Array.isArray(existing?.media?.screenshots)) {
        existingScreenshots = existing.media.screenshots;
      }
    } catch {}
  }

  const today = new Date().toISOString().slice(0, 10);

  const app = {
    slug,
    name: appName,
    title,
    description: description.slice(0, 500),
    repository: `https://github.com/${owner}/${repo}`,
    license,
    frappe_versions: frappeVersions,
    min_frappe_version: minFrappeVersion,
    install_branches: installBranches,
    required_apps: requiredApps,
    categories,
    tags,
    install_commands: [
      `bench get-app ${owner === "frappe" ? repo : repoUrl}`,
      `bench --site [site-name] install-app ${appName}`,
      `bench --site [site-name] migrate`,
      `bench restart`,
    ],
    links: {
      ...(repoData?.homepage ? { website: repoData.homepage } : {}),
    },
    media: {
      icon: gitInfo.icon || "",
      screenshots: existingScreenshots,
    },
    meta: {
      source: "extracted",
      verified: false,
      status: "active",
      added_at: today,
    },
  };

  if (writeToFile) {
    fs.writeFileSync(outputPath, `${JSON.stringify(app, null, 2)}\n`);

    console.log(`✅ Written: apps/${slug}.json`);
    console.log(`\n📝 Please review and fill in:`);
    console.log(`   • description (currently auto-extracted)`);
    console.log(`   • frappe_versions (if topics didn't include them)`);
    console.log(`   • categories (may need adjustment)`);
    console.log(`   • media.icon and media.screenshots`);
    console.log(`   • links.docs`);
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
  const files = fs
    .readdirSync(APPS_DIR)
    .filter((file) => file.endsWith(".json") && !file.startsWith("_"))
    .sort();

  let succeeded = 0;
  let failed = 0;

  for (const file of files) {
    const filePath = path.join(APPS_DIR, file);
    const data = JSON.parse(fs.readFileSync(filePath, "utf8")) as {
      repository?: string;
    };
    if (!data.repository) {
      console.warn(`⚠️  Skipping ${file}: missing repository URL`);
      failed++;
      continue;
    }

    try {
      await extractApp(data.repository, true, force, options);
      succeeded++;
    } catch (err: any) {
      console.error(`❌ Failed to extract ${file}: ${err.message}`);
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
