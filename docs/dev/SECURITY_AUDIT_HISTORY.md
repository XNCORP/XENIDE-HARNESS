# Security & Quality Audit History

Historical remediation log for XENIDE v1.0.0 security, UI, and stability fixes.
Current release-polish tracking lives in docs/dev/RELEASE_POLISH_PROGRESS.md.

# XENIDE Audit Fix Progress

Resume instructions: Read this file at session start and continue from the first issue not marked `fixed` or `not reproducible`.

Baseline (Windows): `npx vitest run --config vite.config.mts --testTimeout=20000` -> `40 passed (40)`, `276 passed (276)`. `tsc` (renderer + electron) & `eslint .` -> exit `0`.

## High Severity (H-01 to H-14)

| ID | Status | Files | Tests | Mutation Check |
| --- | --- | --- | --- | --- |
| H-01 | fixed | `shared/types.d.ts`, `electron/ipc/schemas.ts`, `electron/services/configManager.ts`, `electron/ipc/chat.ts`, `src/components/settings/SettingsModal.tsx` | `chat.e2e.test.ts` (`H-01`), `ideUiAndValidation.test.ts` (`H-01`) | Failed before fix (`tools` sent, `mcpReadOnlyTools` absent); passes after fix |
| H-02 | fixed | `src/components/ide/IdeMode.tsx` | `ideUiAndValidation.test.ts` (`H-02`) | Failed before fix (`saveIdeHistory` wrote `ws-a` data to `ws-b`); passes after fix |
| H-03 | fixed | `electron/ipc/schemas.ts`, `electron/ipc/workspace.ts`, `electron/preload.ts`, `src/types.ts`, `src/App.tsx`, `src/components/ide/IdeMode.tsx` | `ideUiAndValidation.test.ts` (`workspace:validate IPC`, `H-03`) | Failed before fix (`get-active` missing, stale `localStorage` kept); passes after fix |
| H-04 | fixed | `electron/agent/agentEngine.ts` | `agent.e2e.test.ts` (`H-04`) | Failed before fix (`h04-blocked.txt` written under `planMode=true` + `auto-all`); passes after fix |
| H-05 | fixed | `electron/mcp/mcpManager.ts` | `mcp.test.ts` (`H-05`) | Failed before fix (`connectSingleServer` called 1x on secret change); passes after fix |
| H-06 | fixed | `electron/services/configManager.ts`, `electron/ipc/config.ts`, `electron/main.ts` | `tests/unit/h06ConfigSigning.test.ts` (4 tests) | Disabled `securityTampered` check -> 3/4 tests fail; restored -> 4/4 pass |
| H-07 | fixed | `shared/types.d.ts`, `electron/providers/anthropic.ts`, `electron/agent/agentEngine.ts`, `src/components/ide/IdeMode.tsx` | `tests/unit/h07AgentResilience.test.ts` (5 tests) | Re-added `throw err;` in `runTask` catch -> turn N error test fails; restored -> 5/5 pass |
| H-08 | fixed | `electron/agent/agentEngine.ts`, `electron/ipc/chat.ts` | `tests/unit/h08ContextOverflow.test.ts` (4 tests) | Reverted `image_url` fixed weight to `JSON.stringify` -> image elision test fails; restored -> 4/4 pass |
| H-09 | fixed | `electron/providers/types.ts`, `electron/providers/anthropic.ts`, `electron/agent/agentEngine.ts`, `electron/ipc/chat.ts` | `tests/unit/h09AnthropicProvider.test.ts` (5 tests) | Disabled `thinking_blocks` preservation -> tool loop test fails; restored -> 5/5 pass |
| H-10 | fixed | `electron/services/aiClient.ts` | `tests/unit/h10StreamHardening.test.ts` (3 tests) | Changed `redirect: 'manual'` to `'follow'` -> redirect test fails; restored -> 3/3 pass |
| H-11 | fixed | `electron/services/netGuard.ts`, `electron/agent/agentEngine.ts` | `tests/unit/h11NetGuardHardening.test.ts` (4 tests) | Disabled multi-address fallback -> fallback test fails; restored -> 4/4 pass |
| H-12 | fixed | `electron/services/workspaceTrust.ts`, `electron/services/skillManager.ts`, `electron/agent/agentEngine.ts`, `electron/ipc/chat.ts`, `electron/ipc/workspace.ts`, `electron/preload.ts`, `src/types.ts`, `shared/types.d.ts`, `src/components/ide/IdeMode.tsx` | `tests/unit/h12WorkspaceTrust.test.ts` (2 tests) | Forced `workspaceTrusted = true` -> untrusted prompt test fails; restored -> passes |
| H-13 | fixed | `electron/ipc/terminal.ts`, `electron/preload.ts`, `src/types.ts`, `tests/unit/auditFixes.test.ts`, `tests/unit/fullAuditRegressions.test.ts`, `tests/unit/ipc.test.ts` | `tests/unit/h13RemoveShellRunCommand.test.ts` (2 tests) | Verified `shell:run-command` and `runCommand` absent |
| H-14 | fixed | `package.json`, `vite.config.mts`, `electron/main.ts` (Note: auto-update/code-signing omitted — requires EV cert + update server) | `tests/unit/h14PackagingHardening.test.ts` (3 tests), Electron 45.7.0 smoke test (`clipOk:true, hasStrictCsp:true`), `npm run doctor` | Set `RunAsNode: true` -> fuse test fails; restored -> passes |

