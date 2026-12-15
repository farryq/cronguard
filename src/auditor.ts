import fs from "node:fs";
import path from "node:path";

export type Severity = "critical" | "high" | "medium" | "low";

export interface CronFinding {
  file: string;
  line: number;
  rule: string;
  severity: Severity;
  expression: string;
  message: string;
  fix: string;
}

export interface CronReport {
  scannedFiles: number;
  expressionsChecked: number;
  totalFindings: number;
  bySeverity: Record<Severity, number>;
  findings: CronFinding[];
}

const SKIP_DIRS = new Set([".git", "node_modules", "dist", "build", ".venv", "__pycache__"]);
const FIELD_RANGES: Array<[number, number, string]> = [
  [0, 59, "minute"],
  [0, 23, "hour"],
  [1, 31, "day-of-month"],
  [1, 12, "month"],
  [0, 7, "day-of-week"],
];

function isValidField(part: string, min: number, max: number): boolean {
  const segments = part.split(",");
  for (const seg of segments) {
    if (!seg) return false;
    const [rangePart, stepPart, extra] = seg.split("/");
    if (extra !== undefined) return false;
    if (stepPart !== undefined && (!/^\d+$/.test(stepPart) || Number(stepPart) <= 0)) return false;
    if (rangePart === "*") continue;
    if (rangePart.includes("-")) {
      const [a, b, more] = rangePart.split("-");
      if (more !== undefined || !/^\d+$/.test(a) || !/^\d+$/.test(b)) return false;
      const na = Number(a);
      const nb = Number(b);
      if (na < min || nb > max || na > nb) return false;
    } else if (/^\d+$/.test(rangePart)) {
      const n = Number(rangePart);
      if (n < min || n > max) return false;
    } else {
      return false;
    }
  }
  return true;
}

