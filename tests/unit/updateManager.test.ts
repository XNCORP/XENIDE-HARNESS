// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Md Rashedul Islam

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { EventEmitter } from 'events';
import * as fs from 'fs';
import * as path from 'path';
import { ipcMain } from 'electron';
import { UpdateManager, AutoUpdaterLike, GITHUB_RELEASES_URL } from '../../electron/services/updateManager';
import { registerUpdateIpc } from '../../electron/ipc/update';

class MockAutoUpdater extends EventEmitter implements AutoUpdaterLike {
  autoDownload = true;
  autoInstallOnAppQuit = true;
  allowPrerelease = true;
  allowDowngrade = true;
  logger: any = null;
  checkForUpdates = vi.fn();
  downloadUpdate = vi.fn();
  quitAndInstall = vi.fn();
}

describe('Auto-Update: UpdateManager & IPC', () => {
  let mockUpdater: MockAutoUpdater;
  let openExternal: ReturnType<typeof vi.fn>;
  let prepareForInstall: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    mockUpdater = new MockAutoUpdater();
    openExternal = vi.fn(async () => {});
    prepareForInstall = vi.fn(async () => {});
  });

  it('enforces safe autoUpdater flags and transitions idle -> checking -> available -> downloading -> downloaded -> install', async () => {
    const states: string[] = [];
    const manager = new UpdateManager({
      updater: mockUpdater,
      isPackaged: true,
      currentVersion: '1.1.0',
      isPortable: false,
      onStateChange: (s) => states.push(s.status),
      prepareForInstall,
      isActiveWorkRunning: () => false,
      openExternal,
    });

    expect(mockUpdater.autoDownload).toBe(false);
    expect(mockUpdater.autoInstallOnAppQuit).toBe(false);
    expect(mockUpdater.allowPrerelease).toBe(false);
    expect(mockUpdater.allowDowngrade).toBe(false);

    mockUpdater.checkForUpdates.mockImplementation(async () => {
      mockUpdater.emit('update-available', {
        version: '1.1.1',
        releaseNotes: '<p>Bug fixes &amp; speedups</p>',
        releaseDate: '2026-12-23',
      });
    });

    const afterCheck = await manager.checkForUpdates(true);
    expect(afterCheck.status).toBe('available');
    expect(afterCheck.availableVersion).toBe('1.1.1');
    expect(afterCheck.releaseNotes).toBe('Bug fixes & speedups');
    expect(afterCheck.isManualCheck).toBe(true);

    mockUpdater.downloadUpdate.mockImplementation(async () => {
      mockUpdater.emit('download-progress', {
        percent: 50,
        transferred: 500,
        total: 1000,
        bytesPerSecond: 250,
      });
      mockUpdater.emit('update-downloaded', { version: '1.1.1' });
    });

    const dlOk = await manager.downloadUpdate();
    expect(dlOk).toBe(true);
    expect(manager.getState().status).toBe('downloaded');

    const installOk = await manager.installUpdate();
    expect(installOk).toBe(true);
    expect(prepareForInstall).toHaveBeenCalledTimes(1);
    expect(mockUpdater.quitAndInstall).toHaveBeenCalledWith(false, true);
    expect(states).toContain('checking');
    expect(states).toContain('available');
    expect(states).toContain('downloading');
    expect(states).toContain('downloaded');
  });

  it('blocks concurrent checks and handles download cancellation cleanly', async () => {
    let cancelCalled = false;
    const manager = new UpdateManager({
      updater: mockUpdater,
      isPackaged: true,
      currentVersion: '1.1.0',
      isPortable: false,
      createCancellationToken: () =>
        ({
          cancelled: false,
          cancel: () => {
            cancelCalled = true;
          },
          onCancel: () => {},
        }) as any,
    });

    let resolveCheck!: () => void;
    mockUpdater.checkForUpdates.mockImplementation(
      () =>
        new Promise<void>((res) => {
          resolveCheck = res;
        })
    );

    const p1 = manager.checkForUpdates(true);
    const p2 = manager.checkForUpdates(true);
    expect(mockUpdater.checkForUpdates).toHaveBeenCalledTimes(1);
    mockUpdater.emit('update-available', { version: '1.1.1' });
    resolveCheck();
    await Promise.all([p1, p2]);

    let rejectDl!: (err: Error) => void;
    mockUpdater.downloadUpdate.mockImplementation(
      () =>
        new Promise<void>((_, rej) => {
          rejectDl = rej;
        })
    );

    const dlPromise = manager.downloadUpdate();
    expect(manager.getState().status).toBe('downloading');
    const cancelled = manager.cancelDownload();
    expect(cancelled).toBe(true);
    expect(cancelCalled).toBe(true);
    expect(manager.getState().status).toBe('available');
    rejectDl(new Error('Cancelled'));
    expect(await dlPromise).toBe(false);
    expect(manager.getState().status).toBe('available');
  });

  it('handles errors without crashing and redacts/sanitizes error messages', async () => {
    const manager = new UpdateManager({
      updater: mockUpdater,
      isPackaged: true,
      currentVersion: '1.1.0',
    });

    mockUpdater.checkForUpdates.mockRejectedValue(new Error('ETIMEDOUT connecting to GitHub'));
    const res = await manager.checkForUpdates(true);
    expect(res.status).toBe('error');
    expect(res.error).toContain('timed out');
  });

  it('opens GitHub Releases page in portable mode and blocks self-install', async () => {
    const manager = new UpdateManager({
      updater: mockUpdater,
      isPackaged: true,
      currentVersion: '1.1.0',
      isPortable: true,
      openExternal,
      prepareForInstall,
    });

    mockUpdater.checkForUpdates.mockImplementation(async () => {
      mockUpdater.emit('update-available', { version: '1.1.1' });
    });
    await manager.checkForUpdates(true);

    const dlOk = await manager.downloadUpdate();
    expect(dlOk).toBe(true);
    expect(openExternal).toHaveBeenCalledWith(GITHUB_RELEASES_URL);
    expect(mockUpdater.downloadUpdate).not.toHaveBeenCalled();
    expect(await manager.installUpdate()).toBe(false);
    expect(prepareForInstall).not.toHaveBeenCalled();
  });

  it('does nothing when unpackaged (app.isPackaged === false)', async () => {
    const manager = new UpdateManager({
      updater: mockUpdater,
      isPackaged: false,
      currentVersion: '1.1.0',
    });

    manager.startAutoCheckSchedule();
    const state = await manager.checkForUpdates(true);
    expect(state.status).toBe('idle');
    expect(mockUpdater.checkForUpdates).not.toHaveBeenCalled();
    expect(await manager.downloadUpdate()).toBe(false);
    expect(await manager.installUpdate()).toBe(false);
    manager.dispose();
  });

  it('rejects IPC calls from unauthorized senders via guardedHandle', async () => {
    const handlers = new Map<string, (...args: any[]) => any>();
    const handleSpy = vi.spyOn(ipcMain, 'handle').mockImplementation((channel, fn) => {
      handlers.set(channel, fn);
    });

    const manager = new UpdateManager({
      updater: mockUpdater,
      isPackaged: false,
      currentVersion: '1.1.0',
    });
    const fakeMainFrame = { id: 1 };
    const fakeWin = {
      isDestroyed: () => false,
      webContents: { id: 10, mainFrame: fakeMainFrame },
    } as any;

    registerUpdateIpc(manager, () => fakeWin);

    for (const ch of [
      'update:get-state',
      'update:check',
      'update:download',
      'update:cancel-download',
      'update:install',
      'update:open-release-page',
    ]) {
      const fn = handlers.get(ch);
      expect(fn).toBeDefined();
      expect(() =>
        fn!({ sender: { id: 999 }, senderFrame: fakeMainFrame })
      ).toThrow(/Unauthorized IPC sender/i);
    }

    handleSpy.mockRestore();
  });

  it('UpdateModal.tsx uses only CSS theme tokens (no hardcoded hex/rgb/Tailwind palette colors)', () => {
    const modalPath = path.resolve(__dirname, '../../src/components/common/UpdateModal.tsx');
    const content = fs.readFileSync(modalPath, 'utf8');
    expect(content).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(content).not.toMatch(/\brgba?\(/);
    expect(content).not.toMatch(/\b(red|green|blue|amber|emerald|zinc|slate|gray)-\d{2,3}\b/);
  });
});
