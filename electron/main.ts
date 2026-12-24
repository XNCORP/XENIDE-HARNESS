// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Md Rashedul Islam

import { app, BrowserWindow, ipcMain, dialog, shell, Menu, MenuItem, screen, nativeTheme } from 'electron';
import * as path from 'path';
import * as os from 'os';
import * as fs from 'fs';
import { pathToFileURL } from 'url';
import type { FSWatcher } from 'chokidar';
import { ConfigManager, buildSecurityConfirmationDialogOptions } from './services/configManager';
import { ThreadManager } from './services/threadManager';
import { IdeHistoryManager } from './services/ideHistoryManager';
import { CheckpointManager } from './agent/checkpointManager';
import { McpManager } from './mcp/mcpManager';
import { registerConfigIpc } from './ipc/config';
import { registerThreadsIpc } from './ipc/threads';
import { registerIdeHistoryIpc } from './ipc/ideHistory';
import { registerUpdateIpc } from './ipc/update';
import { UpdateManager } from './services/updateManager';
import { ChatStreamManager } from './ipc/chat';
import { AgentIpcManager } from './ipc/agent';
import { TerminalManager } from './ipc/terminal';
import { registerWorkspaceIpc } from './ipc/workspace';
import { registerSkillsIpc } from './ipc/skills';
import { registerClipboardIpc } from './ipc/clipboard';
import { guardedHandle, guardedOn } from './ipc/senderGuard';
import { confirmAndOpenExternalWorkspace } from './services/workspaceOpenGuard';
import { createWorkspaceActivator } from './services/workspaceActivation';
import { loadWindowState, saveWindowState } from './services/windowState';
import { migrateLegacyUserDataIfNeeded } from './services/userDataMigration';
import { RotatingLogger } from './services/logger';
import { AppFlushDoneSchema } from './ipc/schemas';
import { shouldIgnoreWatchPath, createWatcherBatcher } from './services/workspaceWatcherUtils';

app.name = 'XENIDE';

if (app.isPackaged) {
  app.commandLine.removeSwitch('remote-debugging-port');
  app.commandLine.removeSwitch('remote-debugging-pipe');
  if (process.argv.some((arg) => /^--(remote-debugging-(port|pipe)|inspect(-brk|-port)?)(?:=|$)/i.test(arg))) {
    app.quit();
    process.exit(0);
  }
}

// Performance & fast startup switches
app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion');
app.commandLine.appendSwitch('enable-gpu-rasterization');
app.commandLine.appendSwitch('enable-zero-copy');
app.commandLine.appendSwitch('disable-background-timer-throttling');

if (!app.isPackaged && process.env.XLAUDE_REMOTE_DEBUGGING_PORT) {
  app.commandLine.appendSwitch('remote-debugging-port', process.env.XLAUDE_REMOTE_DEBUGGING_PORT);
}

if (!app.isPackaged && process.env.XLAUDE_USER_DATA_DIR) {
  try {
    app.setPath('userData', process.env.XLAUDE_USER_DATA_DIR);
  } catch (err) {
    console.warn('Failed to set custom userData path:', err);
  }
}

const gotTheLock = app.requestSingleInstanceLock();
if (!gotTheLock) {
  app.quit();
  process.exit(0);
}

let mainWindow: BrowserWindow | null = null;
let appLogger: RotatingLogger | null = null;
let configManager: ConfigManager;
let threadManager: ThreadManager;
let ideHistoryManager: IdeHistoryManager;
let checkpointManager: CheckpointManager;
let mcpManager: McpManager;
let updateManager: UpdateManager;
let activeWorkspacePath: string | null = null;

const chatStreamManager = new ChatStreamManager();
const agentIpcManager = new AgentIpcManager();
const terminalManager = new TerminalManager();

let workspaceWatcher: FSWatcher | null = null;
let watcherBatcher: ReturnType<typeof createWatcherBatcher> | null = null;
let watcherGeneration = 0;

