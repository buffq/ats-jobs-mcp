/**
 * Unified job normalizers for Greenhouse, Lever, and Ashby public JSON Job Board APIs.
 *
 * Each parser transforms a raw ATS JSON posting into a canonical record conforming
 * strictly to {@link JobRecordSchema}.
 */

import { JobRecordSchema } from '../schemas/job-schema.js';
import { htmlToCleanText } from '../utils/html-to-text.js';
import {
  extractAshbyCompensation,
  extractGreenhouseCompensation,
  extractLeverCompensation
} from './compensation.js';
import {
  classifyEmploymentType,
  classifySeniority,
  classifyWorkplaceType,
  extractTechTags
} from './enrichment.js';

function cleanStr(value) {
  if (value === null || value === undefined) return null;
  const s = String(value).replace(/\s+/g, ' ').trim();
  return s || null;
}

function cleanUrl(value) {
  const s = cleanStr(value);
  if (!s) return null;
  try {
    const u = new URL(s);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
    return u.toString();
  } catch {
    return null;
  }
}

/**
 * Convert an ISO string, unix ms timestamp, or Date into a strict UTC ISO-8601 string or `null`.
 * @param {string | number | Date | null | undefined} value
 * @returns {string | null}
 */
export function toUtcIso(value) {
  if (value === null || value === undefined || value === '') return null;
  let d;
  if (typeof value === 'number') {
    if (!Number.isFinite(value) || value <= 0) return null;
    // Detect seconds vs milliseconds
    d = new Date(value < 1e12 ? value * 1000 : value);
  } else if (value instanceof Date) {
    d = value;
  } else {
    const s = String(value).trim();
    if (!s) return null;
    if (/^\d{10,13}$/.test(s)) {
      const n = Number(s);
      d = new Date(n < 1e12 ? n * 1000 : n);
    } else {
      d = new Date(s);
    }
  }
  if (Number.isNaN(d.getTime())) return null;
  return d.toISOString();
}

function dedupeStrings(items) {
  const seen = new Set();
  const out = [];
  for (const item of items) {
    const c = cleanStr(item);
    if (!c) continue;
    const key = c.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      out.push(c);
    }
  }
  return out;
}

function humanizeSlug(slug) {
  return String(slug || 'unknown')
    .replace(/[-_]+/g, ' ')
    .replace(/\b\w/g, (ch) => ch.toUpperCase())
    .trim();
}

function resolveCompanyMeta(ats, meta = {}) {
  const companySlug = cleanStr(meta.slug || meta.companySlug) || 'unknown';
  const companyName = cleanStr(meta.name || meta.companyName) || humanizeSlug(companySlug);
  const companyCategory = cleanStr(meta.category || meta.companyCategory)?.toLowerCase() || null;
  return { ats, companySlug, companyName, companyCategory };
}

/**
 * Parse one Greenhouse job object from `boards-api.greenhouse.io/v1/boards/{token}/jobs?content=true`.
 *
 * @param {object} rawJob
 * @param {{ slug?: string, name?: string, category?: string | null }} [companyMeta]
 */
