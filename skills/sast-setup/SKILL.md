---
name: sast-setup
description: "Interactive SAST toolchain setup — detects build system, walks user through tool selection and integration preferences, generates sast-bridge.json."
---

# /sast-setup — Toolchain Auto-Configuration

Interactively sets up SAST tooling for a project. Detects the build system, discovers existing tools, then walks the user through decisions about which tools to use, how to integrate them, and what dimensions to map. Generates `sast-bridge.json` and verifies the setup.

## Procedure

### Phase 1: Reconnaissance

Scan the project root for build system indicators:

| File(s) | Build system |
|---------|-------------|
| `build.gradle`, `build.gradle.kts`, `settings.gradle*` | Gradle |
| `pom.xml` | Maven |
| `*.csproj`, `*.sln`, `Directory.Build.props` | MSBuild / .NET |
| `package.json` | npm / Node.js |
| `Cargo.toml` | Cargo / Rust |
| `go.mod` | Go |
| `Makefile`, `CMakeLists.txt` | C/C++ |
| `pyproject.toml`, `setup.py`, `requirements.txt` | Python |

For multi-module projects (e.g., Gradle subprojects, Maven modules), identify all submodules.

Search for already-configured static analysis tools:

1. **Build configs** — Gradle plugins (`spotbugs`, `pmd`, `checkstyle`), Maven plugins in `pom.xml`, `.csproj` analyzer references, NuGet package references for analyzers
2. **Dev dependencies** — `package.json` devDependencies (`eslint`, `@biomejs/biome`, `stylelint`), `pyproject.toml` dev deps (`ruff`, `pylint`, `mypy`, `bandit`)
3. **Config files** — `.eslintrc*`, `biome.json`, `.pylintrc`, `ruff.toml`, `phpstan.neon`, `spotbugs-exclude.xml`, `pmd-ruleset.xml`, `.semgrep.yml`
4. **CI pipelines** — `.github/workflows/*.yml`, `.gitlab-ci.yml`, `Jenkinsfile` for SAST tool invocations

**Determine SARIF output boundaries.** Identify how many distinct SARIF files the build produces and which analyzer packages contribute to each. This is critical for correct tool entry mapping — multiple analyzer packages writing to the same SARIF must be configured as one tool entry, not multiple. Common cases:

- **.NET** — `dotnet build` runs all configured analyzers (Roslyn, Roslynator, StyleCop, etc.) and produces one SARIF per project. These are **one tool** with combined dimension mappings.
- **ESLint** — all plugins (security, import, react, etc.) produce one SARIF output. One tool.
- **Java/Gradle** — SpotBugs and PMD typically produce **separate** SARIF files. Two tools.

Present a reconnaissance summary and move to the interactive questionnaire.

### Phase 2: User Questionnaire

Walk the user through these decisions conversationally. Present each question, wait for a response, then proceed to the next. Adapt follow-up questions based on answers.

**Q1: Tool selection**

> I found your project uses **{build system}** {with N modules}.
>
> **Already configured:** {list of detected tools, or "none"}
> **Recommended for {ecosystem}:** {list of recommended tools}
>
> Which tools do you want to set up? (You can pick from the recommendations, add others, or skip any.)

Recommended tool matrix for reference:

| Ecosystem | Tools |
|-----------|-------|
| Java/Gradle | SpotBugs, PMD, Checkstyle |
| Java/Maven | SpotBugs, PMD, Checkstyle |
| Node.js | ESLint or Biome |
| TypeScript | `tsc --noEmit`, ESLint or Biome |
| Python | Ruff, Mypy, Bandit |
| Rust | Clippy |
| Go | `go vet`, Staticcheck |
| C# / .NET | Roslyn analyzers |
| Multi-language | Semgrep |

**Q2: Integration model**

> How should these tools run?
>
> 1. **Separate task** — dedicated commands you run on-demand (e.g., `npm run lint:sarif`, `./gradlew spotbugsMain`)
> 2. **Part of the main build** — wired into the existing build so findings are produced on every build
> 3. **CI-only** — configured to run in CI pipelines, not during local development
>
> (You can mix — e.g., ESLint as part of the build, SpotBugs as a separate task.)

