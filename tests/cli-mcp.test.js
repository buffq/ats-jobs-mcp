import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { PassThrough } from 'node:stream';

import {
  CLI_VERSION,
  escapeCsvCell,
  formatBenchmarksTable,
  formatCompaniesTable,
  formatJobsCsv,
  formatJobsTable,
  formatSalaryCell,
  parseCliArgs,
  runCli
} from '../src/cli.js';
import {
  MCP_TOOLS,
  SERVER_INFO,
  SUPPORTED_PROTOCOL_VERSIONS,
  dispatchJsonRpcMessage,
  handleToolCall,
  startMcpServer
} from '../src/mcp/server.js';

function createMemoryStream() {
  let buf = '';
  return {
    write(chunk) {
      buf += String(chunk);
    },
    text() {
      return buf;
    }
  };
}

const SAMPLE_JOB = {
  id: 'ashby:linear:job-1',
  ats: 'ashby',
  companySlug: 'linear',
  companyName: 'Linear',
  companyCategory: 'devtools',
  title: 'Staff Product Engineer',
  department: 'Engineering',
  team: 'Core',
  location: 'Remote - US / EU',
  locations: ['Remote - US / EU'],
  workplaceType: 'remote',
  employmentType: 'full_time',
  seniority: 'staff',
  salaryMin: 210000,
  salaryMax: 250000,
  salaryCurrency: 'USD',
  salaryInterval: 'year',
  salaryRaw: '$210K – $250K • Offers Equity',
  hasEquity: true,
  techTags: ['typescript', 'react', 'node'],
  descriptionText: 'Build fast software tools.',
  applyUrl: 'https://jobs.ashbyhq.com/linear/job-1/application',
  jobUrl: 'https://jobs.ashbyhq.com/linear/job-1',
  publishedAtIso: '2026-12-01T10:00:00.000Z',
  updatedAtIso: '2026-12-05T10:00:00.000Z'
};

describe('CLI — argument parser & formatters', () => {
  test('parses flags, equals syntax, repeated multi-flags, bool flags, and --no-* negation', () => {
    const parsed = parseCliArgs([
      'search',
      '--companies',
      'anthropic',
      '--companies=ashby:linear',
      '--categories',
      'ai,devtools',
      '--remote',
      '--min-salary',
      '180000',
      '--no-descriptions',
      '--format=json'
    ]);
    assert.equal(parsed.command, 'search');
    assert.deepEqual(parsed.flags.companies, ['anthropic', 'ashby:linear']);
    assert.deepEqual(parsed.flags.categories, ['ai,devtools']);
    assert.equal(parsed.flags.remote, true);
    assert.equal(parsed.flags['min-salary'], '180000');
    assert.equal(parsed.flags.descriptions, false);
    assert.equal(parsed.flags.format, 'json');
  });

  test('escapes CSV cells per RFC 4180 and formats jobs CSV/Table/Salary', () => {
    assert.equal(escapeCsvCell('plain'), 'plain');
    assert.equal(escapeCsvCell('San Francisco, CA'), '"San Francisco, CA"');
    assert.equal(escapeCsvCell('He said "hi"'), '"He said ""hi"""');
    assert.equal(escapeCsvCell(['python', 'rust']), 'python; rust');
    assert.equal(escapeCsvCell(null), '');

    const csv = formatJobsCsv([SAMPLE_JOB]);
    const lines = csv.split('\n');
    assert.equal(lines.length, 2);
    assert.ok(lines[0].startsWith('id,ats,companySlug,'));
    assert.ok(lines[1].includes('ashby:linear:job-1'));

    const table = formatJobsTable([SAMPLE_JOB]);
    assert.ok(table.includes('Linear'));
    assert.ok(table.includes('Staff Product Engineer'));
    assert.ok(table.includes('USD 210k-250k +eq'));
    assert.equal(formatJobsTable([]), 'No jobs matched the given criteria.');
    assert.equal(formatSalaryCell({ salaryMin: 65, salaryMax: 85, salaryCurrency: 'USD', salaryInterval: 'hour', hasEquity: false }), 'USD 65-85/hr');
  });

  test('formats companies table and benchmarks table cleanly', () => {
    const ct = formatCompaniesTable({
      totalCompanies: 2,
      byAts: { greenhouse: 1, ashby: 1, lever: 0 },
      companies: [
        { name: 'Anthropic', ats: 'greenhouse', slug: 'anthropic', category: 'ai', boardUrl: 'https://boards.greenhouse.io/anthropic' }
      ]
    });
    assert.ok(ct.includes('Anthropic'));
    assert.ok(ct.includes('greenhouse'));

    const bt = formatBenchmarksTable({
      benchmarks: {
        totalJobsAnalyzed: 5,
        jobsWithSalary: 4,
        salaryCoveragePct: 80,
        equityRatePct: 75,
        currency: 'USD',
        normalizedToAnnual: true,
        overall: { count: 4, min: 180000, p25: 195000, median: 220000, p75: 250000, max: 280000, mean: 225000 },
        bySeniority: { senior: { count: 2, p25: 200000, median: 220000, p75: 240000 } },
        byWorkplaceType: { remote: { count: 2, p25: 190000, median: 210000, p75: 230000 } },
        byCompany: [{ companyName: 'Linear', ats: 'ashby', count: 2, p25: 210000, median: 230000, p75: 250000, equityRatePct: 100 }]
      }
    });
    assert.ok(bt.includes('Salary Benchmarks (USD, annualized)'));
    assert.ok(bt.includes('[By Seniority]'));
    assert.ok(bt.includes('Linear'));
  });
});

