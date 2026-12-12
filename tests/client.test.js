import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import {
  AtsClient,
  AtsHttpError,
  buildBoardUrl,
  createCircuitBreaker,
  mapWithConcurrency,
  parseBoardRef
} from '../src/lib/ats-client.js';
import { createMemoryGovernor } from '../src/lib/memory-governor.js';
import { createSafeLogger, normalizeLogger, silentLogger } from '../src/utils/logger.js';

describe('ats-client — board reference & URL parsing', () => {
  test('parses explicit ats:slug shorthands and aliases', () => {
    assert.deepEqual(parseBoardRef('greenhouse:anthropic'), {
      ats: 'greenhouse',
      slug: 'anthropic',
      jobId: null,
      region: 'us'
    });
    assert.deepEqual(parseBoardRef('gh:stripe:12345'), {
      ats: 'greenhouse',
      slug: 'stripe',
      jobId: '12345',
      region: 'us'
    });
    assert.deepEqual(parseBoardRef('lever:netflix'), {
      ats: 'lever',
      slug: 'netflix',
      jobId: null,
      region: 'us'
    });
    assert.deepEqual(parseBoardRef('ashby:linear'), {
      ats: 'ashby',
      slug: 'linear',
      jobId: null,
      region: 'us'
    });
    assert.deepEqual(parseBoardRef('ab:openai'), {
      ats: 'ashby',
      slug: 'openai',
      jobId: null,
      region: 'us'
    });
  });

  test('parses all Greenhouse web, embed, and API URL variants', () => {
    assert.deepEqual(parseBoardRef('https://boards.greenhouse.io/anthropic'), {
      ats: 'greenhouse',
      slug: 'anthropic',
      jobId: null,
      region: 'us'
    });
    assert.deepEqual(parseBoardRef('https://job-boards.greenhouse.io/stripe/jobs/7123456'), {
      ats: 'greenhouse',
      slug: 'stripe',
      jobId: '7123456',
      region: 'us'
    });
    assert.deepEqual(parseBoardRef('https://boards.greenhouse.io/embed/job_board?for=figma&gh_jid=999'), {
      ats: 'greenhouse',
      slug: 'figma',
      jobId: '999',
      region: 'us'
    });
    assert.deepEqual(parseBoardRef('https://boards-api.greenhouse.io/v1/boards/cloudflare/jobs?content=true'), {
      ats: 'greenhouse',
      slug: 'cloudflare',
      jobId: null,
      region: 'us'
    });
    assert.deepEqual(parseBoardRef('boards.greenhouse.io/databricks'), {
      ats: 'greenhouse',
      slug: 'databricks',
      jobId: null,
      region: 'us'
    });
  });

  test('parses Lever US/EU web and API URLs', () => {
    assert.deepEqual(parseBoardRef('https://jobs.lever.co/netflix'), {
      ats: 'lever',
      slug: 'netflix',
      jobId: null,
      region: 'us'
    });
    assert.deepEqual(parseBoardRef('https://jobs.eu.lever.co/mistral'), {
      ats: 'lever',
      slug: 'mistral',
      jobId: null,
      region: 'eu'
    });
    assert.deepEqual(parseBoardRef('https://api.lever.co/v0/postings/palantir?mode=json'), {
      ats: 'lever',
      slug: 'palantir',
      jobId: null,
      region: 'us'
    });
  });

  test('parses Ashby web and API URLs', () => {
    assert.deepEqual(parseBoardRef('https://jobs.ashbyhq.com/linear/job-uuid-123'), {
      ats: 'ashby',
      slug: 'linear',
      jobId: 'job-uuid-123',
      region: 'us'
    });
    assert.deepEqual(parseBoardRef('https://api.ashbyhq.com/posting-api/job-board/openai?includeCompensation=true'), {
      ats: 'ashby',
      slug: 'openai',
      jobId: null,
      region: 'us'
    });
  });

  test('parses descriptor objects and returns null for bare names or unsupported URLs', () => {
    assert.deepEqual(parseBoardRef({ ats: 'ashby', slug: 'ramp', name: 'Ramp', category: 'fintech' }), {
      ats: 'ashby',
      slug: 'ramp',
      jobId: null,
      region: 'us',
      name: 'Ramp',
      category: 'fintech'
    });
    assert.equal(parseBoardRef('anthropic'), null);
    assert.equal(parseBoardRef('https://example.com/careers'), null);
    assert.equal(parseBoardRef('unknown:foo'), null);
    assert.equal(parseBoardRef(''), null);
  });

  test('buildBoardUrl constructs canonical board URLs', () => {
    assert.equal(buildBoardUrl('greenhouse', 'anthropic'), 'https://boards.greenhouse.io/anthropic');
    assert.equal(buildBoardUrl('lever', 'netflix'), 'https://jobs.lever.co/netflix');
    assert.equal(buildBoardUrl('lever', 'acme', 'eu'), 'https://jobs.eu.lever.co/acme');
    assert.equal(buildBoardUrl('ashby', 'linear'), 'https://jobs.ashbyhq.com/linear');
    assert.equal(buildBoardUrl('other', 'x'), null);
  });
});

