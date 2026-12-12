import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import {
  detectEquitySignal,
  extractAshbyCompensation,
  extractCompensationFromText,
  extractGreenhouseCompensation,
  extractLeverCompensation,
  normalizeCurrencyCode,
  normalizeSalaryInterval
} from '../src/parsers/compensation.js';

describe('compensation — currency & interval normalization', () => {
  test('normalizes currency symbols and ISO codes', () => {
    assert.equal(normalizeCurrencyCode('$'), 'USD');
    assert.equal(normalizeCurrencyCode('US$'), 'USD');
    assert.equal(normalizeCurrencyCode('usd'), 'USD');
    assert.equal(normalizeCurrencyCode('£'), 'GBP');
    assert.equal(normalizeCurrencyCode('€'), 'EUR');
    assert.equal(normalizeCurrencyCode('C$'), 'CAD');
    assert.equal(normalizeCurrencyCode('A$'), 'AUD');
    assert.equal(normalizeCurrencyCode('S$'), 'SGD');
    assert.equal(normalizeCurrencyCode('CHF'), 'CHF');
    assert.equal(normalizeCurrencyCode('₹'), 'INR');
    assert.equal(normalizeCurrencyCode('invalid'), null);
  });

  test('normalizes salary intervals across ATS formats', () => {
    assert.equal(normalizeSalaryInterval('1 YEAR'), 'year');
    assert.equal(normalizeSalaryInterval('per-year-salary'), 'year');
    assert.equal(normalizeSalaryInterval('per annum'), 'year');
    assert.equal(normalizeSalaryInterval('/yr'), 'year');
    assert.equal(normalizeSalaryInterval('1 HOUR'), 'hour');
    assert.equal(normalizeSalaryInterval('per-hour-wage'), 'hour');
    assert.equal(normalizeSalaryInterval('/hr'), 'hour');
    assert.equal(normalizeSalaryInterval('1 MONTH'), 'month');
    assert.equal(normalizeSalaryInterval('per-month-salary'), 'month');
    assert.equal(normalizeSalaryInterval('/mo'), 'month');
    assert.equal(normalizeSalaryInterval('one-time'), 'unknown');
    assert.equal(normalizeSalaryInterval(null), 'unknown');
  });
});

