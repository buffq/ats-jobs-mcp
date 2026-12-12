/**
 * `@buffq/ats-jobs-mcp` — Pure-HTTP Greenhouse, Lever, and Ashby ATS Job Board ESM SDK.
 *
 * Zero API key, zero headless browser, strict Zod job record validation,
 * curated live-verified company catalog, compensation & equity extraction,
 * tech stack detection, and deterministic salary benchmark analytics.
 */

import {
  analyzeSalaryBenchmarks,
  computeJobSalaryPoint,
  quantile,
  summarizeNumbers
} from './analytics/salary-benchmarks.js';
import {
  CATALOG_VERIFIED_DATE,
  COMPANY_CATEGORIES,
  VERIFIED_COMPANIES,
  filterVerifiedCompanies,
  findVerifiedCompany,
  getCatalogSummary,
  resolveCompanyTarget
} from './catalog/companies.js';
import {
  ASHBY_API_BASE,
  AtsClient,
  AtsHttpError,
  DEFAULT_CONCURRENCY,
  DEFAULT_MAX_RETRIES,
  DEFAULT_TIMEOUT_MS,
  GREENHOUSE_API_BASE,
  LEVER_API_BASE,
  LEVER_EU_API_BASE,
  MAX_CONCURRENCY,
  MAX_CONSECUTIVE_NETWORK_ERRORS,
  buildBoardUrl,
  createCircuitBreaker,
  mapWithConcurrency,
  parseBoardRef
} from './lib/ats-client.js';
import {
  GC_MAX_BACKOFF_MS,
  GC_MIN_INTERVAL_MS,
  HEAP_SOFT_LIMIT_MB,
  createMemoryGovernor
} from './lib/memory-governor.js';
import {
  extractRawBoardItems,
  parseAshbyBoard,
  parseAshbyJob,
  parseAtsBoard,
  parseAtsJob,
  parseGreenhouseBoard,
  parseGreenhouseJob,
  parseLeverBoard,
  parseLeverJob,
  toUtcIso
} from './parsers/ats-parsers.js';
import {
  detectEquitySignal,
  extractAshbyCompensation,
  extractCompensationFromText,
  extractGreenhouseCompensation,
  extractLeverCompensation,
  normalizeCurrencyCode,
  normalizeSalaryInterval
} from './parsers/compensation.js';
import {
  classifyEmploymentType,
  classifySeniority,
  classifyWorkplaceType,
  extractTechTags
} from './parsers/enrichment.js';
import {
  ATS_PLATFORMS,
  EMPLOYMENT_TYPES,
  JobRecordSchema,
  SALARY_INTERVALS,
  SENIORITY_LEVELS,
  WORKPLACE_TYPES,
  describeJobRecordError,
  validateJobRecord
} from './schemas/job-schema.js';
import { decodeHtmlEntities, htmlToCleanText } from './utils/html-to-text.js';
import { createSafeLogger, normalizeLogger, silentLogger } from './utils/logger.js';

export const DEFAULT_LIMIT = 50;
export const MAX_LIMIT = 5000;
export const DEFAULT_MAX_BOARDS = 12;
export const MAX_BOARDS_CAP = 200;

const VALID_WORKPLACE_FILTERS = ['all', 'remote', 'hybrid', 'onsite'];
const VALID_EMPLOYMENT_FILTERS = ['all', 'full_time', 'part_time', 'contract', 'intern'];
const VALID_SORT_MODES = ['newest', 'salary_desc', 'company'];

export class InputValidationError extends Error {
  constructor(message) {
    super(message);
    this.name = 'InputValidationError';
  }
}

/**
 * Normalize array or comma/semicolon/newline-separated string into a clean string array.
 * @param {unknown} value
 * @returns {string[]}
 */
export function toStringList(value) {
  if (value === null || value === undefined) return [];
  if (Array.isArray(value)) {
    return value.map((v) => String(v ?? '').trim()).filter(Boolean);
  }
  const text = String(value).trim();
  if (!text) return [];
  return text
    .split(/[\n,;]+/)
    .map((v) => v.trim())
    .filter(Boolean);
}

function toBoundedInt(value, field, min, max, fallback) {
  if (value === null || value === undefined || value === '') return fallback;
  if (typeof value === 'boolean') {
    throw new InputValidationError(`${field} must be an integer between ${min} and ${max} (got "${value}")`);
  }
  const num = typeof value === 'number' ? value : Number(String(value).trim());
  if (!Number.isInteger(num) || num < min || num > max) {
    throw new InputValidationError(`${field} must be an integer between ${min} and ${max} (got "${value}")`);
  }
  return num;
}

