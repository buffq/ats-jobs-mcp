#!/usr/bin/env node
/**
 * `ats-jobs-mcp` — Zero-Dependency Stdio MCP Server (JSON-RPC 2.0)
 *
 * Implements Model Context Protocol over stdio (protocol 2025-03-26 & 2024-11-05).
 * Runs 100% locally via pure HTTP against official public Greenhouse, Lever, and Ashby
 * JSON Job Board APIs — ZERO API key required, ZERO headless browser, < 100 MB RSS.
 */

import {
  ATS_PLATFORMS,
  COMPANY_CATEGORIES,
  SENIORITY_LEVELS,
  benchmarkSalaries,
  getCompanyJobs,
  listVerifiedCompanies,
  searchJobs
} from '../index.js';

export const SERVER_INFO = {
  name: 'ats-jobs-mcp',
  version: '1.0.0'
};

export const SUPPORTED_PROTOCOL_VERSIONS = ['2025-03-26', '2024-11-05'];

export const MCP_TOOLS = [
  {
    name: 'search_ats_jobs',
    description:
      'Search live open roles across official public Greenhouse, Lever, and Ashby job board APIs (zero API key, pure HTTP). Query curated verified AI/Tech/Fintech/DevTools companies by category or ATS platform, OR pass arbitrary custom company boards (e.g. "greenhouse:stripe", "lever:netflix", "ashby:linear", or full ATS URLs). Returns strict Zod-validated records with parsed compensation bands, equity signals, seniority, workplace type, and tech stack tags.',
    inputSchema: {
      type: 'object',
      properties: {
        companies: {
          type: 'array',
          items: { type: 'string' },
          description:
            'Optional list of company targets: verified names/slugs (e.g. ["anthropic", "linear"]), explicit "ats:slug" ("greenhouse:stripe", "lever:netflix", "ashby:openai"), or full Greenhouse/Lever/Ashby board URLs. Omit to scan the verified catalog filtered by categories/ats.'
        },
        categories: {
          type: 'array',
          items: { type: 'string', enum: COMPANY_CATEGORIES },
          description:
            'Optional industry category filter for the verified catalog: "ai", "devtools", "fintech", "cloud", "security", "enterprise", "consumer".'
        },
        ats: {
          type: 'array',
          items: { type: 'string', enum: ATS_PLATFORMS },
          description: 'Optional ATS platform filter: "greenhouse", "lever", and/or "ashby".'
        },
        keywords: {
          type: 'string',
          description: 'Optional space-separated keywords matched against title, department, location, tech tags, and description (e.g. "staff distributed rust", "machine learning").'
        },
        location: {
          type: 'string',
          description: 'Optional case-insensitive substring filter on job locations (e.g. "San Francisco", "New York", "London", "United States").'
        },
        remote: {
          type: 'boolean',
          default: false,
          description: 'If true, return only roles classified as remote.'
        },
        workplaceType: {
          type: 'string',
          enum: ['all', 'remote', 'hybrid', 'onsite'],
          default: 'all',
          description: 'Filter by workplace model ("all", "remote", "hybrid", or "onsite").'
        },
        seniority: {
          type: 'array',
          items: { type: 'string', enum: SENIORITY_LEVELS },
          description: 'Optional seniority filter (e.g. ["senior", "staff", "principal", "manager"]).'
        },
        techTags: {
          type: 'array',
          items: { type: 'string' },
          description: 'Optional required tech stack tags (e.g. ["python", "pytorch"], ["typescript", "react"], ["rust", "kubernetes"]).'
        },
        minSalary: {
          type: 'integer',
          minimum: 1,
          description: 'Optional minimum annualized salary threshold (e.g. 180000). Automatically excludes listings without salary data.'
        },
        onlyWithSalary: {
          type: 'boolean',
          default: false,
          description: 'If true, return only jobs with an extracted salary range.'
        },
        maxBoards: {
          type: 'integer',
          minimum: 1,
          maximum: 100,
          default: 12,
          description: 'Maximum number of verified catalog boards to scan when `companies` is not specified (default 12 for fast responses).'
        },
        limit: {
          type: 'integer',
          minimum: 1,
          maximum: 200,
          default: 25,
          description: 'Maximum number of matching job records to return (default 25).'
        },
        sortBy: {
          type: 'string',
          enum: ['newest', 'salary_desc', 'company'],
          default: 'newest',
          description: 'Result ordering: "newest", "salary_desc", or "company".'
        },
        includeDescriptions: {
          type: 'boolean',
          default: true,
          description: 'Include clean plain-text job descriptions (truncated to descriptionMaxLength for compact context).'
        },
        descriptionMaxLength: {
          type: 'integer',
          minimum: 0,
          maximum: 20000,
          default: 600,
          description: 'Maximum character length for descriptionText (default 600; pass 0 for full untruncated description).'
        }
      }
    },
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: false,
      openWorldHint: true
    }
  },
  {
    name: 'get_company_jobs',
    description:
      'Fetch all open jobs for a single company directly from its official Greenhouse, Lever, or Ashby public JSON API. Accepts verified catalog names/slugs ("anthropic", "stripe", "linear"), explicit "ats:slug" ("greenhouse:airbnb", "lever:netflix", "ashby:ramp"), or full ATS board/job URLs. Supports keyword, remote, seniority, tech stack, and minimum salary filters.',
    inputSchema: {
      type: 'object',
      required: ['company'],
      properties: {
        company: {
          type: 'string',
          description:
            'Company target: catalog name/slug (e.g. "anthropic", "linear"), explicit "ats:slug" ("greenhouse:stripe", "lever:netflix", "ashby:openai"), or full ATS board URL (e.g. "https://boards.greenhouse.io/anthropic").'
        },
        keywords: {
          type: 'string',
          description: 'Optional keyword filter applied to job title, department, location, tech tags, and description.'
        },
        location: {
          type: 'string',
          description: 'Optional case-insensitive location substring filter.'
        },
        remote: {
          type: 'boolean',
          default: false,
          description: 'If true, return only remote roles.'
        },
        seniority: {
          type: 'array',
          items: { type: 'string', enum: SENIORITY_LEVELS },
          description: 'Optional seniority level filter.'
        },
        techTags: {
          type: 'array',
          items: { type: 'string' },
          description: 'Optional required tech stack tags.'
        },
        minSalary: {
          type: 'integer',
          minimum: 1,
          description: 'Optional minimum annualized salary filter.'
        },
        limit: {
          type: 'integer',
          minimum: 1,
          maximum: 200,
          default: 50,
          description: 'Maximum number of jobs to return (default 50).'
        },
        sortBy: {
          type: 'string',
          enum: ['newest', 'salary_desc', 'company'],
          default: 'newest',
          description: 'Sort order ("newest", "salary_desc", or "company").'
        },
        includeDescriptions: {
          type: 'boolean',
          default: true,
          description: 'Include clean plain-text job descriptions.'
        },
        descriptionMaxLength: {
          type: 'integer',
          minimum: 0,
          maximum: 20000,
          default: 600,
          description: 'Maximum characters per descriptionText (default 600; 0 for full text).'
        }
      }
    },
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: false,
      openWorldHint: true
    }
  },
  {
    name: 'list_verified_companies',
    description:
      'Instant offline lookup of the built-in curated catalog of live-verified Greenhouse, Lever, and Ashby tech companies (with slug, display name, ATS platform, industry category, and board URL). Filter by ATS platform, industry category, or search substring with zero network calls.',
    inputSchema: {
      type: 'object',
      properties: {
        ats: {
          type: 'string',
          enum: ['all', ...ATS_PLATFORMS],
          default: 'all',
          description: 'Filter companies by ATS platform ("greenhouse", "lever", "ashby", or "all").'
        },
        category: {
          type: 'string',
          enum: ['all', ...COMPANY_CATEGORIES],
          default: 'all',
          description: 'Filter companies by industry category ("ai", "devtools", "fintech", "cloud", "security", "enterprise", "consumer", or "all").'
        },
        search: {
          type: 'string',
          description: 'Optional case-insensitive substring matching company name or slug.'
        }
      }
    },
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false
    }
  },
  {
    name: 'analyze_salary_benchmarks',
    description:
      'Compute deterministic compensation benchmarks (min, p25, median, p75, max, mean, equity rate, and coverage %) across live Greenhouse, Lever, and Ashby job listings. Aggregates salaries cleanly by seniority level, workplace type (remote/hybrid/onsite), company, ATS platform, currency, and top tech tags without mixing currencies.',
    inputSchema: {
      type: 'object',
      properties: {
        companies: {
          type: 'array',
          items: { type: 'string' },
          description:
            'Optional list of specific companies/boards to benchmark (e.g. ["anthropic", "openai", "stripe", "ashby:linear"]). Omit to sample from the verified catalog.'
        },
        categories: {
          type: 'array',
          items: { type: 'string', enum: COMPANY_CATEGORIES },
          description: 'Optional industry categories to benchmark (e.g. ["ai", "devtools"]).'
        },
        ats: {
          type: 'array',
          items: { type: 'string', enum: ATS_PLATFORMS },
          description: 'Optional ATS platform filter.'
        },
        keywords: {
          type: 'string',
          description: 'Optional role keyword filter (e.g. "software engineer", "machine learning", "product manager").'
        },
        location: {
          type: 'string',
          description: 'Optional location substring filter (e.g. "San Francisco", "New York", "Remote").'
        },
        remote: {
          type: 'boolean',
          default: false,
          description: 'If true, benchmark only remote roles.'
        },
        seniority: {
          type: 'array',
          items: { type: 'string', enum: SENIORITY_LEVELS },
          description: 'Optional seniority level filter.'
        },
        techTags: {
          type: 'array',
          items: { type: 'string' },
          description: 'Optional required tech stack tags.'
        },
        currency: {
          type: 'string',
          description: 'Optional 3-letter ISO currency code for primary percentiles (e.g. "USD", "GBP", "EUR"). Defaults to the dominant currency in the fetched sample.'
        },
        maxBoards: {
          type: 'integer',
          minimum: 1,
          maximum: 50,
          default: 12,
          description: 'Maximum verified catalog boards to sample when `companies` is omitted (default 12).'
        },
        limit: {
          type: 'integer',
          minimum: 10,
          maximum: 2000,
          default: 500,
          description: 'Maximum matching jobs to include in the benchmark calculation (default 500).'
        }
      }
    },
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: false,
      openWorldHint: true
    }
  }
];