export function parseGreenhouseJob(rawJob, companyMeta = {}) {
  if (!rawJob || typeof rawJob !== 'object') return null;
  const { companySlug, companyName, companyCategory } = resolveCompanyMeta('greenhouse', companyMeta);

  const nativeId = cleanStr(rawJob.id ?? rawJob.internal_job_id);
  const title = cleanStr(rawJob.title);
  if (!nativeId || !title) return null;

  const jobUrl =
    cleanUrl(rawJob.absolute_url) ||
    `https://boards.greenhouse.io/${encodeURIComponent(companySlug)}/jobs/${encodeURIComponent(nativeId)}`;
  const applyUrl = cleanUrl(rawJob.apply_url) || `${jobUrl.replace(/#.*$/, '')}#app`;

  // Departments & offices
  const departments = Array.isArray(rawJob.departments)
    ? rawJob.departments.map((d) => cleanStr(d?.name)).filter(Boolean)
    : [];
  const department = departments[0] || null;
  const team = departments[1] || null;

  const primaryLocation = cleanStr(rawJob.location?.name);
  const officeNames = Array.isArray(rawJob.offices)
    ? rawJob.offices.map((o) => cleanStr(o?.name || o?.location)).filter(Boolean)
    : [];
  const locations = dedupeStrings([primaryLocation, ...officeNames]);
  const location = locations[0] || null;

  // Check Greenhouse custom metadata for employment type & workplace type
  let metaEmployment = null;
  let metaWorkplace = null;
  if (Array.isArray(rawJob.metadata)) {
    for (const m of rawJob.metadata) {
      const mName = String(m?.name || '').toLowerCase();
      const mVal = typeof m?.value === 'string' ? m.value : Array.isArray(m?.value) ? m.value.join(', ') : null;
      if (!mVal) continue;
      if (!metaEmployment && /employment|commitment|job\s*type|time\s*type/.test(mName)) {
        metaEmployment = mVal;
      }
      if (!metaWorkplace && /workplace|remote|location\s*type|work\s*model|work\s*arrangement/.test(mName)) {
        metaWorkplace = mVal;
      }
    }
  }

  const descriptionText = htmlToCleanText(rawJob.content);
  const comp = extractGreenhouseCompensation(rawJob, descriptionText);
  const workplaceType = classifyWorkplaceType({
    nativeWorkplace: metaWorkplace,
    location,
    locations,
    title,
    descriptionText
  });
  const employmentType = classifyEmploymentType({ nativeType: metaEmployment, title });
  const seniority = classifySeniority(title);
  const techTags = extractTechTags({ title, department, descriptionText });

  const publishedAtIso = toUtcIso(rawJob.first_published || rawJob.created_at || rawJob.updated_at);
  const updatedAtIso = toUtcIso(rawJob.updated_at || rawJob.first_published);

  const record = {
    id: `greenhouse:${companySlug}:${nativeId}`,
    ats: 'greenhouse',
    companySlug,
    companyName,
    companyCategory,
    title,
    department,
    team,
    location,
    locations,
    workplaceType,
    employmentType,
    seniority,
    salaryMin: comp.salaryMin,
    salaryMax: comp.salaryMax,
    salaryCurrency: comp.salaryCurrency,
    salaryInterval: comp.salaryInterval,
    salaryRaw: comp.salaryRaw,
    hasEquity: comp.hasEquity,
    techTags,
    descriptionText,
    applyUrl,
    jobUrl,
    publishedAtIso,
    updatedAtIso
  };

  const parsed = JobRecordSchema.safeParse(record);
  return parsed.success ? parsed.data : null;
}

/**
 * Parse a Greenhouse board response (`{ jobs: [...] }`) into validated JobRecords.
 */
export function parseGreenhouseBoard(payload, companyMeta = {}) {
  const jobs = Array.isArray(payload?.jobs) ? payload.jobs : Array.isArray(payload) ? payload : [];
  const results = [];
  for (const raw of jobs) {
    const parsed = parseGreenhouseJob(raw, companyMeta);
    if (parsed) results.push(parsed);
  }
  return results;
}

/**
 * Parse one Lever posting object from `api.lever.co/v0/postings/{slug}?mode=json`.
 *
 * @param {object} rawPosting
 * @param {{ slug?: string, name?: string, category?: string | null }} [companyMeta]
 */
