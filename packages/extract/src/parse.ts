import type { ParsedHooks, RepoRef } from "./types.js";

/**
 * Parse a GitHub repository URL into `{ owner, repo }`.
 * Returns `null` if the URL is not a GitHub HTTP(S) or SSH URL.
 */
export function tryParseGitHubRepoUrl(url: string): RepoRef | null {
  const trimmed = url.trim();

  // Support git@github.com:owner/repo(.git)
  const sshMatch = trimmed.match(/^git@github\.com:([^/]+)\/([^/]+?)(?:\.git)?$/i);
  if (sshMatch) {
    return { owner: sshMatch[1], repo: sshMatch[2] };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }

  const parts = parsed.pathname.split("/").filter(Boolean);
  let repo = parts[1] ?? "";
  if (repo.endsWith(".git")) repo = repo.slice(0, -4);

  const owner = parts[0] ?? "";
  const validOwner = /^[a-z\d](?:[a-z\d-]{0,37}[a-z\d])?$/i.test(owner);
  const validRepo = /^[a-z\d._-]+$/i.test(repo);
  if (
    !["http:", "https:"].includes(parsed.protocol) ||
    parsed.hostname.toLowerCase() !== "github.com" ||
    parsed.username ||
    parsed.password ||
    parsed.search ||
    parsed.hash ||
    parts.length !== 2 ||
    !validOwner ||
    !validRepo
  ) {
    return null;
  }

  return { owner, repo };
}

/**
 * Strict GitHub repository URL parser (throws on invalid URL).
 */
export function parseRepoUrl(url: string): RepoRef {
  const parsed = tryParseGitHubRepoUrl(url);
  if (!parsed) {
    throw new Error(`Invalid GitHub URL: ${url}`);
  }
  return parsed;
}

/**
 * Convert an app name or repo name to a URL-friendly slug.
 */
export function toSlug(str: string): string {
  return str
    .toLowerCase()
    .replace(/_/g, "-")
    .replace(/[^a-z0-9-]/g, "");
}

/**
 * Derive a fallback name from any git URL (HTTPS or SSH) or path.
 */
export function extractRepoNameFromSource(source: string): string {
  const clean = source.trim().replace(/\/+$/, "").replace(/\.git$/, "");
  const segments = clean.split(/[/:]/).filter(Boolean);
  return segments[segments.length - 1] || "unknown_app";
}

/**
 * Map a Frappe `/assets/<app>/...` URL to a repo-relative `<app>/public/...` path.
 */
export function resolveAssetPath(assetUrl: string): string | null {
  const trimmed = assetUrl.trim();
  const match = trimmed.match(/^\/?assets\/([^/]+)\/(.+)$/);
  if (!match) return null;
  const [, assetApp, rest] = match;
  return `${assetApp}/public/${rest}`;
}

/**
 * Extract a string assignment from `hooks.py`, supporting triple-quoted
 * strings (`"""..."""`, `'''...'''`), standard quotes, and optional `_("...")`.
 */
function extractHooksString(content: string, fieldName: string): string | null {
  const tripleMatch = content.match(
    new RegExp(
      `^[ \\t]*${fieldName}\\s*=\\s*(?:_\\()?("""|''')([\\s\\S]*?)\\1`,
      "m",
    ),
  );
  if (tripleMatch?.[2] !== undefined) {
    const value = tripleMatch[2].replace(/\s+/g, " ").trim();
    return value || null;
  }

  const singleMatch = content.match(
    new RegExp(
      `^[ \\t]*${fieldName}\\s*=\\s*(?:_\\()?(["'])(.+?)\\1`,
      "m",
    ),
  );
  return singleMatch?.[2]?.trim() || null;
}

/**
 * Extract an app title from `hooks.py` content.
 * Handles optional Frappe translation wrapper `_("...")`.
 */
export function extractAppTitle(content: string): string | null {
  return extractHooksString(content, "app_title");
}

/**
 * Extract an app description from `hooks.py` content.
 * Handles triple-quoted strings and optional Frappe translation wrapper `_("...")`.
 */
export function extractAppDescription(content: string): string | null {
  return extractHooksString(content, "app_description");
}

