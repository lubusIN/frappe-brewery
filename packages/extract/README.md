# @lubusin/frappe-extract

Shared git-first metadata extractor for Frappe apps, used by `frappe-brewery` and `frappe-local`.

## Features

- **Git-first** — clones with `--depth 1` and extracts metadata locally without requiring GitHub API access (API is only needed as a fallback/enrichment).
- **Pluggable `GitRunner`** — use the default system `git` in CLI/CI, or pass a bundled `dugite` runner in Electron.
- **Unified icon discovery** — checks `app_icon_url`, `add_to_apps_screen`, `app_logo_url`, and common Frappe asset paths.
- **Flexible icon output** — `iconMode: "path" | "raw-url" | "embed" | "none"`, plus standalone `embedIconAsDataUrl()`.
- **Frappe compatibility helpers** — branch/dependency/CI version parsing.

## Usage

```ts
import { extractFromGit, extractFromLocal } from "@lubusin/frappe-extract";

// Remote repo with raw GitHub icon URL (brewery default)
const info = await extractFromGit("https://github.com/frappe/crm", {
  iconMode: "raw-url",
});

// Remote repo with embedded base64 data URI icon
const embedded = await extractFromGit("https://github.com/frappe/crm", {
  iconMode: "embed",
});

// Local directory
const local = await extractFromLocal("/path/to/my_app", {
  iconMode: "embed",
});
```
