import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  AtsClient,
  InputValidationError,
  JobRecordSchema,
  benchmarkSalaries,
  getCompanyJobs,
  interleaveByAts,
  listVerifiedCompanies,
  matchesJobFilters,
  normalizeSearchOptions,
  searchJobs,
  toStringList
} from '../src/index.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const FIXTURES_DIR = path.join(__dirname, 'fixtures');

function loadFixture(name) {
  return JSON.parse(fs.readFileSync(path.join(FIXTURES_DIR, name), 'utf8'));
}

const FIXTURE_MAP = {
  'greenhouse:anthropic': loadFixture('greenhouse_anthropic.json'),
  'greenhouse:cloudflare': loadFixture('greenhouse_cloudflare.json'),
  'greenhouse:scaleai': loadFixture('greenhouse_scaleai.json'),
  'lever:zoox': loadFixture('lever_zoox.json'),
  'lever:pigment': loadFixture('lever_pigment.json'),
  'lever:palantir': loadFixture('lever_palantir.json'),
  'ashby:openai': loadFixture('ashby_openai.json'),
  'ashby:ramp': loadFixture('ashby_ramp.json'),
  'ashby:linear': loadFixture('ashby_linear.json')
};

function createFixtureClient(extraHandlers = {}) {
  return new AtsClient({
    maxRetries: 0,
    sleepFn: async () => {},
    fetchImpl: async (url) => {
      if (extraHandlers[url]) return extraHandlers[url](url);

      const ghSingle = url.match(/boards-api\.greenhouse\.io\/v1\/boards\/([^/]+)\/jobs\/([^/?]+)/);
      if (ghSingle) {
        const board = FIXTURE_MAP[`greenhouse:${ghSingle[1]}`];
        const found = board?.jobs?.find((j) => String(j.id) === ghSingle[2]);
        if (!found) return new Response('Not Found', { status: 404 });
        return new Response(JSON.stringify(found), { status: 200 });
      }

      const gh = url.match(/boards-api\.greenhouse\.io\/v1\/boards\/([^/]+)\/jobs/);
      if (gh) {
        const data = FIXTURE_MAP[`greenhouse:${gh[1]}`];
        if (!data) return new Response('Not Found', { status: 404 });
        return new Response(JSON.stringify(data), { status: 200 });
      }

      const lv = url.match(/api(?:\.eu)?\.lever\.co\/v0\/postings\/([^/?]+)/);
      if (lv) {
        const data = FIXTURE_MAP[`lever:${lv[1]}`];
        if (!data) return new Response('Not Found', { status: 404 });
        return new Response(JSON.stringify(data), { status: 200 });
      }

      const ab = url.match(/api\.ashbyhq\.com\/posting-api\/job-board\/([^/?]+)/);
      if (ab) {
        const data = FIXTURE_MAP[`ashby:${ab[1]}`];
        if (!data) return new Response('Not Found', { status: 404 });
        return new Response(JSON.stringify(data), { status: 200 });
      }

      return new Response('Not Found', { status: 404 });
    }
  });
}

