/**
 * Pure stateless HTTP client for official public ATS JSON Job Board APIs:
 *  - Greenhouse: `https://boards-api.greenhouse.io/v1/boards/{token}/jobs?content=true`
 *  - Lever:      `https://api.lever.co/v0/postings/{slug}?mode=json`
 *  - Ashby:      `https://api.ashbyhq.com/posting-api/job-board/{slug}?includeCompensation=true`
 *
 * Zero API key, zero headless browser, bounded concurrency, polite retry/backoff on
 * 429/5xx (never retrying 400/404), circuit breaker, and safe logger adapter.
 */

import { ATS_PLATFORMS } from '../schemas/job-schema.js';
import { normalizeLogger, silentLogger } from '../utils/logger.js';

export const GREENHOUSE_API_BASE = 'https://boards-api.greenhouse.io/v1/boards';
export const LEVER_API_BASE = 'https://api.lever.co/v0/postings';
export const LEVER_EU_API_BASE = 'https://api.eu.lever.co/v0/postings';
export const ASHBY_API_BASE = 'https://api.ashbyhq.com/posting-api/job-board';

export const DEFAULT_CONCURRENCY = 6;
export const MAX_CONCURRENCY = 20;
export const DEFAULT_TIMEOUT_MS = 15_000;
export const DEFAULT_MAX_RETRIES = 2;
export const MAX_CONSECUTIVE_NETWORK_ERRORS = 5;

const DEFAULT_USER_AGENT =
  'ats-jobs-mcp/1.0 (+https://github.com/buffq/ats-jobs-mcp)';

const ATS_PREFIX_ALIASES = {
  greenhouse: 'greenhouse',
  gh: 'greenhouse',
  lever: 'lever',
  lv: 'lever',
  ashby: 'ashby',
  ashbyhq: 'ashby',
  ab: 'ashby'
};

/**
 * Build the public web job board URL for a given ATS and company slug.
 *
 * @param {'greenhouse'|'lever'|'ashby'} ats
 * @param {string} slug
 * @param {'us'|'eu'} [region='us']
 */
export function buildBoardUrl(ats, slug, region = 'us') {
  const safeSlug = encodeURIComponent(slug);
  if (ats === 'greenhouse') return `https://boards.greenhouse.io/${safeSlug}`;
  if (ats === 'lever') {
    return region === 'eu'
      ? `https://jobs.eu.lever.co/${safeSlug}`
      : `https://jobs.lever.co/${safeSlug}`;
  }
  if (ats === 'ashby') return `https://jobs.ashbyhq.com/${safeSlug}`;
  return null;
}

/**
 * Parse an explicit ATS board reference string, URL, or descriptor object into
 * `{ ats, slug, jobId?, region? }`.
 *
 * Supported formats:
 *  - `greenhouse:anthropic`, `gh:stripe`, `lever:netflix`, `ashby:linear`
 *  - `https://boards.greenhouse.io/{token}` (or `/jobs/{id}`, or `/embed/job_board?for={token}`)
 *  - `https://job-boards.greenhouse.io/{token}` / `https://job-boards.eu.greenhouse.io/{token}`
 *  - `https://boards-api.greenhouse.io/v1/boards/{token}/jobs`
 *  - `https://jobs.lever.co/{slug}` / `https://jobs.eu.lever.co/{slug}` / `https://api.lever.co/v0/postings/{slug}`
 *  - `https://jobs.ashbyhq.com/{slug}` / `https://api.ashbyhq.com/posting-api/job-board/{slug}`
 *
 * Returns `null` for bare company names/slugs (caller can resolve those via the company catalog).
 *
 * @param {string | object} raw
 * @returns {{ ats: 'greenhouse'|'lever'|'ashby', slug: string, jobId?: string | null, region?: 'us'|'eu', name?: string, category?: string | null } | null}
 */
