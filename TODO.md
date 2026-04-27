# Biofilter TODO

## DAST Integration

Extend biofilter to ingest dynamic analysis (DAST) findings alongside static analysis, with route-to-source correlation.

### What already works

DAST tools that produce SARIF (ZAP, Nuclei) can be added to `sast-bridge.json` today with no code changes. Findings ingest and query normally. Limitations: no file:line locations, no hotspot grouping, no correlation with SAST findings.

### Generalize finding model

Add optional fields for DAST-specific data alongside the existing SAST fields:

```
endpoint    — URL path (e.g., "/api/users")
method      — HTTP method (e.g., "POST")
evidence    — request/response snippet demonstrating the vulnerability
```

SAST findings have `file`/`line`. DAST findings have `endpoint`/`method`. Some may have both (after route-to-source mapping). Query interface stays the same but findings carry richer metadata.

### Route-to-source mapping

Parse route definitions to build an `endpoint → file:line` index:

- **ASP.NET** — `[Route]`, `[HttpGet]`, `[HttpPost]` attributes on controller actions, `MapGet`/`MapPost` minimal API calls
- **Spring** — `@RequestMapping`, `@GetMapping`, `@PostMapping` annotations
- **Express** — `app.get()`, `router.post()` calls
- **Other frameworks** — convention-based discovery

When DAST findings arrive with an endpoint, resolve back to source location. This makes DAST findings:
- Participate in `sast_findings(file="...")` queries
- Appear in hotspot analysis alongside SAST findings
- Correlate with SAST findings at the same source location

### Correlation in summary

`sast_summary()` could surface a distinct category: "N findings confirmed by both static and dynamic analysis." SAST + DAST agreement at the same logical location is genuine corroboration — unlike cross-SAST overlap, these are independent detection methods (pattern matching vs. runtime behavior).

### Target tools

DAST tooling is mostly language-agnostic (tests HTTP surface):

| Tool | SARIF support |
|------|--------------|
| OWASP ZAP | Native (sarif report plugin) |
| Nuclei | Native (`-je` flag) |
| Burp Suite | Via community converters |
