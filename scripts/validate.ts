import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "url";
import Ajv from "ajv";
import addFormats from "ajv-formats";
import {
  getRemoteBranches,
  getRemoteDefaultBranch,
  parseRepoUrl,
  toRawGitHubUrl,
} from "../packages/extract/src/index.js";
import { inspectBranchCompatibility } from "./compatibility.js";
import {
  APPS_DIR,
  getReleaseSchema,
  getSchema,
  getAllowedCategories,
  getAllowedFrappeVersions,
  getAllowedPrimaryCategories,
  readAppsRegistry,
  readJson,
} from "./schema.js";

async function checkUrlAccessible(url: string): Promise<boolean> {
  try {
    let res = await fetch(url, { method: "HEAD" });
    if (res.status === 405 || res.status === 403) {
      res = await fetch(url, { method: "GET" });
    }
    return res.ok;
  } catch {
    return false;
  }
}

export async function checkValidFrappeApp(
  repoUrl: string,
  appName: string,
): Promise<boolean> {
  let parsed;
  try {
    parsed = parseRepoUrl(repoUrl);
  } catch {
    return false;
  }
  const { owner, repo } = parsed;

  const defaultBranch = await getRemoteDefaultBranch(repoUrl);
  if (defaultBranch) {
    const hooksUrl = toRawGitHubUrl(
      { owner, repo },
      defaultBranch,
      `${appName}/hooks.py`,
    );
    const res = await fetch(hooksUrl, { method: "HEAD" });
    return res.ok;
  }

  return false;
}

// ──────────────────────────────────────────────
// Setup AJV & Schemas
// ──────────────────────────────────────────────
const ajv = new Ajv({ allErrors: true });
addFormats(ajv);
const validateSchema = ajv.compile(getSchema() as object);
const validateReleaseSchema = ajv.compile(getReleaseSchema() as object);

const allowedPrimaryCategories = getAllowedPrimaryCategories();
const allowedCategories = getAllowedCategories();
const allowedFrappeVersions = getAllowedFrappeVersions();

export function validateAppAgainstSchema(app: any): {
  valid: boolean;
  errors: string[];
} {
  const valid = validateSchema(app);
  if (valid) return { valid: true, errors: [] };
  const errors =
    validateSchema.errors?.map(
      (e) => `${e.instancePath || "(root)"}: ${e.message}`,
    ) || [];
  return { valid: false, errors };
}

export function validateReleaseManifest(
  manifest: any,
  expectedName?: string,
): { valid: boolean; errors: string[] } {
  const errors: string[] = [];
  if (!validateReleaseSchema(manifest)) {
    for (const e of validateReleaseSchema.errors ?? []) {
      errors.push(`${e.instancePath || "(root)"}: ${e.message}`);
    }
  }
  if (expectedName && manifest?.name !== expectedName) {
    errors.push(
      `manifest name "${manifest?.name}" must match filename "${expectedName}.json"`,
    );
  }
  return { valid: errors.length === 0, errors };
}

