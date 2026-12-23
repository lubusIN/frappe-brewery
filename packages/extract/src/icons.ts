import fs from "node:fs";
import path from "node:path";
import { extractAppLogoFromHooks, resolveAssetPath } from "./parse.js";
import type { IconMode, RepoRef } from "./types.js";

/**
 * Build the ordered list of candidate icon paths inside a Frappe app repo.
 */
export function getIconCandidates(appName: string): string[] {
  const dashName = appName.replace(/_/g, "-");
  const shortName = dashName.replace(/^frappe-/, "");

  const raw = [
    // public/images/
    `${appName}/public/images/${dashName}-logo.svg`,
    `${appName}/public/images/${dashName}-logo.png`,
    `${appName}/public/images/${shortName}-logo.svg`,
    `${appName}/public/images/${shortName}-logo.png`,
    `${appName}/public/images/${appName}-logo.svg`,
    `${appName}/public/images/${appName}-logo.png`,
    `${appName}/public/images/${appName}_logo.svg`,
    `${appName}/public/images/${appName}_logo.png`,
    `${appName}/public/images/${appName}-icon.svg`,
    `${appName}/public/images/${appName}-icon.png`,
    `${appName}/public/images/${appName}_icon.svg`,
    `${appName}/public/images/${appName}_icon.png`,
    `${appName}/public/images/frappe-${dashName}-logo.svg`,
    `${appName}/public/images/frappe-${dashName}-logo.png`,
    `${appName}/public/images/frappe-${appName}-logo.svg`,
    `${appName}/public/images/frappe-${appName}-logo.png`,
    `${appName}/public/images/logo.svg`,
    `${appName}/public/images/logo.png`,
    // public/
    `${appName}/public/${dashName}-logo.svg`,
    `${appName}/public/${dashName}-logo.png`,
    `${appName}/public/${shortName}-logo.svg`,
    `${appName}/public/${shortName}-logo.png`,
    `${appName}/public/${appName}_logo.svg`,
    `${appName}/public/${appName}_logo.png`,
    `${appName}/public/logo.svg`,
    `${appName}/public/logo.png`,
    // nested frontend/
    `${appName}/frontend/public/logo.svg`,
    `${appName}/frontend/public/logo.png`,
    `${appName}/frontend/public/${appName}_logo.svg`,
    `${appName}/frontend/public/${appName}_logo.png`,
    `${appName}/frontend/public/favicon.svg`,
    `${appName}/frontend/public/favicon.png`,
    // root frontend/
    `frontend/src/assets/${appName}-icon.svg`,
    `frontend/src/assets/${appName}-logo.svg`,
    `frontend/public/${appName}_logo.svg`,
    `frontend/public/${appName}_logo.png`,
    `frontend/public/${appName}-logo.svg`,
    `frontend/public/${appName}-logo.png`,
    `frontend/public/logo.svg`,
    `frontend/public/logo.png`,
    `frontend/public/favicon.png`,
    `frontend/public/favicon.svg`,
    // desk/ and root public/
    `desk/public/favicon.svg`,
    `desk/public/logo.svg`,
    `public/favicon.svg`,
    `public/logo.svg`,
    `public/logo.png`,
  ];

  // Deduplicate while preserving priority order
  return [...new Set(raw)];
}

/**
 * Find the app icon inside a local checkout directory.
 * Returns either a repo-relative file path or an absolute HTTP(S) URL if declared in hooks.py.
 */
export function findIconLocation(
  appName: string,
  dir: string,
  hooksContent = "",
): string | null {
  const hookLogo = extractAppLogoFromHooks(hooksContent, appName);
  if (hookLogo) {
    if (/^https?:\/\//i.test(hookLogo)) {
      return hookLogo;
    }
    const resolvedPath = resolveAssetPath(hookLogo);
    if (resolvedPath && fs.existsSync(path.join(dir, resolvedPath))) {
      return resolvedPath;
    }
  }

  for (const candidate of getIconCandidates(appName)) {
    if (fs.existsSync(path.join(dir, candidate))) {
      return candidate;
    }
  }

  return null;
}

/**
 * Infer MIME type for common icon extensions.
 */
function getIconMimeType(filePath: string): string {
  const ext = path.extname(filePath).toLowerCase();
  switch (ext) {
    case ".svg":
      return "image/svg+xml";
    case ".png":
      return "image/png";
    case ".jpg":
    case ".jpeg":
      return "image/jpeg";
    case ".webp":
      return "image/webp";
    case ".ico":
      return "image/x-icon";
    default:
      return "application/octet-stream";
  }
}

/**
 * Read a local icon file and encode it as a base64 `data:` URI.
 */
export function embedIconAsDataUrl(filePath: string): string | null {
  if (!fs.existsSync(filePath)) return null;
  const mimeType = getIconMimeType(filePath);
  const base64 = fs.readFileSync(filePath).toString("base64");
  return `data:${mimeType};base64,${base64}`;
}

/**
 * Build a `raw.githubusercontent.com` URL for a repo-relative path.
 */
export function toRawGitHubUrl(
  repoRef: RepoRef,
  branch: string,
  relativePath: string,
): string {
  const cleanRel = relativePath.replace(/^\/+/, "");
  return `https://raw.githubusercontent.com/${repoRef.owner}/${repoRef.repo}/refs/heads/${branch}/${cleanRel}`;
}

/**
 * Format an icon location according to the requested `IconMode`.
 */
export function formatIcon(
  location: string | null,
  dir: string,
  mode: IconMode,
  options?: { repoRef?: RepoRef; branch?: string },
): string | null {
  if (!location || mode === "none") return null;

  // Already an external URL declared in hooks.py
  if (/^https?:\/\//i.test(location)) {
    return location;
  }

  switch (mode) {
    case "path":
      return location;
    case "embed":
      return embedIconAsDataUrl(path.join(dir, location));
    case "raw-url": {
      if (!options?.repoRef || !options?.branch) {
        return location;
      }
      return toRawGitHubUrl(options.repoRef, options.branch, location);
    }
    default:
      return location;
  }
}
