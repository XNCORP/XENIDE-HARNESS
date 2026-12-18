# Contributing to XENIDE

Thank you for contributing to XENIDE.

## Setup

```bash
git clone https://github.com/XNCORP/XENIDE-HARNESS.git
cd XENIDE-HARNESS
npm ci
npm run doctor
npm run dev
```

## Scripts & Tests

- `npm run lint` — TypeScript (`tsconfig.json`, `tsconfig.electron.json`) + ESLint.
- `CI=1 npx vitest run --config vite.config.mts` — Full unit, contract, and Playwright/Electron E2E suite.
- `npm run build` — Production Vite renderer + Electron TypeScript build.
- `node scripts/generate-notices.mjs --check` — Verify `THIRD_PARTY_NOTICES.md` is up to date.
- `node scripts/check-markdown-links.mjs` — Verify relative markdown links and anchors.

## Code Style

- Formatting uses `.prettierrc` (`singleQuote: true`, `printWidth: 100`, `tabWidth: 2`).
- Every first-party `.ts`, `.tsx`, `.cjs`, `.mjs` file under `electron/`, `src/`, `shared/`, `scripts/` must start with:
  ```ts
  // SPDX-License-Identifier: Apache-2.0
  // Copyright (c) 2026 Md Rashedul Islam
  ```

## Adding a Provider or Agent Tool

- **Provider**: Implement `electron/providers/<name>.ts` following `electron/providers/types.ts` and register it in `electron/providers/index.ts`.
- **Agent Tool**: Define the schema in `AGENT_TOOLS` and execution branch in `electron/agent/agentEngine.ts`, then map its permission behavior in `electron/agent/permissionPolicy.ts`.

## Security-Sensitive Areas (Extra Review Required)

Changes touching these files require extra review and regression tests:
- `electron/agent/permissionPolicy.ts` and `electron/agent/approvalManager.ts`
- `electron/ipc/` (sender validation and Zod schemas)
- `electron/services/netGuard.ts` and `electron/services/configManager.ts`

## Pull Request Checklist

- [ ] `npm run lint` passes with zero errors
- [ ] `CI=1 npx vitest run --config vite.config.mts` passes
- [ ] `node scripts/check-markdown-links.mjs` passes
- [ ] New first-party files include the 2-line SPDX header
- [ ] No real API keys, tokens, or personal paths in code, tests, or screenshots