export function parseBoardRef(raw) {
  if (!raw) return null;

  if (typeof raw === 'object' && !Array.isArray(raw)) {
    const ats = ATS_PREFIX_ALIASES[String(raw.ats || '').trim().toLowerCase()];
    const slug = String(raw.slug || raw.companySlug || '').trim();
    if (!ats || !slug) return null;
    return {
      ats,
      slug,
      jobId: raw.jobId ? String(raw.jobId).trim() : null,
      region: raw.region === 'eu' ? 'eu' : 'us',
      ...(raw.name ? { name: String(raw.name).trim() } : {}),
      ...(raw.category !== undefined ? { category: raw.category } : {})
    };
  }

  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;

  // 1. Explicit `ats:slug` shorthand (e.g. `greenhouse:stripe`, `lever:netflix`, `ashby:linear`)
  const prefixMatch = trimmed.match(/^([a-z]+):([a-zA-Z0-9._-]+)(?::([a-zA-Z0-9._-]+))?$/i);
  if (prefixMatch && !/^https?$/i.test(prefixMatch[1])) {
    const ats = ATS_PREFIX_ALIASES[prefixMatch[1].toLowerCase()];
    if (ats) {
      return {
        ats,
        slug: prefixMatch[2],
        jobId: prefixMatch[3] || null,
        region: 'us'
      };
    }
    return null;
  }

  // 2. Full URL (or schemeless host URL like `boards.greenhouse.io/stripe`)
  const maybeUrl = /^https?:\/\//i.test(trimmed)
    ? trimmed
    : /^(?:boards|job-boards(?:\.eu)?|boards-api)\.greenhouse\.io\/|^(?:jobs|api)(?:\.eu)?\.lever\.co\/|^(?:jobs|api)\.ashbyhq\.com\//i.test(
          trimmed
        )
      ? `https://${trimmed}`
      : null;

  if (!maybeUrl) return null;

  let parsed;
  try {
    parsed = new URL(maybeUrl);
  } catch {
    return null;
  }

  const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
  const segs = parsed.pathname.split('/').filter(Boolean).map((s) => decodeURIComponent(s));

  // Greenhouse
  if (
    host === 'boards.greenhouse.io' ||
    host === 'job-boards.greenhouse.io' ||
    host === 'job-boards.eu.greenhouse.io'
  ) {
    // Handle embed URL: /embed/job_board?for=stripe
    if (segs[0] === 'embed' && parsed.searchParams.get('for')) {
      const token = parsed.searchParams.get('for').trim();
      const jobId = parsed.searchParams.get('gh_jid')?.trim() || null;
      return token ? { ats: 'greenhouse', slug: token, jobId, region: 'us' } : null;
    }
    if (segs.length >= 1) {
      const slug = segs[0];
      const jobId = segs[1] === 'jobs' && segs[2] ? segs[2] : parsed.searchParams.get('gh_jid')?.trim() || null;
      return { ats: 'greenhouse', slug, jobId, region: 'us' };
    }
    return null;
  }

  if (host === 'boards-api.greenhouse.io') {
    // /v1/boards/{token}/jobs or /v1/boards/{token}/jobs/{id}
    const boardsIdx = segs.indexOf('boards');
    if (boardsIdx !== -1 && segs[boardsIdx + 1]) {
      const slug = segs[boardsIdx + 1];
      const jobId = segs[boardsIdx + 2] === 'jobs' && segs[boardsIdx + 3] ? segs[boardsIdx + 3] : null;
      return { ats: 'greenhouse', slug, jobId, region: 'us' };
    }
    return null;
  }

  // Lever
  if (host === 'jobs.lever.co' || host === 'jobs.eu.lever.co') {
    if (segs.length >= 1) {
      return {
        ats: 'lever',
        slug: segs[0],
        jobId: segs[1] || null,
        region: host.includes('.eu.') ? 'eu' : 'us'
      };
    }
    return null;
  }

  if (host === 'api.lever.co' || host === 'api.eu.lever.co') {
    const postingsIdx = segs.indexOf('postings');
    if (postingsIdx !== -1 && segs[postingsIdx + 1]) {
      return {
        ats: 'lever',
        slug: segs[postingsIdx + 1],
        jobId: segs[postingsIdx + 2] || null,
        region: host.includes('.eu.') ? 'eu' : 'us'
      };
    }
    return null;
  }

  // Ashby
  if (host === 'jobs.ashbyhq.com') {
    if (segs.length >= 1) {
      return {
        ats: 'ashby',
        slug: segs[0],
        jobId: segs[1] || null,
        region: 'us'
      };
    }
    return null;
  }

  if (host === 'api.ashbyhq.com') {
    const jbIdx = segs.indexOf('job-board');
    if (jbIdx !== -1 && segs[jbIdx + 1]) {
      return {
        ats: 'ashby',
        slug: segs[jbIdx + 1],
        jobId: null,
        region: 'us'
      };
    }
    return null;
  }

  return null;
}

/**
 * Run an async worker function across `items` with bounded concurrency.
 * Preserves result ordering matching `items`.
 *
 * @template T, R
 * @param {T[]} items
 * @param {number} concurrency
 * @param {(item: T, index: number) => Promise<R>} worker
 * @param {{ shouldStop?: () => boolean }} [options]
 * @returns {Promise<R[]>}
 */