export function auditCronExpression(
  expr: string,
  file = "schedule.yml",
  line = 1
): CronFinding[] {
  const findings: CronFinding[] = [];
  const clean = expr.trim().replace(/^['"]|['"]$/g, "").trim();
  const fields = clean.split(/\s+/);

  if (fields.length === 6) {
    findings.push({
      file,
      line,
      rule: "CRON008-NON-STANDARD-6-FIELD",
      severity: "medium",
      expression: clean,
      message: `6-field cron "${clean}" is unsupported by standard 5-field schedulers (GitHub Actions, Kubernetes, Vixie cron).`,
      fix: "Use standard 5-field syntax (minute hour dom month dow) unless targeting Spring/Quartz.",
    });
    return findings;
  }

  if (fields.length !== 5) {
    findings.push({
      file,
      line,
      rule: "CRON001-INVALID-SYNTAX",
      severity: "critical",
      expression: clean,
      message: `Invalid cron expression "${clean}" (expected 5 fields, got ${fields.length}).`,
      fix: "Provide exactly 5 space-separated fields: min hour dom month dow.",
    });
    return findings;
  }

  for (let i = 0; i < 5; i++) {
    const [min, max, label] = FIELD_RANGES[i];
    if (!isValidField(fields[i], min, max)) {
      findings.push({
        file,
        line,
        rule: "CRON001-INVALID-SYNTAX",
        severity: "critical",
        expression: clean,
        message: `Invalid ${label} field "${fields[i]}" in cron "${clean}" (allowed ${min}-${max}).`,
        fix: `Fix the ${label} value to fall within ${min}-${max}.`,
      });
    }
  }

  const [minF, hourF, domF, monthF, dowF] = fields;

  if (minF === "*" && hourF === "*" && domF === "*" && monthF === "*" && dowF === "*") {
    findings.push({
      file,
      line,
      rule: "CRON002-EVERY-MINUTE-STORM",
      severity: "high",
      expression: clean,
      message: 'Cron "* * * * *" runs every minute (43,200 runs/month), risking queue buildup and CI/API quota exhaustion.',
      fix: "Use a coarser interval (e.g. */5 or */15) or an event-driven trigger.",
    });
  }

  if (minF === "0" && hourF === "0" && domF === "*" && monthF === "*" && dowF === "*") {
    findings.push({
      file,
      line,
      rule: "CRON003-MIDNIGHT-STAMPEDE",
      severity: "medium",
      expression: clean,
      message: 'Cron "0 0 * * *" triggers at exact midnight UTC, colliding with global thundering-herd spikes.',
      fix: "Jitter the minute/hour (e.g. '17 2 * * *') to avoid midnight contention.",
    });
  }

  if (/^\d+$/.test(domF) && /^\d+$/.test(monthF)) {
    const d = Number(domF);
    const m = Number(monthF);
    const maxDays: Record<number, number> = { 2: 29, 4: 30, 6: 30, 9: 30, 11: 30 };
    if (maxDays[m] && d > maxDays[m]) {
      findings.push({
        file,
        line,
        rule: "CRON004-IMPOSSIBLE-DATE",
        severity: "high",
        expression: clean,
        message: `Impossible calendar date (month ${m}, day ${d}) in "${clean}" — job will silently never execute.`,
        fix: `Adjust day-of-month to <= ${maxDays[m]}.`,
      });
    }
  }

  if (domF !== "*" && dowF !== "*") {
    findings.push({
      file,
      line,
      rule: "CRON005-DOM-AND-DOW-TRAP",
      severity: "medium",
      expression: clean,
      message: `Both day-of-month ("${domF}") and day-of-week ("${dowF}") are restricted; standard cron ORs them instead of ANDing.`,
      fix: "Set either day-of-month or day-of-week to '*' and enforce the second condition inside the job script.",
    });
  }

  if (hourF === "2" && domF === "*") {
    findings.push({
      file,
      line,
      rule: "CRON009-DST-AMBIGUOUS-HOUR",
      severity: "low",
      expression: clean,
      message: `Cron "${clean}" schedules at 02:xx, which is skipped or doubled during Daylight Saving Time transitions in non-UTC timezones.`,
      fix: "Run schedules in UTC or shift away from the 02:00–02:59 DST transition window.",
    });
  }

  return findings;
}

function countFieldValues(part: string, min: number, max: number): number {
  const values = new Set<number>();
  for (const seg of part.split(",")) {
    const [rangePart, stepPart] = seg.split("/");
    const step = stepPart ? Math.max(1, Number(stepPart)) : 1;
    let start = min;
    let end = max;
    if (rangePart !== "*") {
      if (rangePart.includes("-")) {
        const [a, b] = rangePart.split("-").map(Number);
        start = a;
        end = b;
      } else {
        start = Number(rangePart);
        end = start;
      }
    }
    for (let v = start; v <= end; v += step) values.add(v);
  }
  return Math.max(1, values.size);
}

export function estimateMonthlyRuns(expr: string): number {
  const fields = expr.trim().replace(/^['"]|['"]$/g, "").trim().split(/\s+/);
  if (fields.length !== 5) return 0;
  const mins = countFieldValues(fields[0], 0, 59);
  const hours = countFieldValues(fields[1], 0, 23);
  const doms = fields[2] === "*" ? 30 : Math.min(30, countFieldValues(fields[2], 1, 31));
  const dows = fields[4] === "*" ? 7 : Math.min(7, countFieldValues(fields[4], 0, 6));
  const daysPerMonth = fields[2] !== "*" ? doms : Math.round((dows / 7) * 30);
  return mins * hours * Math.max(1, daysPerMonth);
}

export function lintFileContent(content: string, fileLabel = "cron.yml"): { count: number; findings: CronFinding[] } {
  const findings: CronFinding[] = [];
  const lines = content.split(/\r?\n/);
  let count = 0;

  lines.forEach((raw, idx) => {
    const lineNo = idx + 1;
    const trimmed = raw.trim();
    if (!trimmed || trimmed.startsWith("#")) return;

    const match = trimmed.match(/^(?:-\s*)?(?:cron|schedule)\s*:\s*['"]([^'"]+)['"]/) ??
      trimmed.match(/"schedule"\s*:\s*"([^"]+)"/);
    if (match) {
      count++;
      findings.push(...auditCronExpression(match[1], fileLabel, lineNo));
    }
  });

  if (/kind:\s*CronJob\b/.test(content)) {
    if (!/\bconcurrencyPolicy\s*:/.test(content)) {
      findings.push({
        file: fileLabel,
        line: 1,
        rule: "CRON007-MISSING-CONCURRENCY-POLICY",
        severity: "medium",
        expression: "kind: CronJob",
        message: "Kubernetes CronJob omits concurrencyPolicy (defaults to Allow, risking overlapping pod pileups).",
        fix: "Set concurrencyPolicy: Forbid or Replace in spec.",
      });
    }
    if (!/\btimeZone\s*:/.test(content)) {
      findings.push({
        file: fileLabel,
        line: 1,
        rule: "CRON006-MISSING-TIMEZONE",
        severity: "low",
        expression: "kind: CronJob",
        message: "Kubernetes CronJob omits explicit timeZone (defaults to kube-controller-manager local time).",
        fix: 'Set spec.timeZone (e.g. "UTC" or "America/New_York").',
      });
    }
  }

  return { count, findings };
}

export function buildReport(findings: CronFinding[], scannedFiles: number, expressionsChecked: number): CronReport {
  const bySeverity: Record<Severity, number> = { critical: 0, high: 0, medium: 0, low: 0 };
  for (const f of findings) bySeverity[f.severity]++;
  return { scannedFiles, expressionsChecked, totalFindings: findings.length, bySeverity, findings };
}

export function auditPath(targetPath: string): CronReport {
  const abs = path.resolve(targetPath);
  const stat = fs.statSync(abs);
  const files: string[] = [];

  if (stat.isFile()) {
    files.push(abs);
  } else {
    const walk = (dir: string) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        if (SKIP_DIRS.has(entry.name)) continue;
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) walk(full);
        else if (entry.isFile() && /\.(?:ya?ml|json|cron|crontab)$/i.test(entry.name)) files.push(full);
      }
    };
    walk(abs);
  }

  const baseDir = stat.isDirectory() ? abs : path.dirname(abs);
  const findings: CronFinding[] = [];
  let expressionsChecked = 0;

  for (const fp of files.sort()) {
    const rel = path.relative(baseDir, fp) || path.basename(fp);
    const res = lintFileContent(fs.readFileSync(fp, "utf8"), rel);
    expressionsChecked += res.count;
    findings.push(...res.findings);
  }

  return buildReport(findings, files.length, expressionsChecked);
}

export function buildDemoReport(): CronReport {
  const demoYaml = `apiVersion: batch/v1
kind: CronJob
metadata:
  name: nightly-billing
spec:
  schedule: "0 0 * * *"
---
on:
  schedule:
    - cron: "* * * * *"
    - cron: "0 0 31 2 *"
    - cron: "0 9 15 * 1"
`;
  const res = lintFileContent(demoYaml, ".github/workflows/cron.yml");
  return buildReport(res.findings, 1, res.count);
}
