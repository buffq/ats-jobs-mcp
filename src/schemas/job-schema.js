/**
 * Strict Zod validation for every unified ATS job record returned by the SDK, CLI, or MCP server.
 */

import { z } from 'zod';

export const ATS_PLATFORMS = ['greenhouse', 'lever', 'ashby'];
export const WORKPLACE_TYPES = ['remote', 'hybrid', 'onsite', 'unknown'];
export const EMPLOYMENT_TYPES = ['full_time', 'part_time', 'contract', 'intern', 'unknown'];
export const SENIORITY_LEVELS = [
  'intern',
  'entry',
  'mid',
  'senior',
  'staff',
  'principal',
  'manager',
  'director',
  'vp',
  'exec',
  'unknown'
];
export const SALARY_INTERVALS = ['year', 'hour', 'month', 'unknown'];

const ISO_UTC_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z$/;

const nonEmptyString = z.string().trim().min(1, 'must be a non-empty string');
const nullableString = z.string().nullable();
const nullableUrl = z
  .string()
  .url('must be a valid absolute URL')
  .refine((u) => /^https?:\/\//i.test(u), 'must use http or https protocol')
  .nullable();
const requiredUrl = nonEmptyString
  .url('must be a valid absolute URL')
  .refine((u) => /^https?:\/\//i.test(u), 'must use http or https protocol');
const nullableIsoTimestamp = z
  .string()
  .regex(ISO_UTC_RE, 'must be a UTC ISO-8601 timestamp')
  .nullable();

const lowercaseTag = nonEmptyString.refine((v) => v === v.toLowerCase(), 'must be lowercase');

export const JobRecordSchema = z
  .object({
    id: nonEmptyString,
    ats: z.enum(ATS_PLATFORMS),
    companySlug: nonEmptyString,
    companyName: nonEmptyString,
    companyCategory: nullableString,
    title: nonEmptyString,
    department: nullableString,
    team: nullableString,
    location: nullableString,
    locations: z.array(nonEmptyString),
    workplaceType: z.enum(WORKPLACE_TYPES),
    employmentType: z.enum(EMPLOYMENT_TYPES),
    seniority: z.enum(SENIORITY_LEVELS),
    salaryMin: z.number().nonnegative().nullable(),
    salaryMax: z.number().nonnegative().nullable(),
    salaryCurrency: z
      .string()
      .regex(/^[A-Z]{3}$/, 'must be a 3-letter ISO currency code')
      .nullable(),
    salaryInterval: z.enum(SALARY_INTERVALS),
    salaryRaw: nullableString,
    hasEquity: z.boolean(),
    techTags: z.array(lowercaseTag),
    descriptionText: nullableString,
    applyUrl: nullableUrl,
    jobUrl: requiredUrl,
    publishedAtIso: nullableIsoTimestamp,
    updatedAtIso: nullableIsoTimestamp
  })
  .strict()
  .superRefine((record, ctx) => {
    if (record.salaryMin !== null && record.salaryMax !== null && record.salaryMax < record.salaryMin) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['salaryMax'],
        message: 'must be greater than or equal to salaryMin'
      });
    }
    if ((record.salaryMin !== null || record.salaryMax !== null) && record.salaryCurrency === null) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['salaryCurrency'],
        message: 'must be set when salaryMin or salaryMax is present'
      });
    }
    if (new Set(record.locations).size !== record.locations.length) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['locations'],
        message: 'must not contain duplicate locations'
      });
    }
    if (new Set(record.techTags).size !== record.techTags.length) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['techTags'],
        message: 'must not contain duplicate tech tags'
      });
    }
  });

/**
 * Validate a job record against {@link JobRecordSchema}. Returns parsed data or `null`.
 * @param {unknown} record
 */
export function validateJobRecord(record) {
  const result = JobRecordSchema.safeParse(record);
  return result.success ? result.data : null;
}

/**
 * Human-readable one-line summary of validation errors, or `null` when valid.
 * @param {unknown} record
 */
export function describeJobRecordError(record) {
  const result = JobRecordSchema.safeParse(record);
  if (result.success) return null;
  return result.error.issues
    .map((issue) => `${issue.path.join('.') || '<root>'}: ${issue.message}`)
    .join('; ');
}
