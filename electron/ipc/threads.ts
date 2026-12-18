// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Md Rashedul Islam

import { dialog, BrowserWindow } from 'electron';
import * as fs from 'fs';
import { guardedHandle } from './senderGuard';
import { ThreadManager } from '../services/threadManager';
import {
  ThreadListSchema,
  ThreadGetSchema,
  ThreadDeleteSchema,
  ThreadSaveSchema,
  ThreadExportMarkdownSchema,
} from './schemas';

export function registerThreadsIpc(
  threadManager: ThreadManager,
  getMainWindow: () => BrowserWindow | null
) {
  guardedHandle('thread:list', getMainWindow, async (_, raw) => {
    const parsed = ThreadListSchema.safeParse(raw);
    if (!parsed.success) {
      throw new Error('Invalid thread:list payload');
    }
    return await threadManager.listThreads();
  });

  guardedHandle('thread:get', getMainWindow, async (_, raw) => {
    const parsed = ThreadGetSchema.safeParse(raw);
    if (!parsed.success) {
      throw new Error('Invalid thread:get payload');
    }
    const { id } = parsed.data;
    return await threadManager.getThread(id);
  });

  guardedHandle('thread:save', getMainWindow, async (_, raw) => {
    const parsed = ThreadSaveSchema.safeParse(raw);
    if (!parsed.success) {
      throw new Error('Invalid thread:save payload');
    }
    return await threadManager.saveThread(parsed.data as any);
  });

  guardedHandle('thread:delete', getMainWindow, async (_, raw) => {
    const parsed = ThreadDeleteSchema.safeParse(raw);
    if (!parsed.success) {
      throw new Error('Invalid thread:delete payload');
    }
    const { id } = parsed.data;
    return await threadManager.deleteThread(id);
  });

  guardedHandle('thread:export-markdown', getMainWindow, async (_, raw) => {
    const parsed = ThreadExportMarkdownSchema.safeParse(raw);
    if (!parsed.success) {
      throw new Error('Invalid thread:export-markdown payload');
    }
    const { title, markdown } = parsed.data;
    const win = getMainWindow() || BrowserWindow.getFocusedWindow();
    if (!win) return false;
    const sanitizedTitle = (title || 'thread').replace(/[^a-zA-Z0-9_-]/g, '_');
    const { canceled, filePath } = await dialog.showSaveDialog(win, {
      title: 'Export Thread to Markdown',
      defaultPath: `${sanitizedTitle}.md`,
      filters: [{ name: 'Markdown Files', extensions: ['md'] }],
    });
    if (canceled || !filePath) return false;
    await fs.promises.writeFile(filePath, markdown, 'utf8');
    return true;
  });
}