function startWorkspaceWatcher(rootPath: string) {
  stopWorkspaceWatcher();
  if (!rootPath) return;
  const gen = ++watcherGeneration;

  watcherBatcher = createWatcherBatcher((events) => {
    if (gen !== watcherGeneration) return;
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('workspace:changed', events);
    }
  }, 200, 200);

  try {
    const chokidar = require('chokidar') as typeof import('chokidar');
    workspaceWatcher = chokidar.watch(rootPath, {
      ignored: (filePath: string) => shouldIgnoreWatchPath(rootPath, filePath),
      ignoreInitial: true,
      persistent: true,
      awaitWriteFinish: {
        stabilityThreshold: 100,
        pollInterval: 50,
      },
    });

    const notify = (event: string, filePath: string) => {
      if (gen !== watcherGeneration) return;
      const rel = path.relative(rootPath, filePath).replace(/\\/g, '/');
      watcherBatcher?.push(event, rel);
    };

    workspaceWatcher.on('add', (fp) => notify('add', fp));
    workspaceWatcher.on('change', (fp) => notify('change', fp));
    workspaceWatcher.on('unlink', (fp) => notify('unlink', fp));
    workspaceWatcher.on('addDir', (fp) => notify('addDir', fp));
    workspaceWatcher.on('unlinkDir', (fp) => notify('unlinkDir', fp));
  } catch (err) {
    console.warn('Failed to start chokidar watcher:', err);
  }
}

function stopWorkspaceWatcher() {
  watcherGeneration++;
  if (workspaceWatcher) {
    try { workspaceWatcher.close(); } catch { }
    workspaceWatcher = null;
  }
  if (watcherBatcher) {
    watcherBatcher.clear();
    watcherBatcher = null;
  }
}

const activateWorkspace = createWorkspaceActivator({
  getActiveWorkspacePath: () => activeWorkspacePath,
  setActiveWorkspacePath: (p) => { activeWorkspacePath = p; },
  stopWorkspaceWatcher: () => stopWorkspaceWatcher(),
  startWorkspaceWatcher: (p) => startWorkspaceWatcher(p),
  killLastShellProcess: () => terminalManager.killLastShellProcess(),
  killAllPtyProcesses: () => terminalManager.killAllProcesses(),
  clearPendingApprovals: (reason) => agentIpcManager.clearPendingApprovals(reason),
  clearSessionAllowedForWorkspace: (p) => agentIpcManager.clearSessionAllowedForWorkspace(p),
  isTaskRunning: () => agentIpcManager.isTaskRunning(),
  abortCurrentTask: () => agentIpcManager.abortCurrentEngine(),
  confirmAbortRunningTask: async (targetPath: string) => {
    const opts = {
      type: 'question' as const,
      buttons: ['Cancel', 'Stop & Switch'],
      defaultId: 0,
      cancelId: 0,
      title: 'Agent Task Running',
      message: 'Stop running agent task and switch workspace?',
      detail: `An agent task is currently running. Switching to ${targetPath} will stop it, close terminals, and clear workspace approvals.`,
    };
    const res = mainWindow && !mainWindow.isDestroyed()
      ? await dialog.showMessageBox(mainWindow, opts)
      : await dialog.showMessageBox(opts);
    return res.response === 1;
  },
});

