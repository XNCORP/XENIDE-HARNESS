import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';
import { ipcMain, dialog } from 'electron';
import { CheckpointManager } from '../../electron/agent/checkpointManager';
import { AgentIpcManager } from '../../electron/ipc/agent';
import { ConfigManager } from '../../electron/services/configManager';

describe('M-10: Checkpoint and undo safety', () => {
  let tmpDir: string;
  let wsDir: string;
  let udDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'xcode-m10-'));
    wsDir = path.join(tmpDir, 'ws');
    udDir = path.join(tmpDir, 'ud');
    fs.mkdirSync(wsDir, { recursive: true });
    fs.mkdirSync(udDir, { recursive: true });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch {}
  });

  it('rejects agent:undo-task while a task is actively running', async () => {
    const handlers: Record<string, Function> = {};
    vi.spyOn(ipcMain, 'handle').mockImplementation(((ch: string, fn: any) => {
      handlers[ch] = fn;
    }) as any);

    const mgr = new AgentIpcManager();
    mgr.registerIpc({
      configManager: new ConfigManager(udDir),
      checkpointManager: new CheckpointManager(udDir),
      getMcpManager: () => null,
      getActiveWorkspacePath: () => wsDir,
      getMainWindow: () => null,
    });
    (mgr as any).currentAgentEngine = { abort: () => {} };

    await expect(handlers['agent:undo-task']({})).rejects.toThrow(/running/i);
  });

  it('detects user edits made after the task and asks before overwriting', async () => {
    const cm = new CheckpointManager(udDir);
    const fileP = path.join(wsDir, 'app.ts');
    fs.writeFileSync(fileP, 'const v = 1;\n', 'utf8');

    cm.initCheckpoint(wsDir, 'task-1', 'Edit app.ts');
    cm.snapshotFileBeforeModify(wsDir, 'task-1', 'app.ts');
    // Simulate agent edit + recording post-edit hash
    fs.writeFileSync(fileP, 'const v = 2;\n', 'utf8');
    (cm as any).recordPostEditHash(wsDir, 'task-1', 'app.ts');

    // User manually edits the file after the agent finished
    fs.writeFileSync(fileP, 'const v = 999; // user edit\n', 'utf8');

    const res = cm.undoLastTask(wsDir);
    expect(res.success).toBe(false);
    expect((res as any).needsConfirmation).toBe(true);
    expect((res as any).modifiedSinceTask).toContain('app.ts');
    expect(fs.readFileSync(fileP, 'utf8')).toBe('const v = 999; // user edit\n');

    // Via IPC, declining dialog preserves user edit
    const handlers: Record<string, Function> = {};
    vi.spyOn(ipcMain, 'handle').mockImplementation(((ch: string, fn: any) => {
      handlers[ch] = fn;
    }) as any);
    const msgSpy = vi.spyOn(dialog, 'showMessageBox').mockResolvedValueOnce({ response: 1, checkboxChecked: false } as any);

    const mgr = new AgentIpcManager();
    mgr.registerIpc({
      configManager: new ConfigManager(udDir),
      checkpointManager: cm,
      getMcpManager: () => null,
      getActiveWorkspacePath: () => wsDir,
      getMainWindow: () => null,
    });

    const ipcRes = await handlers['agent:undo-task']({});
    expect(msgSpy).toHaveBeenCalledTimes(1);
    expect(ipcRes.success).toBe(false);
    expect(fs.readFileSync(fileP, 'utf8')).toBe('const v = 999; // user edit\n');
  });
});
