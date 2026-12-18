import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';
import { ipcMain, dialog } from 'electron';
import { isDangerousWorkspaceRoot, confirmAndOpenExternalWorkspace } from '../../electron/services/workspaceOpenGuard';
import { createWorkspaceActivator } from '../../electron/services/workspaceActivation';
import { registerWorkspaceIpc } from '../../electron/ipc/workspace';

describe('N-03: Shared activateWorkspace & extended isDangerousWorkspaceRoot', () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'xcode-n03-'));
  });

  afterEach(() => {
    vi.restoreAllMocks();
    delete process.env.XLAUDE_TEST_WORKSPACE;
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('rejects ancestors of home, AppData, .ssh, .aws, and userData plus its parents', () => {
    const fakeParent = path.join(tmpDir, 'rootParent');
    const fakeHome = path.join(fakeParent, 'alice');
    const fakeUserDataParent = path.join(tmpDir, 'udOuter', 'udMid');
    const fakeUserData = path.join(fakeUserDataParent, 'X-CODE-Data');
    const siblingProject = path.join(tmpDir, 'udOuter', 'udMid', 'safe-project');
    const fakeSsh = path.join(fakeHome, '.ssh');
    const fakeAws = path.join(fakeHome, '.aws');
    const fakeAppData = path.join(fakeHome, 'AppData');
    const fakeRoaming = path.join(fakeAppData, 'Roaming', 'SomeApp');

    for (const d of [fakeSsh, fakeAws, fakeRoaming, fakeUserData, siblingProject]) {
      fs.mkdirSync(d, { recursive: true });
    }

    const opts = { homeDir: fakeHome, userDataPath: fakeUserData };

    // Home and ancestors of home
    expect(isDangerousWorkspaceRoot(fakeHome, opts)).toBe(true);
    expect(isDangerousWorkspaceRoot(fakeParent, opts)).toBe(true);
    expect(isDangerousWorkspaceRoot(path.dirname(fakeParent), opts)).toBe(true);

    // .ssh and .aws (direct and nested)
    expect(isDangerousWorkspaceRoot(fakeSsh, opts)).toBe(true);
    expect(isDangerousWorkspaceRoot(fakeAws, opts)).toBe(true);
    expect(isDangerousWorkspaceRoot(path.join(tmpDir, 'any-dir', '.ssh'), opts)).toBe(true);
    expect(isDangerousWorkspaceRoot(path.join(tmpDir, 'any-dir', '.aws'), opts)).toBe(true);

    // AppData and children
    expect(isDangerousWorkspaceRoot(fakeAppData, opts)).toBe(true);
    expect(isDangerousWorkspaceRoot(path.join(fakeAppData, 'Roaming'), opts)).toBe(true);
    expect(isDangerousWorkspaceRoot(fakeRoaming, opts)).toBe(true);

    // Real Windows home parent if applicable (e.g. C:\Users)
    const realHomeParent = path.dirname(os.homedir());
    if (realHomeParent && realHomeParent !== path.parse(realHomeParent).root) {
      expect(isDangerousWorkspaceRoot(realHomeParent)).toBe(true);
    }

    // App userData folder and all its parents
    expect(isDangerousWorkspaceRoot(fakeUserData, opts)).toBe(true);
    expect(isDangerousWorkspaceRoot(fakeUserDataParent, opts)).toBe(true);
    expect(isDangerousWorkspaceRoot(path.join(tmpDir, 'udOuter'), opts)).toBe(true);

    // Safe sibling project NOT inside userData / AppData / .ssh / .aws / home-ancestor is allowed
    expect(isDangerousWorkspaceRoot(siblingProject, opts)).toBe(false);
  });

  it('activateWorkspace stops watcher, kills terminals, clears pending & remembered approvals, sets active, and starts watcher', async () => {
    const oldWs = path.join(tmpDir, 'ws-old');
    const newWs = path.join(tmpDir, 'ws-new');
    fs.mkdirSync(oldWs, { recursive: true });
    fs.mkdirSync(newWs, { recursive: true });

    let active: string | null = oldWs;
    const calls: string[] = [];

    const activateWorkspace = createWorkspaceActivator({
      getActiveWorkspacePath: () => active,
      setActiveWorkspacePath: (p) => { calls.push(`set:${p}`); active = p; },
      stopWorkspaceWatcher: () => calls.push('stopWatcher'),
      startWorkspaceWatcher: (p) => calls.push(`startWatcher:${p}`),
      killLastShellProcess: () => calls.push('killLastShell'),
      killAllPtyProcesses: () => calls.push('killAllPty'),
      clearPendingApprovals: (reason) => calls.push(`clearPending:${reason}`),
      clearSessionAllowedForWorkspace: (p) => calls.push(`clearRemembered:${p}`),
      isTaskRunning: () => false,
    });

    const result = await activateWorkspace(newWs);
    const realOld = fs.realpathSync.native(oldWs);
    const realNew = fs.realpathSync.native(newWs);

    expect(result.activated).toBe(true);
    expect(active).toBe(realNew);
    expect(calls).toEqual([
      'stopWatcher',
      'killLastShell',
      'killAllPty',
      'clearPending:workspace_changed',
      `clearRemembered:${realOld}`,
      `clearRemembered:${realNew}`,
      `set:${realNew}`,
      `startWatcher:${realNew}`,
    ]);
  });

  it('refuses switch when an agent task is running unless user confirms abort', async () => {
    const oldWs = path.join(tmpDir, 'ws-running');
    const newWs = path.join(tmpDir, 'ws-target');
    fs.mkdirSync(oldWs, { recursive: true });
    fs.mkdirSync(newWs, { recursive: true });

    let active: string | null = oldWs;
    const stopWatcher = vi.fn();
    const killAllPty = vi.fn();
    const abortCurrentTask = vi.fn();

    // Without confirm handler -> refuses
    const activateRefuse = createWorkspaceActivator({
      getActiveWorkspacePath: () => active,
      setActiveWorkspacePath: (p) => { active = p; },
      stopWorkspaceWatcher: stopWatcher,
      startWorkspaceWatcher: vi.fn(),
      killAllPtyProcesses: killAllPty,
      clearPendingApprovals: vi.fn(),
      clearSessionAllowedForWorkspace: vi.fn(),
      isTaskRunning: () => true,
      abortCurrentTask,
    });

    const refused = await activateRefuse(newWs);
    expect(refused.activated).toBe(false);
    expect(active).toBe(oldWs);
    expect(stopWatcher).not.toHaveBeenCalled();
    expect(killAllPty).not.toHaveBeenCalled();

    // With confirm handler -> cancels on false, aborts & switches on true
    const activateAskCancel = createWorkspaceActivator({
      getActiveWorkspacePath: () => active,
      setActiveWorkspacePath: (p) => { active = p; },
      stopWorkspaceWatcher: stopWatcher,
      startWorkspaceWatcher: vi.fn(),
      killAllPtyProcesses: killAllPty,
      clearPendingApprovals: vi.fn(),
      clearSessionAllowedForWorkspace: vi.fn(),
      isTaskRunning: () => true,
      abortCurrentTask,
      confirmAbortRunningTask: async () => false,
    });
    expect((await activateAskCancel(newWs)).activated).toBe(false);
    expect(abortCurrentTask).not.toHaveBeenCalled();

    const activateAskConfirm = createWorkspaceActivator({
      getActiveWorkspacePath: () => active,
      setActiveWorkspacePath: (p) => { active = p; },
      stopWorkspaceWatcher: stopWatcher,
      startWorkspaceWatcher: vi.fn(),
      killAllPtyProcesses: killAllPty,
      clearPendingApprovals: vi.fn(),
      clearSessionAllowedForWorkspace: vi.fn(),
      isTaskRunning: () => true,
      abortCurrentTask,
      confirmAbortRunningTask: async () => true,
    });
    const confirmed = await activateAskConfirm(newWs);
    expect(confirmed.activated).toBe(true);
    expect(abortCurrentTask).toHaveBeenCalledTimes(1);
    expect(stopWatcher).toHaveBeenCalledTimes(1);
    expect(killAllPty).toHaveBeenCalledTimes(1);
  });

  it('wires both workspace:select-directory and external open through the shared activateWorkspace', async () => {
    const ws1 = path.join(tmpDir, 'proj1');
    const ws2 = path.join(tmpDir, 'proj2');
    fs.mkdirSync(ws1, { recursive: true });
    fs.mkdirSync(ws2, { recursive: true });

    let active: string | null = null;
    const stopWatcher = vi.fn();
    const startWatcher = vi.fn();
    const killAllPty = vi.fn();
    const clearPending = vi.fn();
    const clearRemembered = vi.fn();

    const activateWorkspace = createWorkspaceActivator({
      getActiveWorkspacePath: () => active,
      setActiveWorkspacePath: (p) => { active = p; },
      stopWorkspaceWatcher: stopWatcher,
      startWorkspaceWatcher: startWatcher,
      killAllPtyProcesses: killAllPty,
      clearPendingApprovals: clearPending,
      clearSessionAllowedForWorkspace: clearRemembered,
      isTaskRunning: () => false,
    });

    const handlers: Record<string, Function> = {};
    vi.spyOn(ipcMain, 'handle').mockImplementation(((ch: string, fn: any) => {
      handlers[ch] = fn;
    }) as any);

    const fakeWin = {
      isDestroyed: () => false,
      webContents: { id: 1, mainFrame: { url: 'http://localhost' }, send: vi.fn() },
    } as any;

    registerWorkspaceIpc({
      getActiveWorkspacePath: () => active,
      setActiveWorkspacePath: (p) => { active = p; },
      getMainWindow: () => fakeWin,
      killLastShellProcess: () => {},
      killAllPtyProcesses: killAllPty,
      clearPendingApprovals: clearPending,
      startWorkspaceWatcher: startWatcher,
      clearSessionAllowedForWorkspace: clearRemembered,
      activateWorkspace,
    });

    vi.spyOn(dialog, 'showOpenDialog').mockResolvedValue({ canceled: false, filePaths: [ws1] });
    const fakeEvent = { sender: fakeWin.webContents, senderFrame: fakeWin.webContents.mainFrame };
    await handlers['workspace:select-directory'](fakeEvent, undefined);
    expect(active).toBe(fs.realpathSync.native(ws1));

    const xcodeFile = path.join(tmpDir, 'ext.xcode');
    fs.writeFileSync(xcodeFile, JSON.stringify({ workspacePath: ws2 }));
    await confirmAndOpenExternalWorkspace({
      targetPath: xcodeFile,
      showDialog: async () => ({ response: 1 }),
      onAccept: async (resolved) => activateWorkspace(resolved),
    });

    expect(active).toBe(fs.realpathSync.native(ws2));
    expect(stopWatcher).toHaveBeenCalledTimes(2);
    expect(killAllPty).toHaveBeenCalledTimes(2);
    expect(clearPending).toHaveBeenCalledTimes(2);
    expect(clearRemembered).toHaveBeenCalledWith(fs.realpathSync.native(ws1));
  });

  it('serializes concurrent activateWorkspace calls via promise lock so second sees first result', async () => {
    const ws1 = path.join(tmpDir, 'concurrent-ws1');
    const ws2 = path.join(tmpDir, 'concurrent-ws2');
    fs.mkdirSync(ws1, { recursive: true });
    fs.mkdirSync(ws2, { recursive: true });
    const realWs1 = fs.realpathSync.native(ws1);
    const realWs2 = fs.realpathSync.native(ws2);

    let active: string | null = null;
    const events: string[] = [];
    let taskRunning = true;
    let inFlight = 0;
    let maxConcurrent = 0;

    const activateWorkspace = createWorkspaceActivator({
      getActiveWorkspacePath: () => active,
      setActiveWorkspacePath: (p) => {
        events.push(`set:${p}`);
        active = p;
      },
      stopWorkspaceWatcher: () => events.push('stopWatcher'),
      startWorkspaceWatcher: (p) => events.push(`startWatcher:${p}`),
      killAllPtyProcesses: () => {},
      clearPendingApprovals: () => {},
      clearSessionAllowedForWorkspace: (p) => events.push(`clearRemembered:${p}`),
      isTaskRunning: () => taskRunning,
      abortCurrentTask: () => { taskRunning = false; },
      confirmAbortRunningTask: async (target) => {
        inFlight++;
        maxConcurrent = Math.max(maxConcurrent, inFlight);
        events.push(`confirmStart:${target}`);
        await new Promise((r) => setTimeout(r, 40));
        events.push(`confirmEnd:${target}`);
        inFlight--;
        return true;
      },
    });

    const [res1, res2] = await Promise.all([
      activateWorkspace(ws1),
      activateWorkspace(ws2),
    ]);

    expect(res1.activated).toBe(true);
    expect(res2.activated).toBe(true);
    expect(active).toBe(realWs2);
    expect(maxConcurrent).toBe(1);
    // Call 1 must fully complete (startWatcher:ws1) BEFORE call 2 confirms or starts
    const start1Idx = events.indexOf(`startWatcher:${realWs1}`);
    const clearOldFor2Idx = events.lastIndexOf(`clearRemembered:${realWs1}`);
    expect(start1Idx).toBeGreaterThan(-1);
    expect(clearOldFor2Idx).toBeGreaterThan(start1Idx);
    // Call 2 never entered confirmAbortRunningTask because call 1 aborted taskRunning
    expect(events.indexOf(`confirmStart:${realWs2}`)).toBe(-1);
  });
});