function okToolResult(payload) {
  return {
    content: [{ type: 'text', text: JSON.stringify(payload, null, 2) }],
    structuredContent: payload
  };
}

/**
 * Execute one MCP tool call. Accepts optional dependency overrides for deterministic offline tests.
 *
 * @param {string} name
 * @param {object} [args]
 * @param {{ searchJobs?: Function, getCompanyJobs?: Function, listVerifiedCompanies?: Function, benchmarkSalaries?: Function }} [deps]
 */
export async function handleToolCall(name, args = {}, deps = {}) {
  const safeArgs = args && typeof args === 'object' ? args : {};
  const searchFn = deps.searchJobs ?? searchJobs;
  const companyFn = deps.getCompanyJobs ?? getCompanyJobs;
  const listFn = deps.listVerifiedCompanies ?? listVerifiedCompanies;
  const benchmarkFn = deps.benchmarkSalaries ?? benchmarkSalaries;

  if (name === 'list_verified_companies') {
    const result = listFn({
      ats: safeArgs.ats ?? 'all',
      category: safeArgs.category ?? 'all',
      search: safeArgs.search ?? ''
    });
    return okToolResult(result);
  }

  if (name === 'search_ats_jobs') {
    const result = await searchFn({
      companies: safeArgs.companies,
      categories: safeArgs.categories,
      ats: safeArgs.ats,
      keywords: safeArgs.keywords,
      location: safeArgs.location,
      remote: safeArgs.remote === true,
      workplaceType: safeArgs.workplaceType ?? 'all',
      seniority: safeArgs.seniority,
      techTags: safeArgs.techTags,
      minSalary: safeArgs.minSalary,
      onlyWithSalary: safeArgs.onlyWithSalary === true,
      maxBoards: Math.min(100, Math.max(1, Number(safeArgs.maxBoards ?? 12))),
      limit: Math.min(200, Math.max(1, Number(safeArgs.limit ?? 25))),
      sortBy: safeArgs.sortBy ?? 'newest',
      includeDescriptions: safeArgs.includeDescriptions !== false,
      descriptionMaxLength:
        safeArgs.descriptionMaxLength !== undefined ? Number(safeArgs.descriptionMaxLength) : 600
    });
    return okToolResult({
      count: result.jobs.length,
      stoppedReason: result.stoppedReason,
      stats: result.stats,
      boards: result.boards,
      jobs: result.jobs
    });
  }

  if (name === 'get_company_jobs') {
    if (!safeArgs.company || typeof safeArgs.company !== 'string') {
      return {
        isError: true,
        content: [
          {
            type: 'text',
            text: 'Missing required argument: company (e.g. "anthropic", "greenhouse:stripe", "ashby:linear", or a full ATS board URL)'
          }
        ]
      };
    }
    const result = await companyFn(safeArgs.company, {
      keywords: safeArgs.keywords,
      location: safeArgs.location,
      remote: safeArgs.remote === true,
      seniority: safeArgs.seniority,
      techTags: safeArgs.techTags,
      minSalary: safeArgs.minSalary,
      limit: Math.min(200, Math.max(1, Number(safeArgs.limit ?? 50))),
      sortBy: safeArgs.sortBy ?? 'newest',
      includeDescriptions: safeArgs.includeDescriptions !== false,
      descriptionMaxLength:
        safeArgs.descriptionMaxLength !== undefined ? Number(safeArgs.descriptionMaxLength) : 600
    });
    return okToolResult(result);
  }

  if (name === 'analyze_salary_benchmarks') {
    const result = await benchmarkFn({
      companies: safeArgs.companies,
      categories: safeArgs.categories,
      ats: safeArgs.ats,
      keywords: safeArgs.keywords,
      location: safeArgs.location,
      remote: safeArgs.remote === true,
      seniority: safeArgs.seniority,
      techTags: safeArgs.techTags,
      currency: safeArgs.currency ?? null,
      maxBoards: Math.min(50, Math.max(1, Number(safeArgs.maxBoards ?? 12))),
      limit: Math.min(2000, Math.max(10, Number(safeArgs.limit ?? 500)))
    });
    return okToolResult(result);
  }

  throw new Error(`Unknown tool: ${name}`);
}

