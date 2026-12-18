// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Md Rashedul Islam

import { dialog, BrowserWindow } from 'electron';
import * as path from 'path';
import { guardedHandle } from './senderGuard';
import { ThreadManager } from '../services/threadManager';
import { IdeHistoryManager } from '../services/ideHistoryManager';
import { ConfigManager } from '../services/configManager';
import {
  IdeHistoryGetSchema,
  IdeHistorySaveSchema,
  IdeHistoryClearSchema,
  StorageSetPathSchema,
  StorageRestoreDefaultSchema,
} from './schemas';

export function registerIdeHistoryIpc(options: {
  ideHistoryManager: IdeHistoryManager;
  threadManager: ThreadManager;
  configManager: ConfigManager;
  getActiveWorkspacePath: () => string | null;
  getMainWindow: () => BrowserWindow | null;
}) {
  const { ideHistoryManager, threadManager, configManager, getActiveWorkspacePath, getMainWindow } = options;

  let lastSelectedStorageDir: string | null = null;

  guardedHandle('ide-history:get', getMainWindow, async (_, raw) => {
    const parsed = IdeHistoryGetSchema.safeParse(raw);
    if (!parsed.success) {
      throw new Error('Invalid ide-history:get payload');
    }
    const target = parsed.data?.workspacePath || getActiveWorkspacePath();
    if (!target) return null;
    return await ideHistoryManager.getHistory(target);
  });

  guardedHandle('ide-history:save', getMainWindow, async (_, raw) => {
    const parsed = IdeHistorySaveSchema.safeParse(raw);
    if (!parsed.success) {
      throw new Error('Invalid ide-history:save payload');
    }
    const active = getActiveWorkspacePath();
    if (!active || parsed.data.workspacePath.toLowerCase() !== active.toLowerCase()) {
      // Allow matching path or canonical check when active workspace differs
      const fs = require('fs');
      try {
        if (!active || fs.realpathSync.native(parsed.data.workspacePath).toLowerCase() !== fs.realpathSync.native(active).toLowerCase()) {
          throw new Error('Access denied: workspacePath does not match active workspace.');
        }
      } catch {
        throw new Error('Access denied: workspacePath does not match active workspace.');
      }
    }
    const { workspacePath, logs, todos, finalStatus, diffs, prompts } = parsed.data;
    return await ideHistoryManager.saveHistory(workspacePath, {
      logs,
      todos,
      finalStatus,
      diffs,
      prompts,
    });
  });

  guardedHandle('ide-history:clear', getMainWindow, async (_, raw) => {
    const parsed = IdeHistoryClearSchema.safeParse(raw);
    if (!parsed.success) {
      throw new Error('Invalid ide-history:clear payload');
    }
    const active = getActiveWorkspacePath();
    const fs = require('fs');
    try {
      if (!active || fs.realpathSync.native(parsed.data.workspacePath).toLowerCase() !== fs.realpathSync.native(active).toLowerCase()) {
        throw new Error('Access denied: workspacePath does not match active workspace.');
      }
    } catch {
      throw new Error('Access denied: workspacePath does not match active workspace.');
    }
    return await ideHistoryManager.clearHistory(parsed.data.workspacePath);
  });

  guardedHandle('ide-history:list', getMainWindow, async () => {
    return await ideHistoryManager.listProjects();
  });

  guardedHandle('storage:get-paths', getMainWindow, async () => {
    const [threads, projects] = await Promise.all([
      threadManager.listThreads(),
      ideHistoryManager.listProjects(),
    ]);
    return {
      chatHistoryPath: threadManager.getThreadsDir(),
      defaultChatHistoryPath: threadManager.getDefaultThreadsDir(),
      ideHistoryPath: ideHistoryManager.getStoragePath(),
      defaultIdeHistoryPath: ideHistoryManager.getDefaultStoragePath(),
      chatThreadsCount: threads.length,
      ideProjectsCount: projects.length,
    };
  });

  guardedHandle('storage:select-directory', getMainWindow, async () => {
    const win = getMainWindow();
    const result = win
      ? await dialog.showOpenDialog(win, {
          title: 'Select History Storage Directory',
          properties: ['openDirectory', 'createDirectory'],
        })
      : await dialog.showOpenDialog({
          title: 'Select History Storage Directory',
          properties: ['openDirectory', 'createDirectory'],
        });
    if (result.canceled || result.filePaths.length === 0) {
      return null;
    }
    lastSelectedStorageDir = path.resolve(result.filePaths[0]);
    return result.filePaths[0];
  });

  const assertDialogSelectedDir = (requestedPath: string) => {
    if (/^(\\\\|\/\/)/.test(requestedPath.trim())) {
      throw new Error('UNC network storage paths are not allowed; please select a local directory via the folder dialog.');
    }
    if (!lastSelectedStorageDir || path.resolve(requestedPath) !== lastSelectedStorageDir) {
      throw new Error('Storage path must be selected via the native folder dialog.');
    }
  };

  guardedHandle('storage:set-chat-path', getMainWindow, async (_, raw) => {
    const parsed = StorageSetPathSchema.safeParse(raw);
    if (!parsed.success) {
      throw new Error('Invalid storage:set-chat-path payload');
    }
    const { newPath, migrate } = parsed.data;
    assertDialogSelectedDir(newPath);
    const res = await threadManager.setStoragePath(newPath, migrate);
    if (res.success) {
      await configManager.save({ chatHistoryPath: threadManager.getThreadsDir() });
    }
    return res;
  });

  guardedHandle('storage:set-ide-path', getMainWindow, async (_, raw) => {
    const parsed = StorageSetPathSchema.safeParse(raw);
    if (!parsed.success) {
      throw new Error('Invalid storage:set-ide-path payload');
    }
    const { newPath, migrate } = parsed.data;
    assertDialogSelectedDir(newPath);
    const res = await ideHistoryManager.setStoragePath(newPath, migrate);
    if (res.success) {
      await configManager.save({ ideHistoryPath: ideHistoryManager.getStoragePath() });
    }
    return res;
  });

  guardedHandle('storage:restore-default', getMainWindow, async (_, raw) => {
    const parsed = StorageRestoreDefaultSchema.safeParse(raw);
    if (!parsed.success) {
      throw new Error('Invalid storage:restore-default payload');
    }
    const { target, migrate } = parsed.data;
    if (target === 'all') {
      const prevChatDir = threadManager.getThreadsDir();
      const chatRes = await threadManager.restoreDefaultPath(migrate);
      if (!chatRes.success) return chatRes;
      const ideRes = await ideHistoryManager.restoreDefaultPath(migrate);
      if (!ideRes.success) {
        try { await threadManager.setStoragePath(prevChatDir, false); } catch {}
        return ideRes;
      }
      await configManager.save({
        chatHistoryPath: threadManager.getDefaultThreadsDir(),
        ideHistoryPath: ideHistoryManager.getDefaultStoragePath(),
      });
      return { success: true };
    }
    if (target === 'chat') {
      const res = await threadManager.restoreDefaultPath(migrate);
      if (!res.success) return res;
      await configManager.save({ chatHistoryPath: threadManager.getDefaultThreadsDir() });
    }
    if (target === 'ide') {
      const res = await ideHistoryManager.restoreDefaultPath(migrate);
      if (!res.success) return res;
      await configManager.save({ ideHistoryPath: ideHistoryManager.getDefaultStoragePath() });
    }
    return { success: true };
  });
}