export function parseLeverJob(rawPosting, companyMeta = {}) {
  if (!rawPosting || typeof rawPosting !== 'object') return null;
  const { companySlug, companyName, companyCategory } = resolveCompanyMeta('lever', companyMeta);

  const nativeId = cleanStr(rawPosting.id);
  const title = cleanStr(rawPosting.text);
  if (!nativeId || !title) return null;

  const jobUrl =
    cleanUrl(rawPosting.hostedUrl) ||
    `https://jobs.lever.co/${encodeURIComponent(companySlug)}/${encodeURIComponent(nativeId)}`;
  const applyUrl = cleanUrl(rawPosting.applyUrl) || `${jobUrl.replace(/\/+$/, '')}/apply`;

  const cats = rawPosting.categories && typeof rawPosting.categories === 'object' ? rawPosting.categories : {};
  const department = cleanStr(cats.department);
  const team = cleanStr(cats.team);

  const allLocs = Array.isArray(cats.allLocations) ? cats.allLocations : [];
  const locations = dedupeStrings([cats.location, ...allLocs]);
  const location = locations[0] || null;

  // Build full clean description from Lever's structured sections (`descriptionPlain`, `lists`, `additionalPlain`)
  const sections = [];
  const intro =
    cleanStr(rawPosting.descriptionPlain) || htmlToCleanText(rawPosting.description);
  if (intro) sections.push(intro);

  if (Array.isArray(rawPosting.lists)) {
    for (const list of rawPosting.lists) {
      const heading = cleanStr(list?.text);
      const body = htmlToCleanText(list?.content);
      if (heading && body) sections.push(`${heading}\n${body}`);
      else if (body) sections.push(body);
      else if (heading) sections.push(heading);
    }
  }

  const additional =
    cleanStr(rawPosting.additionalPlain) || htmlToCleanText(rawPosting.additional);
  if (additional) sections.push(additional);

  const salaryDescPlain =
    cleanStr(rawPosting.salaryDescriptionPlain) || htmlToCleanText(rawPosting.salaryDescription);
  if (salaryDescPlain && !sections.some((s) => s.includes(salaryDescPlain))) {
    sections.push(salaryDescPlain);
  }

  const descriptionText = sections.length > 0 ? sections.join('\n\n') : null;

  const comp = extractLeverCompensation(rawPosting, descriptionText);
  const workplaceType = classifyWorkplaceType({
    nativeWorkplace: rawPosting.workplaceType,
    location,
    locations,
    title,
    descriptionText
  });
  const employmentType = classifyEmploymentType({
    nativeType: cats.commitment,
    title
  });
  const seniority = classifySeniority(title);
  const techTags = extractTechTags({ title, department: department || team, descriptionText });

  const publishedAtIso = toUtcIso(rawPosting.createdAt);
  const updatedAtIso = toUtcIso(rawPosting.updatedAt || rawPosting.createdAt);

  const record = {
    id: `lever:${companySlug}:${nativeId}`,
    ats: 'lever',
    companySlug,
    companyName,
    companyCategory,
    title,
    department,
    team,
    location,
    locations,
    workplaceType,
    employmentType,
    seniority,
    salaryMin: comp.salaryMin,
    salaryMax: comp.salaryMax,
    salaryCurrency: comp.salaryCurrency,
    salaryInterval: comp.salaryInterval,
    salaryRaw: comp.salaryRaw,
    hasEquity: comp.hasEquity,
    techTags,
    descriptionText,
    applyUrl,
    jobUrl,
    publishedAtIso,
    updatedAtIso
  };

  const parsed = JobRecordSchema.safeParse(record);
  return parsed.success ? parsed.data : null;
}

/**
 * Parse a Lever postings array response into validated JobRecords.
 */
export function parseLeverBoard(payload, companyMeta = {}) {
  const postings = Array.isArray(payload) ? payload : Array.isArray(payload?.postings) ? payload.postings : [];
  const results = [];
  for (const raw of postings) {
    const parsed = parseLeverJob(raw, companyMeta);
    if (parsed) results.push(parsed);
  }
  return results;
}

/**
 * Parse one Ashby job object from `api.ashbyhq.com/posting-api/job-board/{slug}?includeCompensation=true`.
 *
 * @param {object} rawJob
 * @param {{ slug?: string, name?: string, category?: string | null }} [companyMeta]
 */
