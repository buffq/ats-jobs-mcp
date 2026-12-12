/**
 * Curated catalog of 166 live-verified Greenhouse, Lever, and Ashby job boards
 * (verified live on 2026-12-12 against official public JSON APIs).
 *
 * Supports filtering by ATS platform (`greenhouse|lever|ashby`), industry category
 * (`ai`, `devtools`, `fintech`, `cloud`, `security`, `enterprise`, `consumer`),
 * substring search, and resolving arbitrary user-supplied company targets
 * (`greenhouse:stripe`, `lever:netflix`, `ashby:linear`, full board URLs, or bare catalog names/slugs).
 */

import { buildBoardUrl, parseBoardRef } from '../lib/ats-client.js';

export const CATALOG_VERIFIED_DATE = '2026-12-12';

export const COMPANY_CATEGORIES = [
  'ai',
  'devtools',
  'fintech',
  'cloud',
  'security',
  'enterprise',
  'consumer'
];

/**
 * All 166 live-verified public ATS job boards across Greenhouse (60),
 * Lever (36), and Ashby (70).
 */
export const VERIFIED_COMPANIES = [
  {"slug":"andurilindustries","name":"Anduril","ats":"greenhouse","category":"ai","boardUrl":"https://boards.greenhouse.io/andurilindustries"},
  {"slug":"anthropic","name":"Anthropic","ats":"greenhouse","category":"ai","boardUrl":"https://boards.greenhouse.io/anthropic"},
  {"slug":"coreweave","name":"CoreWeave","ats":"greenhouse","category":"ai","boardUrl":"https://boards.greenhouse.io/coreweave"},
  {"slug":"scaleai","name":"Scale AI","ats":"greenhouse","category":"ai","boardUrl":"https://boards.greenhouse.io/scaleai"},
  {"slug":"figureai","name":"Figure AI","ats":"greenhouse","category":"ai","boardUrl":"https://boards.greenhouse.io/figureai"},
  {"slug":"gleanwork","name":"Glean","ats":"greenhouse","category":"ai","boardUrl":"https://boards.greenhouse.io/gleanwork"},
  {"slug":"nuro","name":"Nuro","ats":"greenhouse","category":"ai","boardUrl":"https://boards.greenhouse.io/nuro"},
  {"slug":"togetherai","name":"Together AI","ats":"greenhouse","category":"ai","boardUrl":"https://boards.greenhouse.io/togetherai"},
  {"slug":"heygen","name":"HeyGen","ats":"greenhouse","category":"ai","boardUrl":"https://boards.greenhouse.io/heygen"},
  {"slug":"assemblyai","name":"AssemblyAI","ats":"greenhouse","category":"ai","boardUrl":"https://boards.greenhouse.io/assemblyai"},
  {"slug":"arizeai","name":"Arize AI","ats":"greenhouse","category":"ai","boardUrl":"https://boards.greenhouse.io/arizeai"},
  {"slug":"descript","name":"Descript","ats":"greenhouse","category":"ai","boardUrl":"https://boards.greenhouse.io/descript"},
  {"slug":"databricks","name":"Databricks","ats":"greenhouse","category":"cloud","boardUrl":"https://boards.greenhouse.io/databricks"},
  {"slug":"cloudflare","name":"Cloudflare","ats":"greenhouse","category":"cloud","boardUrl":"https://boards.greenhouse.io/cloudflare"},
  {"slug":"mongodb","name":"MongoDB","ats":"greenhouse","category":"cloud","boardUrl":"https://boards.greenhouse.io/mongodb"},
  {"slug":"datadog","name":"Datadog","ats":"greenhouse","category":"cloud","boardUrl":"https://boards.greenhouse.io/datadog"},
  {"slug":"elastic","name":"Elastic","ats":"greenhouse","category":"cloud","boardUrl":"https://boards.greenhouse.io/elastic"},
  {"slug":"twilio","name":"Twilio","ats":"greenhouse","category":"cloud","boardUrl":"https://boards.greenhouse.io/twilio"},
  {"slug":"fastly","name":"Fastly","ats":"greenhouse","category":"cloud","boardUrl":"https://boards.greenhouse.io/fastly"},
  {"slug":"cockroachlabs","name":"Cockroach Labs","ats":"greenhouse","category":"cloud","boardUrl":"https://boards.greenhouse.io/cockroachlabs"},
  {"slug":"spacex","name":"SpaceX","ats":"greenhouse","category":"consumer","boardUrl":"https://boards.greenhouse.io/spacex"},
  {"slug":"roblox","name":"Roblox","ats":"greenhouse","category":"consumer","boardUrl":"https://boards.greenhouse.io/roblox"},
  {"slug":"reddit","name":"Reddit","ats":"greenhouse","category":"consumer","boardUrl":"https://boards.greenhouse.io/reddit"},
  {"slug":"airbnb","name":"Airbnb","ats":"greenhouse","category":"consumer","boardUrl":"https://boards.greenhouse.io/airbnb"},
  {"slug":"lyft","name":"Lyft","ats":"greenhouse","category":"consumer","boardUrl":"https://boards.greenhouse.io/lyft"},
  {"slug":"instacart","name":"Instacart","ats":"greenhouse","category":"consumer","boardUrl":"https://boards.greenhouse.io/instacart"},
  {"slug":"duolingo","name":"Duolingo","ats":"greenhouse","category":"consumer","boardUrl":"https://boards.greenhouse.io/duolingo"},
  {"slug":"discord","name":"Discord","ats":"greenhouse","category":"consumer","boardUrl":"https://boards.greenhouse.io/discord"},
  {"slug":"gitlab","name":"GitLab","ats":"greenhouse","category":"devtools","boardUrl":"https://boards.greenhouse.io/gitlab"},
  {"slug":"fivetran","name":"Fivetran","ats":"greenhouse","category":"devtools","boardUrl":"https://boards.greenhouse.io/fivetran"},
  {"slug":"grafanalabs","name":"Grafana Labs","ats":"greenhouse","category":"devtools","boardUrl":"https://boards.greenhouse.io/grafanalabs"},
  {"slug":"vercel","name":"Vercel","ats":"greenhouse","category":"devtools","boardUrl":"https://boards.greenhouse.io/vercel"},
  {"slug":"pagerduty","name":"PagerDuty","ats":"greenhouse","category":"devtools","boardUrl":"https://boards.greenhouse.io/pagerduty"},
  {"slug":"launchdarkly","name":"LaunchDarkly","ats":"greenhouse","category":"devtools","boardUrl":"https://boards.greenhouse.io/launchdarkly"},
  {"slug":"honeycomb","name":"Honeycomb","ats":"greenhouse","category":"devtools","boardUrl":"https://boards.greenhouse.io/honeycomb"},
  {"slug":"circleci","name":"CircleCI","ats":"greenhouse","category":"devtools","boardUrl":"https://boards.greenhouse.io/circleci"},
  {"slug":"buildkite","name":"Buildkite","ats":"greenhouse","category":"devtools","boardUrl":"https://boards.greenhouse.io/buildkite"},
  {"slug":"axiom","name":"Axiom","ats":"greenhouse","category":"devtools","boardUrl":"https://boards.greenhouse.io/axiom"},
  {"slug":"planetscale","name":"PlanetScale","ats":"greenhouse","category":"devtools","boardUrl":"https://boards.greenhouse.io/planetscale"},
  {"slug":"figma","name":"Figma","ats":"greenhouse","category":"enterprise","boardUrl":"https://boards.greenhouse.io/figma"},
  {"slug":"intercom","name":"Intercom (Fin)","ats":"greenhouse","category":"enterprise","boardUrl":"https://boards.greenhouse.io/intercom"},
  {"slug":"klaviyo","name":"Klaviyo","ats":"greenhouse","category":"enterprise","boardUrl":"https://boards.greenhouse.io/klaviyo"},
  {"slug":"dropbox","name":"Dropbox","ats":"greenhouse","category":"enterprise","boardUrl":"https://boards.greenhouse.io/dropbox"},
  {"slug":"gusto","name":"Gusto","ats":"greenhouse","category":"enterprise","boardUrl":"https://boards.greenhouse.io/gusto"},
  {"slug":"airtable","name":"Airtable","ats":"greenhouse","category":"enterprise","boardUrl":"https://boards.greenhouse.io/airtable"},
  {"slug":"stripe","name":"Stripe","ats":"greenhouse","category":"fintech","boardUrl":"https://boards.greenhouse.io/stripe"},
  {"slug":"brex","name":"Brex","ats":"greenhouse","category":"fintech","boardUrl":"https://boards.greenhouse.io/brex"},
  {"slug":"coinbase","name":"Coinbase","ats":"greenhouse","category":"fintech","boardUrl":"https://boards.greenhouse.io/coinbase"},
  {"slug":"adyen","name":"Adyen","ats":"greenhouse","category":"fintech","boardUrl":"https://boards.greenhouse.io/adyen"},
  {"slug":"affirm","name":"Affirm","ats":"greenhouse","category":"fintech","boardUrl":"https://boards.greenhouse.io/affirm"},
  {"slug":"robinhood","name":"Robinhood","ats":"greenhouse","category":"fintech","boardUrl":"https://boards.greenhouse.io/robinhood"},
  {"slug":"chime","name":"Chime","ats":"greenhouse","category":"fintech","boardUrl":"https://boards.greenhouse.io/chime"},
  {"slug":"monzo","name":"Monzo","ats":"greenhouse","category":"fintech","boardUrl":"https://boards.greenhouse.io/monzo"},
  {"slug":"mercury","name":"Mercury","ats":"greenhouse","category":"fintech","boardUrl":"https://boards.greenhouse.io/mercury"},
  {"slug":"carta","name":"Carta","ats":"greenhouse","category":"fintech","boardUrl":"https://boards.greenhouse.io/carta"},
  {"slug":"verkada","name":"Verkada","ats":"greenhouse","category":"security","boardUrl":"https://boards.greenhouse.io/verkada"},
  {"slug":"zscaler","name":"Zscaler","ats":"greenhouse","category":"security","boardUrl":"https://boards.greenhouse.io/zscaler"},
  {"slug":"okta","name":"Okta","ats":"greenhouse","category":"security","boardUrl":"https://boards.greenhouse.io/okta"},
  {"slug":"chainguard","name":"Chainguard","ats":"greenhouse","category":"security","boardUrl":"https://boards.greenhouse.io/chainguard"},
  {"slug":"tailscale","name":"Tailscale","ats":"greenhouse","category":"security","boardUrl":"https://boards.greenhouse.io/tailscale"},
  {"slug":"palantir","name":"Palantir","ats":"lever","category":"ai","boardUrl":"https://jobs.lever.co/palantir"},
  {"slug":"zoox","name":"Zoox","ats":"lever","category":"ai","boardUrl":"https://jobs.lever.co/zoox"},
  {"slug":"waabi","name":"Waabi","ats":"lever","category":"ai","boardUrl":"https://jobs.lever.co/waabi"},
  {"slug":"rigetti","name":"Rigetti","ats":"lever","category":"ai","boardUrl":"https://jobs.lever.co/rigetti"},
  {"slug":"dexterity","name":"Dexterity","ats":"lever","category":"ai","boardUrl":"https://jobs.lever.co/dexterity"},
  {"slug":"matillion","name":"Matillion","ats":"lever","category":"cloud","boardUrl":"https://jobs.lever.co/matillion"},
  {"slug":"cloudinary","name":"Cloudinary","ats":"lever","category":"cloud","boardUrl":"https://jobs.lever.co/cloudinary"},
  {"slug":"snaplogic","name":"SnapLogic","ats":"lever","category":"cloud","boardUrl":"https://jobs.lever.co/snaplogic"},
  {"slug":"kinsta","name":"Kinsta","ats":"lever","category":"cloud","boardUrl":"https://jobs.lever.co/kinsta"},
  {"slug":"gopuff","name":"Gopuff","ats":"lever","category":"consumer","boardUrl":"https://jobs.lever.co/gopuff"},
  {"slug":"lyrahealth","name":"Lyra Health","ats":"lever","category":"consumer","boardUrl":"https://jobs.lever.co/lyrahealth"},
  {"slug":"matchgroup","name":"Match Group","ats":"lever","category":"consumer","boardUrl":"https://jobs.lever.co/matchgroup"},
  {"slug":"ro","name":"Ro","ats":"lever","category":"consumer","boardUrl":"https://jobs.lever.co/ro"},
  {"slug":"rover","name":"Rover","ats":"lever","category":"consumer","boardUrl":"https://jobs.lever.co/rover"},
  {"slug":"logrocket","name":"LogRocket","ats":"lever","category":"devtools","boardUrl":"https://jobs.lever.co/logrocket"},
  {"slug":"fly","name":"Fly.io","ats":"lever","category":"devtools","boardUrl":"https://jobs.lever.co/fly"},
  {"slug":"veeva","name":"Veeva","ats":"lever","category":"enterprise","boardUrl":"https://jobs.lever.co/veeva"},
  {"slug":"kpler","name":"Kpler","ats":"lever","category":"enterprise","boardUrl":"https://jobs.lever.co/kpler"},
  {"slug":"aledade","name":"Aledade","ats":"lever","category":"enterprise","boardUrl":"https://jobs.lever.co/aledade"},
  {"slug":"contentsquare","name":"Contentsquare","ats":"lever","category":"enterprise","boardUrl":"https://jobs.lever.co/contentsquare"},
  {"slug":"mindtickle","name":"Mindtickle","ats":"lever","category":"enterprise","boardUrl":"https://jobs.lever.co/mindtickle"},
  {"slug":"outreach","name":"Outreach","ats":"lever","category":"enterprise","boardUrl":"https://jobs.lever.co/outreach"},
  {"slug":"olo","name":"Olo","ats":"lever","category":"enterprise","boardUrl":"https://jobs.lever.co/olo"},
  {"slug":"quantummetric","name":"Quantum Metric","ats":"lever","category":"enterprise","boardUrl":"https://jobs.lever.co/quantummetric"},
  {"slug":"pigment","name":"Pigment","ats":"lever","category":"fintech","boardUrl":"https://jobs.lever.co/pigment"},
  {"slug":"coupa","name":"Coupa","ats":"lever","category":"fintech","boardUrl":"https://jobs.lever.co/coupa"},
  {"slug":"angellist","name":"AngelList","ats":"lever","category":"fintech","boardUrl":"https://jobs.lever.co/angellist"},
  {"slug":"moonpay","name":"MoonPay","ats":"lever","category":"fintech","boardUrl":"https://jobs.lever.co/moonpay"},
  {"slug":"wealthfront","name":"Wealthfront","ats":"lever","category":"fintech","boardUrl":"https://jobs.lever.co/wealthfront"},
  {"slug":"greenlight","name":"Greenlight","ats":"lever","category":"fintech","boardUrl":"https://jobs.lever.co/greenlight"},
  {"slug":"anchorage","name":"Anchorage Digital","ats":"lever","category":"fintech","boardUrl":"https://jobs.lever.co/anchorage"},
  {"slug":"offchainlabs","name":"Offchain Labs","ats":"lever","category":"fintech","boardUrl":"https://jobs.lever.co/offchainlabs"},
  {"slug":"binance","name":"Binance","ats":"lever","category":"fintech","boardUrl":"https://jobs.lever.co/binance"},
  {"slug":"saviynt","name":"Saviynt","ats":"lever","category":"security","boardUrl":"https://jobs.lever.co/saviynt"},
  {"slug":"certik","name":"CertiK","ats":"lever","category":"security","boardUrl":"https://jobs.lever.co/certik"},
  {"slug":"sonatype","name":"Sonatype","ats":"lever","category":"security","boardUrl":"https://jobs.lever.co/sonatype"},
  {"slug":"openai","name":"OpenAI","ats":"ashby","category":"ai","boardUrl":"https://jobs.ashbyhq.com/openai"},
  {"slug":"harvey","name":"Harvey","ats":"ashby","category":"ai","boardUrl":"https://jobs.ashbyhq.com/harvey"},
  {"slug":"sierra","name":"Sierra","ats":"ashby","category":"ai","boardUrl":"https://jobs.ashbyhq.com/sierra"},
  {"slug":"cognition","name":"Cognition","ats":"ashby","category":"ai","boardUrl":"https://jobs.ashbyhq.com/cognition"},
  {"slug":"perplexity","name":"Perplexity","ats":"ashby","category":"ai","boardUrl":"https://jobs.ashbyhq.com/perplexity"},
  {"slug":"wayve","name":"Wayve","ats":"ashby","category":"ai","boardUrl":"https://jobs.ashbyhq.com/wayve"},
  {"slug":"cohere","name":"Cohere","ats":"ashby","category":"ai","boardUrl":"https://jobs.ashbyhq.com/cohere"},
  {"slug":"lambda","name":"Lambda","ats":"ashby","category":"ai","boardUrl":"https://jobs.ashbyhq.com/lambda"},
  {"slug":"cerebras","name":"Cerebras","ats":"ashby","category":"ai","boardUrl":"https://jobs.ashbyhq.com/cerebras"},
  {"slug":"baseten","name":"Baseten","ats":"ashby","category":"ai","boardUrl":"https://jobs.ashbyhq.com/baseten"},
  {"slug":"langchain","name":"LangChain","ats":"ashby","category":"ai","boardUrl":"https://jobs.ashbyhq.com/langchain"},
  {"slug":"fireworks","name":"Fireworks AI","ats":"ashby","category":"ai","boardUrl":"https://jobs.ashbyhq.com/fireworks"},
  {"slug":"mercor","name":"Mercor","ats":"ashby","category":"ai","boardUrl":"https://jobs.ashbyhq.com/mercor"},
  {"slug":"decagon","name":"Decagon","ats":"ashby","category":"ai","boardUrl":"https://jobs.ashbyhq.com/decagon"},
  {"slug":"elevenlabs","name":"ElevenLabs","ats":"ashby","category":"ai","boardUrl":"https://jobs.ashbyhq.com/elevenlabs"},
  {"slug":"lovable","name":"Lovable","ats":"ashby","category":"ai","boardUrl":"https://jobs.ashbyhq.com/lovable"},
  {"slug":"factory","name":"Factory","ats":"ashby","category":"ai","boardUrl":"https://jobs.ashbyhq.com/factory"},
  {"slug":"modal","name":"Modal","ats":"ashby","category":"ai","boardUrl":"https://jobs.ashbyhq.com/modal"},
  {"slug":"claylabs","name":"Clay","ats":"ashby","category":"ai","boardUrl":"https://jobs.ashbyhq.com/claylabs"},
  {"slug":"writer","name":"Writer","ats":"ashby","category":"ai","boardUrl":"https://jobs.ashbyhq.com/writer"},
  {"slug":"suno","name":"Suno","ats":"ashby","category":"ai","boardUrl":"https://jobs.ashbyhq.com/suno"},
  {"slug":"physicalintelligence","name":"Physical Intelligence","ats":"ashby","category":"ai","boardUrl":"https://jobs.ashbyhq.com/physicalintelligence"},
  {"slug":"deepgram","name":"Deepgram","ats":"ashby","category":"ai","boardUrl":"https://jobs.ashbyhq.com/deepgram"},
  {"slug":"braintrust","name":"Braintrust","ats":"ashby","category":"ai","boardUrl":"https://jobs.ashbyhq.com/braintrust"},
  {"slug":"pinecone","name":"Pinecone","ats":"ashby","category":"ai","boardUrl":"https://jobs.ashbyhq.com/pinecone"},
  {"slug":"snowflake","name":"Snowflake","ats":"ashby","category":"cloud","boardUrl":"https://jobs.ashbyhq.com/snowflake"},
  {"slug":"sanity","name":"Sanity","ats":"ashby","category":"cloud","boardUrl":"https://jobs.ashbyhq.com/sanity"},
  {"slug":"redis","name":"Redis","ats":"ashby","category":"cloud","boardUrl":"https://jobs.ashbyhq.com/redis"},
  {"slug":"webflow","name":"Webflow","ats":"ashby","category":"cloud","boardUrl":"https://jobs.ashbyhq.com/webflow"},
  {"slug":"skydio","name":"Skydio","ats":"ashby","category":"consumer","boardUrl":"https://jobs.ashbyhq.com/skydio"},
  {"slug":"whoop","name":"Whoop","ats":"ashby","category":"consumer","boardUrl":"https://jobs.ashbyhq.com/whoop"},
  {"slug":"strava","name":"Strava","ats":"ashby","category":"consumer","boardUrl":"https://jobs.ashbyhq.com/strava"},
  {"slug":"substack","name":"Substack","ats":"ashby","category":"consumer","boardUrl":"https://jobs.ashbyhq.com/substack"},
  {"slug":"clickhouse","name":"ClickHouse","ats":"ashby","category":"devtools","boardUrl":"https://jobs.ashbyhq.com/clickhouse"},
  {"slug":"temporal","name":"Temporal","ats":"ashby","category":"devtools","boardUrl":"https://jobs.ashbyhq.com/temporal"},
  {"slug":"n8n","name":"n8n","ats":"ashby","category":"devtools","boardUrl":"https://jobs.ashbyhq.com/n8n"},
  {"slug":"supabase","name":"Supabase","ats":"ashby","category":"devtools","boardUrl":"https://jobs.ashbyhq.com/supabase"},
  {"slug":"hex","name":"Hex","ats":"ashby","category":"devtools","boardUrl":"https://jobs.ashbyhq.com/hex"},
  {"slug":"render","name":"Render","ats":"ashby","category":"devtools","boardUrl":"https://jobs.ashbyhq.com/render"},
  {"slug":"sentry","name":"Sentry","ats":"ashby","category":"devtools","boardUrl":"https://jobs.ashbyhq.com/sentry"},
  {"slug":"docker","name":"Docker","ats":"ashby","category":"devtools","boardUrl":"https://jobs.ashbyhq.com/docker"},
  {"slug":"replit","name":"Replit","ats":"ashby","category":"devtools","boardUrl":"https://jobs.ashbyhq.com/replit"},
  {"slug":"linear","name":"Linear","ats":"ashby","category":"devtools","boardUrl":"https://jobs.ashbyhq.com/linear"},
  {"slug":"incident","name":"incident.io","ats":"ashby","category":"devtools","boardUrl":"https://jobs.ashbyhq.com/incident"},
  {"slug":"workos","name":"WorkOS","ats":"ashby","category":"devtools","boardUrl":"https://jobs.ashbyhq.com/workos"},
  {"slug":"apify","name":"Apify","ats":"ashby","category":"devtools","boardUrl":"https://jobs.ashbyhq.com/apify"},
  {"slug":"posthog","name":"PostHog","ats":"ashby","category":"devtools","boardUrl":"https://jobs.ashbyhq.com/posthog"},
  {"slug":"resend","name":"Resend","ats":"ashby","category":"devtools","boardUrl":"https://jobs.ashbyhq.com/resend"},
  {"slug":"railway","name":"Railway","ats":"ashby","category":"devtools","boardUrl":"https://jobs.ashbyhq.com/railway"},
  {"slug":"motherduck","name":"MotherDuck","ats":"ashby","category":"devtools","boardUrl":"https://jobs.ashbyhq.com/motherduck"},
  {"slug":"notion","name":"Notion","ats":"ashby","category":"enterprise","boardUrl":"https://jobs.ashbyhq.com/notion"},
  {"slug":"ashby","name":"Ashby","ats":"ashby","category":"enterprise","boardUrl":"https://jobs.ashbyhq.com/ashby"},
  {"slug":"benchling","name":"Benchling","ats":"ashby","category":"enterprise","boardUrl":"https://jobs.ashbyhq.com/benchling"},
  {"slug":"clickup","name":"ClickUp","ats":"ashby","category":"enterprise","boardUrl":"https://jobs.ashbyhq.com/clickup"},
  {"slug":"amplitude","name":"Amplitude","ats":"ashby","category":"enterprise","boardUrl":"https://jobs.ashbyhq.com/amplitude"},
  {"slug":"apollo","name":"Apollo.io","ats":"ashby","category":"enterprise","boardUrl":"https://jobs.ashbyhq.com/apollo"},
  {"slug":"pennylane","name":"Pennylane","ats":"ashby","category":"fintech","boardUrl":"https://jobs.ashbyhq.com/pennylane"},
  {"slug":"ramp","name":"Ramp","ats":"ashby","category":"fintech","boardUrl":"https://jobs.ashbyhq.com/ramp"},
  {"slug":"plaid","name":"Plaid","ats":"ashby","category":"fintech","boardUrl":"https://jobs.ashbyhq.com/plaid"},
  {"slug":"nubank","name":"Nubank","ats":"ashby","category":"fintech","boardUrl":"https://jobs.ashbyhq.com/nubank"},
  {"slug":"qonto","name":"Qonto","ats":"ashby","category":"fintech","boardUrl":"https://jobs.ashbyhq.com/qonto"},
  {"slug":"kalshi","name":"Kalshi","ats":"ashby","category":"fintech","boardUrl":"https://jobs.ashbyhq.com/kalshi"},
  {"slug":"polymarket","name":"Polymarket","ats":"ashby","category":"fintech","boardUrl":"https://jobs.ashbyhq.com/polymarket"},
  {"slug":"wealthsimple","name":"Wealthsimple","ats":"ashby","category":"fintech","boardUrl":"https://jobs.ashbyhq.com/wealthsimple"},
  {"slug":"1password","name":"1Password","ats":"ashby","category":"security","boardUrl":"https://jobs.ashbyhq.com/1password"},
  {"slug":"vanta","name":"Vanta","ats":"ashby","category":"security","boardUrl":"https://jobs.ashbyhq.com/vanta"},
  {"slug":"snyk","name":"Snyk","ats":"ashby","category":"security","boardUrl":"https://jobs.ashbyhq.com/snyk"},
  {"slug":"goteleport","name":"Teleport","ats":"ashby","category":"security","boardUrl":"https://jobs.ashbyhq.com/goteleport"},
  {"slug":"socket","name":"Socket","ats":"ashby","category":"security","boardUrl":"https://jobs.ashbyhq.com/socket"},
  {"slug":"semgrep","name":"Semgrep","ats":"ashby","category":"security","boardUrl":"https://jobs.ashbyhq.com/semgrep"}
];

