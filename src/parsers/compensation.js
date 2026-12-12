/**
 * High-precision Compensation & Equity Extractor across Greenhouse, Lever, and Ashby.
 *
 * Extraction priority:
 *   1. Native structured ATS compensation fields (Ashby `compensation`, Lever `salaryRange`,
 *      Greenhouse `pay_input_ranges` / salary metadata).
 *   2. Clause-aware text extraction from salary summaries and clean job description text
 *      supporting USD/EUR/GBP/CAD/AUD/CHF/SGD/NZD/INR/JPY, annual/hourly/monthly bands,
 *      and shorthand (`$180k–$240k`, `£90k-£120k`, `$65/hr`), with strict false-positive
 *      rejection for funding/revenue (`$100M Series B`), `401(k)` matches, and stipends.
 */

const CURRENCY_ALIASES = new Map([
  ['$', 'USD'],
  ['US$', 'USD'],
  ['USD', 'USD'],
  ['C$', 'CAD'],
  ['CA$', 'CAD'],
  ['CAD', 'CAD'],
  ['A$', 'AUD'],
  ['AU$', 'AUD'],
  ['AUD', 'AUD'],
  ['S$', 'SGD'],
  ['SG$', 'SGD'],
  ['SGD', 'SGD'],
  ['NZ$', 'NZD'],
  ['NZD', 'NZD'],
  ['HK$', 'HKD'],
  ['HKD', 'HKD'],
  ['£', 'GBP'],
  ['GBP', 'GBP'],
  ['€', 'EUR'],
  ['EUR', 'EUR'],
  ['CHF', 'CHF'],
  ['SEK', 'SEK'],
  ['NOK', 'NOK'],
  ['DKK', 'DKK'],
  ['PLN', 'PLN'],
  ['INR', 'INR'],
  ['₹', 'INR'],
  ['JPY', 'JPY'],
  ['¥', 'JPY']
]);

/** Reasonable min/max sanity bounds per interval for standard Western/APAC currencies. */
const DEFAULT_BOUNDS = {
  year: { min: 20_000, max: 1_500_000 },
  month: { min: 1_500, max: 120_000 },
  hour: { min: 12, max: 500 }
};

/** Higher nominal numeric scales (e.g. INR, JPY, SEK/NOK). */
const HIGH_NOMINAL_CURRENCY_MULTIPLIER = {
  INR: 25,
  JPY: 80,
  SEK: 8,
  NOK: 8,
  DKK: 6,
  HKD: 6,
  PLN: 3
};

function getBounds(interval, currency) {
  const base = DEFAULT_BOUNDS[interval] || DEFAULT_BOUNDS.year;
  const mult = HIGH_NOMINAL_CURRENCY_MULTIPLIER[currency] || 1;
  return { min: base.min * mult, max: base.max * mult };
}

/**
 * Normalize raw ATS interval string to `'year' | 'hour' | 'month' | 'unknown'`.
 * @param {string | null | undefined} raw
 * @returns {'year' | 'hour' | 'month' | 'unknown'}
 */
export function normalizeSalaryInterval(raw) {
  if (!raw || typeof raw !== 'string') return 'unknown';
  const s = raw.trim().toLowerCase();
  if (!s) return 'unknown';
  if (/(?:year|yr|annual|annum|p\.?a\.?\b)/i.test(s)) return 'year';
  if (/(?:hour|hr\b|\/h\b)/i.test(s)) return 'hour';
  if (/(?:month|mo\b|mth)/i.test(s)) return 'month';
  return 'unknown';
}

/**
 * Normalize currency token or ISO code to a 3-letter uppercase ISO-4217 code, or `null`.
 * @param {string | null | undefined} raw
 * @returns {string | null}
 */
export function normalizeCurrencyCode(raw) {
  if (!raw || typeof raw !== 'string') return null;
  const cleaned = raw.trim().toUpperCase();
  if (CURRENCY_ALIASES.has(cleaned)) return CURRENCY_ALIASES.get(cleaned);
  if (/^[A-Z]{3}$/.test(cleaned)) return cleaned;
  return null;
}