export function parseAshbyJob(rawJob, companyMeta = {}) {
  if (!rawJob || typeof rawJob !== 'object') return null;
  if (rawJob.isListed === false) return null;

  const { companySlug, companyName, companyCategory } = resolveCompanyMeta('ashby', companyMeta);

  const nativeId = cleanStr(rawJob.id);
  const title = cleanStr(rawJob.title);
  if (!nativeId || !title) return null;

  const jobUrl =
    cleanUrl(rawJob.jobUrl) ||
    `https://jobs.ashbyhq.com/${encodeURIComponent(companySlug)}/${encodeURIComponent(nativeId)}`;
  const applyUrl = cleanUrl(rawJob.applyUrl) || `${jobUrl.replace(/\/+$/, '')}/application`;

  const department = cleanStr(rawJob.department);
  const team = cleanStr(rawJob.team);

  const secondaryLocs = Array.isArray(rawJob.secondaryLocations)
    ? rawJob.secondaryLocations.map((l) => (typeof l === 'string' ? l : l?.location)).filter(Boolean)
    : [];
  const postalParts = rawJob.address?.postalAddress
    ? [
        rawJob.address.postalAddress.addressLocality,
        rawJob.address.postalAddress.addressRegion,
        rawJob.address.postalAddress.addressCountry
      ]
        .filter(Boolean)
        .join(', ')
    : null;
  const locations = dedupeStrings([rawJob.location, ...secondaryLocs, ...(rawJob.location ? [] : [postalParts])]);
  const location = locations[0] || null;

  const descriptionText =
    htmlToCleanText(rawJob.descriptionHtml) || cleanStr(rawJob.descriptionPlain) || null;

  const comp = extractAshbyCompensation(rawJob.compensation, descriptionText);
  const workplaceType = classifyWorkplaceType({
    nativeWorkplace: rawJob.workplaceType,
    isRemote: typeof rawJob.isRemote === 'boolean' ? rawJob.isRemote : null,
    location,
    locations,
    title,
    descriptionText
  });
  const employmentType = classifyEmploymentType({
    nativeType: rawJob.employmentType,
    title
  });
  const seniority = classifySeniority(title);
  const techTags = extractTechTags({ title, department: department || team, descriptionText });

  const publishedAtIso = toUtcIso(rawJob.publishedAt);
  const updatedAtIso = toUtcIso(rawJob.updatedAt || rawJob.publishedAt);

  const record = {
    id: `ashby:${companySlug}:${nativeId}`,
    ats: 'ashby',
    companySlug,
    companyName,
    companyCategory,
    title,
    department,
    team,
    location,
    locations,
    workplaceType,
    employmentType,
    seniority,
    salaryMin: comp.salaryMin,
    salaryMax: comp.salaryMax,
    salaryCurrency: comp.salaryCurrency,
    salaryInterval: comp.salaryInterval,
    salaryRaw: comp.salaryRaw,
    hasEquity: comp.hasEquity,
    techTags,
    descriptionText,
    applyUrl,
    jobUrl,
    publishedAtIso,
    updatedAtIso
  };

  const parsed = JobRecordSchema.safeParse(record);
  return parsed.success ? parsed.data : null;
}

/**
 * Parse an Ashby board response (`{ jobs: [...] }`) into validated JobRecords.
 */
export function parseAshbyBoard(payload, companyMeta = {}) {
  const jobs = Array.isArray(payload?.jobs) ? payload.jobs : Array.isArray(payload) ? payload : [];
  const results = [];
  for (const raw of jobs) {
    const parsed = parseAshbyJob(raw, companyMeta);
    if (parsed) results.push(parsed);
  }
  return results;
}

/**
 * Extract the raw postings array from a Greenhouse, Lever, or Ashby board payload.
 */
export function extractRawBoardItems(ats, payload) {
  if (!payload) return [];
  if (ats === 'greenhouse') return Array.isArray(payload?.jobs) ? payload.jobs : Array.isArray(payload) ? payload : [];
  if (ats === 'lever') return Array.isArray(payload) ? payload : Array.isArray(payload?.postings) ? payload.postings : [];
  if (ats === 'ashby') return Array.isArray(payload?.jobs) ? payload.jobs : Array.isArray(payload) ? payload : [];
  return [];
}

/**
 * Dispatch single-job parsing by ATS platform.
 */
export function parseAtsJob(ats, rawJob, companyMeta = {}) {
  if (ats === 'greenhouse') return parseGreenhouseJob(rawJob, companyMeta);
  if (ats === 'lever') return parseLeverJob(rawJob, companyMeta);
  if (ats === 'ashby') return parseAshbyJob(rawJob, companyMeta);
  return null;
}

/**
 * Dispatch board payload parsing by ATS platform.
 */
export function parseAtsBoard(ats, payload, companyMeta = {}) {
  const items = extractRawBoardItems(ats, payload);
  const results = [];
  for (const raw of items) {
    const parsed = parseAtsJob(ats, raw, companyMeta);
    if (parsed) results.push(parsed);
  }
  return results;
}
