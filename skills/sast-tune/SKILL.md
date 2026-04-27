---
name: sast-tune
description: "Interactive SAST tuning — walks through high-volume rules with the user to decide what to suppress, downgrade, or keep."
---

# /sast-tune — Tool Tuning

Interactively walks through SAST findings with the user to tune rulesets. Presents rules grouped by volume, asks the user what matters and what doesn't, then applies their decisions as tool config changes or severity overrides.

## Procedure

### Phase 1: Profile

1. Call `sast_run()` to ensure findings are fresh.
2. Call `sast_summary()` for the high-level distribution.
3. Call `sast_findings()` to build a rule-frequency profile. Use `limit=50` (the default). Do NOT increase the limit beyond 50 — large result sets will exceed MCP output limits. Instead, make multiple filtered calls (by dimension or tool) to cover the full finding space.

Build and present a rule frequency table (top 20 rules by count):

> **Current findings:** {total} across {N} tools
>
> | # | Rule | Tool | Count | Severity | Dimension | Example |
> |---|------|------|-------|----------|-----------|---------|
> | 1 | UnnecessaryImport | pmd | 1,204 | warning | adoption | "Unnecessary import: java.util.List" |
> | 2 | MethodNamingConventions | pmd | 892 | warning | adoption | "Method name doesn't match '[a-z]...'" |
> | 3 | NullDereference | spotbugs | 45 | error | soundness | "Possible null pointer dereference" |
> | ... | | | | | | |
>
> The top 5 rules account for {X}% of all findings.
>
> Want to walk through these and decide what to keep, suppress, or downgrade?

Then ask:

> How do you want to tune?
> 1. **Walk me through it** — I'll show rule groups and you decide on each
> 2. **Tell me what you care about** — describe your priorities and I'll propose a plan
> 3. **Severity threshold** — just suppress everything below a severity level

**Option 1** proceeds to Phase 2A (interactive review). **Option 2** proceeds to Phase 2B (intent-driven). **Option 3** proceeds to Phase 2C (threshold).

The user can also skip the menu and state their intent directly (e.g., "I know my codebase is bad, just show me critical security issues" or "suppress all style rules"). Classify their response and route accordingly.

### Phase 2A: Interactive Rule Review

Walk through rules in batches, grouped by theme. For each group, present the rules with examples and ask the user what to do.

**Grouping strategy:** Cluster rules by dimension and tool, presenting the highest-volume groups first. Typical groups:

- "Style and naming rules" (adoption dimension)
- "Import and unused code rules" (adoption dimension)
- "Correctness and null safety rules" (soundness dimension)
- "Security rules" (resilience dimension)
- "Performance rules" (efficiency dimension)

For each group:

> **Group: {name}** — {count} findings from {tool(s)}
>
> | Rule | Count | Severity | Example |
> |------|-------|----------|---------|
> | UnnecessaryImport | 1,204 | warning | "Unnecessary import: java.util.List" |
> | UnusedPrivateField | 340 | warning | "Private field 'logger' is never read" |
>
> These are {description of what this group catches}.
>
> What should I do with these?
> 1. **Suppress all** — remove from results entirely
> 2. **Downgrade all to note** — keep but lower severity
> 3. **Keep as-is** — these are important to you
> 4. **Let me pick individually** — decide rule by rule

If the user picks option 4, present each rule in the group individually:

> **{ruleId}** ({tool}) — {count} findings at {severity} level
> Example: "{example message}"
>
> Suppress, downgrade to note, or keep?

Track all decisions. After finishing a group, summarize what was decided and move to the next group.

**Adaptive pacing:** If the user is moving quickly ("suppress all" on multiple groups), offer to batch the remaining low-volume rules:

> You've reviewed the top {N} rules ({X}% of findings). The remaining {M} rules have fewer than {threshold} findings each. Want to:
> 1. **Keep the rest as-is**
> 2. **Continue reviewing**
> 3. **Auto-suppress everything in adoption dimension, keep the rest**

### Phase 2B: Intent-Driven Tuning

The user states their priorities in natural language. Parse their intent into filter criteria:

| User says | Interpretation |
|-----------|---------------|
| "just show me critical issues" | Keep only `error` severity |
| "focus on security" | Keep `resilience` dimension, suppress or downgrade the rest |
| "I know my codebase is bad, filter out minor correctness issues" | Suppress `note`-level soundness, keep `error`/`warning` soundness |
| "suppress all style rules" | Suppress entire `adoption` dimension |
| "only bugs and security, nothing cosmetic" | Keep `soundness` + `resilience`, suppress `adoption` + `efficiency` |
| "keep everything from spotbugs, suppress pmd noise" | Tool-level filtering |

