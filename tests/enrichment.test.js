import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import {
  classifyEmploymentType,
  classifySeniority,
  classifyWorkplaceType,
  extractTechTags
} from '../src/parsers/enrichment.js';
import {
  JobRecordSchema,
  describeJobRecordError,
  validateJobRecord
} from '../src/schemas/job-schema.js';
import { decodeHtmlEntities, htmlToCleanText } from '../src/utils/html-to-text.js';

describe('html-to-text — streaming htmlparser2 conversion', () => {
  test('converts standard HTML with paragraphs, headings, and lists cleanly', () => {
    const html = `
      <div>
        <h2>About the Role</h2>
        <p>Build <strong>distributed</strong> systems &amp; AI tools.</p>
        <ul><li>5+ years Python</li><li>Experience with Kubernetes</li></ul>
      </div>
    `;
    const text = htmlToCleanText(html);
    assert.ok(text.includes('About the Role'));
    assert.ok(text.includes('Build distributed systems & AI tools.'));
    assert.ok(text.includes('- 5+ years Python'));
    assert.ok(text.includes('- Experience with Kubernetes'));
  });

  test('decodes double-encoded Greenhouse HTML payloads cleanly', () => {
    const encoded = '&lt;div class=&quot;content-intro&quot;&gt;&lt;p&gt;Salary: &pound;90k&ndash;&pound;120k&lt;/p&gt;&lt;ul&gt;&lt;li&gt;Rust&lt;/li&gt;&lt;/ul&gt;&lt;/div&gt;';
    const text = htmlToCleanText(encoded);
    assert.ok(text.includes('Salary: £90k–£120k'));
    assert.ok(text.includes('- Rust'));
    assert.ok(!text.includes('<p>'));
    assert.ok(!text.includes('&lt;'));
  });

  test('strips script, style, noscript, and svg content completely', () => {
    const html = '<style>.x{color:red}</style><script>alert(1)</script><svg><text>icon</text></svg><p>Real content</p>';
    const text = htmlToCleanText(html);
    assert.equal(text, 'Real content');
  });

  test('separates table cells so numbers do not concatenate', () => {
    const html = '<table><tr><th>Zone</th><th>Range</th></tr><tr><td>SF</td><td>$180,000 - $240,000</td></tr></table>';
    const text = htmlToCleanText(html);
    assert.ok(text.includes('Zone | Range'));
    assert.ok(text.includes('SF | $180,000 - $240,000'));
  });

  test('handles plain text, entities, truncation, and empty values', () => {
    assert.equal(htmlToCleanText(null), null);
    assert.equal(htmlToCleanText('   '), null);
    assert.equal(htmlToCleanText('R&amp;D Engineer &mdash; AI'), 'R&D Engineer — AI');
    assert.equal(decodeHtmlEntities('A &amp; B &lt;3'), 'A & B <3');
    const truncated = htmlToCleanText('<p>Hello world this is a long sentence</p>', { maxLength: 12 });
    assert.equal(truncated.length <= 12, true);
    assert.ok(truncated.endsWith('…'));
  });
});

