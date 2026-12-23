import fs from "node:fs";
import path from "node:path";
import {
  getMinFrappeVersion,
  parseFrappeDependencyVersions,
} from "../packages/extract/src/index.js";
import type { App, AppReleaseManifest } from "../shared/types";
import { formatApp as sharedFormatApp } from "./format-apps.js";
import {
  APPS_DIR,
  getAllowedFrappeVersions,
  readAppsRegistry,
  readJson,
} from "./schema.js";

const ROOT = process.cwd();
const INDEX_DIR = path.join(ROOT, "index");

const STABLE_VERSIONS = getAllowedFrappeVersions().filter(
  (v) => v !== "develop",
);

function writeJson(filePath: string, data: Record<string, any>): void {
  if (fs.existsSync(filePath)) {
    try {
      const existingData = JSON.parse(fs.readFileSync(filePath, "utf8"));
      const existingForCompare = { ...existingData, generated_at: "" };
      const newForCompare = { ...data, generated_at: "" };

      if (
        JSON.stringify(existingForCompare) === JSON.stringify(newForCompare)
      ) {
        console.log(
          `  → skipped ${path.relative(ROOT, filePath)} (no changes)`,
        );
        return;
      }
    } catch {
      // If parsing fails, proceed to overwrite
    }
  }

  fs.writeFileSync(filePath, `${JSON.stringify(data, null, 2)}\n`);
  console.log(`  → wrote ${path.relative(ROOT, filePath)}`);
}

/**
 * Derive `frappe_versions`, `min_frappe_version`, `install_branches`, and
 * `required_apps` from `apps/<name>.json` so `apps.json` stays minimal and
 * cannot drift from the release manifest.
 */
function enrichFromManifest(app: App): App {
  const base = sharedFormatApp(app) as App;
  const manifestPath = path.join(APPS_DIR, `${app.name}.json`);
  if (!fs.existsSync(manifestPath)) return base;

  const manifest = readJson(manifestPath) as AppReleaseManifest;
  const releases = Array.isArray(manifest?.releases) ? manifest.releases : [];
  if (releases.length === 0) return base;

  const installBranches: Record<string, string> = {};
  const requiredApps = new Set<string>(["frappe"]);

  for (const release of releases) {
    if (release.dependencies) {
      for (const dep of Object.keys(release.dependencies)) {
        requiredApps.add(dep);
      }
    }

    if (release.branch === "develop") {
      installBranches.develop = "develop";
      continue;
    }

    const matchedVersions = parseFrappeDependencyVersions(
      release.frappe_core,
      STABLE_VERSIONS,
    );
    for (const version of matchedVersions) {
      if (!installBranches[version]) {
        installBranches[version] = release.branch;
      }
    }
  }

  const frappeVersions = getAllowedFrappeVersions().filter(
    (v) => v in installBranches,
  );
  if (frappeVersions.length === 0) return base;

  return {
    ...base,
    frappe_versions: frappeVersions,
    min_frappe_version: getMinFrappeVersion(frappeVersions),
    install_branches: installBranches,
    required_apps: [...requiredApps],
  };
}

if (!fs.existsSync(INDEX_DIR)) {
  fs.mkdirSync(INDEX_DIR, { recursive: true });
}

const apps: App[] = (readAppsRegistry() as App[])
  .sort((a, b) => a.title.localeCompare(b.title))
  .map(enrichFromManifest);

const generatedAt = new Date().toISOString();

console.log(`\n📦 Generating index for ${apps.length} app(s)…\n`);

// index/apps.json — enriched list for the Brewery frontend
writeJson(path.join(INDEX_DIR, "apps.json"), {
  generated_at: generatedAt,
  count: apps.length,
  apps,
});

// index/categories.json — grouped by category
const categoryMap: Record<string, App[]> = {};

for (const app of apps) {
  for (const category of app.categories ?? []) {
    if (!categoryMap[category]) {
      categoryMap[category] = [];
    }
    categoryMap[category].push(app);
  }
}

writeJson(path.join(INDEX_DIR, "categories.json"), {
  generated_at: generatedAt,
  categories: Object.keys(categoryMap)
    .sort()
    .map((category) => ({
      name: category,
      count: categoryMap[category].length,
      apps: categoryMap[category],
    })),
});

const frappeVersions = getAllowedFrappeVersions();

// index/stats.json — aggregate statistics
writeJson(path.join(INDEX_DIR, "stats.json"), {
  generated_at: generatedAt,
  total_apps: apps.length,
  total_categories: Object.keys(categoryMap).length,
  by_frappe_version: frappeVersions.reduce<Record<string, number>>(
    (acc, version) => {
      acc[version] = apps.filter((app) =>
        (app.frappe_versions ?? []).includes(version),
      ).length;
      return acc;
    },
    {},
  ),
  by_category: Object.fromEntries(
    Object.entries(categoryMap).map(([category, items]) => [
      category,
      items.length,
    ]),
  ),
});

console.log(`\n✅ Registry index generated for ${apps.length} app(s)`);
