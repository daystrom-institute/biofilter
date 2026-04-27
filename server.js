#!/usr/bin/env node
/**
 * SAST Bridge MCP Server
 *
 * Bridges static analysis tools (SARIF output) for AI agent consumption.
 * Provides four tools:
 *   - sast_tools()                                      — list configured tools and status
 *   - sast_run(tools?)                                  — execute tools and ingest SARIF output
 *   - sast_summary()                                    — aggregated counts by dimension/severity
 *   - sast_findings(dimension?, severity?, file?, limit?) — query findings
 *
 * Configuration: sast-bridge.json at project root.
 * Stdio transport. Requires @modelcontextprotocol/sdk.
 */

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { readFile, stat } from "node:fs/promises";
import { join, dirname, resolve } from "node:path";
import { existsSync, readlinkSync } from "node:fs";
import { execSync } from "node:child_process";

const CONFIG_FILENAME = "sast-bridge.json";

// --- Project Root Discovery ---

function discoverProjectRoot() {
  // 1. Explicit env var
  if (process.env.SAST_PROJECT_ROOT) {
    const r = process.env.SAST_PROJECT_ROOT;
    if (existsSync(join(r, CONFIG_FILENAME))) return r;
    // Even without config, trust explicit env var
    if (existsSync(r)) return r;
  }

  // 2. CWD
  const cwd = process.cwd();
  if (existsSync(join(cwd, CONFIG_FILENAME))) return cwd;

  // 3. Walk up from CWD, stop at .git boundary
  let dir = cwd;
  let gitRoot = null;
  while (dir !== dirname(dir)) {
    dir = dirname(dir);
    if (existsSync(join(dir, CONFIG_FILENAME))) return dir;
    if (existsSync(join(dir, ".git"))) {
      gitRoot = dir;
      break;
    }
  }

  // 4. Parent process CWD (Linux) — Claude Code's CWD is typically the project root
  if (process.platform === "linux") {
    try {
      const ppidCwd = readlinkSync(`/proc/${process.ppid}/cwd`).toString();
      if (existsSync(join(ppidCwd, CONFIG_FILENAME))) return ppidCwd;
    } catch {
      /* /proc unavailable */
    }
  }

  // 5. Fall back to git root or CWD
  return gitRoot || cwd;
}

const PROJECT_ROOT = discoverProjectRoot();
const CONFIG_PATH = join(PROJECT_ROOT, CONFIG_FILENAME);

// --- State ---

let config = null;
let findingsCache = [];
let lastIngestTime = null;

// --- Config ---

async function loadConfig() {
  try {
    const raw = await readFile(CONFIG_PATH, "utf8");
    config = JSON.parse(raw);
    return config;
  } catch {
    config = null;
    return null;
  }
}

const NO_CONFIG_RESPONSE = {
  content: [
    {
      type: "text",
      text: JSON.stringify(
        {
          error: "no_config",
          message: `No ${CONFIG_FILENAME} found at ${CONFIG_PATH}. Create one with tool configurations.`,
          example: {
            tools: {
              spotbugs: {
                run: "gradle spotbugsMain",
                sarif: "build/reports/spotbugs/main.sarif",
                dimensions: {
                  correctness: "soundness",
                  performance: "efficiency",
                  security: "resilience",
                },
              },
            },
          },
        },
        null,
        2
      ),
    },
  ],
};

// --- SARIF Parsing ---

/**
 * Parse a SARIF JSON object into normalized findings.
 *
 * Dimension mapping priority:
 *   1. Rule tag match against tool's dimensions config
 *   2. Rule ID match against dimensions config
 *   3. Rule properties.category match
 *   4. Tool-level default_dimension
 *   5. "uncategorized"
 */
function parseSarif(sarifJson, toolName, dimensionMap, defaultDimension, severityOverrides = {}) {
  const findings = [];
  if (!sarifJson.runs) return findings;

  for (const run of sarifJson.runs) {
    const driver = run.tool?.driver || {};
    const rulesById = {};
    for (const rule of driver.rules || []) {
      rulesById[rule.id] = rule;
    }

    for (const result of run.results || []) {
      const ruleId = result.ruleId || "unknown";
      const rule = rulesById[ruleId] || {};
      const rawLevel =
        result.level || rule.defaultConfiguration?.level || "warning";

      // Severity override
      const severityOverride = severityOverrides[ruleId];
      if (severityOverride === "suppress") continue;
      const level = severityOverride || rawLevel;

      const message = result.message?.text || "";

      // Location
      const loc = result.locations?.[0]?.physicalLocation;
      const file = loc?.artifactLocation?.uri || "";
      const line = loc?.region?.startLine || 0;

      // Dimension mapping
      const tags = rule.properties?.tags || [];
      const category = rule.properties?.category || "";
      let dimension = null;

      // 1. Tag match
      for (const tag of tags) {
        const key = tag.toLowerCase();
        if (dimensionMap[key]) {
          dimension = dimensionMap[key];
          break;
        }
      }
      // 2. Rule ID match
      if (!dimension && dimensionMap[ruleId]) {
        dimension = dimensionMap[ruleId];
      }
      // 3. Category match
      if (!dimension && category && dimensionMap[category.toLowerCase()]) {
        dimension = dimensionMap[category.toLowerCase()];
      }
      // 4. Default
      dimension = dimension || defaultDimension || "uncategorized";

      findings.push({
        tool: toolName,
        ruleId,
        level,
        message,
        file,
        line,
        dimension,
        tags,
      });
    }
  }

  return findings;
}