const byKey = new Map();
const bySlug = new Map();
const byNameLower = new Map();

for (const company of VERIFIED_COMPANIES) {
  const key = `${company.ats}:${company.slug.toLowerCase()}`;
  byKey.set(key, company);
  if (!bySlug.has(company.slug.toLowerCase())) {
    bySlug.set(company.slug.toLowerCase(), company);
  }
  byNameLower.set(company.name.toLowerCase(), company);
}

/**
 * Look up a verified company by `ats:slug`, bare slug, or exact company display name.
 * @param {string} raw
 */
export function findVerifiedCompany(raw) {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const lower = trimmed.toLowerCase();

  if (byKey.has(lower)) return byKey.get(lower);
  if (bySlug.has(lower)) return bySlug.get(lower);
  if (byNameLower.has(lower)) return byNameLower.get(lower);

  // Normalized alphanumeric lookup (e.g. "scale ai" -> "scaleai", "hugging face" -> "huggingface")
  const compact = lower.replace(/[^a-z0-9]/g, '');
  for (const company of VERIFIED_COMPANIES) {
    if (
      company.slug.toLowerCase().replace(/[^a-z0-9]/g, '') === compact ||
      company.name.toLowerCase().replace(/[^a-z0-9]/g, '') === compact
    ) {
      return company;
    }
  }
  return null;
}

