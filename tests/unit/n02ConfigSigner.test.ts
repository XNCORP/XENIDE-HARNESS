import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';
import { ConfigSigner, getConfigSigner } from '../../electron/services/configSigner';
import { ConfigManager } from '../../electron/services/configManager';
import { isWorkspaceTrusted, setWorkspaceTrusted } from '../../electron/services/workspaceTrust';

describe('N-02: ConfigSigner isolates HMAC key management from ConfigManager', () => {
  let tmpDir: string;
  let wsDir: string;
  let udDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'xcode-n02-'));
    wsDir = path.join(tmpDir, 'ws');
    udDir = path.join(tmpDir, 'ud');
    fs.mkdirSync(wsDir, { recursive: true });
    fs.mkdirSync(udDir, { recursive: true });
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('ConfigSigner signs and verifies payloads without touching xlaude_config.json', () => {
    const cfgPath = path.join(udDir, 'xlaude_config.json');
    fs.writeFileSync(cfgPath, JSON.stringify({ apiKey: 'plaintext-key-must-stay-untouched' }), 'utf8');
    const beforeStat = fs.statSync(cfgPath);
    const beforeContent = fs.readFileSync(cfgPath, 'utf8');

    const signer = new ConfigSigner(udDir);
    const sig = signer.signPayload('hello');
    expect(signer.verifyPayloadSignature('hello', sig)).toBe(true);
    expect(signer.verifyPayloadSignature('tampered', sig)).toBe(false);

    expect(fs.readFileSync(cfgPath, 'utf8')).toBe(beforeContent);
    expect(fs.statSync(cfgPath).mtimeMs).toBe(beforeStat.mtimeMs);
  });

  it('reading/writing workspace trust never reads or modifies xlaude_config.json or ConfigManager lastSavedHash', () => {
    const cm = new ConfigManager(udDir);
    cm.save({ selectedModel: 'gpt-4o' });
    const cfgPath = path.join(udDir, 'xlaude_config.json');
    const hashBefore = (cm as any).lastSavedHash;
    const rawBefore = fs.readFileSync(cfgPath, 'utf8');

    // Write legacy plaintext apiKey externally so ConfigManager constructor WOULD mutate xlaude_config.json if called
    const tamperedLegacy = JSON.stringify({ apiKey: 'should-not-be-migrated-by-trust' });
    fs.writeFileSync(cfgPath, tamperedLegacy, 'utf8');
    const statBefore = fs.statSync(cfgPath);

    setWorkspaceTrusted(udDir, wsDir, true);
    expect(isWorkspaceTrusted(udDir, wsDir)).toBe(true);

    const statAfter = fs.statSync(cfgPath);
    expect(statAfter.mtimeMs).toBe(statBefore.mtimeMs);
    expect(fs.readFileSync(cfgPath, 'utf8')).toBe(tamperedLegacy);
    expect((cm as any).lastSavedHash).toBe(hashBefore);
    expect(rawBefore.length).toBeGreaterThan(0);

    // Ensure workspaceTrust source no longer imports ConfigManager
    const trustSrc = fs.readFileSync(path.resolve(__dirname, '../../electron/services/workspaceTrust.ts'), 'utf8');
    expect(trustSrc).not.toContain('ConfigManager');
    expect(trustSrc).toContain('ConfigSigner');
  });

  it('uses one shared ConfigSigner instance per userData path and yields a single key on concurrent first-run creation', async () => {
    const s1 = getConfigSigner(udDir);
    const s2 = getConfigSigner(path.join(udDir, '.'));
    expect(s1).toBe(s2);

    const [k1, k2, cmKey] = await Promise.all([
      Promise.resolve().then(() => getConfigSigner(udDir).getOrCreateKey()),
      Promise.resolve().then(() => {
        setWorkspaceTrusted(udDir, wsDir, true);
        return getConfigSigner(udDir).getOrCreateKey();
      }),
      Promise.resolve().then(() => {
        const cm = new ConfigManager(udDir);
        return (cm as any).signer.getOrCreateKey();
      }),
    ]);

    expect(k1.equals(k2)).toBe(true);
    expect(k1.equals(cmKey)).toBe(true);
    expect(new ConfigManager(udDir).verifyPayloadSignature('probe', s1.signPayload('probe'))).toBe(true);
    expect(isWorkspaceTrusted(udDir, wsDir)).toBe(true);
  });
});
