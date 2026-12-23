import {
  getRemoteBranches,
  getRemoteDefaultBranch,
} from "../packages/extract/src/index.js";
import { syncHybridReleasesForApp } from "./add-release.js";
import { readAppsRegistry } from "./schema.js";

async function main() {
  const registry = readAppsRegistry();
  let addedCount = 0;
  let failedCount = 0;

  for (const app of registry) {
    if (!app.name || !app.repo) continue;

    let branchNames: string[] = [];
    let defaultBranch: string | undefined;
    try {
      const [branches, defBranch] = await Promise.all([
        getRemoteBranches(app.repo),
        getRemoteDefaultBranch(app.repo),
      ]);
      branchNames = branches;
      defaultBranch = defBranch ?? undefined;
    } catch (err: any) {
      console.warn(`  ⚠️  ${app.name}: could not list branches: ${err.message}`);
    }

    const fallbackFrappeCore = app.min_frappe_version
      ? `>=${app.min_frappe_version}`
      : undefined;

    const { results, warnings } = await syncHybridReleasesForApp({
      appName: app.name,
      repoUrl: app.repo,
      branchNames,
      defaultBranch,
      installBranches: app.install_branches as Record<string, string> | undefined,
      fallbackFrappeCore,
    });

    for (const item of results) {
      if (item.added) {
        console.log(
          `  ✅ ${app.name} (${item.source}:${item.ref} → ${item.release.branch}): added ${item.release.version} (${item.release.commit.slice(0, 7)})`,
        );
        addedCount++;
      } else {
        console.log(
          `  → ${app.name} (${item.source}:${item.ref}): up to date (${item.release.version})`,
        );
      }
    }

    for (const warning of warnings) {
      console.warn(`  ⚠️  ${app.name}: ${warning}`);
      failedCount++;
    }
  }

  console.log(
    `\nDone: ${addedCount} new release(s) added, ${failedCount} warning(s).`,
  );
}

main().catch((err) => {
  console.error("❌", err.message);
  process.exit(1);
});
