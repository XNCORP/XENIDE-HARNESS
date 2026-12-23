# Changelog

All notable changes to XENIDE are documented in this file.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [1.1.0] - 2026-12-23

### Added
- **GitHub Releases Auto-Update (Windows)**: Added `UpdateManager` (`electron-updater`), `update:*` guarded IPC channels, startup (5s) and 6-hour background checks for packaged builds, manual **Check for updates** in Settings -> About, themed `UpdateModal` with safe release notes, download progress/cancellation, active-work restart confirmation, and portable-mode GitHub Releases link fallback.
- **Redesigned 13-Theme System**: Replaced previous themes with `System`, `Dark`, `Obsidian`, `Graphite`, `Tokyo Night`, `Nord`, `Dracula`, `Catppuccin`, `Emerald`, `Amber`, `Light`, `Paper`, `Solar Light`, and `Frost`, grouped Dark/Light in Appearance, synced with Monaco (`syncMonacoTheme`), xterm, syntax highlighting, and startup window background, plus automatic migration of legacy theme IDs.
- **Micro-animations & ActivityIndicator**: Added `120ms`/`180ms`/`240ms` motion tokens, `useAnimatedPresence` modal/dropdown transitions, new-message/card entry animations without re-animating scrolled history, `prefers-reduced-motion` support, and `ActivityIndicator` (morphing SVG glyph, shimmering rotating words, real tool/approval state labels, elapsed time).

### Changed
- Renamed NSIS installer artifact to `XENIDE-Setup.exe` (matching `latest.yml` and `XENIDE-Setup.exe.blockmap` for `electron-updater`), added `build.publish` and `compression: "maximum"`.

## [1.0.3] - 2026-12-21

### Added
- **Appearance & Themes**: Added `Appearance` settings tab with 8 themes (`System`, `Dark`, `Light`, `Midnight`, `Forest`, `Rose`, `Violet`, `Arctic`), live preview, OS `prefers-color-scheme` sync, themed Monaco/xterm/syntax-highlighting, and matching startup window background.
- **Themed SVG Logo**: Replaced static header/About/favicon PNG with theme-reactive SVG tracing `icon-source.png`.
- **OS Default Profile Name**: Automatically uses the OS username (falling back to hostname, then `User`) for new installs and migrates legacy `Default`.

### Changed
- Compacted Settings modal (`780×620`) and replaced native model `<select>` with a custom accessible portal listbox (`Select`).
- Updated Skills empty-state icon to `Blocks` in theme accent color.
- Formatted elapsed timer as `Xm Ys` / `Xh Ym Zs` and removed duplicate top-bar timer pill in IDE mode.

### Fixed
- Enabled drag-and-drop from OS and Explorer `FileTree` in both Chat and IDE modes.
- Made `No limit (∞)` (`maxTurns = 0`) truly unlimited and fixed `(50 turns)` status label fallback.
- Prevented empty model responses from silently reporting `Task finished successfully.` by retrying once and returning an error if still empty.

## [1.0.2] - 2026-12-19

### Changed
- Replaced Windows titlebar controls with macOS-style traffic-light icons (Green/Yellow/Red) and adjusted Settings icon size and spacing.

### Fixed
- Fixed collapsed/0-height tool cards in IDE log list caused by flexbox `overflow-hidden` shrinking without `shrink-0`.
- Allowed harmless standalone FD redirections (`2>&1`, `1>&2`) in `Auto-All` mode without prompting for compound-command approval.
- Reset composer textarea height to default after sending long pasted text in both IDE and Chat mode.
- Enabled drag-and-drop for `.md` and text/code files in both IDE and Chat mode.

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