describe('ats-client — HTTP behavior, retries, and error handling', () => {
  const noSleep = async () => {};

  test('builds exact official API endpoints for Greenhouse, Lever, and Ashby', async () => {
    const requested = [];
    const client = new AtsClient({
      sleepFn: noSleep,
      fetchImpl: async (url) => {
        requested.push(url);
        return new Response(JSON.stringify({ jobs: [] }), { status: 200 });
      }
    });

    await client.fetchGreenhouseJobs('anthropic');
    await client.fetchGreenhouseJob('anthropic', '456789');
    await client.fetchLeverJobs('netflix');
    await client.fetchLeverJobs('acme', { region: 'eu' });
    await client.fetchAshbyJobs('linear');

    assert.equal(requested[0], 'https://boards-api.greenhouse.io/v1/boards/anthropic/jobs?content=true');
    assert.equal(requested[1], 'https://boards-api.greenhouse.io/v1/boards/anthropic/jobs/456789');
    assert.equal(requested[2], 'https://api.lever.co/v0/postings/netflix?mode=json');
    assert.equal(requested[3], 'https://api.eu.lever.co/v0/postings/acme?mode=json');
    assert.equal(requested[4], 'https://api.ashbyhq.com/posting-api/job-board/linear?includeCompensation=true');
  });

  test('returns null on 404 without retrying', async () => {
    let attempts = 0;
    const client = new AtsClient({
      maxRetries: 3,
      sleepFn: noSleep,
      fetchImpl: async () => {
        attempts += 1;
        return new Response('Not Found', { status: 404 });
      }
    });

    const res = await client.fetchGreenhouseJobs('nonexistent-board');
    assert.equal(res, null);
    assert.equal(attempts, 1);
  });

  test('throws immediately on 400/403 without retrying', async () => {
    let attempts = 0;
    const client = new AtsClient({
      maxRetries: 3,
      sleepFn: noSleep,
      fetchImpl: async () => {
        attempts += 1;
        return new Response('Bad Request', { status: 400 });
      }
    });

    await assert.rejects(
      () => client.fetchAshbyJobs('bad'),
      (err) => err instanceof AtsHttpError && err.status === 400 && err.retryable === false
    );
    assert.equal(attempts, 1);
  });

  test('retries 429 (honoring Retry-After) and 503 with backoff and succeeds', async () => {
    let attempts = 0;
    const sleeps = [];
    const client = new AtsClient({
      maxRetries: 3,
      sleepFn: async (ms) => sleeps.push(ms),
      fetchImpl: async () => {
        attempts += 1;
        if (attempts === 1) {
          return new Response('Too Many Requests', { status: 429, headers: { 'retry-after': '2' } });
        }
        if (attempts === 2) {
          return new Response('Service Unavailable', { status: 503 });
        }
        return new Response(JSON.stringify({ jobs: [{ id: 1 }] }), { status: 200 });
      }
    });

    const data = await client.fetchGreenhouseJobs('stripe');
    assert.deepEqual(data, { jobs: [{ id: 1 }] });
    assert.equal(attempts, 3);
    assert.equal(sleeps[0], 2000);
    assert.ok(sleeps[1] >= 500);
  });

  test('safe logger never crashes even when injected logger lacks .warning', async () => {
    const warnings = [];
    const consoleLikeLogger = {
      info() {},
      warn(msg) {
        warnings.push(msg);
      },
      error() {}
      // intentionally no `.warning`
    };
    let calls = 0;
    const client = new AtsClient({
      maxRetries: 1,
      sleepFn: noSleep,
      log: consoleLikeLogger,
      fetchImpl: async () => {
        calls += 1;
        if (calls === 1) return new Response('err', { status: 502 });
        return new Response(JSON.stringify({ jobs: [] }), { status: 200 });
      }
    });
    const res = await client.fetchAshbyJobs('linear');
    assert.deepEqual(res, { jobs: [] });
    assert.equal(warnings.length, 1);
  });
});

