# cronguard

Zero-dependency local **Cron & Scheduled Job** static auditor — catch impossible dates (`Feb 31`), every-minute storms, midnight UTC thundering herds, DOM+DOW OR traps, 6-field mismatches, and missing Kubernetes `CronJob` `concurrencyPolicy` / `timeZone` in CI.

## Quick Start

```bash
npx @farryq/cronguard --demo
npx @farryq/cronguard . --sarif > cronguard.sarif
npx @farryq/cronguard --expr "0 0 31 2 *"
```

## Rules (8)
- `CRON001-INVALID-SYNTAX` (Critical) — malformed fields or out-of-range values
- `CRON002-EVERY-MINUTE-STORM` (High) — `* * * * *` high-frequency storm risk
- `CRON003-MIDNIGHT-STAMPEDE` (Medium) — `0 0 * * *` UTC midnight contention
- `CRON004-IMPOSSIBLE-DATE` (High) — e.g. `0 0 31 2 *` (Feb 31 silently never runs)
- `CRON005-DOM-AND-DOW-TRAP` (Medium) — setting both DOM and DOW (OR semantics)
- `CRON006-MISSING-TIMEZONE` (Low) — Kubernetes `CronJob` missing `spec.timeZone`
- `CRON007-MISSING-CONCURRENCY-POLICY` (Medium) — Kubernetes `CronJob` missing `concurrencyPolicy`
- `CRON008-NON-STANDARD-6-FIELD` (Medium) — 6-field cron in a 5-field scheduler

## License
MIT

## CI Baseline Diffing & PR Markdown (v0.2.0)

```bash
# Snapshot existing findings once
npx @farryq/cronguard . --save-baseline .cronguard-baseline.json

# Fail PRs only on newly introduced issues + emit Markdown summary
npx @farryq/cronguard . --baseline .cronguard-baseline.json --fail-on high --markdown
```

Supports optional `.cronguardrc.json` config (`ignoreRules`, `failOn`, `baseline`).

## Inline Suppression & GitHub Action (v0.3.0)

Silence vetted exceptions right at the line of code:
```text
// cronguard-disable-next-line RULE_ID
# cronguard-disable-line
```

Write reports cleanly to disk with `--output report.sarif`, or use directly in GitHub Actions:
```yaml
- uses: farryq/cronguard@v0.3.0
  with:
    path: .
    fail-on: high
    sarif-file: cronguard.sarif
```


## Interactive Browser Companion (100% Offline)

Want to translate cron expressions into plain English and preview the next 10 run times visually in your browser?
- Try **[CronExplain — 100% Offline Cron Debugger](https://cron.qufengyu.com)**
- Full-stack repo audit: `npx @farryq/repoguard .`
