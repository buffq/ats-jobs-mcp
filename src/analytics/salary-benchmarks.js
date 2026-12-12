/**
 * Deterministic salary benchmark analytics over normalized {@link JobRecord}s.
 *
 * Computes exact percentiles (`min`, `p25`, `median`, `p75`, `max`, `mean`)
 * across seniority tiers, workplace types, companies, ATS platforms, currencies,
 * and top tech stack tags — never mixing currencies in aggregate calculations.
 */

import { SENIORITY_LEVELS } from '../schemas/job-schema.js';

const HOURS_PER_YEAR = 2080;
const MONTHS_PER_YEAR = 12;

/**
 * Compute linear-interpolated quantile `p` (`0..1`) on a pre-sorted ascending numeric array.
 *
 * @param {number[]} sorted
 * @param {number} p
 * @returns {number | null}
 */
export function quantile(sorted, p) {
  if (!Array.isArray(sorted) || sorted.length === 0) return null;
  if (sorted.length === 1) return Math.round(sorted[0]);
  const clamped = Math.max(0, Math.min(1, p));
  const pos = (sorted.length - 1) * clamped;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  if (lo === hi) return Math.round(sorted[lo]);
  const weight = pos - lo;
  return Math.round(sorted[lo] * (1 - weight) + sorted[hi] * weight);
}

/**
 * Summarize an array of numeric salary values into percentile statistics.
 *
 * @param {number[]} values
 */
export function summarizeNumbers(values) {
  const valid = (Array.isArray(values) ? values : [])
    .filter((v) => typeof v === 'number' && Number.isFinite(v) && v > 0)
    .sort((a, b) => a - b);

  if (valid.length === 0) {
    return {
      count: 0,
      min: null,
      p25: null,
      median: null,
      p75: null,
      max: null,
      mean: null
    };
  }

  const sum = valid.reduce((acc, v) => acc + v, 0);
  return {
    count: valid.length,
    min: Math.round(valid[0]),
    p25: quantile(valid, 0.25),
    median: quantile(valid, 0.5),
    p75: quantile(valid, 0.75),
    max: Math.round(valid[valid.length - 1]),
    mean: Math.round(sum / valid.length)
  };
}

/**
 * Convert a job record's salary midpoint into an annualized value (when `normalizeToAnnual` is true).
 * Returns `null` if the job has no salary data.
 *
 * @param {object} job
 * @param {{ normalizeToAnnual?: boolean }} [options]
 * @returns {{ midpoint: number, min: number, max: number, currency: string, wasAnnualized: boolean } | null}
 */
export function computeJobSalaryPoint(job, { normalizeToAnnual = true } = {}) {
  if (!job || typeof job !== 'object') return null;
  const rawMin = typeof job.salaryMin === 'number' && job.salaryMin > 0 ? job.salaryMin : null;
  const rawMax = typeof job.salaryMax === 'number' && job.salaryMax > 0 ? job.salaryMax : null;
  if (rawMin === null && rawMax === null) return null;
  if (!job.salaryCurrency) return null;

  const baseMin = rawMin ?? rawMax;
  const baseMax = rawMax ?? rawMin;
  let multiplier = 1;
  let wasAnnualized = false;

  if (normalizeToAnnual) {
    if (job.salaryInterval === 'hour') {
      multiplier = HOURS_PER_YEAR;
      wasAnnualized = true;
    } else if (job.salaryInterval === 'month') {
      multiplier = MONTHS_PER_YEAR;
      wasAnnualized = true;
    }
  }

  const min = Math.round(baseMin * multiplier);
  const max = Math.round(baseMax * multiplier);
  const midpoint = Math.round((min + max) / 2);

  return {
    min,
    max,
    midpoint,
    currency: job.salaryCurrency,
    wasAnnualized
  };
}

/**
 * Analyze salary benchmarks across a list of normalized ATS job records.
 *
 * @param {object[]} jobs
 * @param {object} [options]
 * @param {string | null} [options.currency] - Restrict primary analysis to a specific ISO currency (e.g. 'USD'). Defaults to the dominant currency in the sample.
 * @param {boolean} [options.normalizeToAnnual=true] - Annualize hourly (*2080) and monthly (*12) salaries for apples-to-apples comparisons.
 * @param {number} [options.topCompaniesLimit=20]
 * @param {number} [options.topTechTagsLimit=15]
 */