Adapt based on response:
- If **separate task**: generate standalone run commands; do not modify the main build.
- If **part of the main build**: wire tools into existing build tasks (e.g., Gradle `check` depends on `spotbugsMain`; npm `build` script includes lint step).
- If **CI-only**: generate run commands but don't wire into local build. Note that `sast_run()` can still execute them on-demand.

**Q3: SARIF output location**

> Where should SARIF output files go?
>
> 1. **Default locations** — each tool's standard output directory (e.g., `build/reports/spotbugs/main.sarif`)
> 2. **Centralized** — all SARIF files in a single directory (e.g., `daystrom/sast/`)
> 3. **Custom** — you tell me where

For multi-module projects, also ask:

> Your project has {N} modules. Should each module produce its own SARIF file, or should results be aggregated into a single file per tool?

**Q4: Dimension mapping**

> Biofilter maps tool findings to four "dimensions":
> - **soundness** — correctness bugs, null derefs, type errors
> - **efficiency** — performance, complexity, memory issues
> - **resilience** — security vulnerabilities, injection, crypto issues
> - **adoption** — style, naming, documentation, maintainability
>
> I'll auto-map each tool's rules using standard heuristics. Want to review the mapping before I apply it, or trust the defaults?

If user wants to review: show the proposed mapping table before proceeding. Otherwise, apply defaults.

**Q5: Existing tool config**

Only ask if Phase 1 found existing tools:

> I found {tool} is already configured. Should I:
> 1. **Add SARIF output** to the existing configuration (keeps your current rules/settings)
> 2. **Skip it** — don't include in sast-bridge.json
> 3. **Reconfigure** — start fresh with recommended settings

### Phase 3: Install and Configure

Based on the user's answers, execute the setup:

**Install missing tools:**

| Ecosystem | Install method |
|-----------|---------------|
| Gradle | Add plugins to `build.gradle` / `build.gradle.kts` |
| Maven | Add plugins to `pom.xml` |
| Node.js | `npm install --save-dev` |
| Python | Add to dev deps in `pyproject.toml` or `pip install` |
| Rust | Built-in (`cargo clippy`) |
| Go | `go install` |
| .NET | `dotnet add package` |

**Configure SARIF output:**

| Tool | SARIF configuration |
|------|-------------------|
| ESLint | Install `@microsoft/eslint-formatter-sarif`, use `--format @microsoft/eslint-formatter-sarif -o {path}` |
| Biome | `biome lint --reporter=sarif > {path}` |
| SpotBugs (Gradle) | Apply `com.github.spotbugs` plugin, set `reports { sarif { required = true } }` |
| PMD (Gradle) | Set `reports { sarif { required = true } }` |
| Semgrep | `semgrep --sarif -o {path}` |
| Ruff | `ruff check --output-format sarif -o {path}` |
| Mypy | Use `mypy-sarif` converter |
| Clippy | `cargo clippy --message-format=json` then convert with `clippy-sarif` |
| `go vet` | Use `go-sarif` converter |
| tsc | Use `tsc-sarif` converter |

For tools without native SARIF support, install the appropriate converter package.

**Wire integration** per the user's Q2 answer:
- Separate task: create npm scripts, Gradle tasks, or Makefile targets as needed
- Part of build: add task dependencies (e.g., `check.dependsOn spotbugsMain`)
- CI-only: no local build changes

### Phase 4: Generate sast-bridge.json

Build the configuration file:

```json
{
  "tools": {
    "<tool-name>": {
      "run": "<command from Q2 integration model>",
      "sarif": "<path(s) from Q3>",
      "dimensions": {
        "<tool-category>": "<adversary-dimension>"
      },
      "default_dimension": "<fallback>"
    }
  }
}
```

#### Critical: One tool entry per SARIF output