describe('CLI — runCli commands', () => {
  test('--version and --help return 0', async () => {
    const out1 = createMemoryStream();
    assert.equal(await runCli(['--version'], { stdout: out1, stderr: createMemoryStream() }), 0);
    assert.equal(out1.text().trim(), CLI_VERSION);

    const out2 = createMemoryStream();
    assert.equal(await runCli(['--help'], { stdout: out2, stderr: createMemoryStream() }), 0);
    assert.ok(out2.text().includes('ats-jobs-mcp'));
    assert.ok(out2.text().includes('COMMANDS'));
  });

  test('companies runs offline in table and json formats', async () => {
    const out = createMemoryStream();
    const code = await runCli(['companies', '--format', 'json'], { stdout: out, stderr: createMemoryStream() });
    assert.equal(code, 0);
    const parsed = JSON.parse(out.text());
    assert.ok(parsed.totalCompanies >= 1);
    assert.ok(Array.isArray(parsed.companies));
  });

  test('search, company, benchmarks, and serve route cleanly to dependencies', async () => {
    const outSearch = createMemoryStream();
    const codeSearch = await runCli(['search', '--categories', 'ai', '--remote', '--format', 'json'], {
      stdout: outSearch,
      stderr: createMemoryStream(),
      deps: {
        searchJobs: async (opts) => {
          assert.equal(opts.remote, true);
          return { jobs: [SAMPLE_JOB], stats: {}, boards: [] };
        }
      }
    });
    assert.equal(codeSearch, 0);
    assert.equal(JSON.parse(outSearch.text()).length, 1);

    const outCompany = createMemoryStream();
    const codeCompany = await runCli(['company', 'ashby:linear', '--format', 'csv'], {
      stdout: outCompany,
      stderr: createMemoryStream(),
      deps: {
        getCompanyJobs: async (target) => {
          assert.equal(target, 'ashby:linear');
          return { found: true, company: { slug: 'linear' }, jobs: [SAMPLE_JOB] };
        }
      }
    });
    assert.equal(codeCompany, 0);
    assert.ok(outCompany.text().includes('Staff Product Engineer'));

    let served = false;
    const codeServe = await runCli(['serve'], {
      stdout: createMemoryStream(),
      stderr: createMemoryStream(),
      deps: {
        startMcpServer: () => {
          served = true;
        }
      }
    });
    assert.equal(codeServe, 0);
    assert.equal(served, true);
  });

  test('returns exit code 1 on missing args, unknown command, invalid format, or 404 board', async () => {
    const err1 = createMemoryStream();
    assert.equal(await runCli(['unknown-cmd'], { stdout: createMemoryStream(), stderr: err1 }), 1);
    assert.ok(err1.text().includes('Unknown command'));

    const err2 = createMemoryStream();
    assert.equal(await runCli(['company'], { stdout: createMemoryStream(), stderr: err2 }), 1);
    assert.ok(err2.text().includes('Missing required argument'));

    const err3 = createMemoryStream();
    assert.equal(await runCli(['companies', '--format', 'xml'], { stdout: createMemoryStream(), stderr: err3 }), 1);
    assert.ok(err3.text().includes('Unsupported --format'));

    const err4 = createMemoryStream();
    assert.equal(
      await runCli(['company', 'greenhouse:nope'], {
        stdout: createMemoryStream(),
        stderr: err4,
        deps: { getCompanyJobs: async () => ({ found: false, jobs: [] }) }
      }),
      1
    );
    assert.ok(err4.text().includes('Company board not found'));
  });
});

