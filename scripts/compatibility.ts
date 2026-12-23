import {
  type BranchCompatibility,
  extractCiFrappeVersions,
  extractDependencyFrappeVersions,
  getFrappeVersionFromBranchName,
  toRawGitHubUrl,
} from "../packages/extract/src/index.js";
import { githubFetch } from "./github.js";

interface GitHubTree {
  tree: Array<{
    path: string;
    type: "blob" | "tree";
    size?: number;
  }>;
}

export async function fetchRawFile(
  owner: string,
  repo: string,
  branch: string,
  filePath: string,
): Promise<string | null> {
  try {
    const res = await fetch(toRawGitHubUrl({ owner, repo }, branch, filePath));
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