function createWindow() {
  const iconPath = path.resolve(__dirname, '../build/icon.png');
  const winUserData = !app.isPackaged && process.env.XLAUDE_USER_DATA_DIR
    ? process.env.XLAUDE_USER_DATA_DIR
    : app.getPath('userData');
  const workAreas = screen.getAllDisplays().map((d) => d.workArea);
  const savedWinState = loadWindowState(winUserData, workAreas);

  const THEME_BG: Record<string, string> = {
    dark: '#121212',
    light: '#f6f6f7',
    obsidian: '#000000',
    graphite: '#1a1c1f',
    'tokyo-night': '#16161e',
    nord: '#272c36',
    dracula: '#21222c',
    catppuccin: '#181825',
    emerald: '#0b1210',
    amber: '#14100b',
    paper: '#f3eee3',
    'solar-light': '#eee8d5',
    frost: '#e8eef5',
  };
  const savedTheme = configManager?.getPublic()?.theme || 'system';
  const resolvedBgKey = savedTheme === 'system'
    ? (nativeTheme.shouldUseDarkColors ? 'dark' : 'light')
    : savedTheme;
  const initialBgColor = THEME_BG[resolvedBgKey] || '#121212';

  mainWindow = new BrowserWindow({
    title: 'XENIDE',
    width: savedWinState.width,
    height: savedWinState.height,
    ...(savedWinState.x !== undefined && savedWinState.y !== undefined ? { x: savedWinState.x, y: savedWinState.y } : {}),
    minWidth: 900,
    minHeight: 600,
    show: false,
    backgroundColor: initialBgColor,
    titleBarStyle: 'hidden',
    roundedCorners: false,
    icon: fs.existsSync(iconPath) ? iconPath : undefined,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      devTools: !app.isPackaged,
      spellcheck: false,
    },
  });

  if (savedWinState.isMaximized) {
    mainWindow.maximize();
  }

  let winStateTimer: ReturnType<typeof setTimeout> | null = null;
  const persistCurrentWindowState = () => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    const isMax = mainWindow.isMaximized();
    const bounds = isMax ? mainWindow.getNormalBounds() : mainWindow.getBounds();
    saveWindowState(winUserData, {
      width: bounds.width,
      height: bounds.height,
      x: bounds.x,
      y: bounds.y,
      isMaximized: isMax,
    });
  };
  const scheduleSaveWindowState = () => {
    if (winStateTimer) clearTimeout(winStateTimer);
    winStateTimer = setTimeout(persistCurrentWindowState, 300);
  };
  mainWindow.on('resize', scheduleSaveWindowState);
  mainWindow.on('move', scheduleSaveWindowState);
  mainWindow.on('close', () => {
    if (winStateTimer) clearTimeout(winStateTimer);
    persistCurrentWindowState();
  });

  Menu.setApplicationMenu(null);

  let mcpConnectScheduled = false;
  const triggerMcpConnect = () => {
    if (mcpConnectScheduled) return;
    mcpConnectScheduled = true;
    const pub = configManager.getPublic();
    if (pub.mcpServers && Object.keys(pub.mcpServers).length > 0) {
      setImmediate(() => {
        mcpManager.connectServers(pub.mcpServers, (name) => configManager.getDecryptedMcpEnv(name));
      });
    }
  };

  mainWindow.once('ready-to-show', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.show();
    }
    triggerMcpConnect();
    updateManager?.startAutoCheckSchedule();
  });

  const fallbackShowTimer = setTimeout(() => {
    if (mainWindow && !mainWindow.isDestroyed() && !mainWindow.isVisible()) {
      mainWindow.show();
    }
    triggerMcpConnect();
  }, 800);
  mainWindow.once('show', () => clearTimeout(fallbackShowTimer));

  mainWindow.on('maximize', () => {
    mainWindow?.webContents.send('window:maximized-change', true);
  });
  mainWindow.on('unmaximize', () => {
    mainWindow?.webContents.send('window:maximized-change', false);
  });

  mainWindow.webContents.on('render-process-gone', async (_event, details) => {
    appLogger?.write('ERROR', `render-process-gone: reason=${details.reason} exitCode=${details.exitCode}`);
    if (!mainWindow || mainWindow.isDestroyed()) return;
    const res = await dialog.showMessageBox(mainWindow, {
      type: 'error',
      title: 'XENIDE Renderer Stopped',
      message: 'The application window stopped unexpectedly.',
      detail: `Reason: ${details.reason}. Your saved threads and history remain on disk.`,
      buttons: ['Reload', 'Open logs', 'Close'],
      defaultId: 0,
      cancelId: 2,
    });
    if (res.response === 0 && !mainWindow.isDestroyed()) {
      mainWindow.reload();
    } else if (res.response === 1 && appLogger) {
      await shell.openPath(appLogger.getLogDir());
    }
  });

  mainWindow.on('unresponsive', async () => {
    appLogger?.write('WARN', 'mainWindow became unresponsive');
    if (!mainWindow || mainWindow.isDestroyed()) return;
    const res = await dialog.showMessageBox(mainWindow, {
      type: 'warning',
      title: 'XENIDE Not Responding',
      message: 'The window is not responding.',
      detail: 'You can reload the window or open the logs folder to inspect recent activity.',
      buttons: ['Reload', 'Open logs', 'Wait'],
      defaultId: 0,
      cancelId: 2,
    });
    if (res.response === 0 && !mainWindow.isDestroyed()) {
      mainWindow.reload();
    } else if (res.response === 1 && appLogger) {
      await shell.openPath(appLogger.getLogDir());
    }
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url) || /^mailto:/i.test(url)) {
      shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  const devServerUrl = process.env.VITE_DEV_SERVER_URL;
  const distHtmlPath = path.resolve(__dirname, '../dist/index.html');
  const distFileUrl = pathToFileURL(distHtmlPath).href;

  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (devServerUrl) {
      try {
        if (new URL(url).origin === new URL(devServerUrl).origin) return;
      } catch { }
    } else {
      if (url === distFileUrl) return;
    }
    event.preventDefault();
  });

  mainWindow.webContents.on('did-start-navigation', (event, url, isInPlace, isMainFrame) => {
    if (isMainFrame) {
      agentIpcManager.clearPendingApprovals('navigation');
    }
  });

  mainWindow.webContents.on('destroyed', () => {
    agentIpcManager.clearPendingApprovals('destroyed');
  });

  mainWindow.on('close', (event) => {
    if (isQuitting) {
      return;
    }
    terminalManager.killLastShellProcess();
    terminalManager.killAllProcesses();
    configManager.clearDecryptedSecrets();
    agentIpcManager.clearPendingApprovals('window_closed');
    chatStreamManager.killAllChatStreams();
    agentIpcManager.abortCurrentEngine();

    if (mainWindow && !mainWindow.isDestroyed()) {
      event.preventDefault();
      let resolved = false;

      let fallbackTimer: ReturnType<typeof setTimeout> | null = null;
      const flushDoneHandler = () => {
        if (!resolved) {
          resolved = true;
          if (fallbackTimer) clearTimeout(fallbackTimer);
          mainWindow?.destroy();
        }
      };

      ipcMain.once('app:flush-done', flushDoneHandler);

      fallbackTimer = setTimeout(() => {
        if (!resolved) {
          resolved = true;
          ipcMain.removeListener('app:flush-done', flushDoneHandler);
          mainWindow?.destroy();
        }
      }, 1000);

      try {
        mainWindow.webContents.send('app:flush');
      } catch {
        if (fallbackTimer) clearTimeout(fallbackTimer);
        ipcMain.removeListener('app:flush-done', flushDoneHandler);
        resolved = true;
        mainWindow?.destroy();
      }
    }
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  mainWindow.webContents.on('context-menu', (_, params) => {
    const menu = new Menu();
    if (params.selectionText && !params.isEditable) {
      menu.append(new MenuItem({ label: 'Copy', role: 'copy' }));
      menu.append(new MenuItem({ type: 'separator' }));
    }
    if (params.isEditable) {
      menu.append(new MenuItem({ label: 'Cut', role: 'cut' }));
      menu.append(new MenuItem({ label: 'Copy', role: 'copy' }));
      menu.append(new MenuItem({ label: 'Paste', role: 'paste' }));
      menu.append(new MenuItem({ type: 'separator' }));
    }
    menu.append(new MenuItem({ label: 'Select All', role: 'selectAll' }));
    menu.popup();
  });

  if (!app.isPackaged && process.env.XLAUDE_PACKAGE_TEST === '1') {
    mainWindow.webContents.on('did-fail-load', (_e, code, desc) => {
      const reportPath = path.join(os.tmpdir(), 'xlaude_package_test.json');
      fs.writeFileSync(reportPath, JSON.stringify({ error: `did-fail-load: ${code} ${desc}` }, null, 2));
      app.quit();
    });

    mainWindow.webContents.on('did-finish-load', async () => {
      try {
        const testRes = await mainWindow!.webContents.executeJavaScript(`
          (async () => {
            const title = document.title;
            await window.xlaude.selectDirectory();
            let termOut = '';
            const unsub = window.xlaude.onTerminalData('pkg-term-test', (chunk) => {
              termOut += chunk;
            });
            const createRes = await window.xlaude.terminalCreate({
              id: 'pkg-term-test',
              cols: 80,
              rows: 24,
            });
            await new Promise(r => setTimeout(r, 600));
            await window.xlaude.terminalWrite({
              id: 'pkg-term-test',
              data: 'echo hi\\r\\n',
            });
            for (let i = 0; i < 40; i++) {
              await new Promise(r => setTimeout(r, 100));
              if (termOut.includes('hi')) break;
            }
            unsub();
            await window.xlaude.terminalKill({ id: 'pkg-term-test' });
            return {
              title,
              createRes,
              termOut,
            };
          })()
        `);
        const reportPath = path.join(os.tmpdir(), 'xlaude_package_test.json');
        fs.writeFileSync(reportPath, JSON.stringify(testRes, null, 2));
        setTimeout(() => app.quit(), 200);
      } catch (err: any) {
        const reportPath = path.join(os.tmpdir(), 'xlaude_package_test.json');
        fs.writeFileSync(reportPath, JSON.stringify({ error: err?.message || String(err) }, null, 2));
        setTimeout(() => app.quit(), 200);
      }
    });
  }

  if (devServerUrl) {
    mainWindow.loadURL(devServerUrl).catch(() => {
      if (fs.existsSync(distHtmlPath)) {
        mainWindow?.loadFile(distHtmlPath);
      }
    });
  } else if (fs.existsSync(distHtmlPath)) {
    mainWindow.loadFile(distHtmlPath);
  }
}

function extractXenideTarget(argv: string[]): string | null {
  for (const arg of argv.slice(1)) {
    if (!arg || arg.startsWith('-')) continue;
    const lower = arg.toLowerCase();
    if ((lower.endsWith('.xenide') || lower.endsWith('.xcode')) && fs.existsSync(arg)) {
      return arg;
    }
  }
  return null;
}

async function handleXenideOpenPath(targetPath: string) {
  try {
    await app.whenReady();
    await confirmAndOpenExternalWorkspace({
      targetPath,
      showDialog: (opts) =>
        mainWindow && !mainWindow.isDestroyed()
          ? dialog.showMessageBox(mainWindow, opts)
          : dialog.showMessageBox(opts),
      onAccept: async (resolvedWorkspace) => {
        const activation = await activateWorkspace(resolvedWorkspace);
        if (activation.activated && mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('workspace:open-external', resolvedWorkspace);
        }
        return activation;
      },
    });
  } catch (err) {
    console.warn('Failed to handle .xenide/.xcode open path:', err);
  }
}

app.on('open-file', (event, filePath) => {
  event.preventDefault();
  const lower = filePath.toLowerCase();
  if (lower.endsWith('.xenide') || lower.endsWith('.xcode')) {
    void handleXenideOpenPath(filePath);
  }
});

app.on('second-instance', (_event, commandLine) => {
  const xenideArg = extractXenideTarget(commandLine);
  if (xenideArg) {
    void handleXenideOpenPath(xenideArg);
  }
  if (mainWindow && !mainWindow.isDestroyed()) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  } else {
    createWindow();
  }
});

