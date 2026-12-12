/**
 * `ats-jobs-mcp` CLI command runner, flag parser, and Table / JSON / CSV formatters.
 * Invoked by `bin/ats-jobs-mcp.js` and imported directly by offline tests.
 */

import {
  InputValidationError,
  benchmarkSalaries,
  getCompanyJobs,
  listVerifiedCompanies,
  searchJobs
} from './index.js';
import { SERVER_INFO, startMcpServer } from './mcp/server.js';

export const CLI_VERSION = SERVER_INFO.version;

export const HELP_TEXT = `ats-jobs-mcp v${CLI_VERSION} — Pure-HTTP Greenhouse, Lever & Ashby CLI & Local Stdio MCP Server
Zero API key · Zero headless browser · Curated verified tech catalog + any custom ATS board

USAGE
  ats-jobs-mcp <command> [options]

COMMANDS
  search [options]               Search jobs across verified catalog or custom ATS boards
  company <ats:slug-or-url>      Fetch jobs from a single Greenhouse, Lever, or Ashby board
  companies [options]            Instant offline lookup of verified companies by ATS / category
  benchmarks [options]           Compute deterministic salary benchmarks (p25/median/p75)
  serve                          Start the zero-dependency stdio MCP server

SEARCH / BENCHMARKS OPTIONS
  --companies <list>      Company targets (e.g. anthropic,greenhouse:stripe,ashby:linear)
  --categories <list>     Catalog categories: ai,devtools,fintech,cloud,security,enterprise,consumer
  --ats <list>            ATS platforms: greenhouse,lever,ashby (default: all)
  --keywords <text>       Keyword query (e.g. "staff distributed", "machine learning")
  --location <text>       Location substring filter (e.g. "San Francisco", "London")
  --remote                Return only remote roles
  --workplace <mode>      all | remote | hybrid | onsite (default: all)
  --seniority <list>      intern,entry,mid,senior,staff,principal,manager,director,vp,exec
  --tech <list>           Required tech tags (e.g. python,pytorch or typescript,react)
  --min-salary <n>        Minimum annualized salary filter (e.g. 180000)
  --with-salary           Only include jobs with extracted compensation ranges
  --max-boards <n>        Max catalog boards to scan when --companies is omitted (default: 12)
  --limit <n>             Max jobs to return (default: 50 for search, 500 for benchmarks)
  --sort <mode>           newest | salary_desc | company (default: newest)
  --concurrency <n>       Max concurrent HTTP board requests, 1..20 (default: 6)
  --currency <code>       ISO currency for benchmark primary percentiles (e.g. USD, GBP, EUR)
  --no-descriptions       Omit descriptionText in JSON output
  --format <fmt>          table | json | csv (default: table)

COMPANY OPTIONS
  --keywords <text>       Keyword query within the company's open roles
  --remote                Return only remote roles
  --seniority <list>      Filter by seniority level(s)
  --min-salary <n>        Minimum annualized salary filter
  --limit <n>             Max jobs to return (default: 50)
  --format <fmt>          table | json | csv (default: table)

COMPANIES OPTIONS
  --ats <platform>        all | greenhouse | lever | ashby (default: all)
  --category <cat>        all | ai | devtools | fintech | cloud | security | enterprise | consumer
  --search <text>         Case-insensitive company name/slug filter
  --format <fmt>          table | json (default: table)

GLOBAL OPTIONS
  -h, --help              Show this help message
  -v, --version           Print CLI version

EXAMPLES
  ats-jobs-mcp companies --ats ashby --category ai
  ats-jobs-mcp search --categories ai --keywords "inference" --min-salary 200000 --limit 15
  ats-jobs-mcp company greenhouse:anthropic --keywords "engineer" --format table
  ats-jobs-mcp company https://jobs.ashbyhq.com/linear --format json
  ats-jobs-mcp benchmarks --categories ai,devtools --keywords "engineer" --format table
  ats-jobs-mcp serve
`;

const MULTI_VALUE_FLAGS = new Set(['companies', 'boards', 'categories', 'ats', 'seniority', 'tech', 'tech-tags']);
const BOOL_FLAGS = new Set(['remote', 'with-salary', 'only-with-salary', 'equity', 'descriptions']);

/**
 * Parse CLI argv into `{ command, positionals, flags }`.
 * Supports `--key value`, `--key=value`, repeated list flags, `--no-*` negation, and `-h`/`-v`.
 *
 * @param {string[]} argv
 */