export async function mapWithConcurrency(items, concurrency, worker, { shouldStop } = {}) {
  const list = Array.isArray(items) ? items : [];
  if (list.length === 0) return [];
  const limit = Math.max(1, Math.min(list.length, Math.floor(concurrency) || 1));
  const results = new Array(list.length);
  let cursor = 0;

  const runWorker = async () => {
    while (true) {
      if (shouldStop && shouldStop()) return;
      const idx = cursor;
      cursor += 1;
      if (idx >= list.length) return;
      results[idx] = await worker(list[idx], idx);
    }
  };

  await Promise.all(Array.from({ length: limit }, () => runWorker()));
  return results;
}

/**
 * Lightweight network circuit breaker.
 * Trips after `maxConsecutiveErrors` consecutive transient/network failures.
 *
 * @param {number} [maxConsecutiveErrors=5]
 */
export function createCircuitBreaker(maxConsecutiveErrors = MAX_CONSECUTIVE_NETWORK_ERRORS) {
  const threshold = Math.max(1, Math.floor(Number(maxConsecutiveErrors) || MAX_CONSECUTIVE_NETWORK_ERRORS));
  return {
    consecutiveErrors: 0,
    totalErrors: 0,
    tripped: false,
    recordSuccess() {
      this.consecutiveErrors = 0;
    },
    recordError() {
      this.consecutiveErrors += 1;
      this.totalErrors += 1;
      if (this.consecutiveErrors >= threshold) {
        this.tripped = true;
      }
    },
    shouldStop() {
      return this.tripped;
    },
    getStopReason() {
      return this.tripped ? 'circuit_breaker_network_errors' : null;
    }
  };
}

const defaultSleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export class AtsHttpError extends Error {
  constructor(message, { status, url, retryable = false } = {}) {
    super(message);
    this.name = 'AtsHttpError';
    this.status = status ?? null;
    this.url = url ?? null;
    this.retryable = retryable;
  }
}

export class AtsClient {
  /**
   * @param {object} [options]
   * @param {typeof fetch} [options.fetchImpl]
   * @param {number} [options.timeoutMs=15000]
   * @param {number} [options.maxRetries=2]
   * @param {number} [options.requestDelayMs=0]
   * @param {number} [options.concurrency=6]
   * @param {(ms: number) => Promise<void>} [options.sleepFn]
   * @param {object} [options.log]
   */
  constructor(options = {}) {
    this.fetchImpl = options.fetchImpl ?? globalThis.fetch;
    this.timeoutMs = Math.max(500, Number(options.timeoutMs ?? DEFAULT_TIMEOUT_MS));
    this.maxRetries = Math.max(0, Math.min(5, Number(options.maxRetries ?? DEFAULT_MAX_RETRIES)));
    this.requestDelayMs = Math.max(0, Number(options.requestDelayMs ?? 0));
    this.concurrency = Math.max(1, Math.min(MAX_CONCURRENCY, Number(options.concurrency ?? DEFAULT_CONCURRENCY)));
    this._sleep = options.sleepFn ?? defaultSleep;
    this.log = normalizeLogger(options.log ?? silentLogger);
    this._lastRequestAt = 0;
  }

  async _throttle() {
    if (this.requestDelayMs <= 0) return;
    const now = Date.now();
    const elapsed = now - this._lastRequestAt;
    if (elapsed < this.requestDelayMs) {
      await this._sleep(this.requestDelayMs - elapsed);
    }
    this._lastRequestAt = Date.now();
  }

  /**
   * Execute a JSON GET request with polite retry/backoff on 429/5xx and network failures.
   * Never retries 400/401/403/404. Returns `null` on 404 when `allowNotFound` is true.
   *
   * @param {string} urlString
   * @param {{ allowNotFound?: boolean }} [options]
   */
  async getJson(urlString, { allowNotFound = true } = {}) {
    let lastErr = null;
    for (let attempt = 0; attempt <= this.maxRetries; attempt += 1) {
      await this._throttle();
      try {
        const res = await this.fetchImpl(urlString, {
          method: 'GET',
          headers: {
            Accept: 'application/json',
            'Accept-Language': 'en-US,en;q=0.9',
            'User-Agent': DEFAULT_USER_AGENT
          },
          signal: AbortSignal.timeout(this.timeoutMs)
        });

        if (res.status === 404 && allowNotFound) {
          return null;
        }

        // Never retry non-429 4xx client errors (400, 401, 403, 404, 422)
        if (res.status >= 400 && res.status < 500 && res.status !== 429) {
          throw new AtsHttpError(`ATS API HTTP ${res.status} on ${urlString}`, {
            status: res.status,
            url: urlString,
            retryable: false
          });
        }

        if (res.status === 429 || res.status >= 500) {
          const retryAfterRaw = res.headers?.get?.('retry-after');
          const retryAfterSec = retryAfterRaw ? Number(retryAfterRaw) : 0;
          const backoffMs =
            Number.isFinite(retryAfterSec) && retryAfterSec > 0
              ? Math.min(10_000, retryAfterSec * 1000)
              : Math.min(8_000, 500 * 2 ** attempt);
          lastErr = new AtsHttpError(`ATS API HTTP ${res.status} on ${urlString}`, {
            status: res.status,
            url: urlString,
            retryable: true
          });
          if (attempt < this.maxRetries) {
            this.log.warning(
              `[ats-jobs-mcp] HTTP ${res.status} on ${urlString}; retrying in ${backoffMs}ms (attempt ${attempt + 1}/${this.maxRetries})`
            );
            await this._sleep(backoffMs);
            continue;
          }
          throw lastErr;
        }

        return await res.json();
      } catch (err) {
        if (err instanceof AtsHttpError && !err.retryable) {
          throw err;
        }
        lastErr = err;
        if (attempt < this.maxRetries) {
          const backoffMs = Math.min(6_000, 400 * 2 ** attempt);
          this.log.warning(
            `[ats-jobs-mcp] transient error on ${urlString}: ${err?.message || err}; retrying in ${backoffMs}ms`
          );
          await this._sleep(backoffMs);
          continue;
        }
        throw lastErr;
      }
    }
    throw lastErr;
  }