function isReasonableSalaryRange(min, max, interval, currency) {
  if (!Number.isFinite(min) || !Number.isFinite(max)) return false;
  if (min <= 0 || max <= 0 || max < min) return false;
  if (min > 0 && max / min > 3.5) return false;
  const effectiveInterval = interval === 'unknown' ? 'year' : interval;
  const { min: lo, max: hi } = getBounds(effectiveInterval, currency || 'USD');
  return min >= lo && max <= hi;
}

const EQUITY_FALSE_POSITIVE_RE =
  /\b(?:pay|gender|racial|social|health|brand|home|private|public|growth|long[- ]short)\s+equity\b|\bequity\s+(?:research|trading|markets?|capital|fund|funds|firm|firms|analysts?|derivatives?|sales|and\s+inclusion|&\s+inclusion|,?\s*inclusion)\b|\bdiversity,?\s+(?:and\s+|&\s+)?equity\b/gi;

const EQUITY_POSITIVE_RE =
  /\b(?:rsus?|restricted\s+stock(?:\s+units?)?|stock\s+options?|stock\s+grants?|stock\s+awards?|equity\s+(?:grant|grants|package|award|awards|compensation|ownership|stake|refresh|refreshers?|vesting|incentive|comp|donation\s+matching)|(?:offers|includes|including|plus|with|competitive|meaningful|generous|significant|attractive)\s+(?:company\s+|employee\s+)?equity|employee\s+equity|equity\s+(?:in\s+the\s+company|program|plan)|(?:base|salary)\s*(?:\+|and|&|,)\s*equity|equity\s*(?:\+|and|&|,)\s*(?:bonus|benefits|salary|base)|ownership\s+stake|espp|employee\s+stock\s+purchase|isos?\s*\/\s*nsos?)\b|\+\s*equity\b/i;

/**
 * Detect genuine employee equity/stock compensation signals while ignoring
 * DEI ("diversity, equity, and inclusion"), "pay equity", and "private equity".
 *
 * @param {string | null | undefined} text
 * @returns {boolean}
 */
export function detectEquitySignal(text) {
  if (!text || typeof text !== 'string') return false;
  const sanitized = text.replace(EQUITY_FALSE_POSITIVE_RE, ' ');
  return EQUITY_POSITIVE_RE.test(sanitized);
}

// Negative clause patterns (funding, valuation, revenue, 401k, stipends, sign-on, relocation)
const NEGATIVE_FUNDING_RE =
  /\b(?:series\s+[a-h]\b|seed\s+round|pre-seed|funding|raised\b|backed\s+by|valuation|valued\s+at|revenue|arr\b|mrr\b|gmv\b|aum\b|market\s+cap|invested|venture\s+capital|fundrais|assets\s+under\s+management|processed|transactions|customers?|users?|downloads?|million|billion|trillion)\b/i;

const NEGATIVE_PERK_RE =
  /\b(?:401\s*\(?k\)?|403\s*\(?b\)?|501\s*\(?c\)?|stipend|reimburse(?:ment)?|learning\s+(?:and\s+development\s+)?budget|education\s+budget|l&d\s+budget|tuition|home\s+office|wfh\s+(?:budget|stipend)|workspace\s+budget|wellness\s+(?:budget|stipend)|commuter|travel\s+(?:budget|stipend)|relocation|sign[- ]?on\s+bonus|signing\s+bonus|referral\s+bonus|equipment\s+budget|hardware\s+budget|cell\s+phone|internet\s+(?:stipend|reimbursement)|meal\s+(?:stipend|allowance)|childcare|fertility|adoption|donation\s+match|matching\s+gift|employer\s+match|company\s+match|hsa\b|fsa\b|deductible|life\s+insurance|disability|coverage\s+up\s+to|credits?\b|voucher)\b/i;