## Medium Severity (M-01 to M-18)

| ID | Status | Files | Tests | Mutation Check |
| --- | --- | --- | --- | --- |
| M-01 | fixed | `src/App.tsx`, `src/components/chat/ChatMode.tsx`, `src/components/ide/IdeMode.tsx` | `ideUiAndValidation.test.ts` (`M-01`) | - |
| M-02 | fixed | `electron/ipc/config.ts`, `src/App.tsx`, `src/components/ide/IdeMode.tsx` | `ideUiAndValidation.test.ts` (`M-02`) | - |
| M-03 | fixed | `src/components/ide/IdeMode.tsx` | `ideUiAndValidation.test.ts` (`M-03`) | - |
| M-04 | fixed | `src/components/ide/IdeMode.tsx` | `ideUiAndValidation.test.ts` (`M-04`) | - |
| M-05 | fixed | `electron/agent/agentEngine.ts` | `tests/unit/m05CommandTimeout.test.ts` | - |
| M-06 | fixed | `electron/agent/agentEngine.ts` | `tests/unit/m06ToolLimits.test.ts` | - |
| M-07 | fixed | `electron/agent/agentEngine.ts` | `tests/unit/m07FileEditSemantics.test.ts` | pass (skip rollback in `multi_edit` -> fail; restored -> pass) |
| M-08 | fixed | `electron/ipc/workspace.ts` | `tests/unit/m08WorkspaceIpc.test.ts` | - |
| M-09 | fixed | `electron/mcp/mcpManager.ts`, `electron/ipc/config.ts`, `electron/agent/agentEngine.ts` | `tests/unit/m09McpLifecycle.test.ts` | pass (bypass `type !== 'object'` in `sanitizeMcpInputSchema` -> fail; restored -> pass) |
| M-10 | fixed | `electron/agent/checkpointManager.ts`, `electron/ipc/agent.ts`, `electron/agent/agentEngine.ts`, `src/components/ide/IdeMode.tsx` | `tests/unit/m10CheckpointUndo.test.ts` | pass (skip `modifiedSinceTask.length > 0` check -> fail; restored -> pass) |
| M-11 | fixed | `electron/services/configManager.ts` | `tests/unit/m11ConfigLeaksAndDefaults.test.ts` | - |
| M-12 | fixed | `electron/ipc/senderGuard.ts`, `electron/ipc/*.ts`, `electron/main.ts`, `electron/services/threadManager.ts`, `electron/services/ideHistoryManager.ts` | `tests/unit/m12IpcTrustAndSchemas.test.ts` | pass (disable `event.sender !== win.webContents` check -> fail; restored -> pass) |
| M-13 | fixed | `electron/services/storageUtils.ts`, `electron/services/ideHistoryManager.ts`, `electron/services/threadManager.ts` | `tests/unit/m13HistoryResilience.test.ts` | pass (skip corrupt file copy in `preserveCorruptAndReadBackup` -> fail; restored -> pass) |
| M-14 | fixed | `electron/services/threadManager.ts`, `src/components/chat/ChatMode.tsx` | `tests/unit/m14ChatPersistence.test.ts` | pass (bypass `externalizeImagePart` -> fail; restored -> pass) |
| M-15 | fixed | `electron/services/workspaceWatcherUtils.ts`, `electron/main.ts`, `electron/ipc/workspace.ts`, `electron/ipc/schemas.ts`, `electron/preload.ts`, `src/types.ts`, `src/components/ide/IdeMode.tsx`, `src/components/ide/QuickOpenModal.tsx` | `tests/unit/m15WorkspaceWatcher.test.ts` | pass (disable 5k-burst overflow collapse -> fail; restored -> pass) |
| M-16 | fixed | `electron/services/terminalBatcher.ts`, `electron/ipc/terminal.ts` | `tests/unit/m16TerminalBatching.test.ts` | pass |
| M-17 | fixed | `electron/services/aiClient.ts`, `electron/ipc/chat.ts`, `electron/agent/agentEngine.ts` | `tests/unit/m17ProviderQuirks.test.ts` | - |
| M-18 | fixed | `electron/agent/agentEngine.ts` | `tests/unit/m18CommandEnvSanitization.test.ts` | pass |

