import { describe, expect, it } from "vitest";
import { auditCronExpression, estimateMonthlyRuns } from "../src/auditor.js";

describe("cronguard v0.5.0 DST rule & monthly run estimator", () => {
  it("flags DST-ambiguous 02:xx schedule", () => {
    const findings = auditCronExpression("30 2 * * *");
    expect(findings.some((f) => f.rule === "CRON009-DST-AMBIGUOUS-HOUR")).toBe(true);
  });

  it("estimates monthly execution counts", () => {
    expect(estimateMonthlyRuns("* * * * *")).toBe(43200);
    expect(estimateMonthlyRuns("0 3 * * *")).toBe(30);
    expect(estimateMonthlyRuns("*/15 * * * *")).toBe(2880);
  });
});
