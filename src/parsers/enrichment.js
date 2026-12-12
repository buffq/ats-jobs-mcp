/**
 * Deterministic job metadata classifiers:
 *  - Seniority level (`intern|entry|mid|senior|staff|principal|manager|director|vp|exec|unknown`)
 *  - Workplace type (`remote|hybrid|onsite|unknown`)
 *  - Employment type (`full_time|part_time|contract|intern|unknown`)
 *  - Clean tech/skill tag detector (`techTags`)
 */

/**
 * Classify seniority level from a job title.
 * Evaluated in precedence order so compound titles like "Senior Director" or
 * "VP of Engineering" resolve to their highest leadership tier.
 *
 * @param {string | null | undefined} title
 * @returns {'intern'|'entry'|'mid'|'senior'|'staff'|'principal'|'manager'|'director'|'vp'|'exec'|'unknown'}
 */
export function classifySeniority(title) {
  if (!title || typeof title !== 'string') return 'unknown';
  const t = title.trim();
  if (!t) return 'unknown';

  // VP / SVP / EVP / AVP (check before exec so "Vice President" does not match "President")
  if (/\b(?:e\.?v\.?p\.?|s\.?v\.?p\.?|a\.?v\.?p\.?|v\.?p\.?|vice\s+president)\b/i.test(t)) {
    return 'vp';
  }
  // Executive / C-Suite
  if (
    /\b(?:chief\s+[a-z]+\s+officer|ceo|cto|cfo|coo|cpo|cmo|cro|ciso|cio|cdo|president|general\s+counsel|co-?founder)\b/i.test(
      t
    )
  ) {
    return 'exec';
  }
  // Director / Head of
  if (/\b(?:senior\s+director|managing\s+director|associate\s+director|director|head\s+of)\b/i.test(t)) {
    return 'director';
  }
  // Intern / Co-op (check before manager/entry so "Product Manager Intern" -> intern)
  if (/\b(?:intern|internship|co-?op|summer\s+analyst|apprentice)\b/i.test(t)) {
    return 'intern';
  }
  // Manager / Engineering Manager / Team Lead (distinguished from Product Manager / Account Manager which can be IC!)
  if (
    /\b(?:engineering\s+manager|software\s+manager|design\s+manager|data\s+science\s+manager|research\s+manager|analytics\s+manager|security\s+manager|qa\s+manager|it\s+manager|people\s+manager|manager,\s*(?:software|engineering|data|ml|ai|security|infrastructure|platform))\b/i.test(
      t
    )
  ) {
    return 'manager';
  }
  // Principal / Distinguished / Fellow / Architect
  if (/\b(?:principal|distinguished|fellow|chief\s+architect)\b/i.test(t)) {
    return 'principal';
  }
  // Staff / Senior Staff (exclude standard AI lab title "Member of Technical Staff" unless prefixed with Senior/Staff)
  if (/\b(?:senior\s+staff|staff)\b/i.test(t) && !/\bmember\s+of\s+technical\s+staff\b/i.test(t)) {
    return 'staff';
  }
  // Senior / Sr. / Lead / III / IV / V / L5+
  if (
    /\b(?:senior|sr\.?|lead|tech\s+lead|team\s+lead|founding)\b/i.test(t) ||
    /\b(?:engineer|developer|scientist|designer|researcher|analyst|manager)\s+(?:iii|iv|v|3|4|5)\b/i.test(t)
  ) {
    return 'senior';
  }
  // Entry / Junior / New Grad / Associate / I / 1
  if (
    /\b(?:junior|jr\.?|entry[- ]level|new\s+grad|graduate|early\s+career|university\s+grad)\b/i.test(t) ||
    /\b(?:associate\s+(?:software|product|data|research|ml|ai|design|solutions?))\b/i.test(t) ||
    /\b(?:engineer|developer|scientist|designer|analyst)\s+(?:i|1)\b/i.test(t)
  ) {
    return 'entry';
  }
  // General Manager / Operations Manager (non-senior IC managers fallback)
  if (/\b(?:manager)\b/i.test(t) && !/\b(?:product\s+manager|account\s+manager|project\s+manager|program\s+manager|customer\s+success\s+manager|community\s+manager|content\s+manager|marketing\s+manager|social\s+media\s+manager)\b/i.test(t)) {
    return 'manager';
  }
  // Mid-level standard IC roles (including "Member of Technical Staff" & "Technical Program Manager")
  if (
    /\b(?:mid[- ]level|member\s+of\s+technical\s+staff|engineer|developer|scientist|researcher|designer|architect|analyst|product\s+manager|program\s+manager|project\s+manager|account\s+executive|account\s+manager|solutions?\s+architect|devops|sre|specialist|consultant|recruiter|counsel|attorney)\b/i.test(
      t
    )
  ) {
    return 'mid';
  }

  return 'unknown';
}

