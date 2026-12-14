import { auditCronExpression, auditPath, buildDemoReport, buildReport } from "./auditor.js";
import { renderSarif, renderTerminal } from "./reporter.js";

function main(): void {
  const args = process.argv.slice(2);
  if (args.includes("-h") || args.includes("--help")) {
    console.log(`cronguard v0.1.0 — Zero-dependency Cron & Scheduled Job static auditor

Usage:
  cronguard [path] [--json | --sarif] [--fail-on critical|high|medium|low]
  cronguard --expr "<cron>"
  cronguard --demo`);
    return;
  }

  const isDemo = args.includes("--demo");
  const isJson = args.includes("--json");
  const isSarif = args.includes("--sarif");
  const exprIdx = args.indexOf("--expr");
  const failIdx = args.indexOf("--fail-on");
  const failOn = failIdx >= 0 ? args[failIdx + 1] : undefined;

  let report;
  if (isDemo) {
    report = buildDemoReport();
  } else if (exprIdx >= 0 && args[exprIdx + 1]) {
    const findings = auditCronExpression(args[exprIdx + 1], "<cli>", 1);
    report = buildReport(findings, 1, 1);
  } else {
    const target = args.find((a) => !a.startsWith("-")) ?? ".";
    report = auditPath(target);
  }

  if (isSarif) console.log(renderSarif(report));
  else if (isJson) console.log(JSON.stringify(report, null, 2));
  else console.log(renderTerminal(report));

  if (!isDemo && failOn) {
    const order = ["low", "medium", "high", "critical"];
    const threshold = order.indexOf(failOn);
    if (threshold >= 0 && report.findings.some((f) => order.indexOf(f.severity) >= threshold)) {
      process.exitCode = 1;
    }
  }
}

main();
