# Changelog

All notable changes to XENIDE are documented in this file.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [1.0.1] - 2026-12-18

### Changed
- Updated XENIDE app icon (`.ico`, `.png`, `favicon.png`, and UI logo) with valid 32bpp BMP DIB icon frames for Windows `.exe` and installer.
- Increased header logo size (`24px`) and aligned `XENIDE` title vertically.
- Removed unused voice dictation mic button from Chat composer.

## [1.0.0] - 2026-12-16

### Added
- Rebranded desktop application to **XENIDE** (`XENIDE Harness`) with custom X-knot icon and automatic migration from legacy `X-CODE` / `Xlaude` `userData`, `XCODE.md`, `.xcode`, and `localStorage` keys.
- Chat mode and IDE Agent mode with 11 built-in tools (`read_file`, `write_file`, `edit_file`, `list_dir`, `run_command`, `grep`, `glob`, `multi_edit`, `todo_write`, `web_fetch`, `install_skill`), Monaco editor, diff viewer, checkpoints, and `node-pty` multi-tab terminal.
- Support for OpenAI-compatible and Anthropic APIs, local model servers (Ollama, LM Studio, vLLM), and MCP stdio/HTTP servers.
- First-run setup panel with provider presets and connection testing, plus About dialog links, rotating redacted logs, and window bounds persistence.

### Security
- Enabled Electron packaging hardening: strict production CSP, `sandbox: true`, `devTools: false` in packaged builds, `--remote-debugging-port/pipe` CLI block, ASAR integrity validation, and Electron fuses (`RunAsNode=Disabled`, `EnableNodeOptionsEnvironmentVariable=Disabled`, `EnableNodeCliInspectArguments=Disabled`).
- Added HMAC signing (`ConfigSigner`) for security-sensitive settings and `trusted_workspaces.json`, `safeStorage` encryption for API keys and MCP secrets, and startup tampering confirmation dialogs.
- Enforced IPC sender frame validation (`guardedHandle` / `guardedOn`) and strict Zod payload schemas on all IPC channels.
- Hardened `permissionPolicy` (per-call path canonicalization, glob validation, explicit `mcpReadOnlyTools`, pre/post-approval `argsHash` verification) and `netGuard` SSRF blocking.