/** Normalize sarif config value to an array of paths. */
function sarifPaths(sarifConfig) {
  if (Array.isArray(sarifConfig)) return sarifConfig;
  if (typeof sarifConfig === "string") return [sarifConfig];
  return [];
}

/** Ingest all SARIF files for a single tool. */
async function ingestTool(toolName, toolConfig) {
  const paths = sarifPaths(toolConfig.sarif);
  const dimensionMap = toolConfig.dimensions || {};
  const defaultDim = toolConfig.default_dimension || null;
  const severityOverrides = toolConfig.severity_overrides || {};
  const allFindings = [];

  for (const p of paths) {
    const resolved = resolve(PROJECT_ROOT, p);
    try {
      const raw = await readFile(resolved, "utf8");
      const sarif = JSON.parse(raw);
      allFindings.push(...parseSarif(sarif, toolName, dimensionMap, defaultDim, severityOverrides));
    } catch {
      // File missing or invalid — silently skip, reported via sast_tools
    }
  }

  return allFindings;
}

/** Ingest all configured tools, rebuild cache. */
async function ingestAll() {
  if (!config?.tools) return [];

  const all = [];
  for (const [name, toolConfig] of Object.entries(config.tools)) {
    all.push(...(await ingestTool(name, toolConfig)));
  }

  findingsCache = all;
  lastIngestTime = new Date().toISOString();
  return all;
}

/** Ensure cache is populated — lazy ingest on first query. */
async function ensureIngested() {
  if (findingsCache.length === 0 && !lastIngestTime) {
    if (!config) await loadConfig();
    await ingestAll();
  }
}

// --- MCP Server ---

const server = new McpServer({
  name: "sast-bridge",
  version: "1.0.0",
});

// sast_tools — list configured tools and status
server.tool(
  "sast_tools",
  "List configured SAST tools, their SARIF file status, dimension mappings, and last ingest time.",
  {},
  async () => {
    const cfg = config || (await loadConfig());
    if (!cfg) return NO_CONFIG_RESPONSE;

    const tools = {};
    for (const [name, toolConfig] of Object.entries(cfg.tools || {})) {
      const paths = sarifPaths(toolConfig.sarif);
      const pathStatus = [];

      for (const p of paths) {
        const resolved = resolve(PROJECT_ROOT, p);
        let exists = false;
        let modified = null;
        try {
          const s = await stat(resolved);
          exists = true;
          modified = s.mtime.toISOString();
        } catch {
          /* missing */
        }
        pathStatus.push({ path: p, exists, modified });
      }

      tools[name] = {
        run_command: toolConfig.run || null,
        sarif_files: pathStatus,
        dimensions: toolConfig.dimensions || {},
        default_dimension: toolConfig.default_dimension || null,
      };
    }

    return {
      content: [
        {
          type: "text",
          text: JSON.stringify(
            { project_root: PROJECT_ROOT, last_ingest: lastIngestTime, tools },
            null,
            2
          ),
        },
      ],
    };
  }
);

// sast_run — execute tools and ingest SARIF
server.tool(
  "sast_run",
  "Execute configured SAST tools (or a named subset), then ingest their SARIF output into the findings cache.",
  {
    tools: z
      .array(z.string())
      .optional()
      .describe("Tool names to run (default: all configured tools)"),
    timeout: z
      .number()
      .optional()
      .describe("Timeout in seconds per tool (default: 300)"),
  },
  async ({ tools: toolNames, timeout = 300 }) => {
    // Always reload config — user may have changed sast-bridge.json since last run
    const cfg = await loadConfig();
    if (!cfg?.tools) return NO_CONFIG_RESPONSE;

    const toRun = toolNames || Object.keys(cfg.tools);
    const results = {};

    for (const name of toRun) {
      const toolConfig = cfg.tools[name];
      if (!toolConfig) {
        results[name] = { status: "not_configured" };
        continue;
      }

      if (!toolConfig.run) {
        // No run command — try ingesting existing SARIF
        const findings = await ingestTool(name, toolConfig);
        results[name] = {
          status: "no_run_command",
          note: "Ingested existing SARIF files",
          findings_count: findings.length,
        };
        continue;
      }

      try {
        execSync(toolConfig.run, {
          cwd: PROJECT_ROOT,
          timeout: timeout * 1000,
          stdio: ["pipe", "pipe", "pipe"],
        });
        results[name] = { status: "success" };
      } catch (e) {
        // Many SAST tools exit non-zero when findings exist
        results[name] = {
          status: "completed",
          exit_code: e.status,
          note: "Non-zero exit is normal for SAST tools when findings exist",
        };
      }

      const findings = await ingestTool(name, toolConfig);
      results[name].findings_count = findings.length;
    }

    // Rebuild full cache
    await ingestAll();

    return {
      content: [
        {
          type: "text",
          text: JSON.stringify(
            {
              ran: toRun,
              results,
              total_findings: findingsCache.length,
              timestamp: lastIngestTime,
            },
            null,
            2
          ),
        },
      ],
    };
  }
);

