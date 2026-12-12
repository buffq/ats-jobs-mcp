import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import {
  analyzeSalaryBenchmarks,
  computeJobSalaryPoint,
  quantile,
  summarizeNumbers
} from '../src/analytics/salary-benchmarks.js';

function makeJob(overrides = {}) {
  return {
    id: `greenhouse:acme:${Math.random().toString(36).slice(2, 8)}`,
    ats: 'greenhouse',
    companySlug: 'acme',
    companyName: 'Acme Corp',
    companyCategory: 'ai',
    title: 'Senior Software Engineer',
    department: 'Engineering',
    team: null,
    location: 'San Francisco, CA',
    locations: ['San Francisco, CA'],
    workplaceType: 'hybrid',
    employmentType: 'full_time',
    seniority: 'senior',
    salaryMin: 180000,
    salaryMax: 220000,
    salaryCurrency: 'USD',
    salaryInterval: 'year',
    salaryRaw: '$180,000 - $220,000',
    hasEquity: true,
    techTags: ['python', 'typescript'],
    descriptionText: null,
    applyUrl: 'https://boards.greenhouse.io/acme/jobs/1#app',
    jobUrl: 'https://boards.greenhouse.io/acme/jobs/1',
    publishedAtIso: '2026-12-01T00:00:00.000Z',
    updatedAtIso: '2026-12-01T00:00:00.000Z',
    ...overrides
  };
}

describe('analytics — quantile & summarizeNumbers', () => {
  test('computes exact linear-interpolated quantiles', () => {
    const arr = [100000, 150000, 200000, 250000, 300000];
    assert.equal(quantile(arr, 0), 100000);
    assert.equal(quantile(arr, 0.25), 150000);
    assert.equal(quantile(arr, 0.5), 200000);
    assert.equal(quantile(arr, 0.75), 250000);
    assert.equal(quantile(arr, 1), 300000);
    assert.equal(quantile([], 0.5), null);
    assert.equal(quantile([180000], 0.5), 180000);
  });

  test('summarizeNumbers handles empty and populated arrays cleanly', () => {
    const empty = summarizeNumbers([]);
    assert.equal(empty.count, 0);
    assert.equal(empty.median, null);

    const s = summarizeNumbers([220000, 180000, 200000, 260000]);
    assert.equal(s.count, 4);
    assert.equal(s.min, 180000);
    assert.equal(s.max, 260000);
    assert.equal(s.median, 210000);
    assert.equal(s.mean, 215000);
  });
});

describe('analytics — computeJobSalaryPoint & annualization', () => {
  test('annualizes hourly (*2080) and monthly (*12) salaries accurately', () => {
    const hourly = computeJobSalaryPoint(
      makeJob({ salaryMin: 75, salaryMax: 100, salaryInterval: 'hour' })
    );
    assert.equal(hourly.min, 75 * 2080);
    assert.equal(hourly.max, 100 * 2080);
    assert.equal(hourly.wasAnnualized, true);

    const monthly = computeJobSalaryPoint(
      makeJob({ salaryMin: 10000, salaryMax: 12000, salaryInterval: 'month' })
    );
    assert.equal(monthly.min, 120000);
    assert.equal(monthly.max, 144000);
    assert.equal(monthly.midpoint, 132000);
    assert.equal(monthly.wasAnnualized, true);

    const rawHourly = computeJobSalaryPoint(
      makeJob({ salaryMin: 75, salaryMax: 100, salaryInterval: 'hour' }),
      { normalizeToAnnual: false }
    );
    assert.equal(rawHourly.midpoint, 88);
    assert.equal(rawHourly.wasAnnualized, false);
  });

  test('returns null when salary or currency is absent', () => {
    assert.equal(computeJobSalaryPoint(makeJob({ salaryMin: null, salaryMax: null })), null);
    assert.equal(computeJobSalaryPoint(makeJob({ salaryCurrency: null })), null);
  });
});