describe('compensation — text salary band extraction', () => {
  test('extracts standard USD annual band with commas', () => {
    const res = extractCompensationFromText(
      'The base salary range for this role is $180,000 - $240,000 USD per year plus benefits.'
    );
    assert.equal(res.salaryMin, 180000);
    assert.equal(res.salaryMax, 240000);
    assert.equal(res.salaryCurrency, 'USD');
    assert.equal(res.salaryInterval, 'year');
    assert.ok(res.salaryRaw.includes('$180,000'));
  });

  test('extracts shorthand k ranges ($180k–$240k and $180-$240k)', () => {
    const a = extractCompensationFromText('Compensation range: $180k–$240k + equity.');
    assert.equal(a.salaryMin, 180000);
    assert.equal(a.salaryMax, 240000);
    assert.equal(a.salaryCurrency, 'USD');
    assert.equal(a.salaryInterval, 'year');
    assert.equal(a.hasEquity, true);

    const b = extractCompensationFromText('Expected base salary: $180 - $240k annually.');
    assert.equal(b.salaryMin, 180000);
    assert.equal(b.salaryMax, 240000);
    assert.equal(b.salaryCurrency, 'USD');
    assert.equal(b.salaryInterval, 'year');
  });

  test('extracts decimal k shorthand ($185.5k - $215.5k)', () => {
    const res = extractCompensationFromText('Base pay range: $185.5k - $215.5k');
    assert.equal(res.salaryMin, 185500);
    assert.equal(res.salaryMax, 215500);
    assert.equal(res.salaryCurrency, 'USD');
    assert.equal(res.salaryInterval, 'year');
  });

  test('extracts GBP range (£90k–£120k and £95,000 - £130,000)', () => {
    const a = extractCompensationFromText('Salary: £90k–£120k per annum in London.');
    assert.equal(a.salaryMin, 90000);
    assert.equal(a.salaryMax, 120000);
    assert.equal(a.salaryCurrency, 'GBP');
    assert.equal(a.salaryInterval, 'year');

    const b = extractCompensationFromText('Base salary £95,000 - £130,000.');
    assert.equal(b.salaryMin, 95000);
    assert.equal(b.salaryMax, 130000);
    assert.equal(b.salaryCurrency, 'GBP');
  });

  test('extracts EUR prefix and trailing symbol ranges', () => {
    const a = extractCompensationFromText('Annual salary range: €85,000 - €115,000');
    assert.equal(a.salaryMin, 85000);
    assert.equal(a.salaryMax, 115000);
    assert.equal(a.salaryCurrency, 'EUR');

    const b = extractCompensationFromText('Salary: 85,000€ - 110,000€ in Berlin.');
    assert.equal(b.salaryMin, 85000);
    assert.equal(b.salaryMax, 110000);
    assert.equal(b.salaryCurrency, 'EUR');
  });

  test('extracts CAD, AUD, SGD, and CHF ranges', () => {
    const cad = extractCompensationFromText('Pay range: C$150,000 - C$190,000 CAD');
    assert.equal(cad.salaryCurrency, 'CAD');
    assert.equal(cad.salaryMin, 150000);
    assert.equal(cad.salaryMax, 190000);

    const aud = extractCompensationFromText('Base salary: A$160k - A$200k');
    assert.equal(aud.salaryCurrency, 'AUD');
    assert.equal(aud.salaryMin, 160000);
    assert.equal(aud.salaryMax, 200000);

    const chf = extractCompensationFromText('Compensation: CHF 140,000 - 175,000 per year');
    assert.equal(chf.salaryCurrency, 'CHF');
    assert.equal(chf.salaryMin, 140000);
    assert.equal(chf.salaryMax, 175000);
  });

  test('extracts hourly wage single value and range', () => {
    const single = extractCompensationFromText('Hourly compensation for this contract is $65/hr.');
    assert.equal(single.salaryMin, 65);
    assert.equal(single.salaryMax, 65);
    assert.equal(single.salaryCurrency, 'USD');
    assert.equal(single.salaryInterval, 'hour');

    const range = extractCompensationFromText('Pay range: $65.00 - $85.50 per hour.');
    assert.equal(range.salaryMin, 65);
    assert.equal(range.salaryMax, 85.5);
    assert.equal(range.salaryCurrency, 'USD');
    assert.equal(range.salaryInterval, 'hour');
  });

  test('extracts monthly salary range', () => {
    const res = extractCompensationFromText('Internship pay: $8,500 - $10,500/mo');
    assert.equal(res.salaryMin, 8500);
    assert.equal(res.salaryMax, 10500);
    assert.equal(res.salaryCurrency, 'USD');
    assert.equal(res.salaryInterval, 'month');
  });

  test('extracts single annual salary when explicit salary context exists', () => {
    const res = extractCompensationFromText('Target base salary: €85,000 per year.');
    assert.equal(res.salaryMin, 85000);
    assert.equal(res.salaryMax, 85000);
    assert.equal(res.salaryCurrency, 'EUR');
    assert.equal(res.salaryInterval, 'year');
  });

  test('handles USD ISO prefix format (USD 190,000 - 250,000)', () => {
    const res = extractCompensationFromText('Base pay range: USD 190,000 - 250,000');
    assert.equal(res.salaryMin, 190000);
    assert.equal(res.salaryMax, 250000);
    assert.equal(res.salaryCurrency, 'USD');
    assert.equal(res.salaryInterval, 'year');
  });
});