describe('SDK — normalizeSearchOptions & validation', () => {
  test('toStringList normalizes arrays and comma/semicolon/newline strings', () => {
    assert.deepEqual(toStringList(['a', ' b ', '']), ['a', 'b']);
    assert.deepEqual(toStringList('ai, devtools; fintech\ncloud'), ['ai', 'devtools', 'fintech', 'cloud']);
    assert.deepEqual(toStringList(null), []);
  });

  test('interleaveByAts round-robins across Greenhouse, Ashby, and Lever', () => {
    const interleaved = interleaveByAts([
      { ats: 'greenhouse', slug: 'g1' },
      { ats: 'greenhouse', slug: 'g2' },
      { ats: 'ashby', slug: 'a1' },
      { ats: 'lever', slug: 'l1' }
    ]);
    assert.deepEqual(
      interleaved.map((x) => x.slug),
      ['g1', 'a1', 'l1', 'g2']
    );
  });

  test('normalizes mixed companies + boards inputs and deduplicates targets', () => {
    const opts = normalizeSearchOptions({
      companies: ['Anthropic', 'ashby:linear'],
      boards: ['https://boards.greenhouse.io/anthropic', 'lever:zoox'],
      remote: true,
      minSalary: '200000',
      limit: 20
    });
    assert.equal(opts.targets.length, 3);
    assert.equal(opts.workplaceType, 'remote');
    assert.equal(opts.onlyWithSalary, true);
    assert.equal(opts.minSalary, 200000);
    assert.equal(opts.limit, 20);
  });

  test('default catalog selection interleaves all 3 ATS platforms within maxBoards', () => {
    const opts = normalizeSearchOptions({ categories: ['ai'], maxBoards: 9 });
    assert.equal(opts.targets.length, 9);
    const platforms = new Set(opts.targets.map((t) => t.ats));
    assert.equal(platforms.size, 3);
  });

  test('throws InputValidationError on invalid options', () => {
    assert.throws(() => normalizeSearchOptions('bad'), InputValidationError);
    assert.throws(() => normalizeSearchOptions({ ats: ['workday'] }), InputValidationError);
    assert.throws(() => normalizeSearchOptions({ categories: ['agriculture'] }), InputValidationError);
    assert.throws(() => normalizeSearchOptions({ seniority: ['godmode'] }), InputValidationError);
    assert.throws(() => normalizeSearchOptions({ workplaceType: 'mars' }), InputValidationError);
    assert.throws(() => normalizeSearchOptions({ employmentType: 'volunteer' }), InputValidationError);
    assert.throws(() => normalizeSearchOptions({ sortBy: 'random' }), InputValidationError);
    assert.throws(() => normalizeSearchOptions({ limit: 0 }), InputValidationError);
    assert.throws(() => normalizeSearchOptions({ concurrency: 99 }), InputValidationError);
    assert.throws(() => normalizeSearchOptions({ companies: ['not-a-known-company'] }), InputValidationError);
  });
});

