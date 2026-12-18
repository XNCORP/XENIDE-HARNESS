import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';
import { ipcMain } from 'electron';
import { registerWorkspaceIpc } from '../../electron/ipc/workspace';

describe('M-08: Workspace IPC edge cases', () => {
  let tmpDir: string;
  let handlers: Record<string, Function> = {};

  beforeEach(() => {
    handlers = {};
    vi.spyOn(ipcMain, 'handle').mockImplementation(((ch: string, fn: any) => {
      handlers[ch] = fn;
    }) as any);
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'xcode-m08-'));
    let activeWs: string | null = tmpDir;
    registerWorkspaceIpc({
      getActiveWorkspacePath: () => activeWs,
      setActiveWorkspacePath: (p) => { activeWs = p; },
      getMainWindow: () => null,
      killLastShellProcess: () => {},
      killAllPtyProcesses: () => {},
      clearPendingApprovals: () => {},
      startWorkspaceWatcher: () => {},
      clearSessionAllowedForWorkspace: () => {},
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch {}
  });

  it('allows case-only rename on case-insensitive filesystems (a.txt -> A.txt)', async () => {
    const oldP = path.join(tmpDir, 'a.txt');
    const newP = path.join(tmpDir, 'A.txt');
    fs.writeFileSync(oldP, 'hello', 'utf8');

    const ok = await handlers['workspace:rename']({}, { oldPath: oldP, newPath: newP });
    expect(ok).toBe(true);
    const entries = fs.readdirSync(tmpDir);
    expect(entries).toContain('A.txt');
  });

  it('create-file uses exclusive flag and fails on second create without overwriting', async () => {
    const p = path.join(tmpDir, 'excl.txt');
    await expect(handlers['workspace:create-file']({}, { filePath: p, content: 'first' })).resolves.toBe(true);
    await expect(handlers['workspace:create-file']({}, { filePath: p, content: 'second' })).rejects.toThrow(/already exists/i);
    expect(fs.readFileSync(p, 'utf8')).toBe('first');
  });

  it('read-file returns a clear binary marker for binary files', async () => {
    const binP = path.join(tmpDir, 'data.bin');
    fs.writeFileSync(binP, Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x00, 0x01, 0x02]));

    const content = await handlers['workspace:read-file']({}, binP);
    expect(content).toMatch(/binary/i);
  });
});