const POSITIVE_SALARY_CONTEXT_RE =
  /\b(?:salary|base\s+pay|base\s+range|pay\s+range|pay\s+rate|contract\s+rate|hourly\s+pay|hourly\s+rate|compensation|comp\s+range|ote\b|on[- ]target|annual\s+pay|annualized|wage|remuneration|base\s+compensation|cash\s+compensation|target\s+base|expected\s+pay|estimated\s+pay|pay\s+transparency)\b/i;

function parseNumericToken(numStr, suffix) {
  const cleaned = numStr.replace(/,/g, '');
  const value = Number(cleaned);
  if (!Number.isFinite(value)) return NaN;
  const suf = (suffix || '').toLowerCase();
  if (suf === 'k') return Math.round(value * 1000);
  return Math.round(value * 100) / 100;
}

function inferIntervalFromSuffix(suffixText, minVal, maxVal, currency) {
  if (suffixText) {
    const norm = normalizeSalaryInterval(suffixText);
    if (norm !== 'unknown') return norm;
  }
  const annualBounds = getBounds('year', currency);
  if (minVal >= annualBounds.min && maxVal <= annualBounds.max) {
    return 'year';
  }
  return 'unknown';
}

function getLocalClause(text, startIdx, endIdx) {
  // Scan backward to sentence/clause delimiter up to 95 chars
  const leftWindowStart = Math.max(0, startIdx - 95);
  const leftSlice = text.slice(leftWindowStart, startIdx);
  const leftBreak = Math.max(
    leftSlice.lastIndexOf('\n'),
    leftSlice.lastIndexOf('. '),
    leftSlice.lastIndexOf(';'),
    leftSlice.lastIndexOf('•')
  );
  const leftClause = leftBreak >= 0 ? leftSlice.slice(leftBreak + 1) : leftSlice;

  // Scan forward to sentence/clause delimiter up to 75 chars
  const rightWindowEnd = Math.min(text.length, endIdx + 75);
  const rightSlice = text.slice(endIdx, rightWindowEnd);
  const rightBreakCandidates = [
    rightSlice.indexOf('\n'),
    rightSlice.indexOf('. '),
    rightSlice.indexOf(';'),
    rightSlice.indexOf('•')
  ].filter((i) => i >= 0);
  const rightBreak = rightBreakCandidates.length ? Math.min(...rightBreakCandidates) : rightSlice.length;
  const rightClause = rightSlice.slice(0, rightBreak);

  // Tight phrase immediately adjacent (±32 chars) for distinguishing "$180k base + $5k 401k match"
  const tightLeft = leftClause.slice(-38);
  const tightRight = rightClause.slice(0, 38);

  return {
    clause: `${leftClause} ${rightClause}`,
    tight: `${tightLeft} ${tightRight}`,
    leftClause,
    rightClause
  };
}

const CURRENCY_PREFIX_PATTERN = '(?:(?:US|CA|AU|SG|NZ|HK)\\$|C\\$|A\\$|S\\$|\\$|£|€|USD|EUR|GBP|CAD|AUD|CHF|SGD|NZD|INR|₹|JPY|¥)';
const CURRENCY_SUFFIX_PATTERN = '(?:USD|EUR|GBP|CAD|AUD|CHF|SGD|NZD|SEK|NOK|DKK|PLN|INR|JPY)';
const NUMBER_PATTERN = '(?:\\d{1,3}(?:,\\d{3})+|\\d{2,7})(?:\\.\\d{1,2})?';
const UNIT_SUFFIX_PATTERN =
  '(?:\\s*(?:\\/|per\\s+|an?\\s+)?(?:year|yr|annum|annually|p\\.?a\\.?|hour|hr|hourly|month|mo|monthly)\\b)?';