describe('SDK — searchJobs end-to-end across all 9 real fixtures', () => {
  test('fetches and unifies Greenhouse + Lever + Ashby boards concurrently', async () => {
    const client = createFixtureClient();
    const res = await searchJobs({
      companies: ['anthropic', 'zoox', 'openai', 'linear'],
      limit: 100,
      client
    });
    assert.equal(res.stats.boardsTargeted, 4);
    assert.equal(res.stats.boardsSucceeded, 4);
    assert.equal(res.stats.jobsFetchedRaw, 38);
    assert.equal(res.jobs.length, 38);
    assert.equal(res.stoppedReason, 'completed');

    const atsSet = new Set(res.jobs.map((j) => j.ats));
    assert.deepEqual([...atsSet].sort(), ['ashby', 'greenhouse', 'lever']);
    for (const j of res.jobs) {
      assert.equal(JobRecordSchema.safeParse(j).success, true);
    }
  });

  test('filters by remote, seniority, keywords, excludeKeywords, techTags, location, and minSalary', async () => {
    const client = createFixtureClient();

    const remoteLinear = await searchJobs({
      companies: ['linear', 'zoox'],
      remote: true,
      techTags: ['typescript', 'postgres'],
      client
    });
    assert.ok(remoteLinear.jobs.length >= 4);
    assert.ok(remoteLinear.jobs.every((j) => j.workplaceType === 'remote' && j.techTags.includes('typescript')));

    const highPay = await searchJobs({
      companies: ['anthropic', 'openai', 'ramp', 'scaleai'],
      minSalary: 300000,
      sortBy: 'salary_desc',
      client
    });
    assert.ok(highPay.jobs.length >= 5);
    assert.ok(highPay.jobs.every((j) => (j.salaryMax ?? j.salaryMin) >= 300000));
    // Verify descending salary order
    for (let i = 1; i < highPay.jobs.length; i += 1) {
      const prevMid = ((highPay.jobs[i - 1].salaryMin ?? 0) + (highPay.jobs[i - 1].salaryMax ?? 0)) / 2;
      const curMid = ((highPay.jobs[i].salaryMin ?? 0) + (highPay.jobs[i].salaryMax ?? 0)) / 2;
      assert.ok(prevMid >= curMid);
    }

    const keywordExcluded = await searchJobs({
      companies: ['palantir'],
      keywords: 'backend engineer',
      excludeKeywords: ['defense'],
      client
    });
    assert.ok(keywordExcluded.jobs.length >= 2);
    assert.ok(keywordExcluded.jobs.every((j) => !j.title.toLowerCase().includes('defense')));

    const london = await searchJobs({
      companies: ['anthropic', 'openai', 'pigment'],
      location: 'London',
      client
    });
    assert.ok(london.jobs.length >= 1);
    assert.ok(london.jobs.every((j) => [j.location, ...j.locations].join(' ').toLowerCase().includes('london')));
  });

  test('supports includeDescriptions: false, descriptionMaxLength, limit, and company sort', async () => {
    const client = createFixtureClient();

    const noDesc = await searchJobs({
      companies: ['linear', 'anthropic'],
      includeDescriptions: false,
      sortBy: 'company',
      limit: 5,
      client
    });
    assert.equal(noDesc.jobs.length, 5);
    assert.equal(noDesc.stoppedReason, 'limit_reached');
    assert.ok(noDesc.jobs.every((j) => j.descriptionText === null));
    assert.equal(noDesc.jobs[0].companyName, 'Anthropic');

    const truncated = await searchJobs({
      companies: ['linear'],
      descriptionMaxLength: 100,
      limit: 3,
      client
    });
    assert.ok(truncated.jobs.every((j) => !j.descriptionText || j.descriptionText.length <= 100));
  });

  test('handles 404 boards gracefully and trips circuit breaker on repeated 5xx outages', async () => {
    const client = createFixtureClient();
    const res404 = await searchJobs({
      companies: ['greenhouse:does-not-exist-404', 'ashby:linear'],
      client
    });
    assert.equal(res404.stats.boardsNotFound, 1);
    assert.equal(res404.stats.boardsSucceeded, 1);
    assert.equal(res404.jobs.length, 8);

    // 5xx outage trips circuit breaker
    const failingClient = new AtsClient({
      maxRetries: 0,
      sleepFn: async () => {},
      fetchImpl: async () => new Response('Server Error', { status: 503 })
    });
    const tripped = await searchJobs({
      companies: ['greenhouse:a', 'greenhouse:b', 'greenhouse:c', 'greenhouse:d'],
      concurrency: 1,
      maxConsecutiveNetworkErrors: 2,
      client: failingClient
    });
    assert.equal(tripped.stoppedReason, 'circuit_breaker_network_errors');
    assert.equal(tripped.stats.boardsFailed, 2);
  });

  test('does NOT trip circuit breaker on non-retryable 400 client errors', async () => {
    const badReqClient = new AtsClient({
      maxRetries: 0,
      sleepFn: async () => {},
      fetchImpl: async () => new Response('Bad Request', { status: 400 })
    });
    const res = await searchJobs({
      companies: ['greenhouse:a', 'greenhouse:b', 'greenhouse:c'],
      concurrency: 1,
      maxConsecutiveNetworkErrors: 2,
      client: badReqClient
    });
    assert.equal(res.stoppedReason, 'completed');
    assert.equal(res.stats.boardsFailed, 3);
  });
});

