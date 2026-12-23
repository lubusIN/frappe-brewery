import fs from "node:fs";
import path from "node:path";
import {
  getAllowedCategories,
  getAllowedPrimaryCategories,
} from "./schema.js";

const TEMPLATE_PATH = path.join(
  process.cwd(),
  ".github",
  "ISSUE_TEMPLATE",
  "submit-app.yml",
);

function syncDropdownOptions(
  templateStr: string,
  fieldId: string,
  options: string[],
): string {
  const yamlOptions = options.map((opt) => `        - ${opt}`).join("\n");
  const regex = new RegExp(
    `(id:\\s*${fieldId}\\b[\\s\\S]*?\\n\\s+options:\\n)(?:\\s+- [^\\n]+\\n)+(\\s+validations:)`,
  );

  if (!regex.test(templateStr)) {
    throw new Error(
      `Could not find the target options block for "${fieldId}" in submit-app.yml.`,
    );
  }

  return templateStr.replace(regex, `$1${yamlOptions}\n$2`);
}

function main() {
  if (!fs.existsSync(TEMPLATE_PATH)) {
    console.error(`Issue template not found: ${TEMPLATE_PATH}`);
    process.exit(1);
  }

  const primaryCategories = getAllowedPrimaryCategories();
  const categories = getAllowedCategories();

  const templateStr = fs.readFileSync(TEMPLATE_PATH, "utf8");
  let nextStr = syncDropdownOptions(templateStr, "category", primaryCategories);
  nextStr = syncDropdownOptions(nextStr, "categories", categories);

  if (templateStr !== nextStr) {
    fs.writeFileSync(TEMPLATE_PATH, nextStr);
    console.log(
      `✅ Synced ${primaryCategories.length} primary categories and ${categories.length} secondary categories to submit-app.yml`,
    );
  } else {
    console.log("✅ submit-app.yml categories are already up to date.");
  }
}

main();