// 1. Range regex: e.g. "$180,000 - $240,000 USD/yr", "£90k–£120k", "USD 150,000 to 190,000", "$65 - $85/hr"
const SALARY_RANGE_RE = new RegExp(
  `(?<![A-Za-z0-9])(${CURRENCY_PREFIX_PATTERN})\\s*(${NUMBER_PATTERN})\\s*([kKmMbB])?` +
    `(?:\\s*(?:\\/|per\\s+)?(?:hr|hour|yr|year|mo|month)\\b)?` +
    `\\s*(?:[-–—~]|to)\\s*` +
    `(${CURRENCY_PREFIX_PATTERN})?\\s*(${NUMBER_PATTERN})\\s*([kKmMbB])?` +
    `(?:\\s*(${CURRENCY_SUFFIX_PATTERN})\\b)?` +
    `(${UNIT_SUFFIX_PATTERN})`,
  'gi'
);

// 2. Trailing-symbol range regex: e.g. "85,000€ - 110,000€", "85k€ - 110k€"
const TRAILING_CURRENCY_RANGE_RE = new RegExp(
  `(?<![A-Za-z0-9])(${NUMBER_PATTERN})\\s*([kKmMbB])?\\s*(€|£|EUR|GBP|USD|CAD|AUD|CHF|SGD)\\s*(?:[-–—~]|to)\\s*` +
    `(${NUMBER_PATTERN})\\s*([kKmMbB])?\\s*(€|£|EUR|GBP|USD|CAD|AUD|CHF|SGD)?` +
    `(${UNIT_SUFFIX_PATTERN})`,
  'gi'
);

// 3. Single salary value regex: requires explicit salary context or explicit time unit (`/hr`, `/yr`, `/mo`)
const SINGLE_SALARY_RE = new RegExp(
  `(?<![A-Za-z0-9])(${CURRENCY_PREFIX_PATTERN})\\s*(${NUMBER_PATTERN})\\s*([kKmMbB])?` +
    `(?:\\s*(${CURRENCY_SUFFIX_PATTERN})\\b)?` +
    `(${UNIT_SUFFIX_PATTERN})`,
  'gi'
);

/**
 * Extract structured compensation from plain text (or pre-cleaned HTML text).
 *
 * @param {string | null | undefined} text
 * @param {{ defaultCurrency?: string, trustedSalaryField?: boolean }} [options]
 */