/**
 * Extract the canonical `app_name` from `hooks.py` content.
 */
export function extractAppName(content: string): string | null {
  return extractHooksString(content, "app_name");
}

/**
 * Extract `app_license` from `hooks.py` content.
 */
export function extractHooksLicense(content: string): string | null {
  return extractHooksString(content, "app_license");
}

/**
 * Extract `required_apps` from `hooks.py` content (always includes `"frappe"`).
 */
export function extractRequiredApps(hooksContent: string): string[] {
  const deps: string[] = ["frappe"];
  const match = hooksContent.match(/^[ \t]*required_apps\s*=\s*\[([^\]]+)\]/m);
  if (match) {
    const items = match[1]
      .split(",")
      .map((s) => s.trim().replace(/["']/g, ""))
      .filter(Boolean);
    for (const item of items) {
      let appName = item.split("/").pop();
      if (appName) {
        if (appName.endsWith(".git")) appName = appName.slice(0, -4);
        if (!deps.includes(appName)) deps.push(appName);
      }
    }
  }
  return deps;
}

/**
 * Extract the best declared app logo URL/path from `hooks.py`.
 * Checks (in priority order):
 *   1. `app_icon_url`
 *   2. `add_to_apps_screen` (prefers entry matching `appName`, falls back to first logo)
 *   3. `app_logo_url`
 */
export function extractAppLogoFromHooks(
  hooksContent: string,
  appName: string,
): string | null {
  if (!hooksContent) return null;

  // 1. app_icon_url = "/assets/<app>/..."
  const appIconMatch = hooksContent.match(
    /^[ \t]*app_icon_url\s*=\s*["']([^"']+)["']/m,
  );
  if (appIconMatch?.[1]) {
    return appIconMatch[1].trim();
  }

  // 2. add_to_apps_screen = [ { "name": "...", "logo": "..." }, ... ]
  const appsScreenMatch = hooksContent.match(
    /^[ \t]*add_to_apps_screen\s*=\s*\[([\s\S]*?)\]/m,
  );
  if (appsScreenMatch?.[1]) {
    const block = appsScreenMatch[1];
    const entries = [...block.matchAll(/\{([\s\S]*?)\}/g)].map((m) => m[1]);
    let firstLogo: string | null = null;

    for (const entry of entries) {
      const logoMatch = entry.match(/["']logo["']\s*:\s*["']([^"']+)["']/);
      if (!logoMatch?.[1]) continue;
      const logo = logoMatch[1].trim();
      if (!firstLogo) firstLogo = logo;

      const nameMatch = entry.match(/["']name["']\s*:\s*["']([^"']+)["']/);
      if (nameMatch?.[1]?.trim() === appName) {
        return logo;
      }
    }

    if (firstLogo) return firstLogo;
  }

  // 3. app_logo_url = "/assets/<app>/..."
  const appLogoMatch = hooksContent.match(
    /^[ \t]*app_logo_url\s*=\s*["']([^"']+)["']/m,
  );
  if (appLogoMatch?.[1]) {
    return appLogoMatch[1].trim();
  }

  return null;
}

/**
 * Parse all relevant metadata fields from a `hooks.py` file.
 */
export function parseHooks(hooksContent: string, fallbackAppName = ""): ParsedHooks {
  const appName = extractAppName(hooksContent);
  const effectiveName = appName || fallbackAppName;
  return {
    appName,
    title: extractAppTitle(hooksContent),
    description: extractAppDescription(hooksContent),
    license: extractHooksLicense(hooksContent),
    requiredApps: hooksContent ? extractRequiredApps(hooksContent) : ["frappe"],
    logo: extractAppLogoFromHooks(hooksContent, effectiveName),
  };
}

/**
 * Extract project name from `pyproject.toml`.
 */
export function extractPyprojectName(pyprojectContent: string): string | null {
  const match = pyprojectContent.match(/^[ \t]*name\s*=\s*["'](.+?)["']/m);
  return match?.[1]?.trim() || null;
}

/**
 * Extract package version from the `[project]` table of `pyproject.toml`.
 */
export function extractPyprojectVersion(pyprojectContent: string): string | null {
  const sectionMatch = pyprojectContent.match(
    /^\[project\][ \t]*\r?\n([\s\S]*?)(?=^\[|(?![\s\S]))/m,
  );
  if (!sectionMatch) return null;
  const versionMatch = sectionMatch[1].match(
    /^[ \t]*version\s*=\s*["']([^"']+)["']/m,
  );
  return versionMatch?.[1]?.trim() || null;
}

/**
 * Extract `__version__` from a Frappe app's `<app>/__init__.py` file.
 */
export function extractInitVersion(initContent: string): string | null {
  const match = initContent.match(
    /^[ \t]*__version__\s*=\s*["']([^"']+)["']/m,
  );
  return match?.[1]?.trim() || null;
}

/**
 * Extract `[tool.bench.frappe-dependencies]` from `pyproject.toml`.
 * Returns `frappeCore` (the `frappe` constraint string, if declared) and
 * `dependencies` (all other Frappe app constraints).
 */
export function extractFrappeDependencies(pyprojectContent: string): {
  frappeCore: string | null;
  dependencies: Record<string, string>;
} {
  let frappeCore: string | null = null;
  const dependencies: Record<string, string> = {};

  const sectionMatch = pyprojectContent.match(
    /^\[tool\.bench\.frappe-dependencies\][ \t]*\r?\n([\s\S]*?)(?=^\[|(?![\s\S]))/m,
  );
  if (!sectionMatch) {
    return { frappeCore, dependencies };
  }

  for (const rawLine of sectionMatch[1].split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const match = line.match(
      /^([a-zA-Z0-9_-]+)\s*=\s*(?:\{\s*version\s*=\s*)?["']([^"']+)["']/,
    );
    if (!match) continue;
    const key = match[1].replace(/-/g, "_");
    const constraint = match[2].trim();
    if (key === "frappe") {
      frappeCore = constraint;
    } else {
      dependencies[key] = constraint;
    }
  }

  return { frappeCore, dependencies };
}

/**
 * Extract license string from `pyproject.toml` (supports inline string and `{ text = "..." }`).
 */
export function extractPyprojectLicense(pyprojectContent: string): string | null {
  const match = pyprojectContent.match(
    /^[ \t]*license\s*=\s*(?:\{\s*text\s*=\s*)?["']([^"']+)["']/m,
  );
  if (match?.[1] && !match[0].includes("file")) {
    return match[1].trim();
  }
  return null;
}

/**
 * Detect common open-source license identifiers from LICENSE file contents.
 */
export function detectLicenseFromText(licenseContent: string): string | null {
  if (/\bMIT License\b|\bMIT\b/i.test(licenseContent)) return "MIT";
  if (/\bGNU Affero General Public License\b|\bAGPL\b/i.test(licenseContent)) {
    return "AGPL-3.0";
  }
  if (/\bGNU Lesser General Public License\b|\bLGPL\b/i.test(licenseContent)) {
    return "LGPL-3.0";
  }
  if (/\bGNU General Public License\b|\bGPL\b/i.test(licenseContent)) {
    return "GPL-3.0";
  }
  if (/\bApache License\b/i.test(licenseContent)) return "Apache-2.0";
  if (/\bISC License\b|\bISC\b/i.test(licenseContent)) return "ISC";
  if (/\bMozilla Public License\b/i.test(licenseContent)) return "MPL-2.0";
  if (/\bBSD\b/i.test(licenseContent)) return "BSD-3-Clause";
  return null;
}

/**
 * Normalize a license string (e.g. from SPDX or hooks.py).
 * Strips `-only` / `-or-later` suffixes and matches known casing when `allowed` is provided.
 */
export function normalizeLicense(
  raw: string | null | undefined,
  allowed?: readonly string[],
): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed === "NOASSERTION") return null;

  const normalized = trimmed.replace(/-only$/i, "").replace(/-or-later$/i, "");

  if (allowed && allowed.length > 0) {
    const match = allowed.find(
      (item) => item.toLowerCase() === normalized.toLowerCase(),
    );
    return match ?? "other";
  }

  return normalized.toUpperCase();
}
