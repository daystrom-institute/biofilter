# Biofilter Usage Examples

Example prompts and workflows for using biofilter's MCP tools. These work with any AI agent that has the biofilter MCP server installed.

## Getting Started

### First-time setup

> Run `/sast-setup` to configure SAST tools for this project.

The skill walks you through tool selection, integration preferences, and generates `sast-bridge.json`.

### Quick status check

> Call `sast_tools()` — what tools are configured and are the SARIF files current?

### Run all tools and show the overview

> Run `sast_run()` then `sast_summary()`. How does the codebase look?

## Querying Findings

### High-severity issues only

> What are the error-level findings? Show me the worst stuff first.

```
sast_findings(severity="error", limit=50)
```

### Filter by dimension

> Show me all security-related findings.

```
sast_findings(dimension="resilience")
```

> What correctness bugs has static analysis found?

```
sast_findings(dimension="soundness", severity="error")
```

### Drill into a specific file or module

> What's wrong with `src/auth/login.ts`?

```
sast_findings(file="src/auth/login.ts")
```

> Show me all findings in the payments module.

```
sast_findings(file="src/payments/", limit=100)
```

### Filter by tool

> What did SpotBugs find vs PMD?

```
sast_findings(tool="spotbugs", limit=50)
sast_findings(tool="pmd", limit=50)
```

### Combine filters

> Show me security errors in the API layer.

```
sast_findings(dimension="resilience", severity="error", file="src/api/")
```

## Understanding the Codebase

### Hotspot analysis

> Where are the most problematic areas of the codebase? Which modules have the most findings?

`sast_summary()` includes a hotspots section showing the top 10 directories by finding count.

### Dimension breakdown

> How do findings break down by category — are we mostly dealing with bugs, performance issues, security holes, or style problems?

`sast_summary()` shows counts by dimension (soundness, efficiency, resilience, adoption) crossed with severity.

### Before and after a change

> I just refactored the auth module. Run the tools again and tell me if the findings changed.

```
sast_run()
sast_findings(file="src/auth/")
```

## Tuning and Noise Reduction

### Interactive tuning

> Run `/sast-tune` — there's too many findings and I need to focus.

### Intent-driven tuning

> I know my codebase is bad. Filter out minor correctness issues and just focus on critical issues.

> Suppress all style rules — I don't care about naming conventions right now. Just show me bugs and security issues.

> Only show me errors. Suppress everything at warning level and below.

### Per-dimension severity threshold

> For security findings, show me everything. For style, only errors. Suppress performance warnings entirely.

## Running a Subset of Tools

### Run only one tool

> Just run ESLint, skip the rest — I only changed JavaScript files.

```
sast_run(tools=["eslint"])
```

### Run security tools only

> Run Semgrep and Bandit but skip the linters.

```
sast_run(tools=["semgrep", "bandit"])
```

### Ingest without running

If SARIF files were already produced by CI or a separate build, configure tools in `sast-bridge.json` without a `run` command. Calling `sast_run()` will ingest the existing files.

## Triage Workflows

### Fix-the-worst-first

> What are the top 10 most critical findings I should fix right now?

```
sast_findings(severity="error", limit=10)
```

### Triage a PR or changeset

> I changed these files in my PR: `src/api/auth.ts`, `src/api/session.ts`, `src/middleware/cors.ts`. Are there any findings in them?

```
sast_findings(file="src/api/auth.ts")
sast_findings(file="src/api/session.ts")
sast_findings(file="src/middleware/cors.ts")
```

### Track progress over time

> Run the tools again and compare the summary to last time. Are we trending better or worse?

Run `sast_run()`, then `sast_summary()`. Compare totals against previous runs (the agent can note prior counts from conversation context).

### Zero-finding target for a module

> I want zero findings in `src/core/`. Show me everything that's left.

```
sast_findings(file="src/core/", limit=200)
```

## Configuration Patterns

### Manual sast-bridge.json for a Node.js project

```json
{
  "tools": {
    "eslint": {
      "run": "npx eslint . --format @microsoft/eslint-formatter-sarif -o eslint.sarif",
      "sarif": "eslint.sarif",
      "dimensions": {
        "problem": "soundness",
        "suggestion": "efficiency",
        "layout": "adoption"
      },
      "default_dimension": "adoption"
    }
  }
}
```

### Multi-tool Java project

```json
{
  "tools": {
    "spotbugs": {
      "run": "./gradlew spotbugsMain",
      "sarif": [
        "app/build/reports/spotbugs/main.sarif",
        "core/build/reports/spotbugs/main.sarif"
      ],
      "dimensions": {
        "correctness": "soundness",
        "performance": "efficiency",
        "security": "resilience",
        "bad_practice": "adoption"
      },
      "default_dimension": "soundness"
    },
    "pmd": {
      "run": "./gradlew pmdMain",
      "sarif": [
        "app/build/reports/pmd/main.sarif",
        "core/build/reports/pmd/main.sarif"
      ],
      "dimensions": {
        "error_prone": "soundness",
        "performance": "efficiency",
        "security": "resilience",
        "code_style": "adoption"
      },
      "default_dimension": "adoption"
    }
  }
}
```

### Severity overrides to reduce noise

```json
{
  "tools": {
    "pmd": {
      "run": "./gradlew pmdMain",
      "sarif": "build/reports/pmd/main.sarif",
      "severity_overrides": {
        "UnnecessaryImport": "suppress",
        "MethodNamingConventions": "note",
        "ShortVariable": "suppress",
        "LongVariable": "suppress"
      }
    }
  }
}
```

### CI-produced SARIF (no run command)

```json
{
  "tools": {
    "semgrep": {
      "sarif": ".ci/semgrep-results.sarif",
      "dimensions": {
        "security": "resilience"
      },
      "default_dimension": "resilience"
    }
  }
}
```

Tools without a `run` field will ingest existing SARIF files when `sast_run()` is called.

## AI Agent Integration

These patterns show how other AI agents or skills can use biofilter as a data source.

### Dimension-scoped review

An agent reviewing code for correctness pulls only its dimension:

```
sast_findings(dimension="soundness", severity="error", limit=50)
sast_findings(dimension="soundness", file="{file_under_review}")
```

### Findings as cues, not conclusions

SAST findings are symptoms — the agent's job is diagnosis. Eight null-safety warnings in one module is a cue to investigate whether a validation boundary is missing, not eight separate issues to report.

### Iterative drill-down

Start broad, then narrow:

```
sast_summary()                                          — overall shape
sast_findings(dimension="soundness", severity="error")  — worst bugs
sast_findings(file="src/core/engine.ts")                — drill into hotspot
```

### Cross-dimension context

Even a security-focused agent should check the overall landscape:

```
sast_summary()                                          — see all dimensions
sast_findings(dimension="resilience", severity="error") — own dimension
sast_findings(file="{hotspot}", limit=30)               — all dimensions for a file
```
