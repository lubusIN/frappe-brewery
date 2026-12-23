import { parseRepoUrl } from "../packages/extract/src/index.js";
import { githubFetch } from "./github.js";
import { formatApp } from "./format-apps.js";
import { readAppsRegistry, writeAppsRegistry } from "./schema.js";

async function main() {
  const registry = readAppsRegistry();
  let updated = 0;

  for (let i = 0; i < registry.length; i++) {
    const app = registry[i];
    if (!app.repo) continue;

    let parsed;
    try {
      parsed = parseRepoUrl(app.repo);
    } catch {
      console.warn(`⚠️  Skipping ${app.name}: invalid repo URL ${app.repo}`);
      continue;
    }

    try {
      const repoData = (await githubFetch(
        `/repos/${parsed.owner}/${parsed.repo}`,
      )) as { stargazers_count?: number } | null;

      if (
        typeof repoData?.stargazers_count === "number" &&
        repoData.stargazers_count !== app.stars
      ) {
        registry[i] = formatApp({ ...app, stars: repoData.stargazers_count });
        console.log(
          `  ★ ${app.name}: ${app.stars ?? 0} → ${repoData.stargazers_count}`,
        );
        updated++;
      }
    } catch (err: any) {
      console.warn(`⚠️  Failed to fetch stars for ${app.name}: ${err.message}`);
    }
  }

  if (updated > 0) {
    writeAppsRegistry(registry);
    console.log(`\n✅ Updated star counts for ${updated} app(s)`);
  } else {
    console.log("✅ All star counts are already up to date");
  }
}

main().catch((err) => {
  console.error("❌", err.message);
  process.exit(1);
});