describe('enrichment — seniority classification', () => {
  test('classifies every seniority tier accurately with proper precedence', () => {
    assert.equal(classifySeniority('Chief Technology Officer'), 'exec');
    assert.equal(classifySeniority('VP of Engineering'), 'vp');
    assert.equal(classifySeniority('SVP, Product'), 'vp');
    assert.equal(classifySeniority('Senior Director of AI Infrastructure'), 'director');
    assert.equal(classifySeniority('Head of Security'), 'director');
    assert.equal(classifySeniority('Engineering Manager, Core Systems'), 'manager');
    assert.equal(classifySeniority('Principal Research Scientist'), 'principal');
    assert.equal(classifySeniority('Distinguished Engineer'), 'principal');
    assert.equal(classifySeniority('Staff Software Engineer'), 'staff');
    assert.equal(classifySeniority('Senior Staff ML Engineer'), 'staff');
    assert.equal(classifySeniority('Senior Backend Engineer'), 'senior');
    assert.equal(classifySeniority('Sr. Frontend Developer'), 'senior');
    assert.equal(classifySeniority('Founding Full-Stack Engineer'), 'senior');
    assert.equal(classifySeniority('Software Engineer III'), 'senior');
    assert.equal(classifySeniority('Software Engineer'), 'mid');
    assert.equal(classifySeniority('Product Manager'), 'mid');
    assert.equal(classifySeniority('Junior Software Engineer'), 'entry');
    assert.equal(classifySeniority('New Grad Software Engineer'), 'entry');
    assert.equal(classifySeniority('Software Engineer I'), 'entry');
    assert.equal(classifySeniority('Software Engineering Intern'), 'intern');
    assert.equal(classifySeniority('Product Manager Intern'), 'intern');
    assert.equal(classifySeniority('Office Barista'), 'unknown');
    assert.equal(classifySeniority(''), 'unknown');
  });
});

describe('enrichment — workplace & employment type classification', () => {
  test('prioritizes native ATS workplaceType and isRemote flag', () => {
    assert.equal(classifyWorkplaceType({ nativeWorkplace: 'Remote' }), 'remote');
    assert.equal(classifyWorkplaceType({ nativeWorkplace: 'Hybrid' }), 'hybrid');
    assert.equal(classifyWorkplaceType({ nativeWorkplace: 'OnSite' }), 'onsite');
    assert.equal(classifyWorkplaceType({ isRemote: true, location: 'San Francisco, CA' }), 'remote');
    assert.equal(classifyWorkplaceType({ isRemote: false, location: 'San Francisco, CA' }), 'onsite');
  });

  test('falls back to location, title, and description signals', () => {
    assert.equal(classifyWorkplaceType({ location: 'Remote - United States' }), 'remote');
    assert.equal(classifyWorkplaceType({ location: 'New York, NY (Hybrid)' }), 'hybrid');
    assert.equal(classifyWorkplaceType({ title: 'Engineer (On-site)' }), 'onsite');
    assert.equal(
      classifyWorkplaceType({ descriptionText: 'This is a 100% remote position across North America.' }),
      'remote'
    );
    assert.equal(
      classifyWorkplaceType({ descriptionText: 'We follow a hybrid model with 3 days a week in the office.' }),
      'hybrid'
    );
    assert.equal(classifyWorkplaceType({ location: 'London, UK' }), 'unknown');
  });

  test('classifies employment type from native ATS fields and titles', () => {
    assert.equal(classifyEmploymentType({ nativeType: 'FullTime' }), 'full_time');
    assert.equal(classifyEmploymentType({ nativeType: 'Full-time' }), 'full_time');
    assert.equal(classifyEmploymentType({ nativeType: 'PartTime' }), 'part_time');
    assert.equal(classifyEmploymentType({ nativeType: 'Contract' }), 'contract');
    assert.equal(classifyEmploymentType({ nativeType: 'Intern' }), 'intern');
    assert.equal(classifyEmploymentType({ title: 'ML Research Intern (Summer 2026)' }), 'intern');
    assert.equal(classifyEmploymentType({ title: 'Contract Security Engineer' }), 'contract');
    assert.equal(classifyEmploymentType({ title: 'Software Engineer' }), 'unknown');
  });
});

