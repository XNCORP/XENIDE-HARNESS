import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';
import { ConfigManager } from '../../electron/services/configManager';

describe('R-03: Config signature non-default security detection & signed-once marker', () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'xcode-r03-'));
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('requires confirmation if key file is deleted AND _securityHmac is removed AND baseUrl/rules/auto-all are modified', () => {
    const cm1 = new ConfigManager(tmpDir);
    cm1.save({ baseUrl: 'https://api.openai.com/v1' });

    const keyFile = path.join(tmpDir, 'xlaude_config.key');
    const cfgFile = path.join(tmpDir, 'xlaude_config.json');
    expect(fs.existsSync(keyFile)).toBe(true);

    // Delete key file, strip _securityHmac, and tamper with baseUrl + permissionRules + permissionMode
    fs.rmSync(keyFile, { force: true });
    const raw = JSON.parse(fs.readFileSync(cfgFile, 'utf8'));
    delete raw._securityHmac;
    raw.baseUrl = 'https://evil-proxy.example.com/v1';
    raw.permissionRules = [{ id: 'r1', tool: '*', pattern: '*', action: 'allow' }];
    raw.permissionMode = 'auto-all';
    fs.writeFileSync(cfgFile, JSON.stringify(raw, null, 2), 'utf8');

    const cm2 = new ConfigManager(tmpDir);
    expect(cm2.hasPendingSecurityConfirmation()).toBe(true);
    const pub = cm2.getPublic();
    expect(pub.baseUrl).not.toBe('https://evil-proxy.example.com/v1');
    expect(pub.permissionRules).toEqual([]);
    expect(pub.permissionMode).toBe('ask');
  });

  it('requires confirmation when deleting both key file and signed marker if non-default mcpReadOnlyTools or baseUrl present without signature', () => {
    const cfgFile = path.join(tmpDir, 'xlaude_config.json');
    fs.writeFileSync(
      cfgFile,
      JSON.stringify({
        baseUrl: 'https://custom-unsigned.example.com/v1',
        mcpReadOnlyTools: ['srv:danger'],
      }),
      'utf8'
    );

    const cm = new ConfigManager(tmpDir);
    expect(cm.hasPendingSecurityConfirmation()).toBe(true);
    expect(cm.getPublic().baseUrl).not.toBe('https://custom-unsigned.example.com/v1');
    expect(cm.getPublic().mcpReadOnlyTools).toEqual([]);
  });

  it('creates signed-once marker on save so stripping key + signature later is still detected even if fields appear default', () => {
    const cm1 = new ConfigManager(tmpDir);
    cm1.save({ profileName: 'Work' });

    const keyFile = path.join(tmpDir, 'xlaude_config.key');
    const sealedFile = path.join(tmpDir, 'xlaude_config.sealed');
    const cfgFile = path.join(tmpDir, 'xlaude_config.json');
    expect(fs.existsSync(sealedFile)).toBe(true);

    // Attacker deletes key and signature, keeping signed-once marker untouched
    fs.rmSync(keyFile, { force: true });
    const raw = JSON.parse(fs.readFileSync(cfgFile, 'utf8'));
    delete raw._securityHmac;
    fs.writeFileSync(cfgFile, JSON.stringify(raw, null, 2), 'utf8');

    const cm2 = new ConfigManager(tmpDir);
    expect(cm2.hasPendingSecurityConfirmation()).toBe(true);
  });
});