export function extractCompensationFromText(text, { defaultCurrency = null, trustedSalaryField = false } = {}) {
  const empty = {
    salaryMin: null,
    salaryMax: null,
    salaryCurrency: null,
    salaryInterval: 'unknown',
    salaryRaw: null,
    hasEquity: detectEquitySignal(text)
  };
  if (!text || typeof text !== 'string' || !text.trim()) return empty;

  const candidates = [];

  const evaluateCandidate = ({
    rawMatch,
    startIdx,
    endIdx,
    curPrefix,
    curSuffix,
    n1Str,
    suf1,
    n2Str,
    suf2,
    unitSuffix,
    isRange
  }) => {
    // Reject M/B suffixes immediately ($100M, $2B)
    const s1 = (suf1 || '').toLowerCase();
    const s2 = (suf2 || '').toLowerCase();
    if (s1 === 'm' || s1 === 'b' || s2 === 'm' || s2 === 'b') return;

    // Reject if immediately followed by M/B/million/billion/trillion/+ customers
    const afterChar = text.slice(endIdx, endIdx + 18);
    if (/^\s*(?:mm\b|m\b|bn\b|b\b|million|billion|trillion)/i.test(afterChar)) return;

    // Reject 401k / 403b / 501c3
    if (/\b(?:401|403|501)\s*\(?[kc]\)?/i.test(rawMatch)) return;

    const currency =
      normalizeCurrencyCode(curSuffix) ||
      normalizeCurrencyCode(curPrefix) ||
      normalizeCurrencyCode(defaultCurrency);
    if (!currency) return;

    // If currency is bare `$` and an explicit regional code appears just before/after
    let resolvedCurrency = currency;
    if (curPrefix === '$' && !curSuffix) {
      const immediateBefore = text.slice(Math.max(0, startIdx - 6), startIdx).toUpperCase();
      const immediateAfter = text.slice(endIdx, endIdx + 10).toUpperCase();
      for (const code of ['CAD', 'AUD', 'SGD', 'NZD', 'HKD']) {
        if (immediateBefore.includes(code) || immediateAfter.includes(code)) {
          resolvedCurrency = code;
          break;
        }
      }
    }

    let minVal;
    let maxVal;
    if (isRange) {
      // Handle shorthand "$180 - $240k" where k is only on second number
      const effSuf1 = s1 || (s2 === 'k' && Number(n1Str.replace(/,/g, '')) < 1000 ? 'k' : '');
      minVal = parseNumericToken(n1Str, effSuf1);
      maxVal = parseNumericToken(n2Str, s2);
    } else {
      minVal = parseNumericToken(n1Str, s1);
      maxVal = minVal;
    }

    if (!Number.isFinite(minVal) || !Number.isFinite(maxVal)) return;
    if (maxVal < minVal) return;

    const { clause, tight, rightClause } = getLocalClause(text, startIdx, endIdx);

    // Reject funding / revenue / scale contexts
    if (!trustedSalaryField && NEGATIVE_FUNDING_RE.test(tight)) return;
    if (!trustedSalaryField && NEGATIVE_FUNDING_RE.test(clause) && !POSITIVE_SALARY_CONTEXT_RE.test(clause)) {
      return;
    }

    // Reject stipends / perks / sign-on / 401k in tight context
    if (NEGATIVE_PERK_RE.test(tight)) return;
    if (!trustedSalaryField && NEGATIVE_PERK_RE.test(clause) && !POSITIVE_SALARY_CONTEXT_RE.test(tight)) {
      // If the broader clause mentions perks (e.g. "$5,000 relocation stipend") and the number is small, drop it
      if (maxVal < 30_000 && !normalizeSalaryInterval(unitSuffix).startsWith('hour')) return;
    }

    // Check explicit time unit in match or immediately following text
    let interval = normalizeSalaryInterval(unitSuffix);
    if (interval === 'unknown') {
      const nearUnitMatch = rightClause.match(
        /^\s*(?:usd|eur|gbp|cad|aud|chf|sgd)?\s*(?:(?:\/|per\s+|an?\s+)?(?:year|yr|annum|annually|hour|hr|hourly|month|mo|monthly))\b/i
      );
      if (nearUnitMatch) {
        interval = normalizeSalaryInterval(nearUnitMatch[0]);
      } else if (/\b(?:hourly|per\s+hour|\/hr\b|\/hour\b)\b/i.test(tight)) {
        interval = 'hour';
      } else if (/\b(?:monthly|per\s+month|\/mo\b|\/month\b)\b/i.test(tight)) {
        interval = 'month';
      } else if (/\b(?:annually|per\s+year|per\s+annum|annual\s+base|annual\s+salary|\/yr\b|\/year\b)\b/i.test(clause)) {
        interval = 'year';
      }
    }

    if (interval === 'unknown') {
      interval = inferIntervalFromSuffix(unitSuffix, minVal, maxVal, resolvedCurrency);
    }

    if (!isReasonableSalaryRange(minVal, maxVal, interval, resolvedCurrency)) return;

    const hasPositiveContext = trustedSalaryField || POSITIVE_SALARY_CONTEXT_RE.test(clause);
    const hasExplicitUnit = normalizeSalaryInterval(unitSuffix) !== 'unknown';

    // Single numbers MUST have either explicit salary context or explicit unit (/hr, /yr, /mo)
    if (!isRange && !hasPositiveContext && !hasExplicitUnit) return;

    // Score candidates to prefer true base salary ranges over incidental numbers
    let score = 0;
    if (isRange) score += 30;
    if (trustedSalaryField) score += 40;
    if (POSITIVE_SALARY_CONTEXT_RE.test(tight)) score += 35;
    else if (POSITIVE_SALARY_CONTEXT_RE.test(clause)) score += 20;
    if (hasExplicitUnit) score += 18;
    if (interval === 'year') score += 8;
    if (/\bbase\s+salary\b|\bbase\s+pay\b|\bpay\s+range\b/i.test(clause)) score += 15;
    if (/\bbonus\b|\bcommission\b/i.test(tight) && !/\bbase\b|\bsalary\b|\bote\b/i.test(tight)) {
      score -= 25;
    }

    if (score < 15) return;

    candidates.push({
      salaryMin: minVal,
      salaryMax: maxVal,
      salaryCurrency: resolvedCurrency,
      salaryInterval: interval === 'unknown' ? 'year' : interval,
      salaryRaw: rawMatch.trim(),
      score,
      startIdx
    });
  };

  for (const m of text.matchAll(SALARY_RANGE_RE)) {
    evaluateCandidate({
      rawMatch: m[0],
      startIdx: m.index,
      endIdx: m.index + m[0].length,
      curPrefix: m[1],
      n1Str: m[2],
      suf1: m[3],
      curSuffix: m[7] || m[4],
      n2Str: m[5],
      suf2: m[6],
      unitSuffix: m[8],
      isRange: true
    });
  }

  for (const m of text.matchAll(TRAILING_CURRENCY_RANGE_RE)) {
    evaluateCandidate({
      rawMatch: m[0],
      startIdx: m.index,
      endIdx: m.index + m[0].length,
      curPrefix: m[3],
      n1Str: m[1],
      suf1: m[2],
      curSuffix: m[6] || m[3],
      n2Str: m[4],
      suf2: m[5],
      unitSuffix: m[7],
      isRange: true
    });
  }

  // Only inspect single salary values if we don't already have a strong range candidate
  if (candidates.length === 0) {
    for (const m of text.matchAll(SINGLE_SALARY_RE)) {
      evaluateCandidate({
        rawMatch: m[0],
        startIdx: m.index,
        endIdx: m.index + m[0].length,
        curPrefix: m[1],
        n1Str: m[2],
        suf1: m[3],
        curSuffix: m[4],
        n2Str: null,
        suf2: null,
        unitSuffix: m[5],
        isRange: false
      });
    }
  }

  if (candidates.length === 0) return empty;

  candidates.sort((a, b) => b.score - a.score || a.startIdx - b.startIdx);
  const best = candidates[0];
  return {
    salaryMin: best.salaryMin,
    salaryMax: best.salaryMax,
    salaryCurrency: best.salaryCurrency,
    salaryInterval: best.salaryInterval,
    salaryRaw: best.salaryRaw,
    hasEquity: empty.hasEquity
  };
}