describe('enrichment — tech stack tag detection', () => {
  test('detects canonical tech tags cleanly', () => {
    const tags = extractTechTags({
      title: 'Senior ML Infrastructure Engineer (PyTorch / Kubernetes)',
      department: 'AI Platform',
      descriptionText:
        'Work with Python, Rust, Go, C++, TypeScript, React, PostgreSQL, ClickHouse, Kafka, CUDA, LLM serving, RAG pipelines, AI agents, Docker, Terraform, and AWS.'
    });
    for (const expected of [
      'python',
      'rust',
      'go',
      'c++',
      'typescript',
      'react',
      'sql',
      'postgres',
      'clickhouse',
      'kafka',
      'cuda',
      'llm',
      'rag',
      'ai-agents',
      'docker',
      'kubernetes',
      'terraform',
      'aws',
      'pytorch'
    ]) {
      assert.ok(tags.includes(expected), `expected techTag "${expected}" in [${tags.join(', ')}]`);
    }
  });

  test('avoids false positives on English words ("go", "javascript" vs "java", "rust belt")', () => {
    const tags = extractTechTags({
      title: 'Account Executive',
      descriptionText:
        'Help customers go faster, going from idea to launch in the rust belt with JavaScript demos.'
    });
    assert.ok(!tags.includes('go'), 'must not match lowercase English "go"');
    assert.ok(!tags.includes('rust'), 'must not match "rust belt"');
    assert.ok(!tags.includes('java'), 'must not match "JavaScript" as "java"');
    assert.ok(tags.includes('javascript'));
  });
});

describe('schema — JobRecordSchema strict validation', () => {
  const validRecord = {
    id: 'ashby:linear:abc-123',
    ats: 'ashby',
    companySlug: 'linear',
    companyName: 'Linear',
    companyCategory: 'devtools',
    title: 'Senior Product Engineer',
    department: 'Engineering',
    team: 'Core',
    location: 'Remote - US / Europe',
    locations: ['Remote - US / Europe'],
    workplaceType: 'remote',
    employmentType: 'full_time',
    seniority: 'senior',
    salaryMin: 185000,
    salaryMax: 230000,
    salaryCurrency: 'USD',
    salaryInterval: 'year',
    salaryRaw: '$185K – $230K',
    hasEquity: true,
    techTags: ['typescript', 'react', 'node'],
    descriptionText: 'Build Linear.',
    applyUrl: 'https://jobs.ashbyhq.com/linear/abc-123/application',
    jobUrl: 'https://jobs.ashbyhq.com/linear/abc-123',
    publishedAtIso: '2026-12-01T12:00:00.000Z',
    updatedAtIso: '2026-12-10T12:00:00.000Z'
  };

  test('accepts a valid canonical JobRecord', () => {
    assert.deepEqual(validateJobRecord(validRecord), validRecord);
    assert.equal(describeJobRecordError(validRecord), null);
  });

  test('rejects unknown extra fields (.strict())', () => {
    const bad = { ...validRecord, extraField: 'oops' };
    assert.equal(validateJobRecord(bad), null);
    assert.ok(describeJobRecordError(bad).includes('Unrecognized'));
  });

  test('rejects inverted salary range and missing currency', () => {
    const inverted = { ...validRecord, salaryMin: 250000, salaryMax: 180000 };
    assert.equal(JobRecordSchema.safeParse(inverted).success, false);
    assert.ok(describeJobRecordError(inverted).includes('salaryMax'));

    const noCur = { ...validRecord, salaryCurrency: null };
    assert.equal(JobRecordSchema.safeParse(noCur).success, false);
    assert.ok(describeJobRecordError(noCur).includes('salaryCurrency'));
  });

  test('rejects duplicate locations, duplicate techTags, non-http URLs, and non-UTC timestamps', () => {
    assert.equal(validateJobRecord({ ...validRecord, locations: ['NYC', 'NYC'] }), null);
    assert.equal(validateJobRecord({ ...validRecord, techTags: ['rust', 'rust'] }), null);
    assert.equal(validateJobRecord({ ...validRecord, techTags: ['Rust'] }), null);
    assert.equal(validateJobRecord({ ...validRecord, jobUrl: 'javascript:alert(1)' }), null);
    assert.equal(validateJobRecord({ ...validRecord, publishedAtIso: '2026-12-01' }), null);
  });
});
