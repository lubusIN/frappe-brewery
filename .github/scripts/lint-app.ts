import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseRepoUrl } from "../../packages/extract/src/index.js";
import { lintRepository } from "../../packages/lint/src/index.js";

export function lintApp(appJsonPath: string): boolean {
  const absolutePath = path.resolve(process.cwd(), appJsonPath);
  if (!fs.existsSync(absolutePath)) {
    throw new Error(`App JSON not found at ${absolutePath}`);
  }

  const app = JSON.parse(fs.readFileSync(absolutePath, "utf-8"));
  const repository = app.repo;

  if (!repository) {
    throw new Error("Repository URL not found in JSON.");
  }

  const { owner, repo } = parseRepoUrl(repository);
  const repoUrl = `https://github.com/${owner}/${repo}.git`;

  let branches: string[] = [];
  if (app.name) {
    const manifestPath = path.resolve(process.cwd(), "apps", `${app.name}.json`);
    if (fs.existsSync(manifestPath)) {
      const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf-8"));
      if (Array.isArray(manifest.releases)) {
        branches = manifest.releases
          .map((r: { branch?: string }) => r.branch)
          .filter((b: unknown): b is string => typeof b === "string" && b.length > 0);
      }
    }
  }

  const result = lintRepository({
    repoUrl,
    branches,
    reportPath: "linter_report.md",
  });

  if (result.passed) {
    console.log("✅ All linters passed on all branches.");
  } else {
    console.error("❌ Linters failed on one or more branches.");
  }

  return result.passed;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const targetJson = process.argv[2];
  if (!targetJson) {
    console.error("Usage: npx tsx scripts/lint-app.ts <path-to-app.json>");
    process.exit(1);
  }
  try {
    const success = lintApp(targetJson);
    process.exit(success ? 0 : 1);
  } catch (err: any) {
    console.error(err.message || err);
    process.exit(1);
  }
}
