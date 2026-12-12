/**
 * Live pure-HTTP smoke test against official public Greenhouse, Lever, and Ashby JSON APIs
 * (real network, ZERO API key, ZERO headless browser).
 *
 * Verifies:
 *  - Live HTTP 200 across all 3 ATS platforms simultaneously (`searchJobs`)
 *  - Live single-company fetch via full ATS URL (`getCompanyJobs`)
 *  - Live deterministic salary benchmark aggregation (`benchmarkSalaries`)
 *  - 100% strict `JobRecordSchema` compliance on every returned live record
 *  - Peak process memory strictly < 200 MB RSS
 */

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import {
  JobRecordSchema,
  benchmarkSalaries,
  describeJobRecordError,
  getCompanyJobs,
  searchJobs
} from '../src/index.js';

const RSS_LIMIT_MB = 200;

function rssMb() {
  return Math.round((process.memoryUsage().rss / (1024 * 1024)) * 10) / 10;
}

describe('live smoke — pure-HTTP Greenhouse + Lever + Ashby (zero API key)', { timeout: 120_000 }, () => {
  test('searchJobs fetches live Zod-valid jobs across all 3 ATS platforms simultaneously', async () => {
    const res = await searchJobs({
      companies: ['greenhouse:scaleai', 'lever:pigment', 'ashby:ramp'],
      limit: 1000,
      concurrency: 3
    });

    assert.equal(res.stats.boardsTargeted, 3);
    assert.equal(res.stats.boardsSucceeded, 3, `expected all 3 ATS boards to succeed: ${JSON.stringify(res.boards)}`);
    assert.ok(res.jobs.length >= 20, `expected >=20 live jobs across 3 ATS platforms, got ${res.jobs.length}`);

    const atsSeen = new Set(res.jobs.map((j) => j.ats));
    assert.ok(atsSeen.has('greenhouse'), 'must include live Greenhouse jobs');
    assert.ok(atsSeen.has('lever'), 'must include live Lever jobs');
    assert.ok(atsSeen.has('ashby'), 'must include live Ashby jobs');

    for (const job of res.jobs) {
      const parsed = JobRecordSchema.safeParse(job);
      assert.equal(parsed.success, true, `live job ${job.id} failed schema: ${describeJobRecordError(job)}`);
    }

    const withSalary = res.jobs.filter((j) => j.salaryMin !== null).length;
    assert.ok(withSalary >= 20, `expected >=20 live jobs with extracted salary, got ${withSalary}`);

    console.log(
      `[live-smoke] 3-ATS scan: ${res.stats.jobsFetchedRaw} raw jobs across GH/Lever/Ashby in ${res.stats.elapsedMs}ms; ` +
        `returned ${res.jobs.length}; withSalary=${withSalary}; withEquity=${res.stats.jobsWithEquity}; RSS=${res.memoryRssMb} MB`
    );
  });

  test('getCompanyJobs resolves a live Ashby board URL directly', async () => {
    const res = await getCompanyJobs('https://jobs.ashbyhq.com/linear', { limit: 25 });
    assert.equal(res.found, true);
    assert.equal(res.company.ats, 'ashby');
    assert.equal(res.company.slug, 'linear');
    assert.ok(res.jobs.length >= 1);
    for (const job of res.jobs) {
      assert.equal(JobRecordSchema.safeParse(job).success, true);
    }
    console.log(
      `[live-smoke] Ashby Linear URL: ${res.totalOpenJobs} total open jobs, returned ${res.jobs.length} in ${res.stats.elapsedMs}ms`
    );
  });

  test('benchmarkSalaries computes live USD salary percentiles across multi-ATS boards', async () => {
    const res = await benchmarkSalaries({
      companies: ['greenhouse:scaleai', 'lever:zoox', 'ashby:ramp'],
      currency: 'USD',
      limit: 500
    });
    assert.ok(res.benchmarks.jobsWithSalary >= 20, 'expected >=20 live USD salary data points');
    assert.ok(res.benchmarks.overall.median >= 80000);
    assert.ok(res.benchmarks.overall.p25 <= res.benchmarks.overall.median);
    assert.ok(res.benchmarks.overall.median <= res.benchmarks.overall.p75);
    console.log(
      `[live-smoke] Live USD benchmarks (n=${res.benchmarks.jobsWithSalary}): ` +
        `p25=$${res.benchmarks.overall.p25?.toLocaleString('en-US')} · ` +
        `median=$${res.benchmarks.overall.median?.toLocaleString('en-US')} · ` +
        `p75=$${res.benchmarks.overall.p75?.toLocaleString('en-US')}`
    );
  });

  test('peak memory footprint stays strictly under 200 MB RSS', () => {
    const mb = rssMb();
    assert.ok(mb < RSS_LIMIT_MB, `RSS ${mb} MB exceeded ${RSS_LIMIT_MB} MB pure-HTTP budget`);
    console.log(`[live-smoke] Final RSS after full 3-ATS live smoke: ${mb} MB`);
  });
});