/**
 * Pure JSON-RPC 2.0 dispatcher returning a response object or `null` for notifications.
 *
 * @param {object} msg
 * @param {object} [deps]
 */
export async function dispatchJsonRpcMessage(msg, deps = {}) {
  if (!msg || typeof msg !== 'object') {
    return {
      jsonrpc: '2.0',
      id: null,
      error: { code: -32600, message: 'Invalid Request' }
    };
  }
  const { id, method, params } = msg;

  // Notifications carry no id and expect no reply.
  if (id === undefined || id === null) return null;

  try {
    if (method === 'initialize') {
      const requested =
        typeof params?.protocolVersion === 'string' ? params.protocolVersion : SUPPORTED_PROTOCOL_VERSIONS[0];
      const protocolVersion = SUPPORTED_PROTOCOL_VERSIONS.includes(requested)
        ? requested
        : SUPPORTED_PROTOCOL_VERSIONS[0];
      return {
        jsonrpc: '2.0',
        id,
        result: {
          protocolVersion,
          capabilities: { tools: {} },
          serverInfo: SERVER_INFO
        }
      };
    }

    if (method === 'ping') {
      return { jsonrpc: '2.0', id, result: {} };
    }

    if (method === 'tools/list') {
      return { jsonrpc: '2.0', id, result: { tools: MCP_TOOLS } };
    }

    if (method === 'resources/list') {
      return { jsonrpc: '2.0', id, result: { resources: [] } };
    }

    if (method === 'prompts/list') {
      return { jsonrpc: '2.0', id, result: { prompts: [] } };
    }

    if (method === 'tools/call') {
      try {
        const res = await handleToolCall(params?.name, params?.arguments || {}, deps);
        return { jsonrpc: '2.0', id, result: res };
      } catch (err) {
        return {
          jsonrpc: '2.0',
          id,
          result: {
            isError: true,
            content: [{ type: 'text', text: `Tool execution error: ${err?.message || err}` }]
          }
        };
      }
    }

    return {
      jsonrpc: '2.0',
      id,
      error: { code: -32601, message: `Method not found: ${method}` }
    };
  } catch (err) {
    return {
      jsonrpc: '2.0',
      id,
      error: { code: -32603, message: err?.message || String(err) }
    };
  }
}

