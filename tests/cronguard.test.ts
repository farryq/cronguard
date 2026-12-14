import { describe, expect, it } from "vitest";
import { auditCronExpression, lintFileContent } from "../src/auditor.js";
import { renderSarif } from "../src/reporter.js";

describe("cronguard", () => {
  it("catches impossible dates, every-minute storms, midnight stampedes, and DOM+DOW traps", () => {
    expect(auditCronExpression("0 0 31 2 *").some((f) => f.rule === "CRON004-IMPOSSIBLE-DATE")).toBe(true);
    expect(auditCronExpression("* * * * *").some((f) => f.rule === "CRON002-EVERY-MINUTE-STORM")).toBe(true);
    expect(auditCronExpression("0 0 * * *").some((f) => f.rule === "CRON003-MIDNIGHT-STAMPEDE")).toBe(true);
    expect(auditCronExpression("0 9 15 * 1").some((f) => f.rule === "CRON005-DOM-AND-DOW-TRAP")).toBe(true);
    expect(auditCronExpression("0 0 9 * * *").some((f) => f.rule === "CRON008-NON-STANDARD-6-FIELD")).toBe(true);
  });

  it("flags K8s CronJob missing concurrencyPolicy and timeZone and emits valid SARIF 2.1.0", () => {
    const yaml = `kind: CronJob\nspec:\n  schedule: "17 3 * * *"\n`;
    const res = lintFileContent(yaml, "k8s/cron.yml");
    expect(res.findings.some((f) => f.rule === "CRON007-MISSING-CONCURRENCY-POLICY")).toBe(true);
    expect(res.findings.some((f) => f.rule === "CRON006-MISSING-TIMEZONE")).toBe(true);
    const sarif = JSON.parse(renderSarif({ scannedFiles: 1, expressionsChecked: 1, totalFindings: res.findings.length, bySeverity: { critical: 0, high: 0, medium: 1, low: 1 }, findings: res.findings }));
    expect(sarif.version).toBe("2.1.0");
  });
});