export function analyzeSalaryBenchmarks(
  jobs,
  { currency = null, normalizeToAnnual = true, topCompaniesLimit = 20, topTechTagsLimit = 15 } = {}
) {
  const allJobs = Array.isArray(jobs) ? jobs : [];
  const totalJobs = allJobs.length;
  const equityCount = allJobs.filter((j) => j?.hasEquity === true).length;

  // Compute salary points per currency first
  const pointsByCurrency = new Map();
  const allPoints = [];

  for (const job of allJobs) {
    const pt = computeJobSalaryPoint(job, { normalizeToAnnual });
    if (!pt) continue;
    const entry = { job, ...pt };
    allPoints.push(entry);
    if (!pointsByCurrency.has(pt.currency)) pointsByCurrency.set(pt.currency, []);
    pointsByCurrency.get(pt.currency).push(entry);
  }

  // Per-currency summary (always transparent even when sample contains multiple currencies)
  const byCurrency = {};
  const currencyEntries = [...pointsByCurrency.entries()].sort((a, b) => b[1].length - a[1].length);
  for (const [cur, entries] of currencyEntries) {
    byCurrency[cur] = summarizeNumbers(entries.map((e) => e.midpoint));
  }

  const requestedCurrency = currency ? String(currency).trim().toUpperCase() : null;
  const primaryCurrency = requestedCurrency || (currencyEntries[0]?.[0] ?? 'USD');
  const activePoints = pointsByCurrency.get(primaryCurrency) || [];

  const annualizedCount = activePoints.filter((p) => p.wasAnnualized).length;

  // Group by seniority in canonical ladder order
  const seniorityGroups = new Map();
  for (const pt of activePoints) {
    const key = pt.job.seniority || 'unknown';
    if (!seniorityGroups.has(key)) seniorityGroups.set(key, []);
    seniorityGroups.get(key).push(pt.midpoint);
  }
  const bySeniority = {};
  for (const level of SENIORITY_LEVELS) {
    if (seniorityGroups.has(level)) {
      bySeniority[level] = summarizeNumbers(seniorityGroups.get(level));
    }
  }

  // Group by workplace type
  const workplaceGroups = new Map();
  for (const pt of activePoints) {
    const key = pt.job.workplaceType || 'unknown';
    if (!workplaceGroups.has(key)) workplaceGroups.set(key, []);
    workplaceGroups.get(key).push(pt.midpoint);
  }
  const byWorkplaceType = {};
  for (const mode of ['remote', 'hybrid', 'onsite', 'unknown']) {
    if (workplaceGroups.has(mode)) {
      byWorkplaceType[mode] = summarizeNumbers(workplaceGroups.get(mode));
    }
  }

  // Group by ATS platform
  const atsGroups = new Map();
  for (const pt of activePoints) {
    const key = pt.job.ats || 'unknown';
    if (!atsGroups.has(key)) atsGroups.set(key, []);
    atsGroups.get(key).push(pt.midpoint);
  }
  const byAts = {};
  for (const [ats, vals] of atsGroups.entries()) {
    byAts[ats] = summarizeNumbers(vals);
  }

  // Group by company
  const companyMap = new Map();
  for (const pt of activePoints) {
    const key = `${pt.job.ats}:${pt.job.companySlug}`;
    if (!companyMap.has(key)) {
      companyMap.set(key, {
        companySlug: pt.job.companySlug,
        companyName: pt.job.companyName,
        ats: pt.job.ats,
        companyCategory: pt.job.companyCategory ?? null,
        values: [],
        equityCount: 0
      });
    }
    const bucket = companyMap.get(key);
    bucket.values.push(pt.midpoint);
    if (pt.job.hasEquity) bucket.equityCount += 1;
  }
  const byCompany = [...companyMap.values()]
    .map((b) => {
      const stats = summarizeNumbers(b.values);
      return {
        companySlug: b.companySlug,
        companyName: b.companyName,
        ats: b.ats,
        companyCategory: b.companyCategory,
        ...stats,
        equityRatePct: Math.round((b.equityCount / b.values.length) * 1000) / 10
      };
    })
    .sort((a, b) => (b.median ?? 0) - (a.median ?? 0) || b.count - a.count)
    .slice(0, Math.max(1, topCompaniesLimit));

  // Group by tech tag
  const tagMap = new Map();
  for (const pt of activePoints) {
    for (const tag of Array.isArray(pt.job.techTags) ? pt.job.techTags : []) {
      if (!tagMap.has(tag)) tagMap.set(tag, []);
      tagMap.get(tag).push(pt.midpoint);
    }
  }
  const topTechTags = [...tagMap.entries()]
    .map(([tag, vals]) => ({ tag, ...summarizeNumbers(vals) }))
    .sort((a, b) => b.count - a.count || (b.median ?? 0) - (a.median ?? 0))
    .slice(0, Math.max(1, topTechTagsLimit));

  return {
    totalJobsAnalyzed: totalJobs,
    jobsWithSalaryAllCurrencies: allPoints.length,
    jobsWithSalary: activePoints.length,
    salaryCoveragePct: totalJobs > 0 ? Math.round((allPoints.length / totalJobs) * 1000) / 10 : 0,
    equityRatePct: totalJobs > 0 ? Math.round((equityCount / totalJobs) * 1000) / 10 : 0,
    currency: primaryCurrency,
    normalizedToAnnual: Boolean(normalizeToAnnual),
    annualizedCount,
    overall: summarizeNumbers(activePoints.map((p) => p.midpoint)),
    overallMinRange: summarizeNumbers(activePoints.map((p) => p.min)),
    overallMaxRange: summarizeNumbers(activePoints.map((p) => p.max)),
    bySeniority,
    byWorkplaceType,
    byAts,
    byCompany,
    byCurrency,
    topTechTags
  };
}