/**
 * Extract compensation from Ashby's native `compensation` object, falling back to description text.
 *
 * @param {object | null | undefined} compensationObj
 * @param {string | null | undefined} descriptionText
 */
export function extractAshbyCompensation(compensationObj, descriptionText) {
  let hasEquity = detectEquitySignal(descriptionText);

  if (compensationObj && typeof compensationObj === 'object') {
    const summaryStr =
      typeof compensationObj.compensationTierSummary === 'string'
        ? compensationObj.compensationTierSummary.trim()
        : '';
    const scrapeableStr =
      typeof compensationObj.scrapeableCompensationSalarySummary === 'string'
        ? compensationObj.scrapeableCompensationSalarySummary.trim()
        : '';

    if (summaryStr && detectEquitySignal(summaryStr)) {
      hasEquity = true;
    }

    // Collect components from summaryComponents first, then compensationTiers
    const allComponents = [];
    if (Array.isArray(compensationObj.summaryComponents)) {
      allComponents.push(...compensationObj.summaryComponents);
    }
    if (Array.isArray(compensationObj.compensationTiers)) {
      for (const tier of compensationObj.compensationTiers) {
        if (tier?.tierSummary && detectEquitySignal(tier.tierSummary)) hasEquity = true;
        if (Array.isArray(tier?.components)) {
          allComponents.push(...tier.components);
        }
      }
    }

    for (const comp of allComponents) {
      const cType = String(comp?.compensationType || '').toLowerCase();
      if (cType.includes('equity') || cType.includes('stock')) {
        hasEquity = true;
      }
    }

    const salaryComps = allComponents.filter((comp) => {
      const cType = String(comp?.compensationType || '').toLowerCase();
      return (cType === 'salary' || cType === 'basesalary') && (comp?.minValue > 0 || comp?.maxValue > 0);
    });

    if (salaryComps.length > 0) {
      // Group by first valid salary component's currency + interval so we never mix currencies
      const primary = salaryComps[0];
      const currency = normalizeCurrencyCode(primary.currencyCode) || 'USD';
      const interval = normalizeSalaryInterval(primary.interval);
      const effectiveInterval = interval === 'unknown' ? 'year' : interval;

      const sameUnit = salaryComps.filter(
        (c) =>
          (normalizeCurrencyCode(c.currencyCode) || 'USD') === currency &&
          (normalizeSalaryInterval(c.interval) === interval || normalizeSalaryInterval(c.interval) === 'unknown')
      );

      const mins = sameUnit
        .map((c) => Number(c.minValue ?? c.maxValue))
        .filter((v) => Number.isFinite(v) && v > 0);
      const maxs = sameUnit
        .map((c) => Number(c.maxValue ?? c.minValue))
        .filter((v) => Number.isFinite(v) && v > 0);

      if (mins.length > 0 && maxs.length > 0) {
        const minVal = Math.min(...mins);
        const maxVal = Math.max(...maxs);
        if (isReasonableSalaryRange(minVal, maxVal, effectiveInterval, currency)) {
          return {
            salaryMin: minVal,
            salaryMax: maxVal,
            salaryCurrency: currency,
            salaryInterval: effectiveInterval,
            salaryRaw: (scrapeableStr || summaryStr || primary.summary || '').replace(/\u00a0/g, ' ').trim() || null,
            hasEquity
          };
        }
      }
    }

    // Fallback to Ashby's summary strings
    const summaryCandidate = scrapeableStr || summaryStr;
    if (summaryCandidate) {
      const fromSummary = extractCompensationFromText(summaryCandidate, { trustedSalaryField: true });
      if (fromSummary.salaryMin !== null) {
        return {
          ...fromSummary,
          salaryRaw: summaryCandidate.replace(/\u00a0/g, ' ').trim(),
          hasEquity: hasEquity || fromSummary.hasEquity
        };
      }
    }
  }

  const fromDesc = extractCompensationFromText(descriptionText);
  return {
    ...fromDesc,
    hasEquity: hasEquity || fromDesc.hasEquity
  };
}