/**
 * Classify workplace type from native ATS signals, location strings, title, and description.
 *
 * @param {object} params
 * @param {string | null | undefined} [params.nativeWorkplace]
 * @param {boolean | null | undefined} [params.isRemote]
 * @param {string | null | undefined} [params.location]
 * @param {string[]} [params.locations]
 * @param {string | null | undefined} [params.title]
 * @param {string | null | undefined} [params.descriptionText]
 * @returns {'remote'|'hybrid'|'onsite'|'unknown'}
 */
export function classifyWorkplaceType({
  nativeWorkplace = null,
  isRemote = null,
  location = null,
  locations = [],
  title = null,
  descriptionText = null
} = {}) {
  // 1. Native ATS workplace field takes top precedence
  if (nativeWorkplace && typeof nativeWorkplace === 'string') {
    const w = nativeWorkplace.trim().toLowerCase();
    if (w === 'remote' || w.includes('remote')) return 'remote';
    if (w === 'hybrid' || w.includes('hybrid')) return 'hybrid';
    if (w === 'onsite' || w === 'on-site' || w === 'on_site' || w === 'in-office' || w === 'office' || w === 'in_person') {
      return 'onsite';
    }
  }
  if (isRemote === true) return 'remote';

  // 2. Location strings & title
  const locText = [location, ...(Array.isArray(locations) ? locations : []), title]
    .filter(Boolean)
    .join(' | ');

  if (/\bhybrid\b/i.test(locText)) return 'hybrid';
  if (/\b(?:remote|distributed|work\s+from\s+home|anywhere|wfh)\b/i.test(locText)) return 'remote';
  if (/\b(?:on[- ]?site|in[- ]?office|in[- ]?person)\b/i.test(locText)) return 'onsite';

  // 3. Description signals (first 1500 chars + explicit policy statements)
  if (descriptionText && typeof descriptionText === 'string') {
    const snippet = descriptionText.slice(0, 2500);
    if (/\b(?:hybrid\s+(?:work|role|schedule|model|environment)|days?\s+(?:a|per)\s+week\s+in\s+(?:the\s+)?office)\b/i.test(snippet)) {
      return 'hybrid';
    }
    if (/\b(?:fully\s+remote|100%\s+remote|remote[- ]first|remote\s+position|remote\s+role|work\s+remotely)\b/i.test(snippet)) {
      return 'remote';
    }
    if (/\b(?:in[- ]office\s+(?:role|position|5\s+days)|on[- ]?site\s+(?:role|position)|full[- ]time\s+in[- ]office)\b/i.test(snippet)) {
      return 'onsite';
    }
  }

  // 4. If `isRemote === false` and a physical location is present, mark onsite
  if (isRemote === false && location) return 'onsite';

  return 'unknown';
}

/**
 * Classify employment type from native ATS fields and job title.
 *
 * @param {object} params
 * @param {string | null | undefined} [params.nativeType]
 * @param {string | null | undefined} [params.title]
 * @returns {'full_time'|'part_time'|'contract'|'intern'|'unknown'}
 */
export function classifyEmploymentType({ nativeType = null, title = null } = {}) {
  const combined = [nativeType, title].filter(Boolean).join(' ');
  if (!combined.trim()) return 'unknown';

  const native = String(nativeType || '').trim().toLowerCase();
  if (native) {
    if (/intern|co-?op/.test(native)) return 'intern';
    if (/contract|freelance|temp|consultant|fixed[- ]?term/.test(native)) return 'contract';
    if (/part[- _]?time/.test(native)) return 'part_time';
    if (/full[- _]?time|permanent|regular|salaried/.test(native)) return 'full_time';
  }

  if (title) {
    if (/\b(?:intern|internship|co-?op)\b/i.test(title)) return 'intern';
    if (/\b(?:contractor|contract|freelance|temporary)\b/i.test(title)) return 'contract';
    if (/\b(?:part[- ]?time)\b/i.test(title)) return 'part_time';
  }

  return 'unknown';
}

/**
 * Curated tech/skill tag patterns with strict word boundaries to avoid false positives
 * (e.g. `go` requires `Golang` or contextual `Go` — never matches lowercase English "go").
 */