/**
 * Filter the verified company catalog by ATS platform, category, and/or search substring.
 *
 * @param {object} [filters]
 * @param {string | string[]} [filters.ats]
 * @param {string | string[]} [filters.categories]
 * @param {string} [filters.search]
 */
export function filterVerifiedCompanies({ ats = null, categories = null, search = null } = {}) {
  const atsSet = new Set(
    (Array.isArray(ats) ? ats : ats ? String(ats).split(',') : [])
      .map((s) => String(s).trim().toLowerCase())
      .filter((s) => s && s !== 'all')
  );
  const catSet = new Set(
    (Array.isArray(categories) ? categories : categories ? String(categories).split(',') : [])
      .map((s) => String(s).trim().toLowerCase())
      .filter((s) => s && s !== 'all')
  );
  const q = String(search || '').trim().toLowerCase();

  return VERIFIED_COMPANIES.filter((c) => {
    if (atsSet.size > 0 && !atsSet.has(c.ats)) return false;
    if (catSet.size > 0 && !catSet.has(c.category)) return false;
    if (q) {
      const hay = `${c.name} ${c.slug} ${c.ats} ${c.category}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

/**
 * Resolve any user target (explicit `ats:slug`, full Greenhouse/Lever/Ashby URL,
 * descriptor object, or bare catalog company slug/name) into a normalized board target.
 *
 * @param {string | object} raw
 * @returns {{ ats: 'greenhouse'|'lever'|'ashby', slug: string, name: string, category: string | null, boardUrl: string, jobId?: string | null, region?: 'us'|'eu', isCatalog: boolean } | null}
 */
export function resolveCompanyTarget(raw) {
  // 1. Explicit ATS prefix, URL, or descriptor object
  const parsed = parseBoardRef(raw);
  if (parsed) {
    const catalogMatch = byKey.get(`${parsed.ats}:${parsed.slug.toLowerCase()}`) || null;
    return {
      ats: parsed.ats,
      slug: parsed.slug,
      name: parsed.name || catalogMatch?.name || parsed.slug,
      category: parsed.category ?? catalogMatch?.category ?? null,
      boardUrl: catalogMatch?.boardUrl || buildBoardUrl(parsed.ats, parsed.slug, parsed.region),
      jobId: parsed.jobId || null,
      region: parsed.region || 'us',
      isCatalog: Boolean(catalogMatch)
    };
  }

  // 2. Bare catalog slug or company name
  if (typeof raw === 'string') {
    const found = findVerifiedCompany(raw);
    if (found) {
      return {
        ats: found.ats,
        slug: found.slug,
        name: found.name,
        category: found.category,
        boardUrl: found.boardUrl || buildBoardUrl(found.ats, found.slug),
        jobId: null,
        region: 'us',
        isCatalog: true
      };
    }
  }

  return null;
}

/**
 * Summarize verified catalog counts by ATS platform and category.
 */
export function getCatalogSummary() {
  const byAts = { greenhouse: 0, lever: 0, ashby: 0 };
  const byCategory = {};
  for (const c of VERIFIED_COMPANIES) {
    if (byAts[c.ats] !== undefined) byAts[c.ats] += 1;
    byCategory[c.category] = (byCategory[c.category] || 0) + 1;
  }
  return {
    totalCompanies: VERIFIED_COMPANIES.length,
    verifiedDate: CATALOG_VERIFIED_DATE,
    byAts,
    byCategory
  };
}