## Low Severity (L-01 to L-14)

| ID | Status | Files | Tests | Mutation Check |
| --- | --- | --- | --- | --- |
| L-01 | fixed | `electron/agent/agentEngine.ts` | `tests/unit/lowSeverityFixes.test.ts` | - |
| L-02 | fixed | `electron/agent/agentEngine.ts` | `tests/unit/lowSeverityFixes.test.ts` | - |
| L-03 | fixed | `electron/agent/agentEngine.ts`, `tests/unit/safetyDenylist.test.ts`, `tests/integration/agent.e2e.test.ts` | `tests/unit/safetyDenylist.test.ts` | - |
| L-04 | fixed | `electron/agent/agentEngine.ts` | `tests/unit/lowSeverityFixes.test.ts` | - |
| L-05 | fixed | `electron/agent/agentEngine.ts` | `tests/unit/lowSeverityFixes.test.ts` | - |
| L-06 | fixed | `electron/agent/agentEngine.ts` | `tests/unit/lowSeverityFixes.test.ts` | - |
| L-07 | fixed | `electron/services/netGuard.ts`, `electron/agent/agentEngine.ts`, `src/components/ide/IdeMode.tsx`, `src/components/settings/SettingsModal.tsx` | `tests/unit/lowSeverityFixes.test.ts` | - |
| L-08 | fixed | `src/components/chat/ChatMode.tsx`, `src/components/ide/IdeMode.tsx` | `tests/unit/lowSeverityFixes.test.ts` | - |
| L-09 | fixed | `shared/types.d.ts`, `electron/types.ts`, `src/types.ts` | `tsc` | - |
| L-10 | fixed | `electron/providers/imageHistory.ts`, `electron/providers/anthropic.ts`, `electron/providers/openai.ts` | `tests/unit/providers-images.test.ts` | - |
| L-11 | fixed | `src/components/ide/IdeMode.tsx` | `tests/unit/lowSeverityFixes.test.ts`, `tsc` | - |
| L-12 | fixed | `src/components/ide/IdeMode.tsx` | `tests/unit/ideUiAndValidation.test.ts` | - |
| L-13 | fixed | `electron/services/skillManager.ts` | `tests/unit/lowSeverityFixes.test.ts` | - |
| L-14 | fixed | `electron/agent/agentEngine.ts` | `tests/unit/lowSeverityFixes.test.ts` | - |

