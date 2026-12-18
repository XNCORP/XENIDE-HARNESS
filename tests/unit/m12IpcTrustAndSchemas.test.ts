import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';
import { ipcMain, dialog } from 'electron';
import { registerConfigIpc } from '../../electron/ipc/config';
import { registerIdeHistoryIpc } from '../../electron/ipc/ideHistory';
import { registerThreadsIpc } from '../../electron/ipc/threads';
import { ConfigManager } from '../../electron/services/configManager';
import { ThreadManager } from '../../electron/services/threadManager';
import { IdeHistoryManager } from '../../electron/services/ideHistoryManager';
import { WorkspaceSaveFileSchema, ThreadSaveSchema } from '../../electron/ipc/schemas';

describe('M-12: IPC sender validation, storage path trust, migration safety, and schema limits', () => {
  let tmpDir: string;
  let handlers: Record<string, Function> = {};

  beforeEach(() => {
    handlers = {};
    vi.spyOn(ipcMain, 'handle').mockImplementation(((ch: string, fn: any) => {
      handlers[ch] = fn;
    }) as any);
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'xcode-m12-'));
  });

  afterEach(() => {
    vi.restoreAllMocks();
    try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch {}
  });

  it('rejects IPC calls from unauthorized sender or subframe', async () => {
    const mainFrame = { id: 'main-frame' };
    const subFrame = { id: 'sub-frame' };
    const mainWebContents = { mainFrame };
    const otherWebContents = { mainFrame };
    const fakeWin: any = { isDestroyed: () => false, webContents: mainWebContents };

    const cm = new ConfigManager(tmpDir);
    registerConfigIpc(cm, () => null, () => fakeWin);

    // Valid sender & mainFrame passes
    await expect(Promise.resolve(handlers['config:get']({ sender: mainWebContents, senderFrame: mainFrame }))).resolves.toBeDefined();

    // Wrong sender throws
    await expect(
      Promise.resolve().then(() => handlers['config:get']({ sender: otherWebContents, senderFrame: mainFrame }))
    ).rejects.toThrow(/unauthorized/i);

    // Subframe throws
    await expect(
      Promise.resolve().then(() => handlers['config:get']({ sender: mainWebContents, senderFrame: subFrame }))
    ).rejects.toThrow(/unauthorized/i);
  });

  it('rejects arbitrary or UNC storage paths not chosen via storage:select-directory', async () => {
    const cm = new ConfigManager(tmpDir);
    const tm = new ThreadManager(tmpDir);
    const im = new IdeHistoryManager(tmpDir);
    registerIdeHistoryIpc({
      ideHistoryManager: im,
      threadManager: tm,
      configManager: cm,
      getActiveWorkspacePath: () => null,
      getMainWindow: () => null,
    });

    // Arbitrary path rejected
    const arbitraryDir = path.join(tmpDir, 'arbitrary');
    await expect(handlers['storage:set-chat-path']({}, { newPath: arbitraryDir, migrate: false })).rejects.toThrow(/dialog/i);
    await expect(handlers['storage:set-ide-path']({}, { newPath: '\\\\evil-unc\\share', migrate: false })).rejects.toThrow(/UNC|dialog/i);

    // Dialog-selected path succeeds
    const chosenDir = path.join(tmpDir, 'chosen');
    fs.mkdirSync(chosenDir, { recursive: true });
    vi.spyOn(dialog, 'showOpenDialog').mockResolvedValueOnce({ canceled: false, filePaths: [chosenDir] } as any);
    const selected = await handlers['storage:select-directory']({});
    expect(selected).toBe(chosenDir);

    const res = await handlers['storage:set-chat-path']({}, { newPath: chosenDir, migrate: false });
    expect(res.success).toBe(true);
  });

  it('migration keeps newer existing files at destination instead of overwriting', async () => {
    const dirA = path.join(tmpDir, 'threadsA');
    const dirB = path.join(tmpDir, 'threadsB');
    fs.mkdirSync(dirA, { recursive: true });
    fs.mkdirSync(dirB, { recursive: true });

    const tm = new ThreadManager(tmpDir, dirA);
    await tm.saveThread({
      id: 't-shared',
      title: 'Older Title',
      createdAt: 1000,
      updatedAt: 1000,
      messages: [{ id: 'm1', role: 'user', content: 'old', timestamp: 1000 }],
    });

    // Destination already has newer version of t-shared
    fs.writeFileSync(
      path.join(dirB, 't-shared.json'),
      JSON.stringify({
        id: 't-shared',
        title: 'Newer Title',
        createdAt: 1000,
        updatedAt: 999999,
        messages: [{ id: 'm2', role: 'user', content: 'newer', timestamp: 999999 }],
      }),
      'utf8'
    );

    await tm.setStoragePath(dirB, true);
    const loaded = await tm.getThread('t-shared');
    expect(loaded?.title).toBe('Newer Title');
  });

  it('enforces schema size limits on WorkspaceSaveFileSchema and ThreadSaveSchema', () => {
    const bigFile = WorkspaceSaveFileSchema.safeParse({
      filePath: 'a.txt',
      content: 'x'.repeat(10 * 1024 * 1024 + 10),
    });
    expect(bigFile.success).toBe(false);

    const tooManyMsgs = ThreadSaveSchema.safeParse({
      id: 't1',
      title: 'hi',
      messages: Array.from({ length: 5001 }, (_, i) => ({ role: 'user', content: `m${i}` })),
    });
    expect(tooManyMsgs.success).toBe(false);
  });
});
