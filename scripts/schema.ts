import fs from "node:fs";
import path from "node:path";

const SCHEMA_PATH = path.join(process.cwd(), "shared", "app.schema.json");
const RELEASE_SCHEMA_PATH = path.join(
  process.cwd(),
  "shared",
  "release.schema.json",
);
export const APPS_REGISTRY_PATH = path.join(process.cwd(), "apps.json");
export const APPS_DIR = path.join(process.cwd(), "apps");

let _schema: any;
let _releaseSchema: any;

export function getSchema(): any {
  if (!_schema) {
    _schema = JSON.parse(fs.readFileSync(SCHEMA_PATH, "utf8"));
  }
  return _schema;
}

export function getReleaseSchema(): any {
  if (!_releaseSchema) {
    _releaseSchema = JSON.parse(fs.readFileSync(RELEASE_SCHEMA_PATH, "utf8"));
  }
  return _releaseSchema;
}

export function readAppsRegistry(): any[] {
  if (!fs.existsSync(APPS_REGISTRY_PATH)) {
    return [];
  }
  const data = readJson(APPS_REGISTRY_PATH);
  if (!Array.isArray(data)) {
    throw new Error(`apps.json must be a top-level JSON array`);
  }
  return data;
}

export function writeAppsRegistry(apps: any[]): void {
  const sorted = [...apps].sort((a, b) =>
    String(a.name ?? "").localeCompare(String(b.name ?? "")),
  );
  fs.writeFileSync(
    APPS_REGISTRY_PATH,
    `${JSON.stringify(sorted, null, 2)}\n`,
  );
}

export function listAppFiles(
  options: { includeTemplates?: boolean } = {},
): string[] {
  const { includeTemplates = false } = options;
  if (!fs.existsSync(APPS_DIR)) return [];
  return fs
    .readdirSync(APPS_DIR)
    .filter(
      (file) =>
        file.endsWith(".json") && (includeTemplates || !file.startsWith("_")),
    )
    .sort();
}

export function getAllowedLicenses(): string[] {
  return getSchema().properties.license.enum as string[];
}

export function getAllowedFrappeVersions(): string[] {
  return getSchema().properties.frappe_versions.items.enum as string[];
}

export function getAllowedPrimaryCategories(): string[] {
  return getSchema().properties.category.enum as string[];
}

export function getAllowedCategories(): string[] {
  return getSchema().properties.categories.items.enum as string[];
}

export function readJson(filePath: string): unknown {
  try {
    return JSON.parse(fs.readFileSync(filePath, "utf8"));
  } catch {
    throw new Error(`Failed to parse JSON at ${filePath}`);
  }
}