// sast_summary — aggregated counts
server.tool(
  "sast_summary",
  "Aggregated counts of SAST findings by dimension, severity, tool, and module hotspot. Auto-ingests SARIF on first call.",
  {},
  async () => {
    await ensureIngested();

    if (findingsCache.length === 0) {
      return {
        content: [
          {
            type: "text",
            text: JSON.stringify({
              total: 0,
              message:
                "No findings. Either no SARIF files exist or no tools are configured.",
              config_path: CONFIG_PATH,
            }),
          },
        ],
      };
    }

    const byDimension = {};
    const bySeverity = {};
    const byTool = {};
    const moduleCount = {};
    const moduleDimensions = {};

    for (const f of findingsCache) {
      // By dimension × severity
      if (!byDimension[f.dimension])
        byDimension[f.dimension] = { error: 0, warning: 0, note: 0, total: 0 };
      byDimension[f.dimension][f.level] =
        (byDimension[f.dimension][f.level] || 0) + 1;
      byDimension[f.dimension].total++;

      // By severity
      bySeverity[f.level] = (bySeverity[f.level] || 0) + 1;

      // By tool
      byTool[f.tool] = (byTool[f.tool] || 0) + 1;

      // Module hotspots — group by parent directory
      const parts = f.file.split("/");
      const module = parts.length > 1 ? parts.slice(0, -1).join("/") : f.file;
      moduleCount[module] = (moduleCount[module] || 0) + 1;
      if (!moduleDimensions[module]) moduleDimensions[module] = new Set();
      moduleDimensions[module].add(f.dimension);
    }

    // Top 10 hotspots
    const hotspots = Object.entries(moduleCount)
      .map(([path, count]) => ({
        path,
        count,
        dimensions: [...(moduleDimensions[path] || [])],
      }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 10);

    return {
      content: [
        {
          type: "text",
          text: JSON.stringify(
            {
              total: findingsCache.length,
              by_severity: bySeverity,
              by_dimension: byDimension,
              by_tool: byTool,
              hotspots,
              ingested_at: lastIngestTime,
            },
            null,
            2
          ),
        },
      ],
    };
  }
);

// sast_findings — query with filters
server.tool(
  "sast_findings",
  "Query cached SAST findings with optional filters by dimension, severity, file path, or tool. Auto-ingests on first call.",
  {
    dimension: z
      .string()
      .optional()
      .describe(
        "Filter by adversary dimension (soundness, efficiency, resilience, adoption, uncategorized)"
      ),
    severity: z
      .string()
      .optional()
      .describe("Filter by SARIF level (error, warning, note)"),
    file: z
      .string()
      .optional()
      .describe("Filter by file path substring match"),
    tool: z.string().optional().describe("Filter by tool name"),
    limit: z
      .number()
      .optional()
      .describe("Maximum results to return (default: 50)"),
  },
  async ({ dimension, severity, file, tool, limit = 50 }) => {
    await ensureIngested();

    let filtered = findingsCache;
    if (dimension) filtered = filtered.filter((f) => f.dimension === dimension);
    if (severity) filtered = filtered.filter((f) => f.level === severity);
    if (file) filtered = filtered.filter((f) => f.file.includes(file));
    if (tool) filtered = filtered.filter((f) => f.tool === tool);

    const totalMatching = filtered.length;
    filtered = filtered.slice(0, limit);

    return {
      content: [
        {
          type: "text",
          text: JSON.stringify(
            {
              total_matching: totalMatching,
              returned: filtered.length,
              limit,
              findings: filtered,
            },
            null,
            2
          ),
        },
      ],
    };
  }
);

// --- Start ---

async function main() {
  await loadConfig();
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main().catch((e) => {
  console.error("[sast-bridge] Fatal:", e);
  process.exit(1);
});
