# XENIDE

**XENIDE HARNESS**

[![License](https://img.shields.io/badge/License-Apache_2.0-blue.svg)](LICENSE)

XENIDE is a desktop AI chat client and coding agent for Windows built with Electron, React, and TypeScript. It connects directly to your OpenAI-compatible or Anthropic API endpoint, or to local model servers such as Ollama, LM Studio, and vLLM.

> **Disclaimer:** XENIDE is an independent open-source project. It is not affiliated with, sponsored by, or endorsed by Anthropic, OpenAI, Google, Apple (Xcode), or any AI model provider.

## Honest Limits

- XENIDE runs on your local OS account. Its command policy is a speed bump, not a container or OS sandbox.
- Windows release binaries are currently unsigned. Windows SmartScreen displays an unknown-publisher warning until you verify the SHA-256 checksum and choose **More info -> Run anyway**.
- Automated E2E tests target Windows (`x64`) first. macOS and Linux installers are not yet packaged in releases.

## Screenshots

![XENIDE Chat Mode](docs/images/chat-mode.png)

![XENIDE IDE Agent Mode](docs/images/ide-mode.png)

---

## Features

- **Direct Provider Connection**: Configure OpenAI, Anthropic, Ollama, OpenRouter, or any custom OpenAI-compatible `baseUrl` with your own key.
- **11 Built-in Agent Tools**: `read_file`, `write_file`, `edit_file`, `list_dir`, `run_command`, `grep`, `glob`, `multi_edit`, `todo_write`, `web_fetch`, `install_skill`.
- **Integrated IDE Workspace**: File tree, Monaco code editor, diff review, integrated PTY terminal (`node-pty` + fallback), and Checkpoints / undo.
- **Model Context Protocol (MCP)**: Connect external MCP stdio or HTTP servers for extra tools.
- **Project Instructions & Skills**: Loads `XENIDE.md` (with legacy `XCODE.md` and `XLAUDE.md` fallback) and skills from `.xenide/skills/` or `~/.xenide/skills/` (plus legacy `.xcode/skills/`).

---

## Install from Releases (Windows)

1. Download `XENIDE-Setup.exe` (recommended installer — fast startup) or `XENIDE.exe` (portable — unpacks on every launch, slower startup) and `SHA256SUMS.txt` from [GitHub Releases](https://github.com/XNCORP/XENIDE-HARNESS/releases).
2. Verify the SHA-256 checksum and GitHub build provenance attestation:
   ```powershell
   Get-FileHash ".\XENIDE-Setup.exe" -Algorithm SHA256
   Get-Content ".\SHA256SUMS.txt"
   gh attestation verify ".\XENIDE-Setup.exe" --owner XNCORP
   ```
3. **SmartScreen Note**: Because release binaries are unsigned, SmartScreen shows *"Windows protected your PC"*. Verify the hash matches `SHA256SUMS.txt` (and optional `gh attestation verify`), then click **More info** -> **Run anyway**.

### Requirements

- Windows 10 or Windows 11 (`x64`).

---

## Build from Source

Requires Node.js `>=20 <25` (Node 22 in `.nvmrc`) and npm 10+.

```bash
npm ci
npm run build
npm start
```

Useful commands:

- `npm test` — Run unit, contract, and Playwright tests.
- `npm run lint` — Run TypeScript checks (`tsconfig.json`, `tsconfig.electron.json`) and ESLint.
- `npm run electron:build` — Package unpacked app, NSIS installer, and portable exe into `output/build/`.
- `npm run doctor` — Check Node, Electron binary, and `node-pty` native module health.

---

## Configuration

Settings live in `xlaude_config.json` inside Electron `userData` (`%APPDATA%\XENIDE` on Windows).

- **API Keys**: Encrypted with OS `safeStorage` (Windows DPAPI). Keys are never returned to the renderer after save and are redacted from logs.
- **Config Signing**: Security-sensitive fields (`baseUrl`, `permissionRules`, `mcpReadOnlyTools`, `mcpServers`, `permissionMode: auto-all`, `chatMcpAccessMode: unrestricted`) are HMAC-signed with `xlaude_config.key`. Tampered or externally edited configs prompt for confirmation on startup.
- **Logs & History**: Written under Electron `userData` (`logs/`, `threads/`, `ide-history/`, `checkpoints/`).

---

## Permission Modes

| Mode | File Edits | Shell Commands (`run_command`) | Outside-Workspace Reads | MCP Tools |
| :--- | :--- | :--- | :--- | :--- |
| `plan` | Blocked (read-only) | Blocked | Prompts (unless allowed) | Prompts (or blocked if mutating) |
| `ask` | Prompts | Prompts | Prompts | Prompts |
| `auto-edit` | Allowed inside workspace | Prompts | Prompts | Prompts |
| `auto-all` | Allowed inside workspace | Allowed (unless denylisted) | Allowed | Allowed only if listed in `mcpReadOnlyTools`; others prompt |

In Chat mode, when `chatMcpEnabled` is on, `chatMcpAccessMode` controls MCP permissions: `restricted` (default) prompts for approval on every MCP call (including `mcpReadOnlyTools`), while `unrestricted` runs MCP calls without prompting (explicit `deny` rules still block in both modes).

---

## Project Instructions (`XENIDE.md`)

Place a `XENIDE.md` file in the workspace root (legacy `XCODE.md` and `XLAUDE.md` are also read if `XENIDE.md` is absent). You must explicitly mark a workspace as **Trusted** in the header badge before XENIDE loads project instructions or workspace-local skills.

---

## Skills

Skills live in `<workspace>/.xenide/skills/<name>/SKILL.md` or `~/.xenide/skills/<name>/SKILL.md` (legacy `.xcode/skills/` and `.claude/skills/` are also scanned). You can install skills from GitHub via Settings -> Skills or the `install_skill` tool (requires approval).

---

## MCP Setup Example

Add MCP servers in Settings -> MCP Servers (or via `mcpServers` in `xlaude_config.json`):

```json
{
  "mcpServers": {
    "filesystem": {
      "command": "npx",
      "args": ["-y", "@modelcontextprotocol/server-filesystem", "."],
      "env": {}
    }
  },
  "mcpReadOnlyTools": ["filesystem:read_file", "filesystem:list_directory"]
}
```

---

## Privacy & What Leaves Your Machine

- **Zero Telemetry**: Verified across `src/` and `electron/` — XENIDE has no analytics, crash-reporting, or tracking SDKs.
- **What Leaves Your Machine**:

| Destination | When | Data Sent |
| :--- | :--- | :--- |
| Configured AI provider `baseUrl` | When you send a chat or agent message | Prompts, conversation history, tool schemas, and tool outputs |
| GitHub (`github.com`) | Only when you approve `install_skill` | Git clone request for the skill repo URL |
| Arbitrary HTTP/HTTPS URL | Only when you approve `web_fetch` | HTTP GET request (private/loopback/metadata IPs blocked by `netGuard`) |
| GitHub Releases (system browser) | Only when you click About links / Check for releases | Opens the `XNCORP/XENIDE-HARNESS` URL in your browser |
| Configured MCP servers | When enabled and invoked | Tool arguments for the specific MCP call |

---

## Security Model

XENIDE uses defense-in-depth controls, not an OS sandbox:

1. **Command Policy**: Denylists block obvious destructive commands, and `NoDefaultCurrentDirectoryInExePath` blocks CWD binary hijacking. Allowlisted commands like `git` trust `.git/config`, and `npm test` trusts `package.json` scripts.
2. **Workspace Trust**: `XENIDE.md` and workspace skills stay disabled until you trust the folder (stored in HMAC-signed `trusted_workspaces.json`).
3. **Config Signing Limit**: Detects external file edits, but a process running under the same OS user account can access DPAPI and local files.
4. **Hardened Packaging**: Production builds enforce strict CSP, `contextIsolation: true`, `sandbox: true`, `devTools: false`, ASAR integrity validation, and Electron fuses (`RunAsNode=Disabled`, `EnableNodeOptionsEnvironmentVariable=Disabled`, `EnableNodeCliInspectArguments=Disabled`).

See [SECURITY.md](SECURITY.md) and [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for details.

Report vulnerabilities privately via GitHub Security Advisories or xenide.harness@gmail.com. Do not open public issues for security problems.

---

## Troubleshooting

- **Terminal does not accept typing**: Click inside the terminal pane to focus xterm, or click **Restart** if the shell exited. Run `npm run doctor` if `node-pty` fails to spawn.
- **API errors (401 / 404 / timeout)**: Open Settings -> API & Model, confirm `baseUrl`, `apiKey`, and selected model, then click **Test Connection**.
- **Antivirus / SmartScreen warning**: Unsigned Electron binaries can trigger false positives. Verify `SHA256SUMS.txt` against GitHub Releases before allowing.
- **Where logs and data live**: `%APPDATA%\XENIDE\` (`xlaude_config.json`, `logs/`, `threads/`, `ide-history/`, `checkpoints/`). Open via Settings -> About -> **Open logs folder**.
- **Reset settings**: Close XENIDE and delete or rename `%APPDATA%\XENIDE\xlaude_config.json` (and `xlaude_config.key`, `xlaude_config.sealed`).

---

## Uninstall & Data Removal

- **Installer (`XENIDE-Setup.exe`)**: Uninstall via Windows Settings -> Apps. The uninstaller asks whether to remove `%APPDATA%\XENIDE` user data (default: **No**). Supports in-app auto-updates from GitHub Releases (`latest.yml` + `XENIDE-Setup.exe.blockmap`) via Settings -> About -> **Check for updates**.
- **Portable (`XENIDE.exe`)**: Does not register an uninstaller and cannot self-update automatically; checks for updates and opens the GitHub Releases page to download manually. Remove the portable executable (and `%APPDATA%\XENIDE` if you want to clear settings and history).

---

## FAQ

- **Does XENIDE phone home or require an account?** No. It connects only to the AI endpoints and tools you configure.
- **Do my old XENIDE settings carry over?** Yes. On first launch, XENIDE copies legacy `X-CODE` / `Xlaude` `userData`, encrypted keys, and history automatically, and still reads `XCODE.md`, `.xcode`, and `.xcode/skills/`.

---

## Roadmap

- Code signing via SignPath Foundation for open-source releases
- macOS and Linux release builds in GitHub Actions
- Automated visual regression snapshots in CI

---

## Authorship

Created and maintained by Md Rashedul Islam. Community: XNCORP. First public release: **v1.0.0** (2026-12-16). See [CITATION.cff](CITATION.cff).

---

## License

Licensed under the [Apache License 2.0](LICENSE). Copyright 2026 Md Rashedul Islam.