const TECH_TAG_RULES = [
  ['python', /\bpython\b/i],
  ['typescript', /\btypescript\b/i],
  ['javascript', /\bjavascript\b|\becmascript\b/i],
  ['rust', /\brust\b(?!\s+belt)/i],
  ['go', /\b[Gg]olang\b|(?:^|[\s,/(])Go(?=\s*(?:,|\/|\)|\+|engineer|developer|services?|backend|microservices?|code|programming|runtime))|\b(?:in|using|with|write|written\s+in|python,|rust,|java,|c\+\+,|typescript,)\s+Go\b/],
  ['java', /\bjava\b(?!\s*script)/i],
  ['kotlin', /\bkotlin\b/i],
  ['swift', /\bswift\b/i],
  ['c++', /(?:^|[\s,/(])c\+\+(?=$|[\s,/.)])/i],
  ['c#', /(?:^|[\s,/(])c#(?=$|[\s,/.)])|\bdotnet\b|\.net\b/i],
  ['ruby', /\bruby(?:\s+on\s+rails)?\b/i],
  ['scala', /\bscala\b/i],
  ['elixir', /\belixir\b/i],
  ['php', /\bphp\b/i],
  ['sql', /\bsql\b|\bpostgresql\b|\bmysql\b|\bpostgres\b/i],
  ['postgres', /\bpostgres(?:ql)?\b/i],
  ['mysql', /\bmysql\b/i],
  ['redis', /\bredis\b/i],
  ['mongodb', /\bmongodb\b/i],
  ['elasticsearch', /\belasticsearch\b|\bopensearch\b/i],
  ['clickhouse', /\bclickhouse\b/i],
  ['snowflake', /\bsnowflake\b/i],
  ['databricks', /\bdatabricks\b/i],
  ['bigquery', /\bbigquery\b/i],
  ['spark', /\b(?:apache\s+)?spark\b|\bpyspark\b/i],
  ['kafka', /\b(?:apache\s+)?kafka\b/i],
  ['airflow', /\b(?:apache\s+)?airflow\b/i],
  ['dbt', /\bdbt\b/i],
  ['graphql', /\bgraphql\b/i],
  ['grpc', /\bgrpc\b|\bprotobuf\b/i],
  ['react', /\breact(?:\.?js|\s+native)?\b/i],
  ['nextjs', /\bnext\.?js\b/i],
  ['vue', /\bvue\.?js\b|\bnuxt\b/i],
  ['angular', /\bangular\b/i],
  ['svelte', /\bsvelte\b/i],
  ['node', /\bnode\.?js\b/i],
  ['pytorch', /\bpytorch\b/i],
  ['tensorflow', /\btensorflow\b/i],
  ['jax', /\bjax\b/i],
  ['cuda', /\bcuda\b|\btriton\b/i],
  ['llm', /\bllms?\b|\blarge\s+language\s+models?\b|\bgenerative\s+ai\b|\bgenai\b|\bfoundation\s+models?\b/i],
  ['rag', /\brag\b|\bretrieval[- ]augmented\b/i],
  ['mlops', /\bmlops\b|\bml\s+infrastructure\b|\bmodel\s+serving\b|\bvllm\b/i],
  ['ai-agents', /\bai\s+agents?\b|\bagentic\b|\bmcp\b|\bmodel\s+context\s+protocol\b/i],
  ['docker', /\bdocker\b/i],
  ['kubernetes', /\bkubernetes\b|\bk8s\b/i],
  ['terraform', /\bterraform\b|\bopentofu\b|\bpulumi\b/i],
  ['aws', /\baws\b|\bamazon\s+web\s+services\b/i],
  ['gcp', /\bgcp\b|\bgoogle\s+cloud(?:\s+platform)?\b/i],
  ['azure', /\bazure\b/i],
  ['linux', /\blinux\b|\bunix\b/i],
  ['distributed-systems', /\bdistributed\s+systems?\b/i],
  ['security', /\bappsec\b|\binfosec\b|\bcybersecurity\b|\bsecurity\s+engineer\b|\bcryptograph/i],
  ['ios', /\bios\b|\bswiftui\b|\buikit\b/i],
  ['android', /\bandroid\b|\bjetpack\s+compose\b/i],
  ['figma', /\bfigma\b/i],
  ['solidity', /\bsolidity\b/i],
  ['webgl', /\bwebgl\b|\bwebgpu\b|\bthree\.?js\b/i]
];

/**
 * Extract clean, deduplicated lowercase tech/stack tags from title + department + description.
 *
 * @param {object} params
 * @param {string | null | undefined} [params.title]
 * @param {string | null | undefined} [params.department]
 * @param {string | null | undefined} [params.descriptionText]
 * @returns {string[]}
 */
export function extractTechTags({ title = null, department = null, descriptionText = null } = {}) {
  const haystack = [title, department, descriptionText].filter(Boolean).join('\n');
  if (!haystack.trim()) return [];

  const tags = [];
  for (const [tag, regex] of TECH_TAG_RULES) {
    if (regex.test(haystack)) {
      tags.push(tag);
    }
  }
  return tags;
}
