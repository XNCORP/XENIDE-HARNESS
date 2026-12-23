# XENIDE Architecture

XENIDE is an Electron desktop application with strict process isolation between the Chromium renderer and the Node.js main process.

## Process Model

1. **Main Process (`electron/main.ts`)**: Owns Electron `BrowserWindow`, native dialogs, filesystem access, `node-pty` terminals, MCP child processes, HTTP provider requests, and `safeStorage` encryption.
- **Preload Bridge (`electron/preload.ts`)**: Exposes `window.xlaude` via `contextBridge` with validated IPC channels.
- **Auto-Update (`electron/services/updateManager.ts`, `electron/ipc/update.ts`)**: Checks public GitHub Releases via `electron-updater` in packaged builds (`autoDownload = false`, `allowPrerelease = false`, `allowDowngrade = false`), exposes `update:*` channels via `guardedHandle`, runs `cleanupBeforeQuit()` before `quitAndInstall()`, and falls back to opening the Releases page in portable mode.
- **Renderer (`src/`)**: React 19 UI running with `nodeIntegration: false`, `contextIsolation: true`, `sandbox: true`, and strict production CSP (`default-src 'self'; connect-src 'self'`).

## IPC & Sender Validation

- Every `ipcMain.handle` and `ipcMain.on` handler goes through `guardedHandle` / `guardedOn` (`electron/ipc/senderGuard.ts`), verifying `event.sender === win.webContents` and `event.senderFrame === win.webContents.mainFrame`.
- Payloads are validated with strict Zod schemas (`electron/ipc/schemas.ts`).

## Permission Flow

```text
Model tool call ─▶ PermissionPolicy.evaluate()
                    ├─ invalid/outside/secret ─▶ ask (native/UI approval modal)
                    ├─ denylist match         ─▶ deny
                    ├─ rule / mode allow      ─▶ allow ─▶ executeTool / mcpManager
                    └─ ask                    ─▶ ApprovalManager (queue + argsHash check)
```

- `agentEngine.ts` computes `argsHash` before requesting approval and re-verifies it before execution so approved arguments cannot be mutated.

## Data Locations & Internal Identifiers

- **User data**: `%APPDATA%\XENIDE\` (`xlaude_config.json`, `xlaude_config.key`, `xlaude_config.sealed`, `trusted_workspaces.json`, `window-state.json`, `logs/`, `threads/`, `ide-history/`, `checkpoints/`).
- **Legacy identifiers**: `window.xlaude`, `xlaude_config.json`, and dev-only `XLAUDE_*` env vars (gated by `!app.isPackaged`) are preserved intentionally so existing user data and tests remain compatible.

## Threat Model & Known Limits

- **Not an OS sandbox**: Approved shell commands (`run_command`), allowlisted `git`, and `npm test` execute with the user's OS privileges.
- **Same-user local threat**: Config HMAC signing and `safeStorage` protect against accidental or external edits, not malware running as the same Windows user.
- **Network guard (`electron/services/netGuard.ts`)**: Blocks loopback, link-local, private CIDRs, and metadata IPs on `web_fetch` and skill clones.
