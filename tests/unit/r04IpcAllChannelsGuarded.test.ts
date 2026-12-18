import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';
import { ipcMain } from 'electron';
import { ConfigManager } from '../../electron/services/configManager';
import { ThreadManager } from '../../electron/services/threadManager';
import { IdeHistoryManager } from '../../electron/services/ideHistoryManager';
import { CheckpointManager } from '../../electron/agent/checkpointManager';
import { McpManager } from '../../electron/mcp/mcpManager';
import { registerConfigIpc } from '../../electron/ipc/config';
import { registerThreadsIpc } from '../../electron/ipc/threads';
import { registerIdeHistoryIpc } from '../../electron/ipc/ideHistory';
import { registerWorkspaceIpc } from '../../electron/ipc/workspace';
import { registerSkillsIpc } from '../../electron/ipc/skills';
import { registerClipboardIpc } from '../../electron/ipc/clipboard';
import { ChatStreamManager } from '../../electron/ipc/chat';
import { AgentIpcManager } from '../../electron/ipc/agent';
import { TerminalManager } from '../../electron/ipc/terminal';

describe('R-04: All IPC handlers use senderGuard (fail if any channel is unguarded)', () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'xcode-r04-'));
  });

  afterEach(() => {
    vi.restoreAllMocks();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('registers all IPC modules and verifies every handler rejects unauthorized webContents sender', async () => {
    const handleHandlers: Record<string, Function> = {};
    const onHandlers: Record<string, Function> = {};

    vi.spyOn(ipcMain, 'handle').mockImplementation(((ch: string, fn: any) => {
      handleHandlers[ch] = fn;
    }) as any);
    vi.spyOn(ipcMain, 'on').mockImplementation(((ch: string, fn: any) => {
      onHandlers[ch] = fn;
    }) as any);

    const mainFrame = { url: 'app://x-code/index.html' };
    const mainWin = {
      isDestroyed: () => false,
      webContents: { id: 1, mainFrame },
    } as any;

    const cm = new ConfigManager(tmpDir);
    const tm = new ThreadManager(tmpDir);
    const ihm = new IdeHistoryManager(tmpDir);
    const cpm = new CheckpointManager(tmpDir);
    const mcp = new McpManager();
    const chatMgr = new ChatStreamManager();
    const agentMgr = new AgentIpcManager();
    const termMgr = new TerminalManager();

    let activeWs: string | null = tmpDir;
    registerConfigIpc(cm, () => mcp, () => mainWin);
    registerThreadsIpc(tm, () => mainWin);
    registerIdeHistoryIpc({
      ideHistoryManager: ihm,
      getMainWindow: () => mainWin,
      getActiveWorkspacePath: () => activeWs,
      setActiveWorkspacePath: (p) => { activeWs = p; },
      startWorkspaceWatcher: () => {},
      clearSessionAllowedForWorkspace: () => {},
    });
    registerWorkspaceIpc({
      getActiveWorkspacePath: () => activeWs,
      setActiveWorkspacePath: (p) => { activeWs = p; },
      getMainWindow: () => mainWin,
      killLastShellProcess: () => {},
      killAllPtyProcesses: () => {},
      clearPendingApprovals: () => {},
      startWorkspaceWatcher: () => {},
      clearSessionAllowedForWorkspace: () => {},
    });
    registerSkillsIpc(() => activeWs, () => mainWin);
    registerClipboardIpc(() => mainWin);
    chatMgr.registerIpc(cm, () => mcp, () => mainWin, () => activeWs);
    agentMgr.registerIpc({
      configManager: cm,
      checkpointManager: cpm,
      ideHistoryManager: ihm,
      getMcpManager: () => mcp,
      getActiveWorkspacePath: () => activeWs,
      getMainWindow: () => mainWin,
    });
    termMgr.registerIpc(() => activeWs, () => mainWin);

    const rogueEvent = {
      sender: { id: 999, mainFrame: { url: 'https://evil.example' } },
      senderFrame: { url: 'https://evil.example' },
    };

    const channels = Object.keys(handleHandlers);
    expect(channels).toContain('chat:send');
    expect(channels).toContain('chat:stop');
    expect(channels).toContain('link:open-external');

    const unguarded: string[] = [];
    for (const ch of channels) {
      let rejectedByGuard = false;
      try {
        const res = await handleHandlers[ch](rogueEvent, ch === 'clipboard:write-text' ? 'hello' : undefined);
        if (ch === 'clipboard:write-text' && res === false) {
          rejectedByGuard = true;
        }
      } catch (err: any) {
        if (typeof err?.message === 'string' && err.message.includes('Unauthorized IPC sender')) {
          rejectedByGuard = true;
        }
      }
      if (!rejectedByGuard) {
        unguarded.push(ch);
      }
    }

    expect(unguarded).toEqual([]);
  });
});
