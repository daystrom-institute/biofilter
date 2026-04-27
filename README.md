# Biofilter

MCP server that bridges static analysis tools into AI agent workflows. Configure your SAST tools, point at their SARIF output, and query findings by adversary dimension, severity, file, or tool.

## Install

```
/plugin marketplace add daystrom-institute/claude-plugins
/plugin install biofilter
```

## Quick Start

Run `/sast-setup` to interactively detect your build system, select tools, and generate `sast-bridge.json`. Or create one manually:

```json
{
  "tools": {
    "roslyn": {
      "run": "dotnet build -p:ErrorLog=daystrom/sast/results.sarif",
      "sarif": "daystrom/sast/results.sarif",
      "dimensions": {
        "Design": "adoption",
        "Performance": "efficiency",
        "Security": "resilience"
      },
      "default_dimension": "soundness"
    }
  }
}
```

See [EXAMPLES.md](EXAMPLES.md) for more configuration patterns (multi-tool, multi-module, CI-only, severity overrides).

### Config fields

| Field | Required | Description |
|---|---|---|
| `run` | No | Shell command to execute the tool. Omit if you run tools separately. |
| `sarif` | Yes | Path (or array of paths) to SARIF output files, relative to project root. |
| `dimensions` | No | Maps SARIF rule tags/categories to adversary dimensions. |
| `default_dimension` | No | Fallback dimension when no tag matches. Defaults to `"uncategorized"`. |
| `severity_overrides` | No | Object mapping rule IDs to new severity levels. `"suppress"` drops the finding; other values (e.g., `"note"`) remap the level. |

### Dimension mapping

The server maps each SARIF finding to an adversary dimension using this priority:

1. Rule tag match — `rule.properties.tags` checked against `dimensions` config
2. Rule ID match — `result.ruleId` checked against `dimensions` config
3. Category match — `rule.properties.category` checked against `dimensions` config
4. `default_dimension` from tool config
5. `"uncategorized"`

Standard dimensions: `soundness`, `efficiency`, `resilience`, `adoption`.

## Skills

### `/sast-setup`

Interactive toolchain auto-configuration. Detects your build system and existing tools, walks you through tool selection and integration preferences, generates `sast-bridge.json`, and verifies the setup.

### `/sast-tune`

Interactive rule tuning. Profiles your findings, then offers three modes: walk through rules group by group, describe what you care about in natural language (e.g., "just show me critical security issues"), or set severity thresholds per dimension. All suppressions require your confirmation.

## Tools

### `sast_tools()`

List configured tools, their SARIF file status, and dimension mappings.

### `sast_run(tools?, timeout?)`

Execute configured tool commands and ingest their SARIF output. Re-reads `sast-bridge.json` on every call so config changes (like severity overrides) take effect immediately.

- `tools` — array of tool names to run (default: all)
- `timeout` — seconds per tool (default: 300)

### `sast_summary()`

Aggregated counts by dimension, severity, tool, and module hotspot. Auto-ingests SARIF files on first call.

### `sast_findings(dimension?, severity?, file?, tool?, limit?)`

Query cached findings with optional filters. Auto-ingests on first call.

- `dimension` — filter by adversary dimension
- `severity` — filter by SARIF level (`error`, `warning`, `note`)
- `file` — filter by file path substring
- `tool` — filter by tool name
- `limit` — max results (default: 50)

## Supported tools

Any tool that produces [SARIF](https://sarifweb.azurewebsites.net/) output works. Common examples:

| Tool | Language | SARIF support |
|---|---|---|
| Roslyn analyzers | C# / .NET | Native (`-p:ErrorLog=path.sarif`) |
| Roslynator | C# / .NET | Native (included in Roslyn SARIF output) |
| StyleCop Analyzers | C# / .NET | Native (included in Roslyn SARIF output) |
| SonarAnalyzer.CSharp | C# / .NET | Native (included in Roslyn SARIF output) |
| SecurityCodeScan | C# / .NET | Native (included in Roslyn SARIF output) |
| SpotBugs | Java | Native (`-Pspotbugs.sarif=true`) |
| PMD | Java | Native (`-f sarif`) |
| ESLint | JavaScript/TS | Native (`-f @microsoft/eslint-formatter-sarif`) |
| Semgrep | Multi | Native (`--sarif`) |
| CodeQL | Multi | Native |
| Ruff | Python | Native (`--output-format sarif`) |
| Pylint | Python | Via [pylint-sarif](https://github.com/GabDug/pylint-sarif) |
| Clippy | Rust | Via [clippy-sarif](https://crates.io/crates/clippy-sarif) |

**Note for .NET:** All Roslyn-based analyzers (Roslynator, StyleCop, SonarAnalyzer, SecurityCodeScan, etc.) emit into the same SARIF file produced by `dotnet build`. Configure them as **one tool entry** with combined dimension mappings — not separate entries per analyzer package.

## How it fits together

This server is a soft dependency of the [Isolinear](https://github.com/daystrom-institute/claude-plugins/tree/main/isolinear) review system. When installed, review adversaries call `sast_findings()` with their dimension filter to pull relevant cues. They treat SAST findings as symptoms warranting higher-order analysis — the tool detects, the adversary diagnoses.

The server works independently too. See [EXAMPLES.md](EXAMPLES.md) for usage patterns, triage workflows, and agent integration examples.

## Environment variables

| Variable | Description |
|---|---|
| `SAST_PROJECT_ROOT` | Explicit project root path. Overrides auto-discovery. |

## License

MIT