## Optimization (O-01 to O-09) & Batch 9 Typography

| ID | Status | Files | Tests | Metrics / Notes |
| --- | --- | --- | --- | --- |
| O-01 | deferred | - | - | Deferred: migrating node-pty/chokidar/agent tools to `utilityProcess` + `MessagePort` requires splitting IPC & PTY lifecycle across processes; remaining 29 sync-fs lines (33 `fs.*Sync` calls) in `electron/agent/agentEngine.ts` at lines `348,349,351` (`atomicWriteFileSync`), `777,783` (constructor realpath), `823,824,829` (`readTrustedInstructionFile`), `911` (`registerApprovedOutsideReadTarget`), `927` (`isSecretOrOutsideWorkspace`), `966,969,983,985,987` (`read_file` guard/header), `1055,1057,1071,1072` (`write_file`), `1099,1109` (`edit_file`), `1162,1165` (`list_dir`), `1329,1362,1399,1403,1468,1475` (`grep`), `1511,1534` (`glob`), `1591,1612` (`multi_edit`), `1786` (`XENIDE.md` check). Design: spawn a dedicated `utilityProcess` worker for `grep`/`glob`/bulk file reads & checkpoint hashing bridged via `MessagePort`; note `read_file` body already async-streams and `grep` regex executes in `worker_threads`. |
| O-02 | fixed | `src/components/chat/MarkdownRenderer.tsx` | `tests/unit/batch8Optimizations.test.ts` | Splits completed markdown blocks via `React.memo(MarkdownBlock)` + 50ms streaming throttle |
| O-03 | fixed | `src/components/ide/IdeMode.tsx` | `tsc`, `tests/unit/ideUiAndValidation.test.ts` | Batches `onAgentDelta` via `requestAnimationFrame` / 100ms hidden timer |
| O-04 | fixed | `electron/services/threadManager.ts`, `src/components/chat/ChatMode.tsx` | `tests/unit/m14ChatPersistence.test.ts` | Compact JSON, images externalized to `threads/attachments/<sha256>.b64`, 10s streaming save |
| O-05 | fixed | `electron/services/skillManager.ts` | `tests/unit/batch8Optimizations.test.ts` | `listSkills` 100x: uncached `573.12ms` -> cached `50.34ms` (~11.4x faster) |
| O-06 | fixed | `electron/services/workspaceWatcherUtils.ts`, `electron/ipc/workspace.ts`, `src/components/ide/IdeMode.tsx`, `src/components/ide/QuickOpenModal.tsx` | `tests/unit/m15WorkspaceWatcher.test.ts` | 5,000-event watcher burst -> 1 IPC `refresh-all`; single `workspace:list-files` IPC |
| O-07 | fixed | `electron/services/terminalBatcher.ts`, `electron/ipc/terminal.ts` | `tests/unit/m16TerminalBatching.test.ts` | 1,000 small chunks -> 1 IPC send (16ms/64KB cap + 256KB pause/resume) |
| O-08 | fixed | `electron/agent/permissionPolicy.ts` | `tests/unit/batch8Optimizations.test.ts`, `tests/bench/permissionBenchmarks.test.ts` | Per-call `perCallCache` inside `evaluateToolPolicy` (zero cross-call caching) |
| O-09 | fixed | `electron/services/storageUtils.ts`, `electron/services/ideHistoryManager.ts`, `electron/services/threadManager.ts` | `tests/unit/m13HistoryResilience.test.ts` | Shared `atomicWriteWithBackup`, `preserveCorruptAndReadBackup`, `cleanupStaleTmpFiles` |
| O-10 (hidden flush) | fixed | `src/components/chat/ChatMode.tsx` | `tsc` | `document.hidden` uses 100ms timer batch instead of synchronous per-delta flush |
| Batch 9 (Typography & Spacing + R-12) | fixed | `src/index.css`, `src/components/chat/MarkdownRenderer.tsx`, `src/components/chat/AssistantMessage.tsx`, `src/components/chat/ChatMode.tsx`, `src/components/ide/IdeMode.tsx`, `tests/test-harness.tsx` | `tests/unit/batch9TypographySpacing.test.ts` | `pGap=12`, `liGap=6`, `h2=17`, `IDE gaps=[12,12,8,8,12,16]`, `msgToToolVisibleGap=12`, `msgToFooterVisibleGap=16`, `overflow=0px`, `streamShift=0px`; dual mutation pass |

