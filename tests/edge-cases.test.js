import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import {
  JobRecordSchema,
  classifyEmploymentType,
  classifySeniority,
  classifyWorkplaceType,
  detectEquitySignal,
  extractCompensationFromText,
  extractTechTags,
  htmlToCleanText,
  parseBoardRef
} from '../src/index.js';

describe('compensation — granular false-positive rejection matrix', () => {
  const falsePositiveCases = [
    ['Series A funding', 'We closed our $25M Series A to accelerate growth.'],
    ['Series B funding', 'Following our $100M Series B, we are scaling globally.'],
    ['Series C valuation', 'Valued at $4.5B following Series C investment.'],
    ['Seed round', 'Backed by top VCs with a $500k seed round.'],
    ['ARR scale', 'Growing past $120M ARR across enterprise teams.'],
    ['GMV volume', 'Processing over $50B GMV annually for merchants.'],
    ['AUM scale', 'Platform managing $800M in assets under management.'],
    ['401(k) match', 'Company offers up to $23,000 401(k) employer match.'],
    ['401k bare mention', 'Full benefits including medical, dental, and 401k.'],
    ['WFH stipend', 'Enjoy a $2,000 WFH budget for your desk setup.'],
    ['Home office stipend', 'One-time $1,500 home office stipend upon joining.'],
    ['Learning budget', 'Annual $3,000 learning and development budget for courses.'],
    ['Tuition reimbursement', 'Up to $5,250 tuition reimbursement per calendar year.'],
    ['Relocation stipend', 'Up to $20,000 relocation stipend for Bay Area moves.'],
    ['Sign-on bonus', 'Eligible for a $25,000 sign-on bonus upon start.'],
    ['Referral bonus', 'Earn a $5,000 referral bonus for engineering hires.'],
    ['Wellness stipend', '$300/mo wellness stipend for gym and mental health.'],
    ['Commuter benefit', '$250/month commuter reimbursement included.'],
    ['Customer savings', 'Customers save $85,000 per year using our automation.'],
    ['Cloud credits', 'Receive $100,000 in AWS credits for startup workloads.'],
    ['Hardware budget', '$4,000 equipment budget for your laptop and monitors.'],
    ['Donation match', 'Up to $10,000 annual charitable donation match.'],
    ['Absurd wide span', 'Prizes ranging from $500 - $500,000 across hackathons.']
  ];

  for (const [label, sample] of falsePositiveCases) {
    test(`rejects false positive: ${label}`, () => {
      const res = extractCompensationFromText(sample);
      assert.equal(res.salaryMin, null, `expected null salary for "${label}", got ${res.salaryMin}`);
      assert.equal(res.salaryMax, null);
    });
  }
});

describe('compensation — granular valid salary formats matrix', () => {
  const validCases = [
    ['USD comma range', 'Base salary range: $180,000 - $240,000 USD', 180000, 240000, 'USD', 'year'],
    ['USD em-dash range', 'Pay range: $195,000—$265,000', 195000, 265000, 'USD', 'year'],
    ['USD en-dash k range', 'Salary: $160k–$210k', 160000, 210000, 'USD', 'year'],
    ['USD shared k suffix', 'Compensation: $170 - $220k per year', 170000, 220000, 'USD', 'year'],
    ['USD to separator', 'Annual base salary $140,000 to $185,000', 140000, 185000, 'USD', 'year'],
    ['GBP k range', 'Base pay: £90k–£120k', 90000, 120000, 'GBP', 'year'],
    ['GBP comma range', 'Annual salary: £105,000 - £135,000', 105000, 135000, 'GBP', 'year'],
    ['EUR prefix range', 'Salary range: €85,000 - €115,000', 85000, 115000, 'EUR', 'year'],
    ['EUR trailing range', 'Compensation: 90,000€ - 120,000€', 90000, 120000, 'EUR', 'year'],
    ['EUR single value', 'Target salary: €85,000 per annum', 85000, 85000, 'EUR', 'year'],
    ['CAD C$ range', 'Base salary: C$140,000 - C$180,000', 140000, 180000, 'CAD', 'year'],
    ['AUD A$ range', 'Compensation: A$150k - A$195k', 150000, 195000, 'AUD', 'year'],
    ['SGD S$ range', 'Annual base: S$130,000 - S$170,000', 130000, 170000, 'SGD', 'year'],
    ['CHF ISO range', 'Base salary: CHF 145,000 - 180,000', 145000, 180000, 'CHF', 'year'],
    ['Hourly single $/hr', 'Contract rate: $65/hr', 65, 65, 'USD', 'hour'],
    ['Hourly range per hour', 'Wage range: $55 - $75 per hour', 55, 75, 'USD', 'hour'],
    ['Monthly range /mo', 'Internship salary: $8,000 - $10,000/mo', 8000, 10000, 'USD', 'month']
  ];

  for (const [label, sample, min, max, cur, interval] of validCases) {
    test(`extracts valid salary: ${label}`, () => {
      const res = extractCompensationFromText(sample);
      assert.equal(res.salaryMin, min);
      assert.equal(res.salaryMax, max);
      assert.equal(res.salaryCurrency, cur);
      assert.equal(res.salaryInterval, interval);
    });
  }
});