A "tool" in sast-bridge.json corresponds to **a SARIF file (or set of files)**, not to an analyzer package. If a single build command produces a single SARIF file containing results from multiple analyzer packages, that is **one tool entry** with combined dimension mappings — not multiple entries pointing at the same file.

**Wrong** — two entries ingesting the same SARIF, causing every finding to be counted twice:
```json
{
  "tools": {
    "roslyn-net-analyzers": {
      "run": "dotnet build",
      "sarif": ["daystrom/sast/MyProject.sarif"],
      "dimensions": { "CA1xxx": "soundness" }
    },
    "roslynator": {
      "run": "dotnet build",
      "sarif": ["daystrom/sast/MyProject.sarif"],
      "dimensions": { "RCS1": "soundness" }
    }
  }
}
```

**Right** — one entry with dimension mappings for all analyzer packages in the SARIF:
```json
{
  "tools": {
    "roslyn": {
      "run": "dotnet build",
      "sarif": ["daystrom/sast/MyProject.sarif"],
      "dimensions": {
        "CA1800-CA1899": "efficiency",
        "CA2xxx": "resilience",
        "RCS0": "adoption",
        "RCS1": "soundness"
      },
      "default_dimension": "soundness"
    }
  }
}
```

This is common in ecosystems where one build produces a combined report:
- **.NET** — `dotnet build` runs Roslyn analyzers, Roslynator, StyleCop, etc. into one SARIF per project
- **Java/Gradle** — some setups combine SpotBugs + PMD output
- **ESLint** — plugins (security, import, react) all report into one SARIF

**Rule of thumb:** count the distinct SARIF files. That's how many tool entries you need. If two analyzer packages write to the same SARIF, they share one entry.

#### Dimension mapping heuristics

Used when user trusts defaults:

| Tool category patterns | Dimension |
|----------------------|-----------|
| correctness, bug, null, type-error, soundness | soundness |
| performance, efficiency, complexity, memory | efficiency |
| security, vulnerability, injection, xss, crypto | resilience |
| style, convention, naming, documentation, maintainability | adoption |

For multi-module projects with per-module SARIF, use path arrays:
```json
"sarif": [
  "module-a/build/reports/spotbugs/main.sarif",
  "module-b/build/reports/spotbugs/main.sarif"
]
```

If a `sast-bridge.json` already exists, merge new tool entries. Ask the user before replacing existing entries.

### Phase 5: Verify

Run each configured tool once and confirm:

1. The run command completes (non-zero exit is acceptable for SAST tools)
2. The SARIF file is produced at the expected path
3. The SARIF file is valid JSON with a `runs` array
4. **No SARIF file is referenced by more than one tool entry.** If the same path appears under multiple tools, the config is wrong — merge those entries into one tool with combined dimension mappings. Fix before proceeding.

Call `sast_run()` to execute all tools and ingest the output. Then call `sast_summary()` to show the initial findings overview.

Report:

> **Setup complete.** {N} tools configured:
>
> | Tool | Integration | Status | Findings |
> |------|------------|--------|----------|
> | eslint | separate task | SARIF produced | 142 |
> | semgrep | CI-only | SARIF produced | 38 |
>
> Total: {total} findings across {dimensions} dimensions.

If any tool failed to produce SARIF, report the error and suggest troubleshooting steps.

### Phase 6: Epilogue

If findings count is high (>500), suggest: "You have a lot of findings. Run `/sast-tune` to identify and suppress noisy rules."

Otherwise: "Setup complete. Use `sast_summary()` for an overview and `sast_findings()` to drill into specific areas."

## Constraints

- **Conversational.** Every phase that modifies files or installs packages requires user input first. Never auto-install without asking.
- **Never remove existing tool configuration.** Only add SARIF output configuration to tools that are already set up.
- **Preserve existing sast-bridge.json.** If one exists, merge new tool entries rather than overwriting.
- **Multi-module awareness.** For Gradle/Maven multi-module projects, list all SARIF output paths per tool.
- **Respect integration preference.** If the user says "separate task", do not wire tools into the main build.
