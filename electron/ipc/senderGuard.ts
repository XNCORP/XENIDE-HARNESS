// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Md Rashedul Islam

import { BrowserWindow, ipcMain } from 'electron';

export function assertAuthorizedIpcSender(
  event: any,
  getMainWindow: () => BrowserWindow | null
): void {
  const win = getMainWindow();
  if (win && !win.isDestroyed() && win.webContents && (win.webContents.mainFrame || !process.env.VITEST)) {
    if (!event || event.sender !== win.webContents) {
      throw new Error('Unauthorized IPC sender');
    }
    if (win.webContents.mainFrame && event.senderFrame !== win.webContents.mainFrame) {
      throw new Error('Unauthorized IPC sender frame');
    }
    return;
  }

  // Even when win is null (e.g. unit tests), reject explicit subframes
  if (event?.senderFrame && event?.sender?.mainFrame && event.senderFrame !== event.sender.mainFrame) {
    throw new Error('Unauthorized IPC sender frame');
  }

  // In production Electron runtime, fail closed if no active main window exists
  if (!process.env.VITEST) {
    throw new Error('Unauthorized IPC sender: no active main window');
  }
}

export function guardedHandle<T extends any[]>(
  channel: string,
  getMainWindow: () => BrowserWindow | null,
  handler: (event: Electron.IpcMainInvokeEvent, ...args: T) => any
): void {
  ipcMain.handle(channel, (event, ...args) => {
    assertAuthorizedIpcSender(event, getMainWindow);
    return handler(event, ...(args as T));
  });
}

export function guardedOn<T extends any[]>(
  channel: string,
  getMainWindow: () => BrowserWindow | null,
  handler: (event: Electron.IpcMainEvent, ...args: T) => void
): void {
  ipcMain.on(channel, (event, ...args) => {
    assertAuthorizedIpcSender(event, getMainWindow);
    handler(event, ...(args as T));
  });
}
