# Security Policy

## Supported Versions

| Version | Supported |
| :--- | :--- |
| 1.0.x | Yes |

## Reporting a Vulnerability

Please **do not** open a public GitHub issue for security vulnerabilities.

Report vulnerabilities privately via one of:
1. **GitHub Security Advisories**: `https://github.com/XNCORP/XENIDE-HARNESS/security/advisories/new`
2. **Email**: [xenide.harness@gmail.com](mailto:xenide.harness@gmail.com)

Include reproduction steps, affected component/file, and potential impact.

### Response Timeline
- Initial acknowledgment: within **48 hours**
- Triage & severity assessment: within **5 business days**
- Fix & coordinated disclosure: target **14–30 days** depending on severity

## Scope & Honest Security Boundaries

In scope:
- Renderer-to-main IPC validation bypasses, sender spoofing, or preload leaks
- Workspace path boundary escapes, symlink/junction escapes, or sensitive file exposure
- Credential encryption / secret leakage into logs, threads, or child process environments
- SSRF bypasses in `web_fetch` or CSP / Electron fuse regressions

Known non-sandbox boundaries (out of scope as sandbox bypasses):
- Commands executed with user approval (or in `auto-all` mode), allowlisted `git` reading `.git/config`, and `npm test` executing repository `package.json` scripts run under the OS user's normal privileges.
- Local same-user processes with access to the user's OS profile / DPAPI session.

## Auto-Update Trust Model

- Auto-updates are fetched over HTTPS from public GitHub Releases (`XNCORP/XENIDE-HARNESS`) with `electron-updater` SHA-512 checksum verification enabled (`latest.yml`). No GitHub token is embedded in the app.
- **Unsigned Binaries**: Windows builds are currently unsigned, so `electron-updater` cannot verify an Authenticode publisher signature. Anyone with permission to publish a release on the repository can ship code to users.
- **Recommendations**: Enable 2FA on the GitHub maintainer account(s) and adopt Authenticode code signing (e.g., via SignPath Foundation) when available.