/**
 * Extract compensation from Lever's native `salaryRange` & `salaryDescriptionPlain`, falling back to description text.
 *
 * @param {object} rawPosting
 * @param {string | null | undefined} descriptionText
 */
export function extractLeverCompensation(rawPosting, descriptionText) {
  const salaryDescText =
    typeof rawPosting?.salaryDescriptionPlain === 'string' && rawPosting.salaryDescriptionPlain.trim()
      ? rawPosting.salaryDescriptionPlain.trim()
      : null;

  let hasEquity = detectEquitySignal(salaryDescText) || detectEquitySignal(descriptionText);

  const sr = rawPosting?.salaryRange;
  if (sr && typeof sr === 'object') {
    const rawMin = sr.min !== null && sr.min !== undefined ? Number(sr.min) : null;
    const rawMax = sr.max !== null && sr.max !== undefined ? Number(sr.max) : null;
    const currency = normalizeCurrencyCode(sr.currency);
    const interval = normalizeSalaryInterval(sr.interval);
    const effectiveInterval = interval === 'unknown' ? 'year' : interval;

    const minVal = rawMin && rawMin > 0 ? rawMin : rawMax && rawMax > 0 ? rawMax : null;
    const maxVal = rawMax && rawMax > 0 ? rawMax : minVal;

    if (minVal !== null && maxVal !== null && currency && isReasonableSalaryRange(minVal, maxVal, effectiveInterval, currency)) {
      const formattedRaw =
        minVal === maxVal
          ? `${currency} ${minVal.toLocaleString('en-US')}/${effectiveInterval}`
          : `${currency} ${minVal.toLocaleString('en-US')} - ${maxVal.toLocaleString('en-US')}/${effectiveInterval}`;
      return {
        salaryMin: minVal,
        salaryMax: maxVal,
        salaryCurrency: currency,
        salaryInterval: effectiveInterval,
        salaryRaw: formattedRaw,
        hasEquity
      };
    }
  }

  if (salaryDescText) {
    const fromSalaryDesc = extractCompensationFromText(salaryDescText, { trustedSalaryField: true });
    if (fromSalaryDesc.salaryMin !== null) {
      return {
        ...fromSalaryDesc,
        hasEquity: hasEquity || fromSalaryDesc.hasEquity
      };
    }
  }

  const fromDesc = extractCompensationFromText(descriptionText);
  return {
    ...fromDesc,
    hasEquity: hasEquity || fromDesc.hasEquity
  };
}

