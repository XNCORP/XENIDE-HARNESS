// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Md Rashedul Islam

import { BrowserWindow } from 'electron';
import { guardedHandle } from './senderGuard';
import { UpdateManager } from '../services/updateManager';
import { UpdateVoidSchema } from './schemas';

function assertVoidPayload(raw: unknown, channel: string): void {
  const parsed = UpdateVoidSchema.safeParse(raw);
  if (!parsed.success) {
    throw new Error(`Invalid ${channel} payload`);
  }
}

export function registerUpdateIpc(
  updateManager: UpdateManager,
  getMainWindow: () => BrowserWindow | null
) {
  guardedHandle('update:get-state', getMainWindow, (_, raw) => {
    assertVoidPayload(raw, 'update:get-state');
    return updateManager.getState();
  });

  guardedHandle('update:check', getMainWindow, (_, raw) => {
    assertVoidPayload(raw, 'update:check');
    return updateManager.checkForUpdates(true);
  });

  guardedHandle('update:download', getMainWindow, (_, raw) => {
    assertVoidPayload(raw, 'update:download');
    return updateManager.downloadUpdate();
  });

  guardedHandle('update:cancel-download', getMainWindow, (_, raw) => {
    assertVoidPayload(raw, 'update:cancel-download');
    return updateManager.cancelDownload();
  });

  guardedHandle('update:install', getMainWindow, (_, raw) => {
    assertVoidPayload(raw, 'update:install');
    return updateManager.installUpdate();
  });

  guardedHandle('update:open-release-page', getMainWindow, (_, raw) => {
    assertVoidPayload(raw, 'update:open-release-page');
    return updateManager.openReleasePage();
  });
}
