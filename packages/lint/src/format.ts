import type { LintBranchResult } from "./types.js";

function escapeMarkdown(text: string): string {
  return text.trim().replace(/```/g, "'''");
}

export function formatSemgrepTable(jsonStr: string): string {
  try {
    const data = JSON.parse(jsonStr);
    if (!data.results || data.results.length === 0) return "✅ Passed\n";

    let table = "| File | Rule | Message | Line |\n";
    table += "| --- | --- | --- | --- |\n";
    for (const res of data.results) {
      const file = res.path || "";
      let rule = res.check_id || "";
      // Strip temporary path prefix from local rule IDs
      // e.g. "var.folders...semgrep-rules.rules.security.foo" → "security.foo"
      const rulesIdx = rule.lastIndexOf(".rules.");
      if (rulesIdx !== -1) {
        rule = rule.substring(rulesIdx + ".rules.".length);
      }

      const msg = (res.extra?.message || "").replace(/\n/g, " ");
      const line = res.start?.line || "";
      table += `| \`${file}\` | \`${rule}\` | ${msg} | ${line} |\n`;
    }
    return table + "\n";
  } catch {
    return `❌ **Error or Fatal Failure**\n\n\`\`\`text\n${escapeMarkdown(jsonStr)}\n\`\`\`\n`;
  }
}

export function formatPipAuditTable(jsonStr: string): string {
  try {
    const data = JSON.parse(jsonStr);
    if (!data.dependencies || data.dependencies.length === 0) {
      return "✅ Passed\n";
    }

    let vulnsFound = false;
    let table = "| Package | Version | Vulnerability ID | Fix Versions |\n";
    table += "| --- | --- | --- | --- |\n";

    for (const dep of data.dependencies) {
      if (dep.vulns && dep.vulns.length > 0) {
        vulnsFound = true;
        for (const vuln of dep.vulns) {
          const name = dep.name || "";
          const version = dep.version || "";
          const vulnId = vuln.id || vuln.aliases?.[0] || "Unknown";
          const fixVersions = vuln.fix_versions
            ? vuln.fix_versions.join(", ")
            : "None";
          table += `| \`${name}\` | \`${version}\` | \`${vulnId}\` | \`${fixVersions}\` |\n`;
        }
      }
    }
    return vulnsFound ? table + "\n" : "✅ Passed\n";
  } catch {
    return `❌ **Error or Fatal Failure**\n\n\`\`\`text\n${escapeMarkdown(jsonStr)}\n\`\`\`\n`;
  }
}

export function formatLintReport(branches: LintBranchResult[]): string {
  let report = "### 🔎 Linter Results\n\n";

  for (const result of branches) {
    const branchLabel = result.branch || "default branch";
    report += `#### Branch: \`${branchLabel}\`\n\n`;

    if (result.cloneFailed) {
      report += "❌ **Failed to clone repository on this branch.**\n\n";
      continue;
    }

    report += "**Semgrep**:\n";
    report += formatSemgrepTable(result.semgrepOutput);

    report += "**pip-audit**:\n";
    if (result.pipAuditSkipped) {
      report +=
        "⏭️ Skipped — no lockfile or fully pinned requirements.txt was found.\n";
    } else {
      report += result.pipAuditPassed
        ? "✅ Passed\n"
        : formatPipAuditTable(result.pipAuditOutput);
    }

    report += "\n---\n\n";
  }

  return report;
}