describe('concurrency, circuit breaker, memory governor, and logger', () => {
  test('mapWithConcurrency enforces concurrency limit and preserves order', async () => {
    let active = 0;
    let peak = 0;
    const out = await mapWithConcurrency([1, 2, 3, 4, 5, 6, 7], 3, async (x) => {
      active += 1;
      peak = Math.max(peak, active);
      await new Promise((r) => setTimeout(r, 5));
      active -= 1;
      return x * 10;
    });
    assert.deepEqual(out, [10, 20, 30, 40, 50, 60, 70]);
    assert.ok(peak <= 3);
  });

  test('createCircuitBreaker resets on success and trips on consecutive errors', () => {
    const breaker = createCircuitBreaker(3);
    breaker.recordError();
    breaker.recordError();
    assert.equal(breaker.shouldStop(), false);
    breaker.recordSuccess();
    assert.equal(breaker.consecutiveErrors, 0);
    breaker.recordError();
    breaker.recordError();
    breaker.recordError();
    assert.equal(breaker.shouldStop(), true);
    assert.equal(breaker.getStopReason(), 'circuit_breaker_network_errors');
  });

  test('createMemoryGovernor triggers GC above soft limit and backs off when heap stays live', () => {
    let clock = 1000;
    let gcCalls = 0;
    let heapTotal = 40 * 1024 * 1024;
    let heapUsed = 20 * 1024 * 1024;

    const gov = createMemoryGovernor({
      softLimitMb: 64,
      minIntervalMs: 100,
      maxBackoffMs: 800,
      now: () => clock,
      gc: () => {
        gcCalls += 1;
      },
      readMemory: () => ({ heapTotal, heapUsed })
    });

    // Under limit -> no GC
    assert.equal(gov.collect(), false);
    assert.equal(gcCalls, 0);

    // Over limit, live data stays over limit -> GC triggers and backs off (200ms)
    heapTotal = 80 * 1024 * 1024;
    heapUsed = 70 * 1024 * 1024;
    assert.equal(gov.collect(), true);
    assert.equal(gcCalls, 1);

    clock += 150;
    assert.equal(gov.collect(), false); // backed off to 200ms
    clock += 60;
    assert.equal(gov.collect(), true);
    assert.equal(gcCalls, 2);
  });

  test('normalizeLogger / createSafeLogger / silentLogger always expose all 5 methods', () => {
    const wrapped = normalizeLogger({ log() {} });
    assert.equal(typeof wrapped.info, 'function');
    assert.equal(typeof wrapped.warn, 'function');
    assert.equal(typeof wrapped.warning, 'function');
    assert.equal(typeof wrapped.error, 'function');
    assert.equal(typeof wrapped.debug, 'function');

    const fallback = createSafeLogger(null);
    assert.equal(typeof fallback.warning, 'function');

    // silentLogger is frozen and never throws
    assert.equal(Object.isFrozen(silentLogger), true);
    silentLogger.warning('ignored');
    silentLogger.info('ignored');
  });
});
