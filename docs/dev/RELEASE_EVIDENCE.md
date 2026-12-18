# XENIDE v1.0.0 Release Evidence

## Packaged Artifacts & Checksums (Windows x64)

- Portable (`output\build\XENIDE.exe`): `119.31 MB`
  - SHA-256: `bc09e747aff1feb3280bcd7311c8b9729293d732c3a269b2590db5323cf6c4c5`
- Unpacked (`output\build\win-unpacked\XENIDE.exe`): `239.16 MB`
  - SHA-256: `3953d358a708a0a2e66b3b1d1eb3a94025fd0a21dc76298b8350db4ef4f0c5f7`
- NSIS Installer (`output\build\XENIDE SETUP.exe`): Deferred on local Windows build (`BUILD_UNINSTALLER` stub returned exit code `2` under local environment; `.github/workflows/release.yml` builds NSIS cleanly on `windows-latest`).

## Electron Fuses (`npx @electron/fuses read --app output\build\win-unpacked\XENIDE.exe`)

```text
Fuse Version: v1
  RunAsNode is Disabled
  EnableCookieEncryption is Disabled
  EnableNodeOptionsEnvironmentVariable is Disabled
  EnableNodeCliInspectArguments is Disabled
  EnableEmbeddedAsarIntegrityValidation is Enabled
  OnlyLoadAppFromAsar is Enabled
  LoadBrowserProcessSpecificV8Snapshot is Disabled
  GrantFileProtocolExtraPrivileges is Enabled
```

## DevTools & Remote Debugging Disabled in Packaged App

- `electron/main.ts` sets `devTools: !app.isPackaged` and blocks `--remote-debugging-port` / `--remote-debugging-pipe` / `--inspect` CLI args when `app.isPackaged === true`.
- Verified with `XENIDE.exe --remote-debugging-port=9245`: `CDP_BLOCKED_EXITED=True`, `CDP_9245_OPEN=False`.

## Content Security Policy (`dist/index.html` & `electron/main.ts`)

```text
default-src 'self'; script-src 'self'; worker-src 'self' blob:; style-src 'self' 'unsafe-inline'; connect-src 'self'; font-src 'self' data:; img-src 'self' data:;
```

## Live Electron Smoke Test

```json
{"ok":true,"title":"XENIDE","chatRoundTrip":true,"clipboard":"F2_COPY_OK","folderPick":true,"workspaceTrustPrompt":true,"approvalDialog":true,"terminalTyping":true}
```
MCP stdio server lifecycle & handshake verified in `tests/unit/mcp.test.ts` (11/11 tests passed).

## ASAR Integrity & Secret Scan (`F4`)

- Extracted `output\build\win-unpacked\resources\app.asar` and scanned with word-bounded secret/path regex:
  `0` real secrets, `0` developer absolute paths.
