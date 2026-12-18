import { describe, it, expect } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';

describe('H-14: Packaging, fuses, CSP separation, and packaged gates', () => {
  it('configures Electron fuses and upgrades Electron past v34 in package.json', () => {
    const pkg = JSON.parse(fs.readFileSync(path.join(process.cwd(), 'package.json'), 'utf8'));
    const electronVer = String(pkg.devDependencies?.electron || '').replace(/^[^0-9]*/, '');
    const major = parseInt(electronVer.split('.')[0], 10);
    expect(major).toBeGreaterThanOrEqual(40);

    const fuses = pkg.build?.electronFuses;
    expect(fuses).toBeDefined();
    expect(fuses.runAsNode).toBe(false);
    expect(fuses.enableNodeOptionsEnvironmentVariable).toBe(false);
    expect(fuses.enableNodeCliInspectArguments).toBe(false);
    expect(fuses.enableEmbeddedAsarIntegrityValidation).toBe(true);
    expect(fuses.onlyLoadAppFromAsar).toBe(true);
  });

  it('gates XLAUDE_REMOTE_DEBUGGING_PORT and XLAUDE_PACKAGE_TEST behind !app.isPackaged and handles .xcode', () => {
    const mainSrc = fs.readFileSync(path.join(process.cwd(), 'electron', 'main.ts'), 'utf8');
    expect(mainSrc).toMatch(/!app\.isPackaged\s*&&\s*process\.env\.XLAUDE_REMOTE_DEBUGGING_PORT/);
    expect(mainSrc).toMatch(/!app\.isPackaged\s*&&\s*process\.env\.XLAUDE_PACKAGE_TEST/);
    expect(mainSrc).toContain("app.on('open-file'");
    expect(mainSrc).toContain('second-instance');
    expect(mainSrc).toContain('.xcode');
  });

  it('uses strict production CSP without script unsafe-inline or localhost connect-src', () => {
    const viteCfg = fs.readFileSync(path.join(process.cwd(), 'vite.config.mts'), 'utf8');
    expect(viteCfg).toContain("script-src 'self';");
    expect(viteCfg).toContain("connect-src 'self';");
  });
});