## Review Share3 Follow-up (R-01 to R-12)

| ID | Status | Files | Tests | Mutation Check |
| --- | --- | --- | --- | --- |
| R-01 | fixed | `electron/agent/agentEngine.ts`, `electron/ipc/agent.ts` | `tests/unit/r01DanglingToolCalls.test.ts` | pass (bypass `repairToolCallHistory` in `buildResult` -> fail; restored -> pass) |
| R-02 | fixed | `electron/services/workspaceOpenGuard.ts`, `electron/main.ts` | `tests/unit/r02XcodeOpenGuard.test.ts` | pass (skip `isDangerousWorkspaceRoot` -> fail; restored -> pass) |
| R-03 | fixed | `electron/services/configManager.ts` | `tests/unit/r03ConfigSignatureHardening.test.ts` | pass (omit `sealedExistedBeforeLoad` & `hasNonDefaultSecurity` -> fail; restored -> pass) |
| R-04 | fixed | `electron/ipc/chat.ts` | `tests/unit/r04IpcAllChannelsGuarded.test.ts` | pass (revert `chat:send` to `ipcMain.handle` -> fail; restored -> pass) |
| R-05 | fixed | `electron/agent/permissionPolicy.ts`, `electron/agent/agentEngine.ts`, `src/components/ide/IdeMode.tsx` | `tests/unit/r05To07AgentPolicyAndMcp.test.ts` | pass (force `isOutside/isSecret/isCompound=false` -> fail; restored -> pass) |
| R-06 | fixed | `electron/agent/agentEngine.ts` | `tests/unit/r05To07AgentPolicyAndMcp.test.ts` | pass (drop `this.abortController?.signal` -> fail; restored -> pass) |
| R-07 | fixed | `electron/agent/agentEngine.ts` | `tests/unit/r05To07AgentPolicyAndMcp.test.ts` | pass (revert to `patch_file` -> fail; restored -> pass) |
| R-08 | fixed | `electron/services/terminalBatcher.ts`, `electron/ipc/terminal.ts`, `electron/ipc/schemas.ts`, `electron/preload.ts`, `src/types.ts`, `src/components/ide/TerminalView.tsx` | `tests/unit/m16TerminalBatching.test.ts` | pass (remove `unackedChars += payload.length` -> fail; restored -> pass) |
| R-09 | fixed | `electron/agent/agentEngine.ts`, `tests/unit/m07FileEditSemantics.test.ts` | `tests/unit/m07FileEditSemantics.test.ts` | pass (injected `f2.txt` write failure -> rollback verified) |
| R-10 | fixed | `electron/services/workspaceTrust.ts`, `electron/ipc/workspace.ts` | `tests/unit/r10TrustedWorkspacesSigning.test.ts` | pass (skip `verifyPayloadSignature` -> fail; restored -> pass) |
| R-11 | fixed | `tests/unit/spacingLayout.test.ts`, `tests/unit/copyBehavior.test.ts`, `tests/unit/batch9TypographySpacing.test.ts`, `tests/unit/ideUiAndValidation.test.ts`, `tests/unit/fullAuditRegressions.test.ts`, `tests/unit/lowSeverityFixes.test.ts`, `src/components/ide/IdeMode.tsx` | All 7 M-07..M-15 mutation checks, L-07/L-08/L-11 tests, `CI=1` fail-loudly guards | 7/7 M-batch mutations failed on revert & passed on restore |
| R-12 | fixed | `src/index.css`, `tests/unit/batch9TypographySpacing.test.ts` | `tests/unit/batch9TypographySpacing.test.ts` | Repositioned `.ide-log-list .msg-action-bar` overlay + descendant `margin-bottom: 0`: `msgToToolVisibleGap=12px`, `msgToFooterVisibleGap=16px` |