/**
 * Extract compensation from Greenhouse's optional `pay_input_ranges` / metadata, falling back to description text.
 *
 * @param {object} rawJob
 * @param {string | null | undefined} descriptionText
 */
export function extractGreenhouseCompensation(rawJob, descriptionText) {
  let hasEquity = detectEquitySignal(descriptionText);

  // Some Greenhouse boards expose `pay_input_ranges` in cents
  if (Array.isArray(rawJob?.pay_input_ranges) && rawJob.pay_input_ranges.length > 0) {
    const primary = rawJob.pay_input_ranges.find(
      (r) => r && (Number(r.min_cents) > 0 || Number(r.max_cents) > 0)
    );
    if (primary) {
      const currency = normalizeCurrencyCode(primary.currency_type || primary.currency) || 'USD';
      const minVal = Number(primary.min_cents) > 0 ? Math.round(Number(primary.min_cents) / 100) : null;
      const maxVal = Number(primary.max_cents) > 0 ? Math.round(Number(primary.max_cents) / 100) : minVal;
      const effMin = minVal ?? maxVal;
      const interval = effMin !== null && effMin < 1000 ? 'hour' : 'year';
      if (effMin !== null && maxVal !== null && isReasonableSalaryRange(effMin, maxVal, interval, currency)) {
        return {
          salaryMin: effMin,
          salaryMax: maxVal,
          salaryCurrency: currency,
          salaryInterval: interval,
          salaryRaw: `${currency} ${effMin.toLocaleString('en-US')} - ${maxVal.toLocaleString('en-US')}/${interval}`,
          hasEquity
        };
      }
    }
  }

  // Check Greenhouse custom metadata entries for salary ranges
  if (Array.isArray(rawJob?.metadata)) {
    for (const meta of rawJob.metadata) {
      const name = String(meta?.name || '').toLowerCase();
      if (/(?:salary|compensation|pay\s*range|base\s*pay)/i.test(name) && meta?.value) {
        const valStr = typeof meta.value === 'string' ? meta.value : JSON.stringify(meta.value);
        const fromMeta = extractCompensationFromText(valStr, { trustedSalaryField: true });
        if (fromMeta.salaryMin !== null) {
          return {
            ...fromMeta,
            hasEquity: hasEquity || fromMeta.hasEquity
          };
        }
      }
    }
  }

  const fromDesc = extractCompensationFromText(descriptionText);
  return {
    ...fromDesc,
    hasEquity: hasEquity || fromDesc.hasEquity
  };
}
