import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';
import { safeStorage } from 'electron';

const { mockUserInfo, mockHostname } = vi.hoisted(() => ({
  mockUserInfo: vi.fn(),
  mockHostname: vi.fn(),
}));

vi.mock('os', async (importOriginal) => {
  const actual = await importOriginal<typeof import('os')>();
  return {
    ...actual,
    userInfo: mockUserInfo,
    hostname: mockHostname,
  };
});

import { ConfigManager } from '../../electron/services/configManager';

describe('M-11: ConfigManager leaks, undecryptable secrets, and neutral defaults', () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'xcode-m11-'));
    mockUserInfo.mockReturnValue({
      username: 'alice',
      uid: 1000,
      gid: 1000,
      shell: null,
      homedir: tmpDir,
    });
    mockHostname.mockReturnValue('test-host');
  });

  afterEach(() => {
    vi.restoreAllMocks();
    try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch {}
  });

  it('never exposes encryptedApiKey in getPublic() and uses OS username as default profileName', async () => {
    const cm1 = new ConfigManager(tmpDir);
    expect(cm1.getPublic().profileName).toBe('alice');
    expect(cm1.getPublic().selectedModel).not.toContain('3.5');

    await cm1.save({ apiKey: 'sk-test-secret' });

    const cm2 = new ConfigManager(tmpDir);
    const pub = cm2.getPublic() as any;
    expect(pub.encryptedApiKey).toBeUndefined();
    expect(pub._securityHmac).toBeUndefined();
    expect(pub.hasApiKey).toBe(true);
  });

  it('falls back from os.userInfo to hostname to User, caps at 50 chars, and migrates Default', async () => {
    mockUserInfo.mockImplementation(() => {
      throw new Error('no user');
    });
    mockHostname.mockReturnValue('  workstation-01  ');
    const cmHost = new ConfigManager(tmpDir);
    expect(cmHost.getPublic().profileName).toBe('workstation-01');

    mockHostname.mockImplementation(() => {
      throw new Error('no host');
    });
    const cmUser = new ConfigManager(tmpDir);
    expect(cmUser.getPublic().profileName).toBe('User');

    // Long username capped at 50 chars
    mockUserInfo.mockReturnValue({
      username: 'x'.repeat(80),
      uid: 1000,
      gid: 1000,
      shell: null,
      homedir: tmpDir,
    });
    const cmLong = new ConfigManager(tmpDir);
    expect(cmLong.getPublic().profileName).toBe('x'.repeat(50));

    // Migrates stored 'Default' to OS username, preserves custom name
    const cfgPath = path.join(tmpDir, 'xlaude_config.json');
    fs.writeFileSync(cfgPath, JSON.stringify({ profileName: 'Default' }, null, 2), 'utf8');
    mockUserInfo.mockReturnValue({
      username: 'bob',
      uid: 1000,
      gid: 1000,
      shell: null,
      homedir: tmpDir,
    });
    const cmMigrated = new ConfigManager(tmpDir);
    expect(cmMigrated.getPublic().profileName).toBe('bob');

    await cmMigrated.save({ profileName: 'CustomName' });
    const cmCustom = new ConfigManager(tmpDir);
    expect(cmCustom.getPublic().profileName).toBe('CustomName');
  });

  it('does not pass raw enc:... string to MCP when safeStorage is unavailable and surfaces warning', async () => {
    const cm1 = new ConfigManager(tmpDir);
    await cm1.save({
      mcpServers: {
        srv1: { command: 'node', args: ['s.js'], secretEnv: { TOKEN: 'real-token-123' } },
      },
    });

    vi.spyOn(safeStorage, 'isEncryptionAvailable').mockReturnValue(false);
    const cm2 = new ConfigManager(tmpDir);
    expect(cm2.getDecryptedMcpEnv('srv1').TOKEN ?? '').toBe('');
    if (cm2.hasPendingSecurityConfirmation()) {
      await cm2.confirmLoadedSecurityConfig(true);
    }
    const env = cm2.getDecryptedMcpEnv('srv1');
    expect(env.TOKEN).toBe('');
    expect(cm2.getPublic().configWarnings?.some((w) => /encryption|plaintext|safeStorage/i.test(w))).toBe(true);
  });
});