describe('MCP Server — JSON-RPC 2.0 protocol, tools, and stdio stream', () => {
  test('negotiates protocol versions 2025-03-26 and 2024-11-05 and falls back cleanly', async () => {
    for (const v of SUPPORTED_PROTOCOL_VERSIONS) {
      const res = await dispatchJsonRpcMessage({
        jsonrpc: '2.0',
        id: 1,
        method: 'initialize',
        params: { protocolVersion: v }
      });
      assert.equal(res.result.protocolVersion, v);
      assert.deepEqual(res.result.serverInfo, SERVER_INFO);
    }
    const fallback = await dispatchJsonRpcMessage({
      jsonrpc: '2.0',
      id: 2,
      method: 'initialize',
      params: { protocolVersion: '2020-01-01' }
    });
    assert.equal(fallback.result.protocolVersion, '2025-03-26');
  });

  test('lists all 4 read-only MCP tools with rich descriptions and annotations', async () => {
    const res = await dispatchJsonRpcMessage({ jsonrpc: '2.0', id: 3, method: 'tools/list' });
    const tools = res.result.tools;
    assert.equal(tools.length, 4);
    assert.deepEqual(
      tools.map((t) => t.name),
      ['search_ats_jobs', 'get_company_jobs', 'list_verified_companies', 'analyze_salary_benchmarks']
    );
    for (const tool of tools) {
      assert.ok(tool.description.length > 60, `tool ${tool.name} needs descriptive metadata`);
      assert.equal(tool.annotations.readOnlyHint, true);
      assert.equal(tool.annotations.destructiveHint, false);
      assert.equal(tool.inputSchema.type, 'object');
    }
  });

  test('handles ping, resources/list, prompts/list, notifications, invalid request, and unknown method', async () => {
    assert.deepEqual((await dispatchJsonRpcMessage({ jsonrpc: '2.0', id: 1, method: 'ping' })).result, {});
    assert.deepEqual((await dispatchJsonRpcMessage({ jsonrpc: '2.0', id: 2, method: 'resources/list' })).result, {
      resources: []
    });
    assert.deepEqual((await dispatchJsonRpcMessage({ jsonrpc: '2.0', id: 3, method: 'prompts/list' })).result, {
      prompts: []
    });
    // Notification (no id) -> null
    assert.equal(await dispatchJsonRpcMessage({ jsonrpc: '2.0', method: 'notifications/initialized' }), null);
    // Invalid request
    assert.equal((await dispatchJsonRpcMessage(null)).error.code, -32600);
    // Unknown method
    assert.equal((await dispatchJsonRpcMessage({ jsonrpc: '2.0', id: 4, method: 'nope/method' })).error.code, -32601);
  });

  test('executes all 4 tools cleanly via handleToolCall & dispatchJsonRpcMessage', async () => {
    // 1. list_verified_companies (real offline catalog)
    const rList = await handleToolCall('list_verified_companies', { ats: 'all' });
    assert.ok(rList.structuredContent.totalCompanies >= 1);
    assert.equal(rList.content[0].type, 'text');

    // 2. search_ats_jobs
    const rSearch = await handleToolCall(
      'search_ats_jobs',
      { categories: ['ai'], remote: true, limit: 5 },
      {
        searchJobs: async (opts) => {
          assert.equal(opts.remote, true);
          assert.equal(opts.limit, 5);
          return { jobs: [SAMPLE_JOB], stoppedReason: 'completed', stats: { boardsTargeted: 1 }, boards: [] };
        }
      }
    );
    assert.equal(rSearch.structuredContent.count, 1);

    // 3. get_company_jobs + missing arg check
    const rMissing = await handleToolCall('get_company_jobs', {});
    assert.equal(rMissing.isError, true);

    const rCompany = await handleToolCall(
      'get_company_jobs',
      { company: 'ashby:linear' },
      {
        getCompanyJobs: async (co) => {
          assert.equal(co, 'ashby:linear');
          return { found: true, company: { slug: 'linear' }, jobs: [SAMPLE_JOB] };
        }
      }
    );
    assert.equal(rCompany.structuredContent.found, true);

    // 4. analyze_salary_benchmarks
    const rBench = await handleToolCall(
      'analyze_salary_benchmarks',
      { categories: ['devtools'] },
      {
        benchmarkSalaries: async () => ({
          benchmarks: { currency: 'USD', overall: { median: 230000 } },
          stats: { boardsTargeted: 2 }
        })
      }
    );
    assert.equal(rBench.structuredContent.benchmarks.overall.median, 230000);

    // Unknown tool via dispatchJsonRpcMessage returns isError: true
    const rUnknown = await dispatchJsonRpcMessage({
      jsonrpc: '2.0',
      id: 9,
      method: 'tools/call',
      params: { name: 'does_not_exist', arguments: {} }
    });
    assert.equal(rUnknown.result.isError, true);
  });

  test('startMcpServer streams JSON-RPC over stdio, handles parse errors, and isolates stdout', async () => {
    const input = new PassThrough();
    const output = new PassThrough();
    const chunks = [];
    output.on('data', (c) => chunks.push(c.toString('utf8')));

    const originalConsoleLog = console.log;
    try {
      startMcpServer({ input, output });
      input.write('Content-Length: 42\n');
      input.write(`${JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-03-26' } })}\n`);
      input.write(`${JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' })}\n`);
      input.write('{bad json\n');
      input.write(`${JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'list_verified_companies', arguments: {} } })}\n`);
      input.end();

      await new Promise((r) => setTimeout(r, 60));
    } finally {
      console.log = originalConsoleLog;
    }

    const lines = chunks
      .join('')
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean)
      .map((l) => JSON.parse(l));

    assert.equal(lines.length, 3);
    assert.equal(lines[0].id, 1);
    assert.equal(lines[0].result.serverInfo.name, 'ats-jobs-mcp');
    assert.equal(lines[1].error.code, -32700);
    assert.equal(lines[2].id, 2);
    assert.ok(lines[2].result.structuredContent.totalCompanies >= 1);
  });
});
