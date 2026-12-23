import fs from "node:fs";
import path from "node:path";

/**
 * Build safe `pip-audit` arguments that avoid executing untrusted Python build
 * hooks or dependency resolution. Returns `null` when no lockfile or fully
 * pinned `requirements.txt` is present.
 */
export function getSafePipAuditArgs(projectDir: string): string[] | null {
  const lockfiles = fs
    .readdirSync(projectDir)
    .filter((name) => /^pylock(?:\.[a-z\d_-]+)?\.toml$/i.test(name));
  if (lockfiles.length > 0) {
    return ["--locked", "--no-deps", "--disable-pip", "."];
  }

  const requirementsPath = path.join(projectDir, "requirements.txt");
  if (!fs.existsSync(requirementsPath)) return null;

  const requirements = fs
    .readFileSync(requirementsPath, "utf8")
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith("#"));
  const exactRequirement =
    /^[a-z\d][a-z\d._-]*(?:\[[a-z\d,._-]+\])?==[^\s;]+(?:\s*;.+)?$/i;
  if (
    requirements.length === 0 ||
    requirements.some((line) => !exactRequirement.test(line))
  ) {
    return null;
  }

  return ["--requirement", requirementsPath, "--no-deps", "--disable-pip"];
}
