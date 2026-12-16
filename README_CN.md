# ats-jobs-mcp

[![Indexed on TensorBlock MCP Index](https://mcp-index.tensorblock.co/v1/servers/github-buffq-ats-jobs-mcp-32b3da07/badge.svg)](https://www.tensorblock.co/mcp/servers/github-buffq-ats-jobs-mcp-32b3da07)

**极速、零 API Key、纯 HTTP 的 Greenhouse / Lever / Ashby 招聘接口 CLI、ESM SDK 与本地 Stdio MCP Server。**

[![npm version](https://img.shields.io/npm/v/%40buffq%2Fats-jobs-mcp.svg)](https://www.npmjs.com/package/@buffq/ats-jobs-mcp)
[![CI](https://github.com/buffq/ats-jobs-mcp/actions/workflows/ci.yml/badge.svg)](https://github.com/buffq/ats-jobs-mcp/actions/workflows/ci.yml)
[![Node >=20](https://img.shields.io/badge/node-%3E%3D20.0.0-brightgreen.svg)](https://nodejs.org)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](./LICENSE)

[English](./README.md) | [简体中文](./README_CN.md)

直接请求 **Greenhouse、Lever、Ashby** 官方公开 JSON 职位接口，内置 **166 家实时验证的全球顶级 AI / DevTools / Fintech / Cloud / Security / Enterprise / Consumer 科技公司目录**（同时支持传入**任意自定义公司 slug 或完整职位页 URL**），提供**严格 Zod Schema 校验**、**多币种薪资与股权信号提取**、**职级 / 远程模式 / 技术栈标签分类**与**确定性薪资分位数基准分析（p25 / 中位数 / p75）**——全程本地纯 HTTP 运行，无需 API Key，无需无头浏览器。

---

## 系统架构

```mermaid
flowchart LR
    U["AI Agent / Claude / Cursor / CLI / SDK"] --> M["零依赖 Stdio MCP Server 与 CLI"]
    M --> C["纯 HTTP AtsClient（有界并发 · 熔断器 · 退避重试）"]
    C --> GH["Greenhouse 官方公开 API"]
    C --> LV["Lever 官方公开 API"]
    C --> AB["Ashby 官方公开 API"]
    GH --> P["统一 ATS 解析器 + 流式 htmlparser2"]
    LV --> P
    AB --> P
    P --> E["高精度薪资与股权提取 + 职级 / 办公模式 / 技术栈标签"]
    E --> Z["严格 Zod JobRecordSchema + V8 堆内存控制器"]
    Z --> A["确定性薪资分位数统计（p25 / median / p75）"]
    Z --> O["标准 JSON / CSV / 终端表格 / MCP structuredContent"]
    A --> O
```

---

## 实测性能对比

基于 Greenhouse（`scaleai`）、Lever（`pigment`、`zoox`）与 Ashby（`ramp`、`linear`）实时公开接口实测：

| 指标 | **`ats-jobs-mcp`（纯 HTTP + 流式 `htmlparser2`）** | 常见无头浏览器爬虫（Playwright / Puppeteer） |
|---|---|---|
| **三平台并发全量扫描（472 个职位）** | **2.3 秒** | 45 – 120 秒 |
| **单公司抓取（Ashby，30 个职位）** | **0.26 秒** | 8 – 20 秒 |
| **峰值内存（RSS）** | **130 – 154 MB** | 850 MB – 2.5 GB |
| **内置实时验证目录** | **166 家公司**（Greenhouse 60 · Lever 36 · Ashby 70）+ 任意自定义 URL/slug | 需手动配置抓取规则 |
| **薪资解析与防误报** | 原生结构化字段 + 上下文防误报（自动过滤 `$100M Series B`、`401(k)`、津贴及 DEI 文本） | 原始 HTML 或易误报正则 |
| **API Key / 凭证要求** | **0（完全免密钥）** | 通常需代理或平台 Token |
| **运行时依赖** | **仅 2 个**（`htmlparser2`、`zod`） | 300+ MB Chromium 镜像与驱动栈 |

---

## 5 秒快速上手

需要 **Node.js >= 20**，零配置直接运行：

```bash
# 离线查询内置 166 家实时验证科技公司目录
npx -y @buffq/ats-jobs-mcp companies --ats ashby --category ai

# 跨平台检索年薪 >= $200k 的远程 AI 与开发工具岗位
npx -y @buffq/ats-jobs-mcp search --categories ai,devtools --remote --min-salary 200000 --limit 15

# 指定任意公司名、ats:slug 或完整 ATS 职位页 URL 查询
npx -y @buffq/ats-jobs-mcp company greenhouse:anthropic --keywords "systems" --format table
npx -y @buffq/ats-jobs-mcp company https://jobs.ashbyhq.com/linear --format json

# 计算实时 USD 薪资基准分位数（p25 / 中位数 / p75）
npx -y @buffq/ats-jobs-mcp benchmarks --companies anthropic,openai,ramp,zoox --currency USD
```

---

## 本地 MCP Server 接入（Claude Desktop / Cursor / Windsurf / Antigravity）

`ats-jobs-mcp serve` 启动零依赖 JSON-RPC 2.0 Stdio MCP 服务（同时兼容 `2025-03-26` 与 `2024-11-05` 协议）：

```json
{
  "mcpServers": {
    "ats-jobs": {
      "command": "npx",
      "args": ["-y", "@buffq/ats-jobs-mcp", "serve"]
    }
  }
}
```

### 提供的 4 个只读 MCP 工具

| 工具名 | 说明 | 主要参数 |
|---|---|---|
| `search_ats_jobs` | 跨 Greenhouse / Lever / Ashby 检索实时职位，支持分类目录或自定义公司板 | `companies`, `categories`, `ats`, `keywords`, `location`, `remote`, `workplaceType`, `seniority`, `techTags`, `minSalary`, `maxBoards`, `limit`, `sortBy` |
| `get_company_jobs` | 直接查询单个公司的全部公开岗位（支持目录名、`ats:slug` 或完整 URL） | `company`, `keywords`, `location`, `remote`, `seniority`, `techTags`, `minSalary`, `limit`, `sortBy` |
| `list_verified_companies` | 离线毫秒级检索 166 家内置验证公司目录 | `ats`, `category`, `search` |
| `analyze_salary_benchmarks` | 按职级、办公模式、公司、ATS 平台、币种与技术栈输出确定性薪资统计分位数 | `companies`, `categories`, `ats`, `keywords`, `location`, `remote`, `seniority`, `techTags`, `currency`, `maxBoards`, `limit` |

---

## 开发与测试

```bash
git clone https://github.com/buffq/ats-jobs-mcp.git
cd ats-jobs-mcp
npm install

# 运行 190 项离线确定性单元测试（< 500 ms，零网络依赖）
npm test

# 运行 Greenhouse / Lever / Ashby 三平台实时冒烟测试（验证 Zod Schema 与 RSS < 200 MB）
npm run test:live
```

---

## 开源协议

MIT © 2026 [buffq](https://github.com/buffq)

---

> **Open-Core 说明：** `ats-jobs-mcp` 采用 MIT 协议完全免费开源，零密钥本地运行。如果团队需要云端定时批量扫描、跨运行增量去重（只推送新岗位）以及与 n8n / Zapier / Clay 直接集成的托管服务，可使用基于同一引擎构建的云端 Actor：[Apify `clearbid-data/ats-jobs-feed-scraper`](https://apify.com/clearbid-data/ats-jobs-feed-scraper)。