describe('SDK — getCompanyJobs, listVerifiedCompanies, and benchmarkSalaries', () => {
  test('getCompanyJobs resolves catalog names, explicit prefixes, full URLs, and single Greenhouse job URLs', async () => {
    const client = createFixtureClient();

    const byName = await getCompanyJobs('Anthropic', { client });
    assert.equal(byName.found, true);
    assert.equal(byName.company.ats, 'greenhouse');
    assert.equal(byName.totalOpenJobs, 10);

    const byUrl = await getCompanyJobs('https://jobs.lever.co/zoox', { client, seniority: ['staff', 'principal'] });
    assert.equal(byUrl.found, true);
    assert.equal(byUrl.company.ats, 'lever');
    assert.ok(byUrl.jobs.every((j) => ['staff', 'principal'].includes(j.seniority)));

    const firstId = FIXTURE_MAP['greenhouse:anthropic'].jobs[0].id;
    const singleJob = await getCompanyJobs(`https://boards.greenhouse.io/anthropic/jobs/${firstId}`, { client });
    assert.equal(singleJob.found, true);
    assert.equal(singleJob.jobs.length, 1);

    const notFound = await getCompanyJobs('ashby:nonexistent-co', { client });
    assert.equal(notFound.found, false);
    assert.equal(notFound.jobs.length, 0);

    await assert.rejects(() => getCompanyJobs('totally-unknown-company-xyz', { client }), InputValidationError);
  });

  test('listVerifiedCompanies returns offline catalog statistics and supports filters', () => {
    const all = listVerifiedCompanies();
    assert.equal(all.totalCompanies, 166);
    assert.equal(all.count, 166);

    const ashbyAi = listVerifiedCompanies({ ats: 'ashby', category: 'ai' });
    assert.ok(ashbyAi.count >= 15);
    assert.ok(ashbyAi.companies.every((c) => c.ats === 'ashby' && c.category === 'ai'));

    assert.throws(() => listVerifiedCompanies({ ats: 'bamboohr' }), InputValidationError);
  });

  test('benchmarkSalaries produces deterministic multi-ATS compensation percentiles over real fixtures', async () => {
    const client = createFixtureClient();
    const res = await benchmarkSalaries({
      companies: ['anthropic', 'cloudflare', 'scaleai', 'zoox', 'pigment', 'palantir', 'openai', 'ramp', 'linear'],
      client
    });
    assert.equal(res.benchmarks.totalJobsAnalyzed, 84);
    assert.equal(res.benchmarks.currency, 'USD');
    assert.ok(res.benchmarks.jobsWithSalary >= 40);
    assert.ok(res.benchmarks.overall.median >= 150000);
    assert.ok(res.benchmarks.overall.p25 <= res.benchmarks.overall.median);
    assert.ok(res.benchmarks.overall.median <= res.benchmarks.overall.p75);
    assert.ok(res.benchmarks.byCurrency.GBP.count >= 3);
    assert.ok(res.benchmarks.byCurrency.EUR.count >= 3);
    assert.ok(res.benchmarks.byCurrency.CAD.count >= 3);
    assert.ok(res.benchmarks.byAts.greenhouse.count >= 10);
    assert.ok(res.benchmarks.byAts.lever.count >= 10);
    assert.ok(res.benchmarks.byAts.ashby.count >= 15);
  });

  test('matchesJobFilters handles edge cases cleanly', () => {
    assert.equal(matchesJobFilters(null, {}), false);
    const job = {
      title: 'Engineer',
      companyName: 'Acme',
      companySlug: 'acme',
      workplaceType: 'remote',
      employmentType: 'full_time',
      seniority: 'senior',
      hasEquity: false,
      salaryMin: null,
      salaryMax: null,
      salaryCurrency: null,
      salaryInterval: 'unknown',
      location: 'Remote',
      locations: ['Remote'],
      techTags: ['python']
    };
    assert.equal(matchesJobFilters(job, { onlyWithEquity: true }), false);
    assert.equal(matchesJobFilters(job, { onlyWithSalary: true }), false);
    assert.equal(matchesJobFilters(job, { employmentType: 'intern' }), false);
    assert.equal(matchesJobFilters(job, { workplaceType: 'remote', techTags: ['python'] }), true);
  });
});
