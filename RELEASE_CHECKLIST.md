# GitHub Release Checklist (v1.0.0)

## 1. Security Contact & Account Setup

- [x] Security contact email set to `xenide.harness@gmail.com` in [SECURITY.md](SECURITY.md) and [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md).
- [ ] Enable 2FA and set a recovery method on the xenide.harness@gmail.com account; create a Gmail filter or label for security reports

## 2. Create Empty GitHub Repo & Push Clean Initial Commit

Create a new empty repository `XNCORP/XENIDE-HARNESS` on GitHub (do **not** initialize with README, `.gitignore`, or license).

From the clean release repo copy (`XENIDE-release`):

```bash
git init -b main
git add -A
git commit -S -m "feat: initial public release v1.0.0 (XENIDE)"
git remote add origin https://github.com/XNCORP/XENIDE-HARNESS.git
git push -u origin main
```

## 3. Configure Repository Settings (GitHub UI)

- **Description**: `XENIDE Harness — Standalone AI Assistant & Coding Environment`
- **Topics**: `ai`, `coding-assistant`, `electron`, `ide`, `mcp`, `typescript`, `react`
- **Security**: Enable **Private vulnerability reporting** (Security Advisories) and **Dependabot alerts**
- **Features**: Enable **Discussions**
- **Branch Protection (`main`)**:
  - Require a pull request before merging
  - Require status checks to pass before merging:
    - `Build & Test (windows-latest)`
    - `Build & Test (ubuntu-latest)`
  - Require signed commits
  - Disallow force pushes (`Do not allow force pushes`)

## 4. Tag & Publish Draft Release

```bash
git tag -s v1.0.0 -m "XENIDE v1.0.0"
git push origin v1.0.0
```

1. Wait for `.github/workflows/release.yml` to finish and create the **Draft** release.
2. Download `XENIDE-Setup.exe`, `XENIDE-Setup.exe.blockmap`, `XENIDE.exe`, `latest.yml`, and `SHA256SUMS.txt` from the draft release and verify checksums + provenance attestation:
   ```powershell
   Get-FileHash ".\XENIDE-Setup.exe" -Algorithm SHA256
   Get-FileHash ".\XENIDE.exe" -Algorithm SHA256
   Get-Content ".\SHA256SUMS.txt"
   gh attestation verify ".\XENIDE-Setup.exe" --owner XNCORP
   gh attestation verify ".\XENIDE.exe" --owner XNCORP
   ```
3. Click **Publish release** in GitHub Releases — **required** because `electron-updater` ignores drafts and users cannot see or auto-update to unpublished draft releases.
4. Do not modify or re-sign `XENIDE-Setup.exe` after `latest.yml` is generated, or `electron-updater` SHA-512 verification will fail.
