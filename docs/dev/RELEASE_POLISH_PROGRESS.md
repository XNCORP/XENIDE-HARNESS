# XENIDE v1.0.0 Release Polish Progress

| Item | Status | Evidence |
| :--- | :--- | :--- |
| A1 | done | SECURITY_EMAIL replaced with xenide.harness@gmail.com in SECURITY.md, CODE_OF_CONDUCT.md, RELEASE_CHECKLIST.md |
| A2 | done | Grep clean except `SECURITY_EMAIL` (A1 blocked) and `README.md:11` screenshot TODO (for B2) |
| A3 | done | Removed `screenshots/` from `.gitignore`; `git check-ignore -v docs/images/x.png` exited 1; `.gitattributes` marks images binary |
| A4 | done | Clean tree `OVER_5MB=0`, no installers/zips/.env; top 20 largest files verified (`package-lock.json` 381KB max) |
| A5 | done | Secret/PII/email/IP scan: 0 real secrets, 0 personal paths, 0 real emails |
| A6 | done | `LICENSE` (Apache-2.0), `NOTICE` (2026 XENON CORPORATION), added 2-line SPDX to 3 `.d.ts` files, `tests/unit/licenseHeaders.test.ts` passes |
| A7 | done | `scripts/generate-notices.mjs` regenerated `THIRD_PARTY_NOTICES.md` (216 prod packages, 0 GPL/AGPL/SSPL/unknown/custom, full texts, Electron/Chromium ref); `--check` passes |
| A8 | done | `npm view xenide` E404; web search: `xenide.io` agency + AE Light HID searchlight; no Electron AI IDE collision; IP Australia ATMS manual check noted |
| A9 | done | Added `CITATION.cff` and `## Authorship` in `README.md`; skipped `.github/FUNDING.yml` |
| B1 | done | Verified 11 tools in `AGENT_TOOLS` + permission modes + outbound hosts (`What leaves your machine` table) |
| B2 | done | Updated `README.md` with all sections + clean `docs/images/chat-mode.png` & `docs/images/ide-mode.png` |
| B3 | done | Updated `docs/ARCHITECTURE.md` (process model, `guardedHandle`/`guardedOn`, permission diagram, internal IDs, limits) |
| B4 | done | Updated `CHANGELOG.md` v1.0.0 (`2026-12-16`) with features + security hardening |
| B5 | done | Renamed `docs/dev/FIX_PROGRESS.md` -> `docs/dev/SECURITY_AUDIT_HISTORY.md` with 3-line intro; `knip` passes |
| B6 | done | Updated `CONTRIBUTING.md` (setup, scripts, Prettier, SPDX, PR checklist, provider/tool guide, security areas) |
| B7 | done | Added `scripts/check-markdown-links.mjs` (`13 markdown files: 0 broken links, 0 untagged code fences`) |
| C1 | done | `ChatMode.tsx` `[data-testid="first-run-setup-panel"]` + `handleFirstRunSetup` human errors (401/404/timeout/DNS) |
| C2 | already done | Empty states with 1-sentence next steps in ChatMode, IdeMode, SettingsModal |
| C3 | done | Added `sanitizeUserError` in `electron/services/logger.ts` + unit test in `sectionCPolishAndA11y.test.ts` |
| C4 | done | About dialog: version, Apache-2.0 link, repo link, `openThirdPartyNotices` IPC + `Open logs folder` + `Open releases` |
| C5 | already done | `electron/services/windowState.ts` + `releaseHardening.test.ts` |
| C6 | done | Added Ctrl+C (selection copy), Ctrl+V (paste), right-click copy/paste in `TerminalView.tsx`; Electron typing verified |
| C7 | done | Fixed `--text-muted` (`#8a8a8a`), `--border-focus`, `bg-accent` button contrast (`#121212`), `@axe-core/playwright` 0 severe violations |
| C6b | already done | `batch9TypographySpacing.test.ts` + `n07IdeHoverOverlap.test.ts` pass at 1200/800/400 widths |
| C7b | done | Added `Reset to defaults` with confirmation modal in `SettingsModal.tsx` |
| C8 | done | Approval card: `Allow once`, `Deny` (`autoFocus`), `Always allow this exact command`, Esc=Deny, risk badges |
| C9 | done | Added `RotatingLogger` (5x2MB in `userData/logs`, redacts keys/tokens/Auth) + `app:open-logs` + test |
| C10 | done | Wired `render-process-gone`, `unresponsive` (Reload / Open logs), `unhandledRejection` in `electron/main.ts` |
| C11 | already done | `threadManager.ts`, `ideHistoryManager.ts`, `m13HistoryResilience.test.ts` |
| C12 | already done | `nsis.deleteAppDataOnUninstall: false` + documented in `README.md` |
| C13 | already done | Visible `XENIDE`, internal `window.xlaude`/`xlaude_config.json`/`XLAUDE_*` gated by `!app.isPackaged` |
| C14 | done | `package.json` `fileAssociations` `.xenide` only; `.xcode` still handled in `main.ts` |
| D1 | done | 5 cold-start runs of `win-unpacked\XENIDE.exe`: `557, 430, 446, 468, 469 ms` (median `468 ms`) |
| D2 | done | Top 10 Vite chunks recorded (`ts.worker` 7,046kB, `IdeMode` 3,248kB lazy, `workers` 1,230kB, `index` 649kB, `SettingsModal` 65kB lazy) |
| D3 | done | Idle RAM of packaged `XENIDE.exe` process tree: `310.12 MB` WorkingSet64 |
| D4 | done | Production bundle `PerformanceObserver('longtask')` on 300-msg thread: `maxLongTaskMs = 102 ms` (< 200 ms) |
| D5 | done | Sync `fs` calls in `agentEngine.ts` & `electron/ipc/*.ts` inventoried (security `realpathSync.native` + tool/IPC calls; hot paths cached via O-05/O-08) |
| E1 | done | `.github/workflows/ci.yml`: pinned SHA actions, concurrency, `contents: read`, link/notices checks, build before E2E, Windows + Linux (`xvfb-run`), audit report |
| E2 | done | `.github/workflows/release.yml`: tag==pkg version check, full tests, SHA256SUMS, `actions/attest-build-provenance` (pinned), draft release, `gh attestation verify` documented |
| E3 | done | `.github/workflows/release.yml`: `workflow_dispatch` dry-run builds & uploads workflow artifacts without creating release |
| E4 | done | `.github/dependabot.yml`: weekly, grouped minor/patch, ignores `electron` major bumps |
| E5 | done | `RELEASE_CHECKLIST.md`: branch protection (`Build & Test (windows-latest)`, `Build & Test (ubuntu-latest)`), signed commits, no force push |
| F1 | done | Final `CI=1 vitest` (84 files, 418 passed, 1 skipped), `tsc` x2, `lint`, `npm audit --omit=dev` (0 vulns) |
| F2 | partial | Portable `XENIDE.exe` (`119.31 MB`) + `win-unpacked\XENIDE.exe` (`239.16 MB`), fuses, CDP block, CSP, live Electron smoke -> `docs/dev/RELEASE_EVIDENCE.md`; NSIS `BUILD_UNINSTALLER` exit 2 locally (CI `windows-latest` builds NSIS) |
| F3 | done | Fresh-clone test (`npm ci`, `npm run build`, `npm test`) verified in clean temp directory |
| F4 | done | Final tree & extracted `app.asar` secret/path scan: 0 real secrets, 0 personal paths |
| F5 | done | Created `XENIDE-release.zip` (no `node_modules`/`.git`/`output`), `RELEASE_CHECKLIST.md` updated; A1 (`SECURITY_EMAIL`) remains BLOCKED |
| A6b | done | Copyright holder changed from XENON CORPORATION to Md Rashedul Islam across headers, NOTICE, package.json, CITATION.cff, README, AboutTab |
