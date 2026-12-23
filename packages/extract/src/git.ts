import { execFile } from "node:child_process";
import { promisify } from "node:util";
import type { GitRunner } from "./types.js";

const execFileAsync = promisify(execFile);

/**
 * Default git runner backed by the system `git` binary.
 */
export const systemGitRunner: GitRunner = async (args, cwd) => {
  try {
    const { stdout, stderr } = await execFileAsync("git", args, {
      cwd,
      maxBuffer: 10 * 1024 * 1024,
    });
    return {
      exitCode: 0,
      stdout: stdout ?? "",
      stderr: stderr ?? "",
    };
  } catch (err: unknown) {
    const e = err as { code?: number; stdout?: string; stderr?: string; message?: string };
    return {
      exitCode: typeof e.code === "number" ? e.code : 1,
      stdout: e.stdout ?? "",
      stderr: e.stderr ?? e.message ?? "",
    };
  }
};

/**
 * List remote branch names via `git ls-remote --heads`.
 */
export async function getRemoteBranches(
  repoUrl: string,
  git: GitRunner = systemGitRunner,
  cwd: string = process.cwd(),
): Promise<string[]> {
  const result = await git(["ls-remote", "--heads", "--", repoUrl], cwd);
  if (result.exitCode !== 0) {
    throw new Error(
      `Failed to query repository branches using git ls-remote: ${result.stderr || result.stdout}`,
    );
  }
  return result.stdout
    .split("\n")
    .filter((line) => line.includes("refs/heads/"))
    .map((line) => line.split("refs/heads/")[1].trim())
    .filter(Boolean);
}

/**
 * Detect the default branch of a remote repository via `git ls-remote --symref`.
 */
export async function getRemoteDefaultBranch(
  repoUrl: string,
  git: GitRunner = systemGitRunner,
  cwd: string = process.cwd(),
): Promise<string | null> {
  const result = await git(["ls-remote", "--symref", "--", repoUrl, "HEAD"], cwd);
  if (result.exitCode !== 0) return null;
  const match = result.stdout.match(/ref:\s+refs\/heads\/([^\s]+)\s+HEAD/);
  return match?.[1] ?? null;
}

/**
 * Detect the current branch of a local git checkout.
 */
export async function getCurrentBranch(
  localPath: string,
  git: GitRunner = systemGitRunner,
): Promise<string | null> {
  const result = await git(["branch", "--show-current"], localPath);
  if (result.exitCode !== 0) return null;
  const branch = result.stdout.trim();
  return branch || null;
}

/**
 * List remote git tag names via `git ls-remote --tags --refs`.
 */
export async function getRemoteTags(
  repoUrl: string,
  git: GitRunner = systemGitRunner,
  cwd: string = process.cwd(),
): Promise<string[]> {
  const result = await git(["ls-remote", "--tags", "--refs", "--", repoUrl], cwd);
  if (result.exitCode !== 0) {
    throw new Error(
      `Failed to query repository tags using git ls-remote: ${result.stderr || result.stdout}`,
    );
  }
  return result.stdout
    .split("\n")
    .filter((line) => line.includes("refs/tags/"))
    .map((line) => line.split("refs/tags/")[1].trim())
    .filter(Boolean);
}

/**
 * Resolve the full HEAD commit SHA of a local git checkout.
 */
export async function getHeadCommit(
  localPath: string,
  git: GitRunner = systemGitRunner,
): Promise<string | null> {
  const result = await git(["rev-parse", "HEAD"], localPath);
  if (result.exitCode !== 0) return null;
  const sha = result.stdout.trim().toLowerCase();
  return /^[a-f0-9]{40}$/.test(sha) ? sha : null;
}
