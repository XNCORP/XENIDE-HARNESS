// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Md Rashedul Islam

import { BrowserWindow, clipboard, ipcMain as electronIpcMain } from 'electron';

export const MAX_CLIPBOARD_TEXT_LENGTH = 5_000_000;

export function registerClipboardIpc(
  getMainWindow: () => BrowserWindow | null,
  ipc: Pick<typeof electronIpcMain, 'handle'> = electronIpcMain,
  writeTextFn: (text: string) => void = (t) => clipboard.writeText(t)
) {
  ipc.handle('clipboard:write-text', (event: any, text: unknown) => {
    if (typeof text !== 'string') {
      return false;
    }
    if (text.length > MAX_CLIPBOARD_TEXT_LENGTH) {
      return false;
    }

    const win = getMainWindow();
    if (!win || win.isDestroyed()) {
      return false;
    }

    if (!event || event.sender !== win.webContents || event.senderFrame !== win.webContents.mainFrame) {
      return false;
    }

    writeTextFn(text);
    return true;
  });
}
