import assert from "node:assert/strict";
import test from "node:test";
import {
  extractAppDescription,
  extractAppLogoFromHooks,
  extractFrappeDependencies,
  extractInitVersion,
  extractPyprojectVersion,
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

test("extracts package version from pyproject.toml and __init__.py", () => {
  const pyproject = `
[build-system]
requires = ["flit_core >=3.4,<4"]

[project]
name = "helpdesk"
version = "1.27.0"

[tool.some-other]
version = "9.9.9"
`;
  assert.equal(extractPyprojectVersion(pyproject), "1.27.0");
  assert.equal(extractInitVersion('__version__ = "2.3.4"\n'), "2.3.4");
  assert.equal(extractPyprojectVersion('[project]\nname = "demo"\n'), null);
});

test("extracts frappe_core and dependencies from tool.bench.frappe-dependencies", () => {
  const pyproject = `
[project]
name = "helpdesk"
version = "1.27.0"

[tool.bench.frappe-dependencies]
frappe = ">=15.109.0,<17.0.0"
telephony = ">=0.0.1,<1.0.0"
`;
  assert.deepEqual(extractFrappeDependencies(pyproject), {
    frappeCore: ">=15.109.0,<17.0.0",
    dependencies: { telephony: ">=0.0.1,<1.0.0" },
  });
});

test("extracts triple-quoted app_description from hooks.py", () => {
  const hooks = `
app_name = "erpnext"
app_description = """ERP made simple"""
`;
  assert.equal(extractAppDescription(hooks), "ERP made simple");

  const multiline = `
app_description = '''
  Free and Open Source
  Enterprise Resource Planning
'''
`;
  assert.equal(
    extractAppDescription(multiline),
    "Free and Open Source Enterprise Resource Planning",
  );
});
