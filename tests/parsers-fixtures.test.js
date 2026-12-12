import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  CATALOG_VERIFIED_DATE,
  COMPANY_CATEGORIES,
  VERIFIED_COMPANIES,
  filterVerifiedCompanies,
  findVerifiedCompany,
  getCatalogSummary,
  resolveCompanyTarget
} from '../src/catalog/companies.js';
import {
  parseAshbyBoard,
  parseAshbyJob,
  parseAtsBoard,
  parseGreenhouseBoard,
  parseGreenhouseJob,
  parseLeverBoard,
  parseLeverJob,
  toUtcIso
} from '../src/parsers/ats-parsers.js';
import {
  ATS_PLATFORMS,
  JobRecordSchema,
  describeJobRecordError
} from '../src/schemas/job-schema.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const FIXTURES_DIR = path.join(__dirname, 'fixtures');
const MANIFEST = JSON.parse(fs.readFileSync(path.join(FIXTURES_DIR, 'manifest.json'), 'utf8'));

function loadFixture(file) {
  return JSON.parse(fs.readFileSync(path.join(FIXTURES_DIR, file), 'utf8'));
}

describe('catalog — 166 live-verified company boards integrity', () => {
  test('contains 166 unique live-verified boards across Greenhouse (60), Lever (36), Ashby (70)', () => {
    const summary = getCatalogSummary();
    assert.equal(summary.totalCompanies, 166);
    assert.equal(summary.byAts.greenhouse, 60);
    assert.equal(summary.byAts.lever, 36);
    assert.equal(summary.byAts.ashby, 70);
    assert.match(CATALOG_VERIFIED_DATE, /^\d{4}-\d{2}-\d{2}$/);
  });

  test('every catalog entry has valid ATS, category, slug, name, unique ats:slug key, and HTTPS URL', () => {
    const seenKeys = new Set();
    for (const c of VERIFIED_COMPANIES) {
      assert.ok(ATS_PLATFORMS.includes(c.ats), `invalid ats on ${c.slug}`);
      assert.ok(COMPANY_CATEGORIES.includes(c.category), `invalid category ${c.category} on ${c.slug}`);
      assert.ok(c.slug && c.slug.trim().length > 0);
      assert.ok(c.name && c.name.trim().length > 0);
      assert.match(c.boardUrl, /^https:\/\//);
      const key = `${c.ats}:${c.slug.toLowerCase()}`;
      assert.equal(seenKeys.has(key), false, `duplicate catalog key ${key}`);
      seenKeys.add(key);
    }
  });

  test('covers all 7 industry categories with healthy counts', () => {
    const summary = getCatalogSummary();
    for (const cat of COMPANY_CATEGORIES) {
      assert.ok(summary.byCategory[cat] >= 10, `category ${cat} should have >=10 companies`);
    }
  });

  test('findVerifiedCompany matches by ats:slug, bare slug, display name, and compact alias', () => {
    assert.equal(findVerifiedCompany('greenhouse:anthropic')?.slug, 'anthropic');
    assert.equal(findVerifiedCompany('anthropic')?.ats, 'greenhouse');
    assert.equal(findVerifiedCompany('OpenAI')?.ats, 'ashby');
    assert.equal(findVerifiedCompany('Scale AI')?.slug, 'scaleai');
    assert.equal(findVerifiedCompany('scale ai')?.slug, 'scaleai');
    assert.equal(findVerifiedCompany('Linear')?.ats, 'ashby');
    assert.equal(findVerifiedCompany('nonexistent-xyz-co'), null);
    assert.equal(findVerifiedCompany(''), null);
  });

  test('filterVerifiedCompanies filters accurately by ATS, category, and search query', () => {
    assert.equal(filterVerifiedCompanies({ ats: 'greenhouse' }).length, 60);
    assert.equal(filterVerifiedCompanies({ ats: 'lever' }).length, 36);
    assert.equal(filterVerifiedCompanies({ ats: 'ashby' }).length, 70);
    assert.equal(filterVerifiedCompanies({ categories: 'ai' }).length, 42);
    assert.equal(filterVerifiedCompanies({ ats: ['greenhouse', 'ashby'] }).length, 130);
    const aiAshby = filterVerifiedCompanies({ ats: 'ashby', categories: 'ai' });
    assert.ok(aiAshby.length >= 15);
    assert.ok(aiAshby.every((c) => c.ats === 'ashby' && c.category === 'ai'));
    const search = filterVerifiedCompanies({ search: 'cloud' });
    assert.ok(search.some((c) => c.slug === 'cloudflare'));
  });

  test('resolveCompanyTarget resolves catalog companies, explicit ats:slug, full URLs, and arbitrary custom boards', () => {
    const fromName = resolveCompanyTarget('Anthropic');
    assert.equal(fromName.ats, 'greenhouse');
    assert.equal(fromName.slug, 'anthropic');
    assert.equal(fromName.isCatalog, true);
    assert.equal(fromName.category, 'ai');

    const fromUrl = resolveCompanyTarget('https://jobs.ashbyhq.com/linear');
    assert.equal(fromUrl.ats, 'ashby');
    assert.equal(fromUrl.slug, 'linear');
    assert.equal(fromUrl.isCatalog, true);

    const customPrefix = resolveCompanyTarget('greenhouse:my-custom-startup');
    assert.equal(customPrefix.ats, 'greenhouse');
    assert.equal(customPrefix.slug, 'my-custom-startup');
    assert.equal(customPrefix.isCatalog, false);
    assert.equal(customPrefix.boardUrl, 'https://boards.greenhouse.io/my-custom-startup');

    const customUrl = resolveCompanyTarget('https://jobs.lever.co/brand-new-ai-co');
    assert.equal(customUrl.ats, 'lever');
    assert.equal(customUrl.slug, 'brand-new-ai-co');
    assert.equal(customUrl.isCatalog, false);

    assert.equal(resolveCompanyTarget('unknown-company-not-in-catalog'), null);
  });
});

describe('parsers — all 9 real captured ATS fixtures (84 live jobs)', () => {
  for (const fx of MANIFEST.fixtures) {
    test(`${fx.file}: parses all ${fx.jobCount} real ${fx.ats} jobs with 100% strict Zod validity`, () => {
      const raw = loadFixture(fx.file);
      const jobs = parseAtsBoard(fx.ats, raw, { slug: fx.slug, name: fx.companyName, category: 'ai' });
      assert.equal(jobs.length, fx.jobCount, `expected ${fx.jobCount} parsed jobs from ${fx.file}`);

      const ids = new Set();
      for (const job of jobs) {
        const res = JobRecordSchema.safeParse(job);
        assert.equal(res.success, true, `${fx.file} job ${job.id} invalid: ${describeJobRecordError(job)}`);
        assert.equal(job.ats, fx.ats);
        assert.equal(job.companySlug, fx.slug);
        assert.equal(job.companyName, fx.companyName);
        assert.ok(job.id.startsWith(`${fx.ats}:${fx.slug}:`));
        assert.equal(ids.has(job.id), false, `duplicate job id ${job.id}`);
        ids.add(job.id);
        if (job.descriptionText) {
          assert.ok(!job.descriptionText.includes('&lt;p&gt;'), 'must not retain double-encoded HTML');
          assert.ok(!job.descriptionText.includes('<script'), 'must not retain script tags');
        }
        if (job.salaryRaw) {
          assert.ok(!job.salaryRaw.includes('\u00a0'), 'salaryRaw must normalize NBSP');
        }
      }
    });
  }

  test('greenhouse_anthropic.json: extracts GBP & USD salaries, equity signal, and avoids false-positive solidity tag', () => {
    const jobs = parseGreenhouseBoard(loadFixture('greenhouse_anthropic.json'), {
      slug: 'anthropic',
      name: 'Anthropic',
      category: 'ai'
    });
    const gbpJob = jobs.find((j) => j.salaryCurrency === 'GBP');
    assert.ok(gbpJob, 'should extract GBP salary from Anthropic London role');
    assert.equal(gbpJob.salaryMin, 195000);
    assert.equal(gbpJob.salaryMax, 280000);
    assert.equal(gbpJob.salaryInterval, 'year');

    const usdJobs = jobs.filter((j) => j.salaryCurrency === 'USD');
    assert.ok(usdJobs.length >= 4);
    assert.ok(jobs.some((j) => j.hasEquity === true));

    // Fellows program cites smart contract exploit research — must NOT tag solidity!
    const fellows = jobs.filter((j) => j.title.includes('Fellows'));
    assert.ok(fellows.length >= 1);
    for (const f of fellows) {
      assert.ok(!f.techTags.includes('solidity'), 'AI safety paper citation must not trigger solidity tag');
    }
  });

  test('greenhouse_cloudflare.json: extracts USD/EUR bands, rejects 401k/$1B traps, classifies MTS as mid', () => {
    const jobs = parseGreenhouseBoard(loadFixture('greenhouse_cloudflare.json'), {
      slug: 'cloudflare',
      name: 'Cloudflare',
      category: 'cloud'
    });
    assert.ok(jobs.some((j) => j.salaryCurrency === 'USD' && j.salaryMin >= 150000));
    assert.ok(jobs.some((j) => j.salaryCurrency === 'EUR' && j.salaryMin >= 140000));
    assert.ok(jobs.some((j) => j.workplaceType === 'remote'));
    assert.ok(jobs.some((j) => j.workplaceType === 'hybrid'));

    const mts = jobs.find((j) => j.title.includes('Member of Technical Staff'));
    assert.ok(mts);
    assert.equal(mts.seniority, 'mid');
    assert.ok(mts.techTags.includes('pytorch'));

    // Ensure no bogus salary < 20k or > 1M
    for (const j of jobs) {
      if (j.salaryMin !== null) {
        assert.ok(j.salaryMin >= 50000 && j.salaryMax <= 600000, `suspicious salary on ${j.title}: ${j.salaryMin}-${j.salaryMax}`);
      }
    }
  });

  test('greenhouse_scaleai.json: captures real hourly $100/hour residency + annual USD ranges', () => {
    const jobs = parseGreenhouseBoard(loadFixture('greenhouse_scaleai.json'), {
      slug: 'scaleai',
      name: 'Scale AI',
      category: 'ai'
    });
    const hourly = jobs.find((j) => j.salaryInterval === 'hour');
    assert.ok(hourly, 'should extract hourly rate from Scale AI residency');
    assert.equal(hourly.salaryMin, 100);
    assert.equal(hourly.salaryMax, 100);
    assert.equal(hourly.salaryCurrency, 'USD');

    const annual = jobs.filter((j) => j.salaryInterval === 'year');
    assert.ok(annual.length >= 5);
    assert.ok(annual.every((j) => j.hasEquity === true));
  });

  test('lever_zoox.json: parses structured USD/GBP annual, hourly wage, mislabeled bi-week annual, and clean salaryRaw', () => {
    const jobs = parseLeverBoard(loadFixture('lever_zoox.json'), {
      slug: 'zoox',
      name: 'Zoox',
      category: 'ai'
    });
    const hourly = jobs.find((j) => j.salaryInterval === 'hour');
    assert.ok(hourly);
    assert.equal(hourly.salaryMin, 30.25);
    assert.equal(hourly.salaryMax, 45.75);

    const gbp = jobs.find((j) => j.salaryCurrency === 'GBP');
    assert.ok(gbp);
    assert.equal(gbp.salaryMin, 111000);
    assert.equal(gbp.salaryMax, 153000);

    // Mislabeled bi-week-salary with 290k-322k stays clean annual range
    const gpuStaff = jobs.find((j) => j.title.includes('GPU System Software'));
    assert.ok(gpuStaff);
    assert.equal(gpuStaff.salaryMin, 290000);
    assert.equal(gpuStaff.salaryMax, 322000);
    assert.equal(gpuStaff.salaryInterval, 'year');

    // Clean structured salaryRaw (no multi-paragraph prose)
    for (const j of jobs) {
      if (j.salaryRaw) {
        assert.ok(!j.salaryRaw.includes('\n'), `salaryRaw should be single-line clean string, got: ${j.salaryRaw}`);
      }
    }
  });

  test('lever_pigment.json: covers USD/EUR/GBP/CAD, monthly intern pay, all 3 workplace types, and no false-positive go tag', () => {
    const jobs = parseLeverBoard(loadFixture('lever_pigment.json'), {
      slug: 'pigment',
      name: 'Pigment',
      category: 'enterprise'
    });
    const currencies = new Set(jobs.map((j) => j.salaryCurrency).filter(Boolean));
    for (const c of ['USD', 'EUR', 'GBP', 'CAD']) {
      assert.ok(currencies.has(c), `expected currency ${c} in Pigment fixture`);
    }
    const workplaces = new Set(jobs.map((j) => j.workplaceType));
    assert.ok(workplaces.has('remote'));
    assert.ok(workplaces.has('hybrid'));
    assert.ok(workplaces.has('onsite'));

    const monthlyIntern = jobs.find((j) => j.salaryInterval === 'month');
    assert.ok(monthlyIntern);
    assert.equal(monthlyIntern.salaryMin, 2000);
    assert.equal(monthlyIntern.salaryCurrency, 'EUR');
    assert.equal(monthlyIntern.employmentType, 'intern');

    // Account Executives / BDRs must NOT get false-positive 'go' tech tag!
    const sales = jobs.filter((j) => /Account Executive|BDR/i.test(j.title));
    assert.ok(sales.length >= 2);
    for (const s of sales) {
      assert.ok(!s.techTags.includes('go'), `sales role "${s.title}" must not match "go" tech tag`);
    }
  });

  test('lever_palantir.json: extracts HTML fallback salary when salaryRange is absent and preserves null-salary roles', () => {
    const jobs = parseLeverBoard(loadFixture('lever_palantir.json'), {
      slug: 'palantir',
      name: 'Palantir',
      category: 'enterprise'
    });
    const withSal = jobs.filter((j) => j.salaryMin !== null);
    const withoutSal = jobs.filter((j) => j.salaryMin === null);
    assert.ok(withSal.length >= 3);
    assert.ok(withoutSal.length >= 3);
    assert.equal(withSal[0].salaryMin, 135000);
    assert.equal(withSal[0].salaryMax, 200000);
    assert.equal(withSal[0].salaryCurrency, 'USD');
  });

  test('ashby_openai.json: extracts USD/GBP/SGD annual + USD hourly + equity + secondary locations', () => {
    const jobs = parseAshbyBoard(loadFixture('ashby_openai.json'), {
      slug: 'openai',
      name: 'OpenAI',
      category: 'ai'
    });
    const currencies = new Set(jobs.map((j) => j.salaryCurrency).filter(Boolean));
    assert.ok(currencies.has('USD'));
    assert.ok(currencies.has('GBP'));
    assert.ok(currencies.has('SGD'));
    assert.ok(jobs.some((j) => j.salaryInterval === 'hour' && j.salaryMin === 57 && j.salaryMax === 70));
    assert.ok(jobs.some((j) => j.locations.length >= 1));
    assert.ok(jobs.filter((j) => j.hasEquity).length >= 8);
  });

  test('ashby_ramp.json: parses FullTime, Intern (monthly $12.5K), Temporary (contract), and CAD/USD salaries', () => {
    const jobs = parseAshbyBoard(loadFixture('ashby_ramp.json'), {
      slug: 'ramp',
      name: 'Ramp',
      category: 'fintech'
    });
    const intern = jobs.find((j) => j.employmentType === 'intern');
    assert.ok(intern);
    assert.equal(intern.salaryMin, 12500);
    assert.equal(intern.salaryInterval, 'month');
    assert.ok(jobs.some((j) => j.employmentType === 'contract'));
    assert.ok(jobs.some((j) => j.salaryCurrency === 'CAD'));
  });

  test('ashby_linear.json: all remote, handles both comp and null-comp postings, detects TypeScript/Postgres/GraphQL', () => {
    const jobs = parseAshbyBoard(loadFixture('ashby_linear.json'), {
      slug: 'linear',
      name: 'Linear',
      category: 'devtools'
    });
    assert.ok(jobs.every((j) => j.workplaceType === 'remote'));
    assert.ok(jobs.some((j) => j.salaryMin === 240000 && j.salaryMax === 320000));
    assert.ok(jobs.some((j) => j.salaryMin === null));
    const eng = jobs.find((j) => j.title.includes('Product Engineer'));
    assert.ok(eng.techTags.includes('typescript'));
    assert.ok(eng.techTags.includes('postgres'));
    assert.ok(eng.techTags.includes('graphql'));
  });
});

describe('parsers — defensive edge cases & timestamp normalization', () => {
  test('toUtcIso normalizes ISO strings, unix ms, unix seconds, Date objects, and rejects garbage', () => {
    assert.equal(toUtcIso('2026-12-01T10:00:00Z'), '2026-12-01T10:00:00.000Z');
    assert.equal(toUtcIso(1700000000000), '2023-11-14T22:13:20.000Z');
    assert.equal(toUtcIso(1700000000), '2023-11-14T22:13:20.000Z');
    assert.equal(toUtcIso('1700000000000'), '2023-11-14T22:13:20.000Z');
    assert.equal(toUtcIso(new Date('2026-01-01T00:00:00Z')), '2026-01-01T00:00:00.000Z');
    assert.equal(toUtcIso('not-a-date'), null);
    assert.equal(toUtcIso(0), null);
    assert.equal(toUtcIso(null), null);
  });

  test('ignores null, malformed, or unlisted records safely without throwing', () => {
    assert.equal(parseGreenhouseJob(null), null);
    assert.equal(parseGreenhouseJob({ id: 1 }), null); // missing title
    assert.equal(parseLeverJob(null), null);
    assert.equal(parseLeverJob({ id: 'abc' }), null); // missing text
    assert.equal(parseAshbyJob(null), null);
    assert.equal(parseAshbyJob({ id: 'a1', title: 'Hidden', isListed: false }), null);
    assert.deepEqual(parseAtsBoard('unknown', {}), []);
  });

  test('synthesizes canonical URLs when raw ATS URL fields are missing', () => {
    const gh = parseGreenhouseJob({ id: 42, title: 'Engineer' }, { slug: 'acme' });
    assert.equal(gh.jobUrl, 'https://boards.greenhouse.io/acme/jobs/42');
    assert.equal(gh.applyUrl, 'https://boards.greenhouse.io/acme/jobs/42#app');

    const lv = parseLeverJob({ id: 'uuid-1', text: 'Engineer' }, { slug: 'acme' });
    assert.equal(lv.jobUrl, 'https://jobs.lever.co/acme/uuid-1');
    assert.equal(lv.applyUrl, 'https://jobs.lever.co/acme/uuid-1/apply');

    const ab = parseAshbyJob({ id: 'uuid-2', title: 'Engineer' }, { slug: 'acme' });
    assert.equal(ab.jobUrl, 'https://jobs.ashbyhq.com/acme/uuid-2');
    assert.equal(ab.applyUrl, 'https://jobs.ashbyhq.com/acme/uuid-2/application');
  });
});