function toEnumValue(value, field, allowed, fallback) {
  if (value === null || value === undefined || value === '') return fallback;
  const normalized = String(value).trim().toLowerCase();
  if (!allowed.includes(normalized)) {
    throw new InputValidationError(`Unsupported ${field} "${value}" — expected one of ${allowed.join(', ')}`);
  }
  return normalized;
}

function resolveAtsFilter(rawAts) {
  const list = toStringList(rawAts).map((s) => s.toLowerCase());
  const filtered = list.filter((s) => s !== 'all');
  const invalid = filtered.filter((s) => !ATS_PLATFORMS.includes(s));
  if (invalid.length > 0) {
    throw new InputValidationError(
      `Unsupported ats: ${invalid.join(', ')} — expected one of ${ATS_PLATFORMS.join(', ')}`
    );
  }
  return [...new Set(filtered)];
}

function resolveCategoryFilter(rawCategories) {
  const list = toStringList(rawCategories).map((s) => s.toLowerCase());
  const filtered = list.filter((s) => s !== 'all');
  const invalid = filtered.filter((s) => !COMPANY_CATEGORIES.includes(s));
  if (invalid.length > 0) {
    throw new InputValidationError(
      `Unsupported categories: ${invalid.join(', ')} — expected one of ${COMPANY_CATEGORIES.join(', ')}`
    );
  }
  return [...new Set(filtered)];
}

function resolveSeniorityFilter(rawSeniority) {
  const list = toStringList(rawSeniority).map((s) => s.toLowerCase());
  const filtered = list.filter((s) => s !== 'all');
  const invalid = filtered.filter((s) => !SENIORITY_LEVELS.includes(s));
  if (invalid.length > 0) {
    throw new InputValidationError(
      `Unsupported seniority: ${invalid.join(', ')} — expected one of ${SENIORITY_LEVELS.join(', ')}`
    );
  }
  return [...new Set(filtered)];
}

function resolveExplicitTargets(rawItems) {
  const targets = [];
  const seen = new Set();
  const invalid = [];

  for (const raw of rawItems) {
    const resolved = resolveCompanyTarget(raw);
    if (!resolved) {
      invalid.push(typeof raw === 'string' ? raw : JSON.stringify(raw));
      continue;
    }
    const key = `${resolved.ats}:${resolved.slug.toLowerCase()}:${resolved.jobId || ''}`;
    if (!seen.has(key)) {
      seen.add(key);
      targets.push(resolved);
    }
  }

  if (invalid.length > 0) {
    throw new InputValidationError(
      `Could not resolve company/board target(s): ${invalid.join(', ')}. ` +
        `Use "greenhouse:<slug>", "lever:<slug>", "ashby:<slug>", a full ATS board URL, or a verified catalog company name.`
    );
  }
  return targets;
}

/**
 * Validate and normalize search options for {@link searchJobs}.
 * @param {object} [rawOptions]
 */