  /**
   * Fetch all open jobs from a Greenhouse board.
   * `GET https://boards-api.greenhouse.io/v1/boards/{token}/jobs?content=true`
   */
  async fetchGreenhouseJobs(token, { content = true } = {}) {
    const slug = encodeURIComponent(String(token).trim());
    const qs = content ? '?content=true' : '';
    return this.getJson(`${GREENHOUSE_API_BASE}/${slug}/jobs${qs}`, { allowNotFound: true });
  }

  /**
   * Fetch a single Greenhouse job detail by board token and numeric job ID.
   * `GET https://boards-api.greenhouse.io/v1/boards/{token}/jobs/{id}`
   */
  async fetchGreenhouseJob(token, jobId) {
    const slug = encodeURIComponent(String(token).trim());
    const id = encodeURIComponent(String(jobId).trim());
    return this.getJson(`${GREENHOUSE_API_BASE}/${slug}/jobs/${id}`, { allowNotFound: true });
  }

  /**
   * Fetch all open postings from a Lever company board.
   * `GET https://api.lever.co/v0/postings/{slug}?mode=json`
   */
  async fetchLeverJobs(slug, { region = 'us' } = {}) {
    const base = region === 'eu' ? LEVER_EU_API_BASE : LEVER_API_BASE;
    const encoded = encodeURIComponent(String(slug).trim());
    return this.getJson(`${base}/${encoded}?mode=json`, { allowNotFound: true });
  }

  /**
   * Fetch all open jobs from an Ashby job board.
   * `GET https://api.ashbyhq.com/posting-api/job-board/{slug}?includeCompensation=true`
   */
  async fetchAshbyJobs(slug, { includeCompensation = true } = {}) {
    const encoded = encodeURIComponent(String(slug).trim());
    const qs = includeCompensation ? '?includeCompensation=true' : '';
    return this.getJson(`${ASHBY_API_BASE}/${encoded}${qs}`, { allowNotFound: true });
  }

  /**
   * Fetch raw board payload for any supported ATS (`greenhouse`, `lever`, `ashby`).
   *
   * @param {{ ats: 'greenhouse'|'lever'|'ashby', slug: string, region?: 'us'|'eu', jobId?: string | null }} ref
   * @param {{ includeContent?: boolean, includeCompensation?: boolean }} [options]
   */
  async fetchBoardPayload(ref, { includeContent = true, includeCompensation = true } = {}) {
    if (!ref || !ATS_PLATFORMS.includes(ref.ats) || !ref.slug) {
      throw new Error(`Invalid ATS board reference: ${JSON.stringify(ref)}`);
    }
    const startedAt = Date.now();
    let payload = null;
    if (ref.ats === 'greenhouse') {
      if (ref.jobId) {
        const single = await this.fetchGreenhouseJob(ref.slug, ref.jobId);
        payload = single ? { jobs: [single] } : null;
      } else {
        payload = await this.fetchGreenhouseJobs(ref.slug, { content: includeContent });
      }
    } else if (ref.ats === 'lever') {
      payload = await this.fetchLeverJobs(ref.slug, { region: ref.region || 'us' });
    } else if (ref.ats === 'ashby') {
      payload = await this.fetchAshbyJobs(ref.slug, { includeCompensation });
    }
    return {
      found: payload !== null,
      ats: ref.ats,
      slug: ref.slug,
      payload,
      elapsedMs: Date.now() - startedAt
    };
  }
}