## Final Round (N-01 to N-07)

| ID | Status | Files | Tests | Mutation Check |
| --- | --- | --- | --- | --- |
| N-01 | fixed | `electron/ipc/terminal.ts`, `src/components/ide/TerminalView.tsx`, `src/components/ide/IdeMode.tsx`, `tests/test-harness.tsx` | `tests/unit/n01TerminalTabsPersistence.test.ts` | pass (kill existing PTY on `terminal:create` -> fail; restored -> pass) |
| N-02 | fixed | `electron/services/configSigner.ts`, `electron/services/workspaceTrust.ts`, `electron/services/configManager.ts` | `tests/unit/n02ConfigSigner.test.ts` | pass (use `new ConfigManager()` in `workspaceTrust.ts` -> fail; restored -> pass) |
| N-03 | fixed | `electron/services/workspaceActivation.ts`, `electron/services/workspaceOpenGuard.ts`, `electron/ipc/workspace.ts`, `electron/main.ts` | `tests/unit/n03ActivateWorkspaceAndPaths.test.ts` | pass (bypass `isTaskRunning()` guard -> fail; restored -> pass) |
| N-04 | fixed | `electron/agent/agentEngine.ts` | `tests/unit/n04ContextPinning.test.ts` | pass (drop pin loop in `pruneContextHistory` -> fail; restored -> pass) |
| N-05 | fixed | `electron/services/configManager.ts`, `electron/main.ts` | `tests/unit/n05TamperDialog.test.ts` | pass (omit `args` from MCP summary -> fail; restored -> pass) |
| N-06 | fixed | `electron/agent/agentEngine.ts` | `tests/unit/n06ToolCallIdRepair.test.ts` | pass (push unfiltered `msg` with invalid `tool_calls` -> fail; restored -> pass) |
| N-07 | fixed | `src/index.css`, `tests/unit/batch9TypographySpacing.test.ts` | `tests/unit/n07IdeHoverOverlap.test.ts` | pass (revert `.ide-log-list .msg-action-bar` to `top: 2px; right: 2px` -> overlap fail; restored -> pass) |

## Small Final Follow-up (Hover Overlay, Lock, Shared ConfigSigner)

| ID | Status | Files | Tests | Mutation Check |
| --- | --- | --- | --- | --- |
| F-01 | fixed | `src/index.css` | `tests/unit/n07IdeHoverOverlap.test.ts` | pass (switch back to layout-affecting `position: static` -> `offsetTop` shifted +23px fail; restored `position: absolute; top: calc(100% + 2px)` overlay -> pass, `+/- 0px` shift, 0 overlap) |
| F-02 | fixed | `electron/services/workspaceActivation.ts` | `tests/unit/n03ActivateWorkspaceAndPaths.test.ts` | pass (bypass `lockTail` chaining -> `maxConcurrent=2` fail; restored -> pass) |
| F-03 | fixed | `electron/services/configSigner.ts`, `electron/services/configManager.ts`, `electron/services/workspaceTrust.ts` | `tests/unit/n02ConfigSigner.test.ts` | pass (bypass `signersByUserData` `Map` in `getConfigSigner` -> `s1===s2` fail; restored -> pass) |
| T-01 | fixed | `src/components/ide/TerminalView.tsx`, `src/components/ide/IdeMode.tsx`, `src/App.tsx`, `electron/ipc/terminal.ts`, `electron/preload.ts`, `src/types.ts` | `tests/unit/terminalTypingAndLifecycle.test.ts`, `tests/unit/ipcContract.test.ts` | pass (add `cwd` to `buildTerminalCreatePayload` & swallow `terminalCreate` error -> contract + lifecycle tests fail; restored -> pass; also fixed `app:flush-done` `{}` vs `void` schema mismatch caught by `ipcContract.test.ts`) |