export function normalizeSearchOptions(rawOptions = {}) {
  if (rawOptions !== null && rawOptions !== undefined && (typeof rawOptions !== 'object' || Array.isArray(rawOptions))) {
    throw new InputValidationError('Options must be a plain object');
  }
  const raw = rawOptions || {};

  // Accept either `companies` or `boards` (or both)
  const rawCompanyInputs = [];
  if (Array.isArray(raw.companies)) rawCompanyInputs.push(...raw.companies);
  else if (typeof raw.companies === 'string') rawCompanyInputs.push(...toStringList(raw.companies));
  if (Array.isArray(raw.boards)) rawCompanyInputs.push(...raw.boards);
  else if (typeof raw.boards === 'string') rawCompanyInputs.push(...toStringList(raw.boards));

  const explicitTargets = resolveExplicitTargets(rawCompanyInputs);
  const ats = resolveAtsFilter(raw.ats);
  const categories = resolveCategoryFilter(raw.categories);
  const seniority = resolveSeniorityFilter(raw.seniority);

  const remote = raw.remote === true || String(raw.remote || '').toLowerCase() === 'true';
  const workplaceType = remote
    ? 'remote'
    : toEnumValue(raw.workplaceType, 'workplaceType', VALID_WORKPLACE_FILTERS, 'all');
  const employmentType = toEnumValue(raw.employmentType, 'employmentType', VALID_EMPLOYMENT_FILTERS, 'all');
  const sortBy = toEnumValue(raw.sortBy, 'sortBy', VALID_SORT_MODES, 'newest');

  const keywords = Array.isArray(raw.keywords)
    ? raw.keywords.map(String).join(' ').trim()
    : String(raw.keywords ?? '').trim();
  const excludeKeywords = toStringList(raw.excludeKeywords);
  const location = String(raw.location ?? '').trim();
  const techTags = toStringList(raw.techTags ?? raw.tech).map((t) => t.toLowerCase());

  const minSalary =
    raw.minSalary !== undefined && raw.minSalary !== null && raw.minSalary !== ''
      ? toBoundedInt(raw.minSalary, 'minSalary', 1, 5_000_000, null)
      : null;

  const onlyWithSalary = raw.onlyWithSalary === true || minSalary !== null;
  const onlyWithEquity = raw.onlyWithEquity === true;
  const includeDescriptions = raw.includeDescriptions !== false;
  const descriptionMaxLength = toBoundedInt(raw.descriptionMaxLength, 'descriptionMaxLength', 0, 50_000, 0);

  const limit = toBoundedInt(raw.limit ?? raw.maxItems, 'limit', 1, MAX_LIMIT, DEFAULT_LIMIT);
  const concurrency = toBoundedInt(raw.concurrency, 'concurrency', 1, MAX_CONCURRENCY, DEFAULT_CONCURRENCY);
  const maxBoards = toBoundedInt(raw.maxBoards, 'maxBoards', 1, MAX_BOARDS_CAP, DEFAULT_MAX_BOARDS);
  const maxConsecutiveNetworkErrors = toBoundedInt(
    raw.maxConsecutiveNetworkErrors,
    'maxConsecutiveNetworkErrors',
    1,
    100,
    MAX_CONSECUTIVE_NETWORK_ERRORS
  );

  // Select target boards: explicit targets if given; otherwise verified catalog filtered by ats/categories
  let targets;
  if (explicitTargets.length > 0) {
    targets = ats.length > 0 ? explicitTargets.filter((t) => ats.includes(t.ats)) : explicitTargets;
    targets = targets.slice(0, MAX_BOARDS_CAP);
  } else {
    const catalogFiltered = filterVerifiedCompanies({
      ats: ats.length > 0 ? ats : null,
      categories: categories.length > 0 ? categories : null
    });
    // Interleave ATS platforms when no single ATS is requested so bounded scans stay diverse across GH/Lever/Ashby
    const ordered = ats.length === 1 ? catalogFiltered : interleaveByAts(catalogFiltered);
    targets = ordered.slice(0, maxBoards).map((c) => ({
      ats: c.ats,
      slug: c.slug,
      name: c.name,
      category: c.category,
      boardUrl: c.boardUrl,
      jobId: null,
      region: 'us',
      isCatalog: true
    }));
  }

  return {
    targets,
    explicitCount: explicitTargets.length,
    ats,
    categories,
    keywords,
    excludeKeywords,
    location,
    remote,
    workplaceType,
    employmentType,
    seniority,
    techTags,
    minSalary,
    onlyWithSalary,
    onlyWithEquity,
    includeDescriptions,
    descriptionMaxLength,
    limit,
    concurrency,
    maxBoards,
    sortBy,
    maxConsecutiveNetworkErrors
  };
}

/** Round-robin interleave catalog boards across Greenhouse, Lever, and Ashby. */
export function interleaveByAts(companies) {
  const buckets = new Map([
    ['greenhouse', []],
    ['ashby', []],
    ['lever', []]
  ]);
  for (const c of companies) {
    if (!buckets.has(c.ats)) buckets.set(c.ats, []);
    buckets.get(c.ats).push(c);
  }
  const out = [];
  const lists = [...buckets.values()];
  const maxLen = Math.max(0, ...lists.map((l) => l.length));
  for (let i = 0; i < maxLen; i += 1) {
    for (const list of lists) {
      if (i < list.length) out.push(list[i]);
    }
  }
  return out;
}

/**
 * Test whether a normalized JobRecord matches the active search filters.
 *
 * @param {object} job
 * @param {object} filters
 * @returns {boolean}
 */