describe('compensation — strict false-positive rejection', () => {
  test('rejects Series A/B/C funding rounds and valuations ($100M Series B, $2B valuation)', () => {
    const r1 = extractCompensationFromText(
      'We recently raised $100M Series B at a $1.5B valuation backed by top investors.'
    );
    assert.equal(r1.salaryMin, null);
    assert.equal(r1.salaryMax, null);

    const r2 = extractCompensationFromText(
      'Join a rocketship with $50 million in ARR serving 100k+ customers and $10B processed annually.'
    );
    assert.equal(r2.salaryMin, null);
    assert.equal(r2.salaryMax, null);
  });

  test('rejects 401(k) and 401k match amounts', () => {
    const r1 = extractCompensationFromText('Benefits include 401k matching and comprehensive healthcare.');
    assert.equal(r1.salaryMin, null);

    const r2 = extractCompensationFromText('We provide up to $23,000 401(k) employer match every year.');
    assert.equal(r2.salaryMin, null);
  });

  test('rejects home office stipends, learning budgets, relocation, and sign-on bonuses', () => {
    const cases = [
      'We offer a $2,500 home office stipend and $1,500 learning budget.',
      'Enjoy a $25,000 relocation stipend when moving to San Francisco.',
      'Up to $20,000 - $30,000 sign-on bonus available for qualifying candidates.',
      'Employees receive a $500/mo wellness stipend and $200/mo commuter benefit.',
      'Refer a friend for a $5,000 referral bonus!'
    ];
    for (const text of cases) {
      const res = extractCompensationFromText(text);
      assert.equal(res.salaryMin, null, `expected null salary for: "${text}", got ${res.salaryMin}`);
    }
  });

  test('extracts real salary even when funding and stipends appear in other sentences', () => {
    const text = [
      'Acme AI raised $150M Series C at a $2B valuation to build frontier models.',
      'We provide a $2,500 WFH budget, $1,500 learning stipend, and 401(k) matching.',
      'The US annual base salary range for this position is $210,000 - $275,000 plus generous equity and benefits.'
    ].join('\n');

    const res = extractCompensationFromText(text);
    assert.equal(res.salaryMin, 210000);
    assert.equal(res.salaryMax, 275000);
    assert.equal(res.salaryCurrency, 'USD');
    assert.equal(res.salaryInterval, 'year');
    assert.equal(res.hasEquity, true);
  });

  test('rejects uncontextualized small bare numbers and absurd spans', () => {
    assert.equal(extractCompensationFromText('Spend $50 - $80 on team lunches.').salaryMin, null);
    assert.equal(extractCompensationFromText('Credits from $100 - $500,000 for startups.').salaryMin, null);
    assert.equal(extractCompensationFromText('Customers save $50,000 per year using our platform.').salaryMin, null);
  });
});

describe('compensation — equity signal detection', () => {
  test('detects genuine employee equity signals', () => {
    assert.equal(detectEquitySignal('Competitive salary + meaningful equity package'), true);
    assert.equal(detectEquitySignal('Compensation includes base pay, RSUs, and annual bonus.'), true);
    assert.equal(detectEquitySignal('We offer stock options and ESPP participation.'), true);
    assert.equal(detectEquitySignal('$180K – $240K • Offers Equity'), true);
    assert.equal(detectEquitySignal('Own a piece of the company with employee equity grants.'), true);
  });

  test('rejects DEI equity, pay equity, and financial/private equity false positives', () => {
    assert.equal(detectEquitySignal('We are committed to diversity, equity, and inclusion in hiring.'), false);
    assert.equal(detectEquitySignal('Committed to pay equity across all levels and backgrounds.'), false);
    assert.equal(detectEquitySignal('Partner with private equity firms and equity research analysts.'), false);
    assert.equal(detectEquitySignal('Advancing health equity and home equity lending.'), false);
    assert.equal(detectEquitySignal('Competitive base salary and medical insurance.'), false);
  });
});