Build a proposed plan from the parsed intent and present it for confirmation:

> Based on what you said, here's my interpretation:
>
> | Action | Scope | Findings affected |
> |--------|-------|-------------------|
> | Suppress | All adoption-dimension rules | 6,200 |
> | Suppress | Soundness rules at note level | 340 |
> | Keep | Soundness rules at warning/error | 2,800 |
> | Keep | All resilience rules | 180 |
>
> That would take you from **{before}** → **~{after}** findings. Sound right, or want to adjust?

The user can refine conversationally ("actually keep the naming rules, those matter to us" or "also suppress efficiency warnings"). Update the plan and re-present until confirmed.

### Phase 2C: Severity Threshold

> What's your minimum severity?
> 1. **error only** — suppress all `warning` and `note` findings
> 2. **warning and above** — suppress `note` findings only
> 3. **Custom** — tell me per-dimension (e.g., "errors only for adoption, warnings and up for everything else")

For option 3, ask per dimension:

> For each dimension, what's the minimum severity to keep?
> - **soundness** (correctness bugs): error / warning / note / suppress all
> - **efficiency** (performance): error / warning / note / suppress all
> - **resilience** (security): error / warning / note / suppress all
> - **adoption** (style/docs): error / warning / note / suppress all

Build the suppression list from the threshold and present for confirmation (same format as Phase 2B).

### Phase 3: Confirm and Choose Mechanism

After all decisions are collected, present a summary:

> **Tuning decisions:**
>
> | Action | Rules | Findings affected |
> |--------|-------|-------------------|
> | Suppress | {N} rules | {count} findings |
> | Downgrade to note | {N} rules | {count} findings |
> | Keep | {N} rules | {count} findings |
>
> Projected: **{before}** → **~{after}** findings

Then ask about implementation mechanism:

> How should I apply suppressions?
>
> 1. **Tool config** — modify {tool}'s config files directly (e.g., ESLint rules, PMD exclusions). Rules won't run at all.
> 2. **sast-bridge.json overrides** — keep rules active in the tool but filter them out of biofilter results. Useful if you want CI to still catch these but don't want the AI agent distracted by them.
> 3. **Mix** — you tell me which go where

Wait for confirmation before modifying any files.

### Phase 4: Apply Changes

Apply the confirmed decisions:

**Tool-native configuration** (when user chose option 1 or 3):

| Tool | Config mechanism |
|------|-----------------|
| PMD | Add rules to exclusion in PMD ruleset XML or `pmd { ruleSets = [...] }` |
| SpotBugs | Add to `spotbugs-exclude.xml` filter file |
| ESLint | Add rule overrides in `.eslintrc*` or `eslint.config.*` |
| Biome | Add to `biome.json` rules section |
| Ruff | Add to `[tool.ruff.lint]` ignore list in `pyproject.toml` or `ruff.toml` |
| Semgrep | Add to `.semgrepignore` or rule exclusions |
| Checkstyle | Modify `checkstyle.xml` suppressions |

**severity_overrides in sast-bridge.json** (when user chose option 2 or 3):

```json
{
  "tools": {
    "pmd": {
      "severity_overrides": {
        "UnnecessaryImport": "suppress",
        "MethodNamingConventions": "note"
      }
    }
  }
}
```

### Phase 5: Re-run and Compare

1. Call `sast_run()` to re-execute all tools with updated configs.
2. Call `sast_summary()` for the new totals.
3. Present before/after:

> **Tuning results:**
>
> | Tool | Before | After | Δ |
> |------|--------|-------|---|
> | pmd | 10,454 | 5,200 | -5,254 |
> | spotbugs | 3,200 | 3,180 | -20 |
> | **Total** | **13,654** | **8,380** | **-5,274 (38.6%)** |

If the actual reduction doesn't match the projection (e.g., tool-native suppression removed different findings than expected), note the discrepancy.

### Phase 6: Epilogue

Summarize:
- Config files modified
- severity_overrides written to sast-bridge.json
- Suggest re-running `/sast-tune` later as the noise profile shifts when findings are fixed

## Constraints

- **Every suppression requires user input.** Never suppress or downgrade a rule without the user explicitly choosing to do so in Phase 2.
- **Error-level rules default to "keep".** When presenting error-level rules, default suggestion is keep. Only suppress if the user explicitly says to.
- **Preserve existing config structure.** When editing tool config files, add suppressions/overrides without restructuring the existing configuration.
- **Idempotent.** Running `/sast-tune` multiple times should not create duplicate suppressions. Check for existing overrides before adding new ones.
- **No batch auto-suppress.** The "auto-suppress" shortcut in adaptive pacing still requires confirmation. Never apply it silently.