describe('analytics — analyzeSalaryBenchmarks', () => {
  const sampleJobs = [
    makeJob({ companySlug: 'anthropic', companyName: 'Anthropic', ats: 'greenhouse', seniority: 'staff', workplaceType: 'hybrid', salaryMin: 280000, salaryMax: 340000, hasEquity: true, techTags: ['python', 'pytorch', 'llm'] }),
    makeJob({ companySlug: 'anthropic', companyName: 'Anthropic', ats: 'greenhouse', seniority: 'senior', workplaceType: 'hybrid', salaryMin: 220000, salaryMax: 260000, hasEquity: true, techTags: ['python', 'rust'] }),
    makeJob({ companySlug: 'linear', companyName: 'Linear', ats: 'ashby', seniority: 'senior', workplaceType: 'remote', salaryMin: 180000, salaryMax: 220000, hasEquity: true, techTags: ['typescript', 'react'] }),
    makeJob({ companySlug: 'netflix', companyName: 'Netflix', ats: 'lever', seniority: 'mid', workplaceType: 'onsite', salaryMin: 150000, salaryMax: 190000, hasEquity: false, techTags: ['java', 'kubernetes'] }),
    makeJob({ companySlug: 'acme-uk', companyName: 'Acme UK', ats: 'ashby', seniority: 'senior', workplaceType: 'remote', salaryMin: 95000, salaryMax: 115000, salaryCurrency: 'GBP', hasEquity: false, techTags: ['python'] }),
    makeJob({ companySlug: 'nosal', companyName: 'NoSal Inc', ats: 'lever', seniority: 'mid', workplaceType: 'remote', salaryMin: null, salaryMax: null, salaryCurrency: null, salaryInterval: 'unknown', hasEquity: false, techTags: ['go'] })
  ];

  test('aggregates dominant currency (USD) cleanly without mixing GBP', () => {
    const res = analyzeSalaryBenchmarks(sampleJobs);
    assert.equal(res.totalJobsAnalyzed, 6);
    assert.equal(res.jobsWithSalaryAllCurrencies, 5);
    assert.equal(res.currency, 'USD');
    assert.equal(res.jobsWithSalary, 4);
    assert.equal(res.salaryCoveragePct, 83.3);
    assert.equal(res.equityRatePct, 50);

    // Midpoints in USD: 170k, 200k, 240k, 310k -> median = 220k
    assert.equal(res.overall.count, 4);
    assert.equal(res.overall.min, 170000);
    assert.equal(res.overall.max, 310000);
    assert.equal(res.overall.median, 220000);

    // GBP preserved separately in byCurrency
    assert.equal(res.byCurrency.GBP.count, 1);
    assert.equal(res.byCurrency.GBP.median, 105000);
  });

  test('breaks down by seniority (in ladder order), workplaceType, company, ATS, and techTags', () => {
    const res = analyzeSalaryBenchmarks(sampleJobs);
    assert.deepEqual(Object.keys(res.bySeniority), ['mid', 'senior', 'staff']);
    assert.equal(res.bySeniority.staff.median, 310000);
    assert.equal(res.bySeniority.senior.median, 220000);
    assert.equal(res.byWorkplaceType.remote.median, 200000);
    assert.equal(res.byWorkplaceType.hybrid.median, 275000);
    assert.equal(res.byCompany[0].companySlug, 'anthropic');
    assert.equal(res.byCompany[0].median, 275000);
    assert.equal(res.byAts.greenhouse.count, 2);
    assert.equal(res.byAts.ashby.count, 1);
    assert.equal(res.byAts.lever.count, 1);
    assert.ok(res.topTechTags.some((t) => t.tag === 'python' && t.count === 2));
  });

  test('supports explicit currency filter (GBP)', () => {
    const res = analyzeSalaryBenchmarks(sampleJobs, { currency: 'gbp' });
    assert.equal(res.currency, 'GBP');
    assert.equal(res.jobsWithSalary, 1);
    assert.equal(res.overall.median, 105000);
  });

  test('handles empty input gracefully', () => {
    const res = analyzeSalaryBenchmarks([]);
    assert.equal(res.totalJobsAnalyzed, 0);
    assert.equal(res.jobsWithSalary, 0);
    assert.equal(res.salaryCoveragePct, 0);
    assert.equal(res.overall.median, null);
  });
});
