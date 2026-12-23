<p align="center"><img height="50" src=".github/assets/logo.svg"></p>

<img src=".github/assets/banner.png" />

[![Getting Started](https://img.shields.io/badge/Documentation-000?style=for-the-badge&logo=googledocs&logoColor=fff)](https://frappe-brewery.lubus.in/docs) [![App Demo](https://img.shields.io/badge/Live%20Preview-3858e9?style=for-the-badge&logo=data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIGZpbGw9Im5vbmUiIHZpZXdCb3g9IjAgMCAyNCAyNCIgc3Ryb2tlLXdpZHRoPSIxLjUiIHN0cm9rZT0iI0ZGRiI+CiAgPHBhdGggc3Ryb2tlLWxpbmVjYXA9InJvdW5kIiBzdHJva2UtbGluZWpvaW49InJvdW5kIiBkPSJNOSAxNy4yNXYxLjAwN2EzIDMgMCAwIDEtLjg3OSAyLjEyMkw3LjUgMjFoOWwtLjYyMS0uNjIxQTMgMyAwIDAgMSAxNSAxOC4yNTdWMTcuMjVtNi0xMlYxNWEyLjI1IDIuMjUgMCAwIDEtMi4yNSAyLjI1SDUuMjVBMi4yNSAyLjI1IDAgMCAxIDMgMTVWNS4yNW0xOCAwQTIuMjUgMi4yNSAwIDAgMCAxOC43NSAzSDUuMjVBMi4yNSAyLjI1IDAgMCAwIDMgNS4yNW0xOCAwVjEyYTIuMjUgMi4yNSAwIDAgMS0yLjI1IDIuMjVINS4yNUEyLjI1IDIuMjUgMCAwIDEgMyAxMlY1LjI1IiAvPgo8L3N2Zz4K&logoSize=auto&logoColor=fff)](https://frappe-brewery.lubus.in/)

# Frappe Brewery

An open app registry for the Frappe Apps.

> [!WARNING]
> The checks, automated validations, and app extraction workflows are currently under active development. They may occasionally be fragile or produce false positives. If your app fails validation unexpectedly, please let us know!


- **Open data** all app entries are plain JSON, versioned in Git
- **GitHub-based submissions** submit apps via Pull Request
- **Static JSON API** no database, consumed directly by tools
- **Built for** Frappe Local, hosting platforms, and community tooling

## Using the API

The registry exposes a static JSON API via Cloudflare Pages:

```bash
# All apps (enriched index)
GET https://frappe-brewery.lubus.in/index/apps.json

# Marketplace-compatible apps list
GET https://frappe-brewery.lubus.in/apps.json

# Release manifest by app name
GET https://frappe-brewery.lubus.in/apps/erpnext.json

# Categories
GET https://frappe-brewery.lubus.in/index/categories.json

# Stats
GET https://frappe-brewery.lubus.in/index/stats.json
```

Dynamic API endpoints (via Cloudflare Pages Functions):

```bash
GET /api/apps
GET /api/apps?frappe_version=15
GET /api/apps?category=CRM
GET /api/apps/:name
GET /api/categories
```

## Submitting an App
You can submit an app using either GitHub Issues (recommended) or a manual Pull Request.

**Method 1: Via GitHub Issues (Recommended)**
1. Open a new [App Submission Issue](https://github.com/lubusIN/frappe-brewery/issues/new?template=submit-app.yml)
2. Provide your repository URL and select primary and secondary categories
3. The registry bot will automatically extract metadata and create a Pull Request once accepted.

**Method 2: Via Pull Request**
1. Fork this repository
2. Add your app entry to `apps.json` and create its release manifest at `apps/<name>.json` (matching `frappe/marketplace`)
3. Run `npm run brewery:validate` locally
4. Open a Pull Request

## Repository Structure

```
frappe-brewery/
├── apps.json           # Marketplace-compatible app registry
├── apps/               # Release manifests (apps/<name>.json)
├── index/              # Generated enriched index files (auto-committed by CI)
├── packages/           # Shared packages (@lubusin/frappe-extract, @lubusin/frappe-lint)
├── shared/             # Shared JSON schemas, types, and HTTP helpers
├── scripts/            # Maintainer CLI, build, and sync scripts
├── src/                # Vue 3 SPA frontend code
├── functions/          # Cloudflare Pages Functions (API endpoints)
└── .github/            # Workflows, CI scripts, actions, and Issue templates
```

## Local Development

```bash
# Install dependencies
npm install

# Validate all app files
npm run brewery:validate

# Format all app files
npm run brewery:format

# Generate index files
npm run brewery:build

# Extract app metadata from a GitHub repo URL
npm run brewery:extract https://github.com/your-org/your-app

# Sync allowed categories to GitHub issue template
npm run brewery:sync

# Start the website locally
npm run dev
```

## Support

This is an open-source project built and maintained by [LUBUS](https://lubus.in) in our own time alongside client work. We respond when we can, and clear, reproducible reports get the fastest answers.

* **Community Help:** Have a question, hit a bug, or want to suggest a feature? [Open an issue](../../issues) or [start a discussion](../../discussions) and we’ll point you in the right direction.
* **Commercial Support:** Need dedicated assistance, custom development, or priority support for your organization? [Book a call](https://book.lubus.in/).
* **Sponsor:** This project stays open and free. If it saves you time or powers your work, [sponsoring on GitHub](https://github.com/sponsors/lubusIN) buys us more time to ship improvements, fix issues faster, and share more tools with the community.

## Contributing

Contributions are welcome!

* **Guidelines:** Review our [Contributing Guidelines](https://github.com/lubusIN/.github/blob/main/CONTRIBUTING.md) before getting started.
* **Security:** Found a vulnerability? Please follow our [Security Policy](https://github.com/lubusIN/.github/blob/main/SECURITY.md) instead of opening a public issue.

## More Frappe Tools

Explore more open-source tools we're building for the Frappe ecosystem.

<table>
  <tr>
    <td width="50%" valign="top">
      <a href="https://github.com/lubusIN/frappe-local">
        <img src="https://raw.githubusercontent.com/lubusIN/frappe-local/main/.github/assets/logo.svg" alt="Frappe Local" height="50">
      </a>
      <br>
      Manage Frappe benches and sites visually.
    </td>
    <td width="50%" valign="top">
      <a href="https://github.com/lubusIN/frappe-playground">
        <img src="https://raw.githubusercontent.com/lubusIN/frappe-playground/main/.github/assets/logo.svg" alt="Frappe Playground" height="50">
      </a>
      <br>
      Run Frappe entirely in your browser.
    </td>
  </tr>

  <tr>
    <td width="50%" valign="top">
      <a href="https://github.com/lubusIN/frappe-vault">
        <img src="https://raw.githubusercontent.com/lubusIN/frappe-vault/main/.github/assets/logo.svg" alt="Frappe Vault" height="50">
      </a>
      <br>
      Manage secrets and passwords with Frappe.
    </td>
    <td width="50%" valign="top">
      <a href="https://github.com/lubusIN/wp-frappe-data-store">
        <img src="https://raw.githubusercontent.com/lubusIN/wp-frappe-data-store/main/.github/assets/logo.svg" alt="WP Frappe Data Store" height="50">
      </a>
      <br>
      React Data store for WordPress.
    </td>
  </tr>
</table>

[Explore all LUBUS projects →](https://github.com/lubusIN)

## Meet Your Artisans

[LUBUS](https://lubus.in/?utm_source=github&utm_medium=open-source&utm_campaign=frappe-brewery) is a web design agency based in Mumbai.

<a href="https://book.lubus.in/">
<img src="https://raw.githubusercontent.com/lubusIN/.github/refs/heads/main/profile/banner.png" />
</a>

## License

Frappe Brewery is open-sourced licensed under the [MIT License](LICENSE).
