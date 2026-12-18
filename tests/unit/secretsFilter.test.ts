import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';
import { AgentEngine } from '../../electron/agent/agentEngine';

describe('Fix 2: grep/glob/list_dir secret leakage', () => {
  let tempWs: string;
  let outsideDir: string;
  let engine: AgentEngine;

  beforeEach(() => {
    tempWs = fs.mkdtempSync(path.join(os.tmpdir(), 'xcode-ws-secrets-'));
    outsideDir = fs.mkdtempSync(path.join(os.tmpdir(), 'xcode-outside-'));

    // Create safe files
    fs.writeFileSync(path.join(tempWs, 'safe.txt'), 'This is safe content\nKEY=in_safe_file\n');
    fs.mkdirSync(path.join(tempWs, 'sub'), { recursive: true });
    fs.writeFileSync(path.join(tempWs, 'sub', 'regular.ts'), 'export const hello = "world";\n');

    // Create secret files
    fs.writeFileSync(path.join(tempWs, '.env'), 'SECRET_KEY=abc\nKEY=secret123\n');
    fs.writeFileSync(path.join(tempWs, 'id_rsa'), 'PRIVATE_KEY_DATA\n');
    fs.writeFileSync(path.join(tempWs, 'certs.PFX'), 'PFX_BINARY_DATA\n');
    fs.writeFileSync(path.join(tempWs, 'sub', '.env.local'), 'LOCAL_SECRET=foo\nKEY=subsecret\n');

    // Outside file
    fs.writeFileSync(path.join(outsideDir, 'external_secret.txt'), 'OUTSIDE_KEY=999\n');

    // Symlink to outside file
    try {
      const isWin = process.platform === 'win32';
      fs.symlinkSync(
        path.join(outsideDir, 'external_secret.txt'),
        path.join(tempWs, 'symlink_outside.txt'),
        isWin ? 'file' : 'file'
      );
    } catch {
      // Symlink creation might not be permitted without elevation on Windows
    }

    const tempUser = fs.mkdtempSync(path.join(os.tmpdir(), 'xcode-usr-'));
    engine = new AgentEngine(
      tempWs,
      {
        permissionMode: 'ask',
        model: 'test',
      } as any,
      undefined,
      undefined,
      tempUser
    );
  });

  afterEach(() => {
    try { fs.rmSync(tempWs, { recursive: true, force: true }); } catch {}
    try { fs.rmSync(outsideDir, { recursive: true, force: true }); } catch {}
  });

  it('grep "KEY" must never return matching lines or content from secret files', async () => {
    const res = await engine.executeTool('grep', { query: 'KEY' });
    expect(res).toContain('safe.txt');
    expect(res).not.toContain('.env');
    expect(res).not.toContain('secret123');
    expect(res).not.toContain('subsecret');
    expect(res).not.toContain('id_rsa');
    expect(res).not.toContain('certs.PFX');
    expect(res).not.toContain('external_secret.txt');
    expect(res).toContain('secret files hidden');
  });

  it('glob "**/*" must not list secret files and should note hidden secret files', async () => {
    const res = await engine.executeTool('glob', { pattern: '**/*' });
    expect(res).toContain('safe.txt');
    expect(res).toContain('sub/regular.ts');
    expect(res).not.toContain('.env');
    expect(res).not.toContain('id_rsa');
    expect(res).not.toContain('certs.PFX');
    expect(res).not.toContain('.env.local');
    expect(res).not.toContain('symlink_outside.txt');
    expect(res).toContain('secret files hidden');
  });

  it('list_dir must omit secret files entirely and note count of hidden secrets', async () => {
    const res = await engine.executeTool('list_dir', {});
    expect(res).toContain('safe.txt');
    expect(res).toContain('sub');
    expect(res).not.toContain('.env');
    expect(res).not.toContain('id_rsa');
    expect(res).not.toContain('certs.PFX');
    expect(res).not.toContain('[SENSITIVE]');
    expect(res).toContain('secret files hidden');
  });
});
