import assert from "node:assert/strict";
import test from "node:test";
import {
  extractAppLogoFromHooks,
  resolveAssetPath,
} from "../src/index.js";

test("resolveAssetPath maps Frappe /assets/<app>/... URLs to <app>/public/...", () => {
  assert.equal(
    resolveAssetPath("/assets/crm/images/logo.svg"),
    "crm/public/images/logo.svg",
  );
  assert.equal(
    resolveAssetPath("assets/wiki/images/frappe-wiki-logo.svg"),
    "wiki/public/images/frappe-wiki-logo.svg",
  );
  assert.equal(resolveAssetPath("/images/logo.svg"), null);
});

test("extractAppLogoFromHooks extracts app_icon_url", () => {
  const hooks = `
app_name = "crm"
app_title = "Frappe CRM"
app_icon_url = "/assets/crm/images/logo.svg"
`;
  assert.equal(
    extractAppLogoFromHooks(hooks, "crm"),
    "/assets/crm/images/logo.svg",
  );
});

test("extractAppLogoFromHooks extracts logo from add_to_apps_screen", () => {
  const hooks = `
add_to_apps_screen = [
\t{
\t\t"name": "wiki",
\t\t"logo": "/assets/wiki/images/frappe-wiki-logo.svg",
\t\t"title": "Wiki",
\t\t"route": "/wiki-app",
\t\t"has_permission": "wiki.utils.check_app_permission",
\t}
]
`;
  assert.equal(
    extractAppLogoFromHooks(hooks, "wiki"),
    "/assets/wiki/images/frappe-wiki-logo.svg",
  );
});

test("extractAppLogoFromHooks prefers matching name in add_to_apps_screen", () => {
  const hooks = `
add_to_apps_screen = [
  {
    "name": "other_app",
    "logo": "/assets/other_app/images/other.svg",
  },
  {
    "name": "wiki",
    "logo": "/assets/wiki/images/frappe-wiki-logo.svg",
  },
]
`;
  assert.equal(
    extractAppLogoFromHooks(hooks, "wiki"),
    "/assets/wiki/images/frappe-wiki-logo.svg",
  );
});

test("extractAppLogoFromHooks ignores commented-out app_icon_url", () => {
  const hooks = `
# app_icon_url = "/assets/crm/images/old.svg"
add_to_apps_screen = [
  {
    "name": "crm",
    "logo": "/assets/crm/images/logo.svg",
  }
]
`;
  assert.equal(
    extractAppLogoFromHooks(hooks, "crm"),
    "/assets/crm/images/logo.svg",
  );
});

test("extractAppLogoFromHooks returns null when neither hook is present", () => {
  assert.equal(extractAppLogoFromHooks('app_title = "Demo"', "demo"), null);
  assert.equal(extractAppLogoFromHooks("", "demo"), null);
});
