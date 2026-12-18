import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';
import { clampWindowState, loadWindowState, saveWindowState } from '../../electron/services/windowState';
import { maskSecretsInText } from '../../electron/mcp/mcpManager';
import { migrateLegacyUserDataIfNeeded } from '../../electron/services/userDataMigration';

describe('Release Hardening: Window state persistence & log secret scanning', () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'xcode-rel-'));
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('persists window bounds and clamps off-screen or undersized state to visible workArea', () => {
    const workAreas = [{ x: 0, y: 0, width: 1920, height: 1040 }];
    saveWindowState(tmpDir, { width: 1400, height: 900, x: 100, y: 80, isMaximized: true });
    const loaded = loadWindowState(tmpDir, workAreas);
    expect(loaded).toEqual({ width: 1400, height: 900, x: 100, y: 80, isMaximized: true });

    const offscreen = clampWindowState({ width: 400, height: 300, x: 9999, y: 9999, isMaximized: false }, workAreas);
    expect(offscreen.width).toBe(900);
    expect(offscreen.height).toBe(600);
    expect(offscreen.x).toBeUndefined();
    expect(offscreen.y).toBeUndefined();
  });

  it('sample logs scrubbed with maskSecretsInText contain no raw API keys or tokens', () => {
    const secrets = {
      OPENAI_KEY: 'sk-FAKE-key-9876543210',
      GH_TOKEN: 'ghp_FAKEtoken1234567890abcdef',
      AWS_KEY: 'AKIAFAKEKEY1234567890',
    };
    const sampleLog = [
      `Connecting with key sk-FAKE-key-9876543210`,
      `GitHub token ghp_FAKEtoken1234567890abcdef rejected`,
      `AWS env AKIAFAKEKEY1234567890 redacted`,
    ].join('\n');
    const scrubbed = maskSecretsInText(sampleLog, secrets);
    expect(scrubbed).not.toMatch(/sk-[A-Za-z0-9_-]{8,}/);
    expect(scrubbed).not.toMatch(/ghp_[A-Za-z0-9]{10,}/);
    expect(scrubbed).not.toMatch(/AKIA[0-9A-Z]{10,}/);
  });

  it('includes Apache-2.0 LICENSE, NOTICE, THIRD_PARTY_NOTICES.md, and community governance docs', () => {
    const root = path.resolve(__dirname, '../..');
    for (const rel of [
      'LICENSE',
      'NOTICE',
      'THIRD_PARTY_NOTICES.md',
      'README.md',
      'CONTRIBUTING.md',
      'CODE_OF_CONDUCT.md',
      'SECURITY.md',
      'CHANGELOG.md',
    ]) {
      expect(fs.existsSync(path.join(root, rel)), `Missing ${rel}`).toBe(true);
    }
    const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
    expect(pkg.license).toBe('Apache-2.0');
    expect(pkg.version).toMatch(/^\d+\.\d+\.\d+$/);
  });

  it('migrates legacy X-CODE userData into XENIDE userData without overwriting existing files', () => {
    const appDataRoot = path.join(tmpDir, 'AppData');
    const legacyDir = path.join(appDataRoot, 'X-CODE');
    const targetDir = path.join(appDataRoot, 'XENIDE');
    fs.mkdirSync(path.join(legacyDir, 'threads'), { recursive: true });
    fs.writeFileSync(path.join(legacyDir, 'xlaude_config.json'), '{"encryptedApiKey":"abc"}', 'utf8');
    fs.writeFileSync(path.join(legacyDir, 'threads', 't1.json'), '{"id":"t1"}', 'utf8');

    const migratedFrom = migrateLegacyUserDataIfNeeded(targetDir, appDataRoot);
    expect(migratedFrom).toBe(legacyDir);
    expect(fs.readFileSync(path.join(targetDir, 'xlaude_config.json'), 'utf8')).toBe('{"encryptedApiKey":"abc"}');
    expect(fs.readFileSync(path.join(targetDir, 'threads', 't1.json'), 'utf8')).toBe('{"id":"t1"}');

    // Second run does nothing once target config exists
    expect(migrateLegacyUserDataIfNeeded(targetDir, appDataRoot)).toBeNull();
  });
});