export function matchesJobFilters(job, filters) {
  if (!job || typeof job !== 'object') return false;

  if (filters.workplaceType && filters.workplaceType !== 'all') {
    if (job.workplaceType !== filters.workplaceType) return false;
  }

  if (filters.employmentType && filters.employmentType !== 'all') {
    if (job.employmentType !== filters.employmentType) return false;
  }

  if (filters.seniority?.length > 0 && !filters.seniority.includes(job.seniority)) {
    return false;
  }

  if (filters.onlyWithEquity && !job.hasEquity) {
    return false;
  }

  if (filters.onlyWithSalary && job.salaryMin === null && job.salaryMax === null) {
    return false;
  }

  if (filters.minSalary !== null && filters.minSalary !== undefined) {
    const pt = computeJobSalaryPoint(job, { normalizeToAnnual: true });
    if (!pt || pt.max < filters.minSalary) return false;
  }

  if (filters.location) {
    const locNeedle = filters.location.toLowerCase();
    const locHaystack = [job.location, ...(job.locations || [])].filter(Boolean).join(' | ').toLowerCase();
    if (!locHaystack.includes(locNeedle)) return false;
  }

  if (filters.techTags?.length > 0) {
    const jobTagSet = new Set(job.techTags || []);
    for (const reqTag of filters.techTags) {
      if (!jobTagSet.has(reqTag)) return false;
    }
  }

  if (filters.keywords || filters.excludeKeywords?.length > 0) {
    const haystack = [
      job.title,
      job.companyName,
      job.companySlug,
      job.department,
      job.team,
      job.location,
      ...(job.locations || []),
      ...(job.techTags || []),
      job.descriptionText
    ]
      .filter(Boolean)
      .join(' ')
      .toLowerCase();

    if (filters.excludeKeywords?.length > 0) {
      for (const bad of filters.excludeKeywords) {
        if (bad && haystack.includes(bad.toLowerCase())) return false;
      }
    }

    if (filters.keywords) {
      const tokens = filters.keywords
        .toLowerCase()
        .split(/\s+/)
        .map((t) => t.trim())
        .filter(Boolean);
      for (const token of tokens) {
        if (!haystack.includes(token)) return false;
      }
    }
  }

  return true;
}

function shapeJobForOutput(job, { includeDescriptions = true, descriptionMaxLength = 0 } = {}) {
  if (!includeDescriptions) {
    return { ...job, descriptionText: null };
  }
  if (descriptionMaxLength > 0 && job.descriptionText && job.descriptionText.length > descriptionMaxLength) {
    return {
      ...job,
      descriptionText: `${job.descriptionText.slice(0, Math.max(1, descriptionMaxLength - 1)).trimEnd()}…`
    };
  }
  return job;
}

function sortJobs(jobs, sortBy) {
  if (sortBy === 'salary_desc') {
    return [...jobs].sort((a, b) => {
      const sa = computeJobSalaryPoint(a, { normalizeToAnnual: true })?.midpoint ?? -1;
      const sb = computeJobSalaryPoint(b, { normalizeToAnnual: true })?.midpoint ?? -1;
      if (sb !== sa) return sb - sa;
      return String(b.publishedAtIso || '').localeCompare(String(a.publishedAtIso || ''));
    });
  }
  if (sortBy === 'company') {
    return [...jobs].sort(
      (a, b) =>
        a.companyName.localeCompare(b.companyName) || a.title.localeCompare(b.title)
    );
  }
  // Default: newest first, then deterministic by id
  return [...jobs].sort((a, b) => {
    const da = a.publishedAtIso || a.updatedAtIso || '';
    const db = b.publishedAtIso || b.updatedAtIso || '';
    if (db !== da) return db.localeCompare(da);
    return a.id.localeCompare(b.id);
  });
}

function currentRssMb() {
  return Math.round((process.memoryUsage().rss / (1024 * 1024)) * 10) / 10;
}

/**
 * Search open jobs across Greenhouse, Lever, and Ashby boards via pure HTTP.
 *
 * @param {object} [options]
 */
