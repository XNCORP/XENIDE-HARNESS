import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';
import { safeStorage } from 'electron';
import { ConfigManager } from '../../electron/services/configManager';

describe('M-11: ConfigManager leaks, undecryptable secrets, and neutral defaults', () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'xcode-m11-'));
  });

  afterEach(() => {
    vi.restoreAllMocks();
    try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch {}
  });

  it('never exposes encryptedApiKey in getPublic() and uses neutral defaults', async () => {
    const cm1 = new ConfigManager(tmpDir);
    expect(cm1.getPublic().profileName).toBe('Default');
    expect(cm1.getPublic().selectedModel).not.toContain('3.5');

    await cm1.save({ apiKey: 'sk-test-secret' });

    const cm2 = new ConfigManager(tmpDir);
    const pub = cm2.getPublic() as any;
    expect(pub.encryptedApiKey).toBeUndefined();
    expect(pub._securityHmac).toBeUndefined();
    expect(pub.hasApiKey).toBe(true);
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
