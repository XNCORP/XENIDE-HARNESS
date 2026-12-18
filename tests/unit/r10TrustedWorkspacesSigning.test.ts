import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';
import { ipcMain, dialog } from 'electron';
import { isWorkspaceTrusted, setWorkspaceTrusted } from '../../electron/services/workspaceTrust';
import { registerWorkspaceIpc } from '../../electron/ipc/workspace';

describe('R-10: trusted_workspaces.json HMAC signing & native confirmation dialog', () => {
  let tmpDir: string;
  let wsDir: string;
  let udDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'xcode-r10-'));
    wsDir = path.join(tmpDir, 'ws');
    udDir = path.join(tmpDir, 'ud');
    fs.mkdirSync(wsDir, { recursive: true });
    fs.mkdirSync(udDir, { recursive: true });
    process.env.XLAUDE_USER_DATA_DIR = udDir;
  });

  afterEach(() => {
    vi.restoreAllMocks();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('signs trusted_workspaces.json with config HMAC key and treats all as untrusted on tamper', () => {
    setWorkspaceTrusted(udDir, wsDir, true);
    expect(isWorkspaceTrusted(udDir, wsDir)).toBe(true);

    const trustPath = path.join(udDir, 'trusted_workspaces.json');
    const raw = JSON.parse(fs.readFileSync(trustPath, 'utf8'));
    expect(typeof raw._hmac).toBe('string');

    // Tamper: inject another path into trusted[] without updating _hmac
    raw.trusted.push(path.join(tmpDir, 'evil-ws'));
    fs.writeFileSync(trustPath, JSON.stringify(raw, null, 2), 'utf8');

    // Tamper must invalidate the entire trust file -> treat ALL as untrusted
    expect(isWorkspaceTrusted(udDir, wsDir)).toBe(false);
    expect(isWorkspaceTrusted(udDir, path.join(tmpDir, 'evil-ws'))).toBe(false);
  });

  it('workspace:set-trust(true) requires native confirmation dialog from main and stays untrusted if cancelled', async () => {
    const handlers: Record<string, Function> = {};
    vi.spyOn(ipcMain, 'handle').mockImplementation(((ch: string, fn: any) => {
      handlers[ch] = fn;
    }) as any);

    const dialogSpy = vi.spyOn(dialog, 'showMessageBox').mockResolvedValueOnce({ response: 0 } as any);
    const mainWin = { isDestroyed: () => false, webContents: { mainFrame: { url: 'app://x' } } } as any;
    const validEvent = { sender: mainWin.webContents, senderFrame: mainWin.webContents.mainFrame };

    registerWorkspaceIpc({
      getActiveWorkspacePath: () => wsDir,
      setActiveWorkspacePath: () => {},
      getMainWindow: () => mainWin,
      killLastShellProcess: () => {},
      killAllPtyProcesses: () => {},
      clearPendingApprovals: () => {},
      startWorkspaceWatcher: () => {},
      clearSessionAllowedForWorkspace: () => {},
    });

    const cancelledRes = await handlers['workspace:set-trust'](validEvent, { trusted: true });
    expect(dialogSpy).toHaveBeenCalledTimes(1);
    expect(cancelledRes).toBe(false);
    expect(isWorkspaceTrusted(udDir, wsDir)).toBe(false);

    dialogSpy.mockResolvedValueOnce({ response: 1 } as any);
    const acceptedRes = await handlers['workspace:set-trust'](validEvent, { trusted: true });
    expect(dialogSpy).toHaveBeenCalledTimes(2);
    expect(acceptedRes).toBe(true);
    expect(isWorkspaceTrusted(udDir, wsDir)).toBe(true);
  });
});