describe('compensation — equity positive vs DEI/finance negative matrix', () => {
  const equityCases = [
    ['RSU grant', 'Total compensation includes base salary and RSUs.', true],
    ['Stock options', 'Early employee stock options with 4-year vesting.', true],
    ['Offers equity', '$200K - $250K • Offers Equity', true],
    ['Plus equity shorthand', '$180k - $220k + equity', true],
    ['Ownership stake', 'Meaningful ownership stake in a fast-growing company.', true],
    ['DEI phrase', 'Committed to diversity, equity, and inclusion across all teams.', false],
    ['Pay equity', 'We run annual audits to guarantee pay equity.', false],
    ['Private equity', 'Sell analytics software to private equity and venture funds.', false],
    ['Equity research', 'Build tooling for institutional equity research analysts.', false],
    ['Health equity', 'Mission focused on advancing health equity worldwide.', false]
  ];

  for (const [label, text, expected] of equityCases) {
    test(`equity detection (${expected ? 'positive' : 'negative'}): ${label}`, () => {
      assert.equal(detectEquitySignal(text), expected);
    });
  }
});

describe('enrichment — seniority, workplace, employment & URL matrices', () => {
  const seniorityCases = [
    ['Chief AI Officer', 'exec'],
    ['CEO', 'exec'],
    ['General Counsel', 'exec'],
    ['Vice President of Engineering', 'vp'],
    ['VP, Sales', 'vp'],
    ['Director of Product Management', 'director'],
    ['Head of Machine Learning', 'director'],
    ['Engineering Manager, Infrastructure', 'manager'],
    ['Security Manager', 'manager'],
    ['Principal Software Engineer', 'principal'],
    ['Staff Distributed Systems Engineer', 'staff'],
    ['Senior Staff Security Engineer', 'staff'],
    ['Senior Software Engineer', 'senior'],
    ['Lead Data Scientist', 'senior'],
    ['Member of Technical Staff', 'mid'],
    ['Technical Program Manager', 'mid'],
    ['Software Engineer II', 'mid'],
    ['Junior Backend Developer', 'entry'],
    ['Associate Solutions Architect', 'entry'],
    ['Software Engineering Intern', 'intern'],
    ['Co-op Hardware Engineer', 'intern']
  ];

  for (const [title, expected] of seniorityCases) {
    test(`classifySeniority("${title}") -> ${expected}`, () => {
      assert.equal(classifySeniority(title), expected);
    });
  }

  test('URL parsing handles trailing slashes, query strings, uppercase hosts, and rejects non-ATS hosts', () => {
    assert.equal(parseBoardRef('HTTPS://BOARDS.GREENHOUSE.IO/Stripe/?gh_src=abc')?.slug, 'Stripe');
    assert.equal(parseBoardRef('https://job-boards.eu.greenhouse.io/mistral/')?.ats, 'greenhouse');
    assert.equal(parseBoardRef('https://jobs.lever.co/zoox/1234-uuid/')?.jobId, '1234-uuid');
    assert.equal(parseBoardRef('https://jobs.ashbyhq.com/openai/')?.slug, 'openai');
    assert.equal(parseBoardRef('https://careers.google.com/jobs'), null);
    assert.equal(parseBoardRef('https://workday.com/jobs'), null);
  });

  test('tech tags distinguish C++, C#, Go, Java, JavaScript, TypeScript, and K8s', () => {
    assert.deepEqual(
      extractTechTags({ title: 'Systems Engineer', descriptionText: 'Write C++, C#, Golang, and K8s operators.' }),
      ['go', 'c++', 'c#', 'kubernetes']
    );
    assert.ok(!extractTechTags({ descriptionText: 'Go to market quickly with our sales playbook.' }).includes('go'));
    assert.ok(extractTechTags({ descriptionText: 'Services written in Go and Rust.' }).includes('go'));
  });

  test('htmlToCleanText handles nested lists, br tags, and entities safely', () => {
    const out = htmlToCleanText('<div>Line 1<br/>Line 2<ul><li>Item A</li><li>Item B &amp; C</li></ul></div>');
    assert.ok(out.includes('Line 1\nLine 2'));
    assert.ok(out.includes('- Item A'));
    assert.ok(out.includes('- Item B & C'));
  });

  test('workplace & employment fallbacks cover edge strings', () => {
    assert.equal(classifyWorkplaceType({ nativeWorkplace: 'In-Office' }), 'onsite');
    assert.equal(classifyWorkplaceType({ locations: ['Remote, Canada'] }), 'remote');
    assert.equal(classifyEmploymentType({ nativeType: 'Fixed-Term' }), 'contract');
    assert.equal(classifyEmploymentType({ nativeType: 'Part-Time' }), 'part_time');
  });

  test('JobRecordSchema accepts nullable optional fields cleanly', () => {
    const minimal = {
      id: 'greenhouse:acme:1',
      ats: 'greenhouse',
      companySlug: 'acme',
      companyName: 'Acme',
      companyCategory: null,
      title: 'Engineer',
      department: null,
      team: null,
      location: null,
      locations: [],
      workplaceType: 'unknown',
      employmentType: 'unknown',
      seniority: 'mid',
      salaryMin: null,
      salaryMax: null,
      salaryCurrency: null,
      salaryInterval: 'unknown',
      salaryRaw: null,
      hasEquity: false,
      techTags: [],
      descriptionText: null,
      applyUrl: null,
      jobUrl: 'https://boards.greenhouse.io/acme/jobs/1',
      publishedAtIso: null,
      updatedAtIso: null
    };
    assert.equal(JobRecordSchema.safeParse(minimal).success, true);
  });
});
