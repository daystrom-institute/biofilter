#!/usr/bin/env node
/**
 * Launcher for sast-bridge MCP server.
 * Ensures node_modules are installed before importing the server.
 */
import { existsSync } from "node:fs";
import { execSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const __dirname = dirname(fileURLToPath(import.meta.url));

if (!existsSync(join(__dirname, "node_modules"))) {
  console.error("[sast-bridge] Installing dependencies...");
  execSync("npm install --omit=dev", { cwd: __dirname, stdio: "inherit" });
}

await import(join(__dirname, "server.js"));
