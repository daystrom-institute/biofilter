# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What This Is

An MCP (Model Context Protocol) server that bridges SAST (Static Analysis Security Testing) tools for AI agent consumption. It ingests SARIF output from any configured static analysis tool and exposes findings through four MCP tools over stdio transport.

## Commands

```bash
npm start          # Run the MCP server (node server.js)
npm install        # Install dependencies
node launch.mjs    # Auto-installs deps then starts server (used by MCP clients)
```

There are no tests or linting configured.

## Architecture

This is a single-file server (`server.js`) with a thin launcher (`launch.mjs`).

**Entry points:**
- `launch.mjs` — Launcher that auto-installs node_modules if missing, then imports server.js. This is what MCP clients invoke (see `.mcp.json`).
- `server.js` — The entire MCP server: config loading, SARIF parsing, findings cache, and all four tool handlers.

**MCP Tools exposed:**
| Tool | Purpose |
|------|---------|
| `sast_tools` | List configured tools and SARIF file status |
| `sast_run` | Execute tool commands and ingest SARIF output |
| `sast_summary` | Aggregated counts by dimension/severity/tool with module hotspots |
| `sast_findings` | Query findings with filters (dimension, severity, file, tool, limit) |

**Skills:**
| Skill | Purpose |
|-------|---------|
| `/sast-setup` | Auto-detect build system and SAST tools, install missing tools, configure SARIF output, generate `sast-bridge.json` |
| `/sast-tune` | Analyze findings, identify noisy rules, apply suppressions/downgrades, show before/after comparison |

**Key design decisions:**
- **Project root discovery** (`discoverProjectRoot`): walks up from CWD looking for `sast-bridge.json`, checks parent process CWD on Linux, falls back to git root. Can be overridden with `SAST_PROJECT_ROOT` env var.
- **Lazy ingestion**: SARIF files are parsed on first query (`ensureIngested`), not at startup.
- **In-memory cache**: `findingsCache` array holds all parsed findings; rebuilt entirely on each `sast_run` call.
- **Dimension mapping**: SARIF rule tags/IDs/categories are mapped to "adversary dimensions" (soundness, efficiency, resilience, adoption) via the tool's `dimensions` config. Priority: tag match > rule ID match > category match > `default_dimension` > "uncategorized".
- **Severity overrides**: Per-tool `severity_overrides` in `sast-bridge.json` remap rule severities without modifying tool configs. Value `"suppress"` drops the finding entirely; any other value (e.g., `"note"`) remaps the severity level.
- **Non-zero exits are normal**: SAST tools typically exit non-zero when findings exist; `sast_run` handles this gracefully.

**Configuration:** Users create a `sast-bridge.json` at their project root with tool definitions specifying run commands, SARIF output paths, and dimension mappings.

**Plugin metadata:** `.claude-plugin/` contains `plugin.json` for Claude plugin distribution. Part of the `daystrom-institute/claude-plugins` monorepo.

## Tech Stack

- Node.js, ES modules (`"type": "module"`)
- `@modelcontextprotocol/sdk` — MCP server framework (stdio transport)
- `zod` — Tool parameter validation