/**
 * Start the stdio JSON-RPC 2.0 MCP server loop.
 * Redirects `console.log` -> `console.error` so stdout remains strictly clean JSON-RPC.
 */
export function startMcpServer({ input = process.stdin, output = process.stdout, deps = {} } = {}) {
  console.log = (...args) => console.error('[ats-jobs-mcp]', ...args);

  const sendResponse = (msg) => {
    if (msg) output.write(`${JSON.stringify(msg)}\n`);
  };

  let buffer = '';
  const processLine = async (rawLine) => {
    const line = rawLine.trim();
    if (!line || line.startsWith('Content-Length:') || line.startsWith('Content-Type:')) return;
    let parsed;
    try {
      parsed = JSON.parse(line);
    } catch {
      sendResponse({
        jsonrpc: '2.0',
        id: null,
        error: { code: -32700, message: 'Parse error: invalid JSON' }
      });
      return;
    }
    const response = await dispatchJsonRpcMessage(parsed, deps);
    sendResponse(response);
  };

  let chain = Promise.resolve();
  input.setEncoding('utf8');
  input.on('data', (chunk) => {
    buffer += chunk;
    let newlineIdx;
    while ((newlineIdx = buffer.indexOf('\n')) !== -1) {
      const line = buffer.slice(0, newlineIdx);
      buffer = buffer.slice(newlineIdx + 1);
      chain = chain.then(() => processLine(line));
    }
  });
  input.on('end', () => {
    if (buffer.trim()) {
      const remainder = buffer;
      buffer = '';
      chain = chain.then(() => processLine(remainder));
    }
  });
}

const isDirectRun =
  process.argv[1] && process.argv[1].replace(/\\/g, '/').endsWith('src/mcp/server.js');
if (isDirectRun) {
  startMcpServer();
}