app.whenReady().then(async () => {
  const { session } = require('electron');
  session.defaultSession.setPermissionRequestHandler((_wc: any, permission: string, cb: any) => {
    if (permission === 'clipboard-sanitized-write') {
      cb(true);
      return;
    }
    cb(false);
  });
  session.defaultSession.setPermissionCheckHandler((_wc: any, permission: string) => {
    if (permission === 'clipboard-sanitized-write') {
      return true;
    }
    return false;
  });

  if (app.isPackaged) {
    session.defaultSession.webRequest.onHeadersReceived((details: any, callback: any) => {
      callback({
        responseHeaders: {
          ...details.responseHeaders,
          'Content-Security-Policy': [
            "default-src 'self'; script-src 'self'; worker-src 'self' blob:; style-src 'self' 'unsafe-inline'; connect-src 'self'; font-src 'self' data:; img-src 'self' data:;",
          ],
        },
      });
    });
  }

  const isTest = !app.isPackaged && !!process.env.XLAUDE_USER_DATA_DIR;
  const userDataDir = isTest ? process.env.XLAUDE_USER_DATA_DIR! : app.getPath('userData');
  if (!isTest) {
    migrateLegacyUserDataIfNeeded(userDataDir, app.getPath('appData'));
  }
  appLogger = new RotatingLogger(userDataDir);
  process.on('unhandledRejection', (reason) => {
    const msg = reason instanceof Error ? reason.stack || reason.message : String(reason);
    appLogger?.write('ERROR', `unhandledRejection: ${msg}`);
  });
  process.on('uncaughtException', (err) => {
    appLogger?.write('ERROR', `uncaughtException: ${err.stack || err.message}`);
  });

  configManager = new ConfigManager(userDataDir);
  if (configManager.hasPendingSecurityConfirmation()) {
    const summary = configManager.getPendingSecuritySummary();
    const res = await dialog.showMessageBox(buildSecurityConfirmationDialogOptions(summary));
    await configManager.confirmLoadedSecurityConfig(res.response === 1);
  }
  const pub = configManager.getPublic();
  threadManager = new ThreadManager(userDataDir, pub.chatHistoryPath);
  ideHistoryManager = new IdeHistoryManager(userDataDir, pub.ideHistoryPath);
  checkpointManager = new CheckpointManager(userDataDir);
  mcpManager = new McpManager();

  setupIpcHandlers();
  createWindow();

  setImmediate(() => {
    appLogger?.write('INFO', `XENIDE started (packaged=${app.isPackaged})`);
  });

  const initialXenide = extractXenideTarget(process.argv);
  if (initialXenide) {
    void handleXenideOpenPath(initialXenide);
  }

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

let isQuitting = false;
let cleanupPromise: Promise<void> | null = null;

async function cleanupBeforeQuit(): Promise<void> {
  if (cleanupPromise) return cleanupPromise;
  cleanupPromise = (async () => {
    updateManager?.dispose();
    stopWorkspaceWatcher();
    terminalManager.killAllProcesses();
    configManager?.clearDecryptedSecrets();
    agentIpcManager.clearPendingApprovals('window_closed');
    chatStreamManager.killAllChatStreams();
    agentIpcManager.abortCurrentEngine();

    await new Promise<void>((resolve) => {
      let done = false;
      let flushTimeout: ReturnType<typeof setTimeout> | null = null;
      const finish = async () => {
        if (done) return;
        done = true;
        if (flushTimeout) clearTimeout(flushTimeout);
        ipcMain.removeListener('app:flush-done', onFlushDone);
        try {
          if (mcpManager) {
            await Promise.race([mcpManager.disconnectAll(), new Promise((r) => setTimeout(r, 1500))]);
          }
        } catch {}
        resolve();
      };
      const onFlushDone = () => { void finish(); };

      if (mainWindow && !mainWindow.isDestroyed()) {
        ipcMain.once('app:flush-done', onFlushDone);
        flushTimeout = setTimeout(() => { void finish(); }, 1000);
        try {
          mainWindow.webContents.send('app:flush');
        } catch {
          void finish();
        }
      } else {
        void finish();
      }
    });
  })();
  return cleanupPromise;
}

app.on('before-quit', (event) => {
  if (isQuitting) return;
  isQuitting = true;
  event.preventDefault();
  void cleanupBeforeQuit().then(() => {
    app.exit(0);
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
    process.exit(0);
  }
});

function setupIpcHandlers() {
  registerConfigIpc(
    configManager,
    () => mcpManager,
    () => mainWindow,
    () => agentIpcManager.isTaskRunning(),
    () => agentIpcManager.confirmAutoAllForWorkspace(activeWorkspacePath)
  );
  registerThreadsIpc(threadManager, () => mainWindow);
  registerIdeHistoryIpc({
    ideHistoryManager,
    threadManager,
    configManager,
    getActiveWorkspacePath: () => activeWorkspacePath,
    getMainWindow: () => mainWindow,
  });
  chatStreamManager.registerIpc(configManager, () => mcpManager, () => mainWindow, () => activeWorkspacePath);
  agentIpcManager.registerIpc({
    configManager,
    checkpointManager,
    ideHistoryManager,
    getMcpManager: () => mcpManager,
    getActiveWorkspacePath: () => activeWorkspacePath,
    getMainWindow: () => mainWindow,
  });
  terminalManager.registerIpc(() => activeWorkspacePath, () => mainWindow);
  registerSkillsIpc(() => activeWorkspacePath, () => mainWindow);
  registerWorkspaceIpc({
    getActiveWorkspacePath: () => activeWorkspacePath,
    setActiveWorkspacePath: (p) => { activeWorkspacePath = p; },
    getMainWindow: () => mainWindow,
    killLastShellProcess: () => terminalManager.killLastShellProcess(),
    killAllPtyProcesses: () => terminalManager.killAllProcesses(),
    clearPendingApprovals: (reason) => agentIpcManager.clearPendingApprovals(reason),
    startWorkspaceWatcher: (p) => startWorkspaceWatcher(p),
    stopWorkspaceWatcher: () => stopWorkspaceWatcher(),
    clearSessionAllowedForWorkspace: (p) => agentIpcManager.clearSessionAllowedForWorkspace(p),
    isTaskRunning: () => agentIpcManager.isTaskRunning(),
    abortCurrentTask: () => agentIpcManager.abortCurrentEngine(),
    activateWorkspace,
  });

  guardedOn('app:flush-done', () => mainWindow, (_, raw) => {
    const parsed = AppFlushDoneSchema.safeParse(raw);
    if (!parsed.success) {
      console.warn('Ignored invalid app:flush-done payload');
    }
  });

  // Native window control handlers
  guardedHandle('window:minimize', () => mainWindow, () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.minimize();
    }
  });

  guardedHandle('window:maximize', () => mainWindow, () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      if (mainWindow.isMaximized()) {
        mainWindow.unmaximize();
      } else {
        mainWindow.maximize();
      }
    }
  });

  guardedHandle('window:close', () => mainWindow, () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.close();
    }
  });

  guardedHandle('window:isMaximized', () => mainWindow, () => {
    return mainWindow && !mainWindow.isDestroyed() ? mainWindow.isMaximized() : false;
  });

  registerClipboardIpc(() => mainWindow);

  updateManager = new UpdateManager({
    logger: appLogger,
    onStateChange: (state) => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('update:state', state);
      }
    },
    isActiveWorkRunning: () =>
      agentIpcManager.isTaskRunning() ||
      chatStreamManager.hasActiveStreams() ||
      terminalManager.hasActiveProcesses(),
    prepareForInstall: async () => {
      isQuitting = true;
      await cleanupBeforeQuit();
    },
  });
  registerUpdateIpc(updateManager, () => mainWindow);

  guardedHandle('app:open-logs', () => mainWindow, async () => {
    if (!appLogger) return false;
    const errMsg = await shell.openPath(appLogger.getLogDir());
    return !errMsg;
  });

  guardedHandle('app:open-notices', () => mainWindow, async () => {
    const noticesPath = app.isPackaged
      ? path.join(process.resourcesPath, 'THIRD_PARTY_NOTICES.md')
      : path.resolve(__dirname, '../THIRD_PARTY_NOTICES.md');
    if (!fs.existsSync(noticesPath)) return false;
    const errMsg = await shell.openPath(noticesPath);
    return !errMsg;
  });
}