export async function searchJobs(options = {}) {
  const startedAt = Date.now();
  const input = normalizeSearchOptions(options);
  const log = normalizeLogger(options?.log ?? silentLogger);
  const client =
    options?.client ??
    new AtsClient({
      concurrency: input.concurrency,
      log
    });
  const memory = options?.memory ?? createMemoryGovernor();
  const breaker = createCircuitBreaker(input.maxConsecutiveNetworkErrors);

  const stats = {
    boardsTargeted: input.targets.length,
    boardsSucceeded: 0,
    boardsNotFound: 0,
    boardsFailed: 0,
    jobsFetchedRaw: 0,
    jobsMatched: 0,
    jobsReturned: 0,
    jobsWithSalary: 0,
    jobsWithEquity: 0,
    jobsRemote: 0,
    elapsedMs: 0
  };

  const seenIds = new Set();
  const matchedJobs = [];
  const boardSummaries = [];

  await mapWithConcurrency(
    input.targets,
    input.concurrency,
    async (target) => {
      if (breaker.shouldStop()) return;
      try {
        const res = await client.fetchBoardPayload(target, {
          includeContent: true,
          includeCompensation: true
        });
        breaker.recordSuccess();

        if (!res.found) {
          stats.boardsNotFound += 1;
          boardSummaries.push({
            ats: target.ats,
            slug: target.slug,
            name: target.name,
            category: target.category,
            status: 'not_found',
            rawCount: 0,
            matchedCount: 0,
            elapsedMs: res.elapsedMs
          });
          return;
        }

        stats.boardsSucceeded += 1;
        const rawItems = extractRawBoardItems(target.ats, res.payload);
        // Release top-level payload envelope immediately so V8 can reclaim dead bursts
        res.payload = null;
        const companyMeta = {
          slug: target.slug,
          name: target.name,
          category: target.category
        };

        let boardParsed = 0;
        let boardMatched = 0;
        for (let i = 0; i < rawItems.length; i += 1) {
          const job = parseAtsJob(target.ats, rawItems[i], companyMeta);
          rawItems[i] = null;
          if (!job) continue;
          boardParsed += 1;
          if (seenIds.has(job.id)) continue;
          seenIds.add(job.id);
          if (matchesJobFilters(job, input)) {
            boardMatched += 1;
            matchedJobs.push(
              shapeJobForOutput(job, {
                includeDescriptions: input.includeDescriptions,
                descriptionMaxLength: input.descriptionMaxLength
              })
            );
          }
          if ((i + 1) % 40 === 0) {
            memory.collect();
          }
        }
        stats.jobsFetchedRaw += boardParsed;

        boardSummaries.push({
          ats: target.ats,
          slug: target.slug,
          name: target.name,
          category: target.category,
          status: 'ok',
          rawCount: boardParsed,
          matchedCount: boardMatched,
          elapsedMs: res.elapsedMs
        });
        memory.collect();
      } catch (err) {
        stats.boardsFailed += 1;
        // Only trip circuit breaker on transient/network/5xx/429 errors, not client 400/403
        const isClientError = err instanceof AtsHttpError && !err.retryable;
        if (!isClientError) {
          breaker.recordError();
        }
        log.warning(
          `[ats-jobs-mcp] failed fetching ${target.ats}:${target.slug}: ${err?.message || err}`
        );
        boardSummaries.push({
          ats: target.ats,
          slug: target.slug,
          name: target.name,
          category: target.category,
          status: 'error',
          error: err?.message || String(err),
          rawCount: 0,
          matchedCount: 0,
          elapsedMs: 0
        });
      }
    },
    { shouldStop: () => breaker.shouldStop() }
  );

  const sorted = sortJobs(matchedJobs, input.sortBy);
  const returned = sorted.slice(0, input.limit);
  memory.collect();

  stats.jobsMatched = matchedJobs.length;
  stats.jobsReturned = returned.length;
  stats.jobsWithSalary = returned.filter((j) => j.salaryMin !== null || j.salaryMax !== null).length;
  stats.jobsWithEquity = returned.filter((j) => j.hasEquity).length;
  stats.jobsRemote = returned.filter((j) => j.workplaceType === 'remote').length;
  stats.elapsedMs = Date.now() - startedAt;

  let stoppedReason = 'completed';
  if (breaker.shouldStop()) stoppedReason = breaker.getStopReason();
  else if (matchedJobs.length > input.limit) stoppedReason = 'limit_reached';

  return {
    jobs: returned,
    stoppedReason,
    stats,
    boards: boardSummaries,
    memoryRssMb: currentRssMb()
  };
}

/**
 * Fetch and filter jobs from a single company board (`greenhouse:anthropic`, `lever:netflix`,
 * `ashby:linear`, full board URL, or verified catalog company name/slug).
 *
 * @param {string | object} boardOrCompany
 * @param {object} [options]
 */