export function parseCliArgs(argv = []) {
  const positionals = [];
  const flags = {};

  const addFlag = (key, value) => {
    if (MULTI_VALUE_FLAGS.has(key)) {
      const list = Array.isArray(flags[key]) ? flags[key] : [];
      list.push(value);
      flags[key] = list;
    } else {
      flags[key] = value;
    }
  };

  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (token === '-h' || token === '--help') {
      flags.help = true;
      continue;
    }
    if (token === '-v' || token === '--version') {
      flags.version = true;
      continue;
    }
    if (token.startsWith('--no-')) {
      flags[token.slice(5)] = false;
      continue;
    }
    if (token.startsWith('--')) {
      const eq = token.indexOf('=');
      if (eq !== -1) {
        addFlag(token.slice(2, eq), token.slice(eq + 1));
      } else {
        const key = token.slice(2);
        const next = argv[i + 1];
        if (BOOL_FLAGS.has(key) || next === undefined || next.startsWith('-')) {
          flags[key] = true;
        } else {
          addFlag(key, next);
          i += 1;
        }
      }
      continue;
    }
    positionals.push(token);
  }

  const command = positionals[0] || null;
  return { command, positionals: positionals.slice(1), flags };
}

/** Escape one CSV cell per RFC 4180. */
export function escapeCsvCell(value) {
  if (value === null || value === undefined) return '';
  const text = Array.isArray(value) ? value.join('; ') : String(value);
  if (/[",\r\n]/.test(text)) {
    return `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

const CSV_COLUMNS = [
  'id',
  'ats',
  'companySlug',
  'companyName',
  'companyCategory',
  'title',
  'department',
  'location',
  'workplaceType',
  'employmentType',
  'seniority',
  'salaryMin',
  'salaryMax',
  'salaryCurrency',
  'salaryInterval',
  'hasEquity',
  'techTags',
  'publishedAtIso',
  'applyUrl',
  'jobUrl'
];

/** Format an array of JobRecords as RFC 4180 CSV. */
export function formatJobsCsv(jobs) {
  const rows = [CSV_COLUMNS.join(',')];
  for (const job of Array.isArray(jobs) ? jobs : []) {
    rows.push(CSV_COLUMNS.map((col) => escapeCsvCell(job?.[col])).join(','));
  }
  return rows.join('\n');
}

function truncate(text, maxLen) {
  const s = String(text ?? '').replace(/\s+/g, ' ').trim();
  if (s.length <= maxLen) return s;
  return `${s.slice(0, Math.max(1, maxLen - 1))}…`;
}

function renderAsciiTable(headers, rows) {
  const widths = headers.map((h, col) =>
    Math.max(h.length, ...rows.map((r) => String(r[col] ?? '').length))
  );
  const sep = widths.map((w) => '-'.repeat(w)).join('  ');
  const formatRow = (row) => row.map((cell, col) => String(cell ?? '').padEnd(widths[col])).join('  ');
  return [formatRow(headers), sep, ...rows.map(formatRow)].join('\n');
}

function formatCompactMoney(amount) {
  if (amount === null || amount === undefined) return '-';
  if (amount >= 1000) return `${Math.round(amount / 1000)}k`;
  return String(amount);
}

/** Format salary range concisely for terminal tables. */
export function formatSalaryCell(job) {
  if (!job || (job.salaryMin === null && job.salaryMax === null)) return '-';
  const cur = job.salaryCurrency || '';
  const unit = job.salaryInterval === 'hour' ? '/hr' : job.salaryInterval === 'month' ? '/mo' : '';
  const eq = job.hasEquity ? '+eq' : '';
  if (job.salaryMin !== null && job.salaryMax !== null && job.salaryMin !== job.salaryMax) {
    return `${cur} ${formatCompactMoney(job.salaryMin)}-${formatCompactMoney(job.salaryMax)}${unit}${eq ? ` ${eq}` : ''}`.trim();
  }
  const single = job.salaryMin ?? job.salaryMax;
  return `${cur} ${formatCompactMoney(single)}${unit}${eq ? ` ${eq}` : ''}`.trim();
}

/** Format an array of JobRecords as a crisp terminal table. */
export function formatJobsTable(jobs) {
  if (!Array.isArray(jobs) || jobs.length === 0) {
    return 'No jobs matched the given criteria.';
  }
  const headers = ['COMPANY', 'ATS', 'TITLE', 'SENIORITY', 'WORKPLACE', 'SALARY', 'LOCATION', 'URL'];
  const rows = jobs.map((j) => [
    truncate(j.companyName || j.companySlug, 18),
    j.ats,
    truncate(j.title, 34),
    j.seniority,
    j.workplaceType,
    truncate(formatSalaryCell(j), 18),
    truncate(j.location || '-', 20),
    j.jobUrl || '-'
  ]);
  return renderAsciiTable(headers, rows);
}

/** Format the verified company catalog as a clean terminal table. */
export function formatCompaniesTable(catalogResult) {
  const companies = catalogResult?.companies || [];
  if (companies.length === 0) {
    return 'No verified companies matched the given filters.';
  }
  const lines = [
    `Verified ATS Job Boards (${companies.length} of ${catalogResult.totalCompanies} companies)`,
    `Platforms: greenhouse=${catalogResult.byAts?.greenhouse ?? 0} · ashby=${catalogResult.byAts?.ashby ?? 0} · lever=${catalogResult.byAts?.lever ?? 0}`,
    ''
  ];
  lines.push(
    renderAsciiTable(
      ['COMPANY', 'ATS', 'SLUG', 'CATEGORY', 'BOARD URL'],
      companies.map((c) => [truncate(c.name, 22), c.ats, c.slug, c.category, c.boardUrl])
    )
  );
  return lines.join('\n');
}

/** Format salary benchmark results as a readable terminal report. */
export function formatBenchmarksTable(result) {
  const b = result?.benchmarks;
  if (!b || b.jobsWithSalary === 0) {
    return `Analyzed ${b?.totalJobsAnalyzed ?? 0} jobs — no salary data found for currency ${b?.currency ?? 'USD'}.`;
  }
  const cur = b.currency;
  const fmt = (v) => (v === null || v === undefined ? '-' : `${cur} ${Number(v).toLocaleString('en-US')}`);
  const lines = [
    `Salary Benchmarks (${cur}${b.normalizedToAnnual ? ', annualized' : ''})`,
    `Analyzed ${b.totalJobsAnalyzed} jobs · ${b.jobsWithSalary} in ${cur} (${b.salaryCoveragePct}% salary coverage · ${b.equityRatePct}% equity)`,
    `Overall: min=${fmt(b.overall.min)} · p25=${fmt(b.overall.p25)} · median=${fmt(b.overall.median)} · p75=${fmt(b.overall.p75)} · max=${fmt(b.overall.max)}`,
    ''
  ];

  const seniorityRows = Object.entries(b.bySeniority || {}).map(([level, s]) => [
    level,
    String(s.count),
    fmt(s.p25),
    fmt(s.median),
    fmt(s.p75)
  ]);
  if (seniorityRows.length > 0) {
    lines.push('[By Seniority]');
    lines.push(renderAsciiTable(['SENIORITY', 'COUNT', 'P25', 'MEDIAN', 'P75'], seniorityRows));
    lines.push('');
  }

  const wpRows = Object.entries(b.byWorkplaceType || {}).map(([mode, s]) => [
    mode,
    String(s.count),
    fmt(s.p25),
    fmt(s.median),
    fmt(s.p75)
  ]);
  if (wpRows.length > 0) {
    lines.push('[By Workplace Type]');
    lines.push(renderAsciiTable(['WORKPLACE', 'COUNT', 'P25', 'MEDIAN', 'P75'], wpRows));
    lines.push('');
  }

  if (Array.isArray(b.byCompany) && b.byCompany.length > 0) {
    lines.push('[Top Companies by Median]');
    lines.push(
      renderAsciiTable(
        ['COMPANY', 'ATS', 'COUNT', 'P25', 'MEDIAN', 'P75', 'EQUITY%'],
        b.byCompany.slice(0, 12).map((c) => [
          truncate(c.companyName, 20),
          c.ats,
          String(c.count),
          fmt(c.p25),
          fmt(c.median),
          fmt(c.p75),
          `${c.equityRatePct}%`
        ])
      )
    );
  }

  return lines.join('\n').trimEnd();
}

function validateFormat(raw, allowed, fallback) {
  const fmt = String(raw || fallback).trim().toLowerCase();
  if (!allowed.includes(fmt)) {
    throw new InputValidationError(`Unsupported --format "${raw}" — expected one of ${allowed.join(', ')}`);
  }
  return fmt;
}

function joinFlagList(val) {
  if (Array.isArray(val)) return val.join(',');
  return val;
}

function buildSearchArgsFromFlags(flags) {
  return {
    companies: joinFlagList(flags.companies),
    boards: joinFlagList(flags.boards),
    categories: joinFlagList(flags.categories ?? flags.category),
    ats: joinFlagList(flags.ats),
    keywords: flags.keywords || '',
    location: flags.location || '',
    remote: flags.remote === true,
    workplaceType: flags.workplace || 'all',
    employmentType: flags.employment || 'all',
    seniority: joinFlagList(flags.seniority),
    techTags: joinFlagList(flags.tech ?? flags['tech-tags']),
    minSalary: flags['min-salary'] !== undefined ? Number(flags['min-salary']) : undefined,
    onlyWithSalary: flags['with-salary'] === true || flags['only-with-salary'] === true,
    onlyWithEquity: flags.equity === true,
    maxBoards: flags['max-boards'] !== undefined ? Number(flags['max-boards']) : undefined,
    limit: flags.limit !== undefined ? Number(flags.limit) : undefined,
    sortBy: flags.sort || 'newest',
    concurrency: flags.concurrency !== undefined ? Number(flags.concurrency) : undefined,
    includeDescriptions: flags.descriptions !== false
  };
}

/**
 * Execute the CLI with injectable streams and SDK functions (for deterministic offline tests).
 * Returns process exit code (`0` or `1`).
 */
export async function runCli(argv = process.argv.slice(2), io = {}) {
  const stdout = io.stdout ?? process.stdout;
  const stderr = io.stderr ?? process.stderr;
  const deps = io.deps ?? {};
  const writeOut = (text) => stdout.write(`${text}\n`);
  const writeErr = (text) => stderr.write(`${text}\n`);

  const { command, positionals, flags } = parseCliArgs(argv);

  if (flags.version) {
    writeOut(CLI_VERSION);
    return 0;
  }
  if (flags.help || !command || command === 'help') {
    writeOut(HELP_TEXT.trimEnd());
    return 0;
  }

  try {
    if (command === 'serve') {
      const startServer = deps.startMcpServer ?? startMcpServer;
      startServer();
      return 0;
    }

    if (command === 'companies') {
      const format = validateFormat(flags.format, ['table', 'json'], 'table');
      const listFn = deps.listVerifiedCompanies ?? listVerifiedCompanies;
      const result = listFn({
        ats: joinFlagList(flags.ats) || 'all',
        categories: joinFlagList(flags.category ?? flags.categories) || 'all',
        search: flags.search || ''
      });
      if (format === 'json') {
        writeOut(JSON.stringify(result, null, 2));
      } else {
        writeOut(formatCompaniesTable(result));
      }
      return 0;
    }

    if (command === 'search') {
      const format = validateFormat(flags.format, ['table', 'json', 'csv'], 'table');
      const searchFn = deps.searchJobs ?? searchJobs;
      const result = await searchFn(buildSearchArgsFromFlags(flags));
      if (format === 'json') writeOut(JSON.stringify(result.jobs, null, 2));
      else if (format === 'csv') writeOut(formatJobsCsv(result.jobs));
      else writeOut(formatJobsTable(result.jobs));
      return 0;
    }

    if (command === 'company') {
      const target = positionals[0];
      if (!target) {
        throw new InputValidationError(
          'Missing required argument: ats-jobs-mcp company <ats:slug-or-url> (e.g. greenhouse:anthropic)'
        );
      }
      const format = validateFormat(flags.format, ['table', 'json', 'csv'], 'table');
      const companyFn = deps.getCompanyJobs ?? getCompanyJobs;
      const result = await companyFn(target, buildSearchArgsFromFlags(flags));
      if (!result.found) {
        writeErr(`Company board not found: ${target}`);
        return 1;
      }
      if (format === 'json') writeOut(JSON.stringify(result, null, 2));
      else if (format === 'csv') writeOut(formatJobsCsv(result.jobs));
      else writeOut(formatJobsTable(result.jobs));
      return 0;
    }

    if (command === 'benchmarks') {
      const format = validateFormat(flags.format, ['table', 'json'], 'table');
      const benchmarkFn = deps.benchmarkSalaries ?? benchmarkSalaries;
      const result = await benchmarkFn({
        ...buildSearchArgsFromFlags(flags),
        currency: flags.currency || null
      });
      if (format === 'json') writeOut(JSON.stringify(result, null, 2));
      else writeOut(formatBenchmarksTable(result));
      return 0;
    }

    writeErr(`Unknown command: "${command}". Run "ats-jobs-mcp --help" for usage.`);
    return 1;
  } catch (err) {
    writeErr(`Error: ${err?.message || err}`);
    return 1;
  }
}
