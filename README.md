# ats-jobs-mcp

[![Indexed on TensorBlock MCP Index](https://mcp-index.tensorblock.co/v1/servers/github-buffq-ats-jobs-mcp-32b3da07/badge.svg)](https://www.tensorblock.co/mcp/servers/github-buffq-ats-jobs-mcp-32b3da07)

**Fast, zero-API-key pure-HTTP Greenhouse, Lever & Ashby ATS Job Board CLI, ESM SDK, and Local Stdio MCP Server.**

[![npm version](https://img.shields.io/npm/v/%40buffq%2Fats-jobs-mcp.svg)](https://www.npmjs.com/package/@buffq/ats-jobs-mcp)
[![CI](https://github.com/buffq/ats-jobs-mcp/actions/workflows/ci.yml/badge.svg)](https://github.com/buffq/ats-jobs-mcp/actions/workflows/ci.yml)
[![Node >=20](https://img.shields.io/badge/node-%3E%3D20.0.0-brightgreen.svg)](https://nodejs.org)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](./LICENSE)
[![Zero Browser](https://img.shields.io/badge/runtime-pure--HTTP%20%7C%20zero%20browser-0ea5e9.svg)](#benchmarks)
[![Glama MCP Server](https://glama.ai/mcp/servers/buffq/ats-jobs-mcp/badges/score.svg)](https://glama.ai/mcp/servers/buffq/ats-jobs-mcp)

[English](./README.md) | [简体中文](./README_CN.md)

Query official public JSON job board APIs across **Greenhouse**, **Lever**, and **Ashby** for **166 live-verified top AI, DevTools, Fintech, Cloud, Security, Enterprise & Consumer companies** — plus **any arbitrary custom company board slug or URL** — with **strict Zod validation**, **multi-currency salary & equity extraction**, **seniority/workplace/tech-stack classification**, and **deterministic salary benchmarks** — all locally in seconds with **zero API keys and zero headless browsers**.

---

## Architecture

```mermaid
flowchart LR
    U["AI Agent / Claude / Cursor / CLI / SDK"] --> M["Zero-Dep Stdio MCP Server & CLI"]
    M --> C["Pure-HTTP AtsClient (Bounded Concurrency · Circuit Breaker)"]
    C --> GH["Greenhouse Public API (/v1/boards/{token}/jobs)"]
    C --> LV["Lever Public API (/v0/postings/{slug})"]
    C --> AB["Ashby Public API (/posting-api/job-board/{slug})"]
    GH --> P["Unified ATS Normalizers + Streaming htmlparser2"]
    LV --> P
    AB --> P
    P --> E["Compensation & Equity Extractor + Seniority / Workplace / Tech Tags"]
    E --> Z["Strict Zod JobRecordSchema + V8 Heap Governor"]
    Z --> A["Deterministic Salary Benchmarks (p25 / median / p75)"]
    Z --> O["Validated JSON / CSV / Table / MCP structuredContent"]
    A --> O
```

---

## Benchmarks

Measured against live public Greenhouse (`scaleai`), Lever (`pigment`, `zoox`), and Ashby (`ramp`, `linear`) JSON APIs (zero API keys, zero browsers):

| Metric | **`ats-jobs-mcp` (Pure HTTP + Streaming `htmlparser2`)** | Typical Headless Browser Job Scraper (Playwright/Puppeteer) |
|---|---|---|
| **3-ATS Live Scan (472 full jobs)** | **2.3 s** | 45–120 s |
| **Single Board Fetch (Ashby, 30 jobs)** | **0.26 s** | 8–20 s |
| **Peak Memory (RSS)** | **130 – 154 MB** (full 3-ATS scan + benchmarks) | 850 MB – 2.5 GB |
| **Verified Built-in Catalog** | **166 live boards** (60 Greenhouse · 36 Lever · 70 Ashby) + any custom slug/URL | Manual URL setup only |
| **Compensation & False-Positive Guard** | **Native Ashby/Lever + HTML regex** (rejects `$100M Series B`, `401(k)`, stipends, DEI "equity") | Raw unparsed HTML or noisy regex |
| **API Keys / Credentials** | **None (0)** | Often cloud token / proxy required |
| **Runtime Dependencies** | **2** (`htmlparser2`, `zod`) | Chromium binary (300+ MB) + driver stack |

---

## 5-Second Quickstart

Requires **Node.js >= 20**. No API keys, no `.env`, no browser downloads.

```bash
# Browse the 166 verified live companies offline by ATS or industry category
npx -y @buffq/ats-jobs-mcp companies --ats ashby --category ai

# Search live remote AI & DevTools roles paying >= $200k
npx -y @buffq/ats-jobs-mcp search --categories ai,devtools --remote --min-salary 200000 --limit 15

# Query any company by catalog name, explicit "ats:slug", or full ATS board URL
npx -y @buffq/ats-jobs-mcp company greenhouse:anthropic --keywords "systems" --format table
npx -y @buffq/ats-jobs-mcp company https://jobs.ashbyhq.com/linear --format json

# Compute deterministic p25 / median / p75 salary benchmarks live
npx -y @buffq/ats-jobs-mcp benchmarks --companies anthropic,openai,ramp,zoox --currency USD
```

Or install globally / locally:

```bash
npm install -g @buffq/ats-jobs-mcp
# or inside a project
npm install @buffq/ats-jobs-mcp
```

---

## Local MCP Server (Claude Desktop, Cursor, Windsurf, Antigravity)

`ats-jobs-mcp serve` runs a **zero-dependency JSON-RPC 2.0 stdio MCP server** (`2025-03-26` & `2024-11-05`) completely locally — **no API key needed**.

### Claude Desktop (`claude_desktop_config.json`) / Cursor (`.cursor/mcp.json`)

```json
{
  "mcpServers": {
    "ats-jobs": {
      "command": "npx",
      "args": ["-y", "@buffq/ats-jobs-mcp", "serve"]
    }
  }
}
```

### Exposed MCP Tools (4)

All 4 tools are read-only with complete JSON Schemas and MCP `annotations`:

| Tool | Description | Key Parameters |
|---|---|---|
| `search_ats_jobs` | Search live jobs across Greenhouse, Lever & Ashby using verified categories or arbitrary custom `ats:slug` / URLs | `companies`, `categories`, `ats`, `keywords`, `location`, `remote`, `workplaceType`, `seniority`, `techTags`, `minSalary`, `maxBoards`, `limit`, `sortBy` |
| `get_company_jobs` | Fetch and filter all open jobs for one company (catalog name, `greenhouse:<slug>`, `lever:<slug>`, `ashby:<slug>`, or full board URL) | `company`, `keywords`, `location`, `remote`, `seniority`, `techTags`, `minSalary`, `limit`, `sortBy` |
| `list_verified_companies` | Instant offline lookup of all 166 verified tech companies by ATS platform, category, or name | `ats` (`all\|greenhouse\|lever\|ashby`), `category`, `search` |
| `analyze_salary_benchmarks` | Deterministic `min` / `p25` / `median` / `p75` / `max` / `mean` compensation benchmarks grouped by seniority, workplace, company, ATS, currency & tech tags | `companies`, `categories`, `ats`, `keywords`, `location`, `remote`, `seniority`, `techTags`, `currency`, `maxBoards`, `limit` |

---

## CLI Reference

```bash
# Export matching jobs directly to RFC 4180 CSV
ats-jobs-mcp search --categories ai,fintech --seniority senior,staff --with-salary --limit 50 --format csv > jobs.csv

# Query arbitrary custom boards outside the built-in catalog
ats-jobs-mcp search --companies greenhouse:airbnb,lever:netflix,https://jobs.ashbyhq.com/vercel --tech typescript,react

# Inspect a single company's open roles
ats-jobs-mcp company https://boards.greenhouse.io/cloudflare --keywords "rust" --format table

# Run salary benchmarks across AI companies
ats-jobs-mcp benchmarks --categories ai --keywords "engineer" --currency USD --format table

# List verified catalog companies as JSON
ats-jobs-mcp companies --ats greenhouse --category security --format json
```

---

## ESM SDK Usage

```javascript
import {
  searchJobs,
  getCompanyJobs,
  listVerifiedCompanies,
  analyzeSalaryBenchmarks,
  benchmarkSalaries,
  extractCompensationFromText
} from '@buffq/ats-jobs-mcp';

// 1. Search across Greenhouse, Lever, and Ashby in parallel
const { jobs, stats } = await searchJobs({
  companies: ['anthropic', 'ashby:linear', 'https://jobs.lever.co/zoox'],
  seniority: ['senior', 'staff', 'principal'],
  minSalary: 200000,
  sortBy: 'salary_desc',
  limit: 25
});

for (const job of jobs) {
  console.log(job.companyName, job.title, job.salaryMin, job.salaryMax, job.salaryCurrency, job.techTags);
}

// 2. Fetch one company board directly (catalog slug, ats:slug, or full URL)
const linear = await getCompanyJobs('https://jobs.ashbyhq.com/linear', { remote: true });
console.log(linear.totalOpenJobs, linear.jobs.length);

// 3. Deterministic offline salary benchmarking over any JobRecord[]
const report = analyzeSalaryBenchmarks(jobs, { currency: 'USD' });
console.log(report.overall.median, report.bySeniority, report.byWorkplaceType);

// 4. Standalone compensation parser (false-positive safe)
const comp = extractCompensationFromText(
  'Raised $100M Series B. Base salary range: $190,000 - $250,000 USD plus equity and 401(k) match.'
);
// => { salaryMin: 190000, salaryMax: 250000, salaryCurrency: 'USD', salaryInterval: 'year', hasEquity: true, ... }
```

---

## Unified Job Record Schema

Every record returned by the SDK, CLI, and MCP server passes strict Zod validation (`JobRecordSchema`):

- **Identity**: `id` (`{ats}:{companySlug}:{nativeId}`), `ats` (`greenhouse|lever|ashby`), `companySlug`, `companyName`, `companyCategory`
- **Role**: `title`, `department`, `team`, `location`, `locations`, `workplaceType` (`remote|hybrid|onsite|unknown`), `employmentType` (`full_time|part_time|contract|intern|unknown`), `seniority` (`intern|entry|mid|senior|staff|principal|manager|director|vp|exec|unknown`)
- **Compensation**: `salaryMin`, `salaryMax`, `salaryCurrency` (ISO-4217), `salaryInterval` (`year|hour|month|unknown`), `salaryRaw`, `hasEquity`
- **Content & Links**: `techTags`, `descriptionText` (streaming `htmlparser2` clean text), `applyUrl`, `jobUrl`, `publishedAtIso`, `updatedAtIso`

---

## Engineering Highlights

- **Multi-Source Compensation Precision**: Reads Ashby native `compensation.summaryComponents` & tiers, Lever `salaryRange`, Greenhouse `pay_input_ranges` / metadata, and HTML/prose salary bands across USD, GBP, EUR, CAD, AUD, SGD, and CHF — with clause-level false-positive rejection against funding rounds (`$100M Series B`), `401(k)` matching, WFH/relocation stipends, and DEI/private-equity wording.
- **Double-Encoded Greenhouse HTML Support**: Detects and decodes entity-encoded HTML (`&lt;p&gt;...&lt;/p&gt;`) before streaming through `htmlparser2`, preserving bullet lists and table cell delimiters while stripping `<script>`, `<style>`, and `<svg>`.
- **Zero-Crash Observability & Memory Discipline**: Includes `normalizeLogger` (never throws if `.warning` is absent), polite `429`/`5xx` exponential backoff (never retrying `400`/`404`), network circuit breaker, bounded concurrency, and a fixed soft-limit V8 heap governor (`createMemoryGovernor`) keeping multi-ATS scans flat in memory.
- **166 Live-Verified Companies**: Covers `ai` (42), `devtools` (30), `fintech` (27), `enterprise` (20), `consumer` (17), `cloud` (16), and `security` (14) across Greenhouse (60), Lever (36), and Ashby (70).

---

## Development & Testing

```bash
git clone https://github.com/buffq/ats-jobs-mcp.git
cd ats-jobs-mcp
npm install

# Run 190 offline deterministic unit & stdio MCP tests (< 500 ms, zero network)
npm test

# Run live 3-ATS pure-HTTP smoke test against Greenhouse, Lever & Ashby (RSS < 200 MB)
npm run test:live
```

---

## License

MIT © 2026 [buffq](https://github.com/buffq)

---

> **Open-Core Note:** `ats-jobs-mcp` is 100% MIT-licensed and runs locally for free with zero API keys. For teams needing scheduled bulk multi-company monitoring, cloud datasets, n8n/Zapier webhooks, and persistent cross-run incremental deduplication without hosting infrastructure, an optional hosted cloud Actor is available on [Apify](https://apify.com/clearbid-data/ats-jobs-feed-scraper).