export async function getCompanyJobs(boardOrCompany, options = {}) {
  const target = resolveCompanyTarget(boardOrCompany);
  if (!target) {
    throw new InputValidationError(
      `Unsupported company or board reference "${boardOrCompany}". ` +
        `Use "greenhouse:<slug>", "lever:<slug>", "ashby:<slug>", a full board URL, or a verified catalog company name.`
    );
  }

  const res = await searchJobs({
    ...options,
    companies: [target],
    ats: undefined,
    categories: undefined
  });

  const board = res.boards[0] || null;
  return {
    found: board ? board.status === 'ok' : false,
    company: {
      ats: target.ats,
      slug: target.slug,
      name: target.name,
      category: target.category,
      boardUrl: target.boardUrl,
      isCatalog: target.isCatalog
    },
    totalOpenJobs: board?.rawCount ?? 0,
    matchedCount: res.stats.jobsMatched,
    returnedCount: res.jobs.length,
    jobs: res.jobs,
    stats: res.stats,
    memoryRssMb: res.memoryRssMb
  };
}

/**
 * Instant offline lookup of the curated verified company catalog.
 *
 * @param {object} [options]
 * @param {string | string[]} [options.ats]
 * @param {string | string[]} [options.categories]
 * @param {string} [options.search]
 */
export function listVerifiedCompanies(options = {}) {
  const ats = resolveAtsFilter(options?.ats);
  const categories = resolveCategoryFilter(options?.categories ?? options?.category);
  const search = String(options?.search || '').trim();
  const companies = filterVerifiedCompanies({
    ats: ats.length > 0 ? ats : null,
    categories: categories.length > 0 ? categories : null,
    search: search || null
  });
  const summary = getCatalogSummary();
  return {
    ...summary,
    count: companies.length,
    categories: COMPANY_CATEGORIES,
    platforms: ATS_PLATFORMS,
    companies
  };
}

/**
 * Fetch jobs matching `options` and run deterministic salary benchmark analytics on them.
 *
 * @param {object} [options]
 */
export async function benchmarkSalaries(options = {}) {
  const searchRes = await searchJobs({
    ...options,
    limit: options?.limit ?? 500,
    includeDescriptions: false
  });
  const benchmarks = analyzeSalaryBenchmarks(searchRes.jobs, {
    currency: options?.currency ?? null,
    normalizeToAnnual: options?.normalizeToAnnual !== false,
    topCompaniesLimit: options?.topCompaniesLimit ?? 20,
    topTechTagsLimit: options?.topTechTagsLimit ?? 15
  });
  return {
    benchmarks,
    stats: searchRes.stats,
    boards: searchRes.boards,
    stoppedReason: searchRes.stoppedReason,
    memoryRssMb: searchRes.memoryRssMb
  };
}

export {
  ASHBY_API_BASE,
  ATS_PLATFORMS,
  AtsClient,
  AtsHttpError,
  CATALOG_VERIFIED_DATE,
  COMPANY_CATEGORIES,
  DEFAULT_CONCURRENCY,
  DEFAULT_MAX_RETRIES,
  DEFAULT_TIMEOUT_MS,
  EMPLOYMENT_TYPES,
  GC_MAX_BACKOFF_MS,
  GC_MIN_INTERVAL_MS,
  GREENHOUSE_API_BASE,
  HEAP_SOFT_LIMIT_MB,
  JobRecordSchema,
  LEVER_API_BASE,
  LEVER_EU_API_BASE,
  MAX_CONCURRENCY,
  MAX_CONSECUTIVE_NETWORK_ERRORS,
  SALARY_INTERVALS,
  SENIORITY_LEVELS,
  VERIFIED_COMPANIES,
  WORKPLACE_TYPES,
  analyzeSalaryBenchmarks,
  buildBoardUrl,
  classifyEmploymentType,
  classifySeniority,
  classifyWorkplaceType,
  computeJobSalaryPoint,
  createCircuitBreaker,
  createMemoryGovernor,
  createSafeLogger,
  decodeHtmlEntities,
  describeJobRecordError,
  detectEquitySignal,
  extractAshbyCompensation,
  extractCompensationFromText,
  extractGreenhouseCompensation,
  extractLeverCompensation,
  extractRawBoardItems,
  extractTechTags,
  filterVerifiedCompanies,
  findVerifiedCompany,
  getCatalogSummary,
  htmlToCleanText,
  mapWithConcurrency,
  normalizeCurrencyCode,
  normalizeLogger,
  normalizeSalaryInterval,
  parseAshbyBoard,
  parseAshbyJob,
  parseAtsBoard,
  parseAtsJob,
  parseBoardRef,
  parseGreenhouseBoard,
  parseGreenhouseJob,
  parseLeverBoard,
  parseLeverJob,
  quantile,
  resolveCompanyTarget,
  silentLogger,
  summarizeNumbers,
  toUtcIso,
  validateJobRecord
};