describe('compensation — native ATS structured extractors', () => {
  test('extractAshbyCompensation reads native summaryComponents & equity', () => {
    const res = extractAshbyCompensation(
      {
        compensationTierSummary: '$190K – $240K • Offers Equity',
        scrapeableCompensationSalarySummary: '$190K – $240K',
        summaryComponents: [
          {
            summary: '$190K – $240K',
            compensationType: 'Salary',
            interval: '1 YEAR',
            currencyCode: 'USD',
            minValue: 190000,
            maxValue: 240000
          },
          {
            summary: 'Offers Equity',
            compensationType: 'EquityPercentage',
            interval: 'NONE'
          }
        ]
      },
      'Great role.'
    );
    assert.equal(res.salaryMin, 190000);
    assert.equal(res.salaryMax, 240000);
    assert.equal(res.salaryCurrency, 'USD');
    assert.equal(res.salaryInterval, 'year');
    assert.equal(res.hasEquity, true);
    assert.equal(res.salaryRaw, '$190K – $240K');
  });

  test('extractAshbyCompensation merges multi-tier same-currency ranges without mixing currencies', () => {
    const res = extractAshbyCompensation(
      {
        compensationTiers: [
          {
            title: 'Zone 1 (SF/NYC)',
            components: [
              { compensationType: 'Salary', interval: '1 YEAR', currencyCode: 'USD', minValue: 200000, maxValue: 250000 }
            ]
          },
          {
            title: 'Zone 2 (US Remote)',
            components: [
              { compensationType: 'Salary', interval: '1 YEAR', currencyCode: 'USD', minValue: 175000, maxValue: 220000 }
            ]
          },
          {
            title: 'UK Tier',
            components: [
              { compensationType: 'Salary', interval: '1 YEAR', currencyCode: 'GBP', minValue: 95000, maxValue: 120000 }
            ]
          }
        ]
      },
      null
    );
    assert.equal(res.salaryMin, 175000);
    assert.equal(res.salaryMax, 250000);
    assert.equal(res.salaryCurrency, 'USD');
  });

  test('extractLeverCompensation reads native salaryRange & falls back on zero placeholder', () => {
    const native = extractLeverCompensation(
      {
        salaryRange: { min: 165000, max: 215000, currency: 'USD', interval: 'per-year-salary' },
        salaryDescriptionPlain: 'Base salary range plus stock options.'
      },
      ''
    );
    assert.equal(native.salaryMin, 165000);
    assert.equal(native.salaryMax, 215000);
    assert.equal(native.salaryCurrency, 'USD');
    assert.equal(native.salaryInterval, 'year');
    assert.equal(native.hasEquity, true);

    const fallback = extractLeverCompensation(
      {
        salaryRange: { min: 0, max: 0, currency: 'USD', interval: 'per-year-salary' },
        salaryDescriptionPlain: 'The base salary for this role is $145,000 - $175,000 annually.'
      },
      ''
    );
    assert.equal(fallback.salaryMin, 145000);
    assert.equal(fallback.salaryMax, 175000);
  });

  test('extractGreenhouseCompensation reads pay_input_ranges in cents and metadata', () => {
    const fromCents = extractGreenhouseCompensation(
      {
        pay_input_ranges: [{ min_cents: 18500000, max_cents: 23500000, currency_type: 'USD' }]
      },
      'Includes RSUs.'
    );
    assert.equal(fromCents.salaryMin, 185000);
    assert.equal(fromCents.salaryMax, 235000);
    assert.equal(fromCents.salaryCurrency, 'USD');
    assert.equal(fromCents.salaryInterval, 'year');
    assert.equal(fromCents.hasEquity, true);

    const fromMeta = extractGreenhouseCompensation(
      {
        metadata: [{ name: 'Base Salary Range', value: '$155,000 - $195,000' }]
      },
      'Standard engineering role.'
    );
    assert.equal(fromMeta.salaryMin, 155000);
    assert.equal(fromMeta.salaryMax, 195000);
  });
});
