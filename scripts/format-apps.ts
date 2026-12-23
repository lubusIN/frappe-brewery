import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "url";
import {
  APPS_DIR,
  readAppsRegistry,
  writeAppsRegistry,
  listAppFiles,
} from "./schema.js";

export const KEY_ORDER = [
  // Official frappe/marketplace keys first
  "name",
  "title",
  "description",
  "repo",
  "logo_url",
  "website",
  "documentation",
  "categories",
  "category",
  "stars",
  "releases",
  // Optional Brewery extension keys
  "license",
  "frappe_versions",
  "min_frappe_version",
  "install_branches",
  "required_apps",
  "tags",
  "install_commands",
  "demo",
  "screenshots",
  "meta",
];

export function formatApp(data: any): any {
  const formatted: Record<string, any> = {};

  for (const key of KEY_ORDER) {
    if (key in data && data[key] !== undefined) {
      formatted[key] = data[key];
    }
  }

  for (const key of Object.keys(data)) {
    if (!KEY_ORDER.includes(key) && data[key] !== undefined) {
      formatted[key] = data[key];
    }
  }

  return formatted;
}

export async function main() {
  const args = process.argv.slice(2);
  const formatAll = args.length === 0;

  if (formatAll || args.some((arg) => path.basename(arg) === "apps.json")) {
    const registry = readAppsRegistry().map(formatApp);
    writeAppsRegistry(registry);
    console.log(`✅ Formatted apps.json (${registry.length} app(s))`);
  }

  const files = formatAll
    ? listAppFiles()
    : args
        .map((arg) => path.basename(arg))
        .filter((f) => f.endsWith(".json") && f !== "apps.json");

  for (const file of files) {
    const filePath = path.join(APPS_DIR, file);
    if (!fs.existsSync(filePath)) continue;
    const data = JSON.parse(fs.readFileSync(filePath, "utf8"));
    const ordered = {
      name: data.name,
      releases: Array.isArray(data.releases) ? data.releases : [],
    };
    fs.writeFileSync(filePath, JSON.stringify(ordered, null, 2) + "\n");
    console.log(`✅ Formatted apps/${file}`);
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    console.error("❌", err.message);
    process.exit(1);
  });
}
