import fs from "node:fs";
import path from "node:path";
import { formatApp } from "../../scripts/format-apps.js";
import {
  APPS_DIR,
  readAppsRegistry,
  writeAppsRegistry,
} from "../../scripts/schema.js";

const COMMENTS_PATH = path.join(process.cwd(), "issue-comments.json");

async function main() {
  if (!fs.existsSync(COMMENTS_PATH)) {
    console.error(
      `Missing ${path.basename(COMMENTS_PATH)}. Fetch issue comments before running this script.`,
    );
    process.exit(1);
  }

  const comments = JSON.parse(fs.readFileSync(COMMENTS_PATH, "utf8"));
  if (!Array.isArray(comments)) {
    throw new Error("Issue comments payload must be an array.");
  }

  const botComment = comments
    .toReversed()
    .find(
      (c: any) =>
        c.user.login === "github-actions[bot]" &&
        c.body.includes("<summary>Raw JSON (Do not edit this block)</summary>"),
    );

  if (!botComment) {
    console.error(
      "Could not find the automated comment with the extracted JSON.",
    );
    process.exit(1);
  }

  const jsonMatch = botComment.body.match(/```json\n([\s\S]+?)\n```/);
  if (!jsonMatch) {
    console.error("Could not extract JSON from the comment body.");
    process.exit(1);
  }

  let app;
  try {
    app = JSON.parse(jsonMatch[1]);
  } catch {
    console.error("Failed to parse extracted JSON.");
    process.exit(1);
  }

  if (!app.name) {
    console.error("Extracted JSON is missing a name.");
    process.exit(1);
  }

  const formatted = formatApp(app);
  const registry = readAppsRegistry();
  const idx = registry.findIndex((entry) => entry.name === formatted.name);
  if (idx >= 0) {
    registry[idx] = formatted;
  } else {
    registry.push(formatted);
  }
  writeAppsRegistry(registry);

  const manifestPath = path.join(APPS_DIR, `${formatted.name}.json`);
  if (!fs.existsSync(manifestPath)) {
    fs.writeFileSync(
      manifestPath,
      `${JSON.stringify({ name: formatted.name, releases: [] }, null, 2)}\n`,
    );
    console.log(`Successfully created apps/${formatted.name}.json`);
  }

  console.log(`Successfully updated apps.json with ${formatted.name}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
