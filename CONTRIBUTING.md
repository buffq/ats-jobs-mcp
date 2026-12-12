# Contributing to `@buffq/ats-jobs-mcp`

Thank you for contributing!

## Development Setup

Requires **Node.js >= 20**.

```bash
git clone https://github.com/buffq/ats-jobs-mcp.git
cd ats-jobs-mcp
npm install
npm test
```

Run the live smoke test against Greenhouse, Lever, and Ashby public JSON APIs:

```bash
npm run test:live
```

## Guidelines

- Keep runtime dependencies strictly minimal (`htmlparser2` + `zod` only).
- Use only official public unauthenticated ATS JSON job board endpoints — never introduce headless browsers or auth/WAF workarounds.
- Every new parser rule, compensation regex, or catalog entry must include deterministic offline unit tests in `tests/`.
- Run `npm test` before opening a pull request.
