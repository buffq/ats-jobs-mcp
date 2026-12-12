# Changelog

All notable changes to `@buffq/ats-jobs-mcp` will be documented in this file.

## [1.0.1] - 2026-12-13

### Changed
- Version bump to `1.0.1` for initial public npm registry publication (`@buffq/ats-jobs-mcp`).

## [1.0.0] - 2026-12-12

### Added
- Pure-HTTP unified `AtsClient` querying official public JSON Job Board APIs for **Greenhouse**, **Lever**, and **Ashby** with bounded concurrency, polite retry/backoff on `429`/`5xx`, circuit breaker, safe logger (`normalizeLogger`), and V8 heap governor (`createMemoryGovernor`).
- Strict Zod `JobRecordSchema` with unified normalizers for Greenhouse, Lever, and Ashby job postings.
- Streaming `htmlparser2` HTML-to-clean-text converter handling double-encoded Greenhouse HTML payloads, tables, lists, and HTML entities.
- High-precision compensation & equity extractor reading Ashby native `compensation`, Lever `salaryRange`, Greenhouse `pay_input_ranges`/HTML bands, and multi-currency ranges with strict false-positive rejection (funding rounds, `401(k)`, stipends, and DEI "equity" phrases).
- Deterministic classifiers for seniority, workplace type (`remote|hybrid|onsite|unknown`), employment type, and tech stack tags.
- Curated live-verified company catalog across Greenhouse, Lever, and Ashby spanning `ai`, `devtools`, `fintech`, `cloud`, `security`, `enterprise`, and `consumer`, plus arbitrary custom board slug / URL resolution.
- Deterministic salary benchmark analytics (`analyzeSalaryBenchmarks` & `benchmarkSalaries`) computing `min`, `p25`, `median`, `p75`, `max`, and `mean` by seniority, workplace type, company, ATS platform, currency, and tech tag.
- Zero-dependency JSON-RPC 2.0 stdio MCP server (`2025-03-26` & `2024-11-05`) exposing `search_ats_jobs`, `get_company_jobs`, `list_verified_companies`, and `analyze_salary_benchmarks`.
- Developer CLI (`ats-jobs-mcp`) supporting `search`, `company`, `companies`, `benchmarks`, and `serve` with `table`, `json`, and RFC 4180 `csv` output formats.