// ──────────────────────────────────────────────
export async function validateSingleApp(
  app: any,
  options: { checkManifest?: boolean } = {},
): Promise<{ errors: string[]; warnings: string[] }> {
  const errors: string[] = [];
  const warnings: string[] = [];

  const fail = (message: string) => errors.push(message);
  const warn = (message: string) => warnings.push(message);

  // Schema validation (AJV)
  if (!validateSchema(app)) {
    fail(`schema validation failed`);
    for (const error of validateSchema.errors ?? []) {
      fail(`• ${error.instancePath || "(root)"}: ${error.message}`);
    }
  }

  const name = app.name as string;
  const repo = app.repo as string;
  const required_apps = (app.required_apps as string[]) || [];
  const frappe_versions = (app.frappe_versions as string[]) || [];
  const install_branches = app.install_branches as
    | Record<string, string>
    | undefined;
  const category = app.category as string;
  const categories = (app.categories as string[]) || [];
  const tags = (app.tags as string[]) || [];
  const logoUrl = app.logo_url as string | undefined;
  const screenshots = (app.screenshots as string[]) || [];
  const docs = app.documentation as string | undefined;
  const website = app.website as string | undefined;
  const releasesPath = app.releases as string | undefined;

  if (categories.length > 4) {
    fail(
      `categories list exceeds the maximum limit of 4 (found ${categories.length})`,
    );
  }
  if (tags.length > 4) {
    fail(`tags list exceeds the maximum limit of 4 (found ${tags.length})`);
  }

  if (releasesPath && releasesPath !== `apps/${name}.json`) {
    fail(`releases path "${releasesPath}" must equal "apps/${name}.json"`);
  }

  if (options.checkManifest && name) {
    const fullManifestPath = path.join(APPS_DIR, `${name}.json`);
    if (!fs.existsSync(fullManifestPath)) {
      fail(`missing release manifest at apps/${name}.json`);
    } else {
      try {
        const manifest = readJson(fullManifestPath);
        const res = validateReleaseManifest(manifest, name);
        for (const err of res.errors) {
          fail(`apps/${name}.json: ${err}`);
        }
      } catch (err) {
        fail(`apps/${name}.json: ${(err as Error).message}`);
      }
    }
  }

  let parsedRepo: { owner: string; repo: string } | null = null;
  try {
    parsedRepo = parseRepoUrl(repo);
  } catch {}

  if (!repo || !parsedRepo) {
    fail(`repo must be a valid GitHub URL (got: ${repo})`);
  } else {
    const isValidApp = await checkValidFrappeApp(repo, name);
    if (!isValidApp) {
      fail(
        `repo is either not public or not a valid Frappe app (missing ${name}/hooks.py on default branch)`,
      );
    } else if (install_branches && frappe_versions.length > 0) {
      const matrix_keys = Object.keys(install_branches).sort();
      const sorted_versions = [...frappe_versions].sort();
      if (matrix_keys.join(",") !== sorted_versions.join(",")) {
        fail(
          `install_branches keys (${matrix_keys.join(", ")}) do not match frappe_versions (${sorted_versions.join(", ")})`,
        );
      } else {
        let remoteBranches: Set<string> | null = null;
        try {
          remoteBranches = new Set(await getRemoteBranches(repo));
        } catch {
          fail(`failed to query repository branches using git ls-remote`);
        }

        if (remoteBranches && parsedRepo) {
          const { owner, repo: repoName } = parsedRepo;

          for (const [version, branch] of Object.entries(install_branches)) {
            if (!remoteBranches.has(branch)) {
              fail(
                `install_branches branch "${branch}" does not exist in repository`,
              );
              continue;
            }
            if (version === "develop") continue;

            try {
              const evidence = await inspectBranchCompatibility(
                owner,
                repoName,
                branch,
                allowedFrappeVersions,
              );

              const verifiable = evidence.length > 0;
              const valid = evidence.some((e) => e.versions.includes(version));

              if (!valid && verifiable) {
                fail(
                  `install_branches branch "${branch}" declares compatibility that does not include Frappe ${version}`,
                );
              } else if (!verifiable) {
                warn(
                  `branch "${branch}" (mapped to ${version}) has no machine-readable Frappe compatibility evidence`,
                );
              }
            } catch (err: any) {
              fail(`failed to inspect branch compatibility: ${err.message}`);
            }
          }
        }
      }
    }
  }

  if (required_apps.length > 0 && !required_apps.includes("frappe")) {
    fail(`required_apps must include "frappe"`);
  }

  if (!category || !allowedPrimaryCategories.includes(category)) {
    fail(
      `unknown primary category "${category}" — allowed: ${allowedPrimaryCategories.join(", ")}`,
    );
  }

  for (const cat of categories) {
    if (!allowedCategories.includes(cat)) {
      fail(
        `unknown category "${cat}" — allowed: ${allowedCategories.join(", ")}`,
      );
    }
  }

  if (!logoUrl) {
    fail(`app logo (logo_url) is mandatory`);
  } else {
    const isIconValid = await checkUrlAccessible(logoUrl);
    if (!isIconValid) {
      fail(`app logo_url is not accessible: ${logoUrl}`);
    }
  }

  if (screenshots.length < 1) {
    warn(`no screenshots provided`);
  } else {
    if (screenshots.length < 2) {
      warn(`2 screenshots are recommended (found ${screenshots.length})`);
    }
    for (const ss of screenshots) {
      const isSsValid = await checkUrlAccessible(ss);
      if (!isSsValid) fail(`screenshot URL is not accessible: ${ss}`);
    }
  }

  if (!docs) {
    warn(`no documentation link provided`);
  }

  if (website && website.trim() !== "") {
    try {
      const accessible = await checkUrlAccessible(website);
      if (!accessible) {
        warn(`website ${website} could not be accessed`);
      }
    } catch {
      warn(`website ${website} could not be accessed`);
    }
  }

  return { errors, warnings };
}

// ──────────────────────────────────────────────
// CLI Entry
// ──────────────────────────────────────────────
export async function main() {
  const args = process.argv.slice(2);
  const registry = readAppsRegistry();

  if (registry.length === 0) {
    console.warn("⚠️  No apps found in apps.json");
    process.exit(0);
  }

  // Filter targets if specific app names or apps/<name>.json paths are passed
  const requestedNames = new Set(
    args
      .filter((arg) => arg !== "apps.json")
      .map((arg) => path.basename(arg).replace(/\.json$/, "")),
  );
  const targets =
    requestedNames.size > 0
      ? registry.filter((app) => requestedNames.has(app.name))
      : registry;

  let hasError = false;
  let warningCount = 0;
  const names = new Set<string>();

  for (const app of registry) {
    if (names.has(app.name)) {
      hasError = true;
      console.error(`❌ apps.json: duplicate app name "${app.name}"`);
    }
    names.add(app.name);
  }

  for (const app of targets) {
    const label = app.name || "(unnamed)";
    const { errors, warnings } = await validateSingleApp(app, {
      checkManifest: true,
    });

    for (const error of errors) {
      hasError = true;
      console.error(`❌ ${label}: ${error}`);
    }
    for (const warning of warnings) {
      warningCount++;
      console.warn(`⚠️  ${label}: ${warning}`);
    }
  }

  console.log("");
  console.log(`📦 Checked ${targets.length} app(s)`);

  if (warningCount > 0) {
    console.log(`⚠️  ${warningCount} warning(s) — see above`);
  }

  if (hasError) {
    console.error(
      `\n❌ Validation failed — fix the errors above before merging`,
    );
    process.exit(1);
  }

  console.log(`✅ All ${targets.length} app(s) passed validation`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    console.error("❌", err.message);
    process.exit(1);
  });
}
