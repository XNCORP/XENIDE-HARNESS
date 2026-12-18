// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Md Rashedul Islam

import { dialog, shell, BrowserWindow, app } from 'electron';
import { guardedHandle } from './senderGuard';
import * as path from 'path';
import * as fs from 'fs';
import { isPathInside, pathsEqual } from '../agent/agentEngine';
import { isWorkspaceTrusted, setWorkspaceTrusted, safeReadTrustedFile } from '../services/workspaceTrust';
import { indexWorkspaceFiles } from '../services/workspaceWatcherUtils';
import { createWorkspaceActivator, type ActivateWorkspaceResult } from '../services/workspaceActivation';
import type { WorkspaceValidationResult } from '../types';
import {
  WorkspaceSelectDirectorySchema,
  WorkspaceGetActiveSchema,
  WorkspaceValidateSchema,
  WorkspaceListDirectorySchema,
  WorkspaceListFilesSchema,
  WorkspaceReadFileSchema,
  WorkspaceSaveFileSchema,
  WorkspaceCreateFileSchema,
  WorkspaceCreateDirectorySchema,
  WorkspaceRenameSchema,
  WorkspaceDeleteSchema,
  WorkspaceRevealSchema,
  WorkspaceGetXlaudeMdSchema,
  WorkspaceCreateXlaudeMdSchema,
} from './schemas';

export function assertPathInsideWorkspace(targetPath: string, activeWorkspacePath: string | null): string {
  if (!activeWorkspacePath) {
    throw new Error('Access denied: no active workspace selected.');
  }
  let realRoot: string;
  try {
    realRoot = fs.realpathSync.native(activeWorkspacePath);
  } catch {
    throw new Error('Access denied: active workspace path no longer exists.');
  }
  const cleanTarget = path.isAbsolute(targetPath) ? targetPath : (targetPath || '.').replace(/^[\\\/]+/, '');
  let cur = path.resolve(activeWorkspacePath, cleanTarget);
  const missingSegments: string[] = [];
  while (!fs.existsSync(cur)) {
    missingSegments.unshift(path.basename(cur));
    const parent = path.dirname(cur);
    if (parent === cur) break;
    cur = parent;
  }
  let realAncestor: string;
  try {
    realAncestor = fs.realpathSync.native(cur);
  } catch {
    realAncestor = cur;
  }
  const realCandidate = missingSegments.length > 0
    ? path.join(realAncestor, ...missingSegments)
    : realAncestor;

  if (!isPathInside(realRoot, realCandidate)) {
    throw new Error(`Access denied: path '${targetPath}' is outside the active workspace.`);
  }
  return realCandidate;
}

function isSamePath(a: string, b: string): boolean {
  const normA = path.resolve(a).replace(/[\\/]+$/, '');
  const normB = path.resolve(b).replace(/[\\/]+$/, '');
  return process.platform === 'win32'
    ? normA.toLowerCase() === normB.toLowerCase()
    : normA === normB;
}

export async function validateWorkspaceDirectory(workspacePath: unknown): Promise<WorkspaceValidationResult> {
  if (typeof workspacePath !== 'string' || !workspacePath.trim() || workspacePath.includes('\0')) {
    return {
      valid: false,
      status: 'invalid',
      message: 'Project folder path is invalid.',
    };
  }

  let candidate: string;
  try {
    candidate = path.resolve(workspacePath.trim());
  } catch {
    return {
      valid: false,
      status: 'invalid',
      message: 'Project folder path is invalid.',
    };
  }

  try {
    const st = await fs.promises.stat(candidate);
    if (!st.isDirectory()) {
      return {
        valid: false,
        status: 'not_directory',
        message: 'Selected project path is not a directory.',
      };
    }

    const realPath = fs.realpathSync.native(candidate);
    await fs.promises.access(realPath, fs.constants.R_OK);
    // Opening the directory verifies NTFS/POSIX directory read permission as well as existence
    const dir = await fs.promises.opendir(realPath);
    await dir.close();

    return {
      valid: true,
      status: 'ok',
      resolvedPath: realPath,
    };
  } catch (err: any) {
    const code = err?.code;
    if (code === 'ENOENT' || code === 'ENOTDIR') {
      return {
        valid: false,
        status: 'missing',
        message: 'Project folder missing — Possibly moved to a new location or deleted.',
      };
    }
    if (code === 'EACCES' || code === 'EPERM' || code === 'EBUSY') {
      return {
        valid: false,
        status: 'inaccessible',
        message: 'Project folder is inaccessible due to permission or lock error.',
      };
    }
    return {
      valid: false,
      status: 'invalid',
      message: err?.message ? `Invalid project folder: ${err.message}` : 'Project folder path is invalid.',
    };
  }
}

export function registerWorkspaceIpc(options: {
  getActiveWorkspacePath: () => string | null;
  setActiveWorkspacePath: (p: string | null) => void;
  getMainWindow: () => BrowserWindow | null;
  killLastShellProcess: () => void;
  killAllPtyProcesses: () => void;
  clearPendingApprovals: (reason: string) => void;
  startWorkspaceWatcher: (p: string) => void;
  stopWorkspaceWatcher?: () => void;
  clearSessionAllowedForWorkspace: (p: string) => void;
  isTaskRunning?: () => boolean;
  abortCurrentTask?: () => void;
  activateWorkspace?: (targetPath: string) => Promise<ActivateWorkspaceResult>;
}) {
  const {
    getActiveWorkspacePath,
    setActiveWorkspacePath,
    getMainWindow,
    killLastShellProcess,
    killAllPtyProcesses,
    clearPendingApprovals,
    startWorkspaceWatcher,
    stopWorkspaceWatcher,
    clearSessionAllowedForWorkspace,
    isTaskRunning,
    abortCurrentTask,
  } = options;

  const activateWorkspace = options.activateWorkspace || createWorkspaceActivator({
    getActiveWorkspacePath,
    setActiveWorkspacePath,
    stopWorkspaceWatcher: stopWorkspaceWatcher || (() => startWorkspaceWatcher('')),
    startWorkspaceWatcher,
    killLastShellProcess,
    killAllPtyProcesses,
    clearPendingApprovals,
    clearSessionAllowedForWorkspace,
    isTaskRunning: isTaskRunning || (() => false),
    abortCurrentTask,
  });

  guardedHandle('workspace:select-directory', getMainWindow, async (_, raw) => {
    const parsed = WorkspaceSelectDirectorySchema.safeParse(raw);
    if (!parsed.success) {
      throw new Error('Invalid workspace:select-directory payload');
    }
    const win = getMainWindow();
    if (!win) return null;

    let selected: string;
    if (!app.isPackaged && process.env.XLAUDE_TEST_WORKSPACE) {
      selected = fs.realpathSync.native(process.env.XLAUDE_TEST_WORKSPACE);
    } else {
      const res = await dialog.showOpenDialog(win, {
        properties: ['openDirectory', 'createDirectory'],
        title: 'Select Project Workspace Directory',
      });
      if (res.canceled || res.filePaths.length === 0) {
        return null;
      }
      selected = fs.realpathSync.native(res.filePaths[0]);
    }

    const activated = await activateWorkspace(selected);
    if (!activated.activated || !activated.workspacePath) {
      return null;
    }
    return activated.workspacePath;
  });

  guardedHandle('workspace:get-active', getMainWindow, (_, raw) => {
    const parsed = WorkspaceGetActiveSchema.safeParse(raw);
    if (!parsed.success) {
      throw new Error('Invalid workspace:get-active payload');
    }
    return getActiveWorkspacePath();
  });

  guardedHandle('workspace:validate', getMainWindow, async (_, raw): Promise<WorkspaceValidationResult> => {
    const parsed = WorkspaceValidateSchema.safeParse(raw);
    if (!parsed.success) {
      return {
        valid: false,
        status: 'invalid',
        message: 'Project folder path is invalid.',
      };
    }
    const result = await validateWorkspaceDirectory(parsed.data.workspacePath);
    const current = getActiveWorkspacePath();
    if (result.valid && result.resolvedPath) {
      if (current && !pathsEqual(result.resolvedPath, current)) {
        clearSessionAllowedForWorkspace(current);
        clearPendingApprovals('workspace_changed');
        killAllPtyProcesses();
      }
      if (!current || !pathsEqual(result.resolvedPath, current)) {
        setActiveWorkspacePath(result.resolvedPath);
        clearSessionAllowedForWorkspace(result.resolvedPath);
      }
      startWorkspaceWatcher(result.resolvedPath);
    } else if (!current || pathsEqual(current, parsed.data.workspacePath)) {
      setActiveWorkspacePath(null);
      startWorkspaceWatcher('');
    }
    return result;
  });

  guardedHandle('workspace:list-directory', getMainWindow, async (_, raw) => {
    const parsed = WorkspaceListDirectorySchema.safeParse(raw);
    if (!parsed.success) {
      throw new Error('Invalid workspace:list-directory payload');
    }
    const dirPath = parsed.data;
    try {
      const targetDir = assertPathInsideWorkspace(dirPath, getActiveWorkspacePath());
      if (!fs.existsSync(targetDir)) return [];
      const entries = await fs.promises.readdir(targetDir, { withFileTypes: true });
      const capped = entries.slice(0, 2000);
      const result = await Promise.all(
        capped.map(async (entry) => {
          const fullPath = path.join(targetDir, entry.name);
          let isDirectory = entry.isDirectory();
          if (entry.isSymbolicLink()) {
            try {
              const stat = await fs.promises.stat(fullPath);
              isDirectory = stat.isDirectory();
            } catch {}
          }
          return {
            name: entry.name,
            path: fullPath,
            isDirectory,
            size: 0,
          };
        })
      );
      return result.sort((a, b) => {
        if (a.isDirectory && !b.isDirectory) return -1;
        if (!a.isDirectory && b.isDirectory) return 1;
        return a.name.localeCompare(b.name);
      });
    } catch (err: any) {
      throw new Error(`Failed to list directory: ${err.message}`);
    }
  });

  guardedHandle('workspace:read-file', getMainWindow, async (_, raw) => {
    const parsed = WorkspaceReadFileSchema.safeParse(raw);
    if (!parsed.success) {
      throw new Error('Invalid workspace:read-file payload');
    }
    const filePath = parsed.data;
    try {
      const targetFile = assertPathInsideWorkspace(filePath, getActiveWorkspacePath());
      const st = await fs.promises.stat(targetFile);
      if (st.size > 10 * 1024 * 1024) {
        throw new Error(`File exceeds 10MB editor limit (${st.size} bytes).`);
      }
      const rawBuf = await fs.promises.readFile(targetFile);
      const sample = rawBuf.subarray(0, Math.min(rawBuf.length, 8000));
      const isUtf16 = rawBuf.length >= 2 && ((rawBuf[0] === 0xff && rawBuf[1] === 0xfe) || (rawBuf[0] === 0xfe && rawBuf[1] === 0xff));
      if (isUtf16 || sample.includes(0)) {
        return `[Binary file: cannot display binary content (${st.size} bytes)]`;
      }
      return rawBuf.toString('utf8');
    } catch (err: any) {
      throw new Error(`Failed to read file: ${err.message}`);
    }
  });

  guardedHandle('workspace:save-file', getMainWindow, async (_, raw) => {
    const parsed = WorkspaceSaveFileSchema.safeParse(raw);
    if (!parsed.success) {
      throw new Error('Invalid workspace:save-file payload');
    }
    const { filePath, content } = parsed.data;
    try {
      const targetFile = assertPathInsideWorkspace(filePath, getActiveWorkspacePath());
      const dir = path.dirname(targetFile);
      await fs.promises.mkdir(dir, { recursive: true });
      const tmpPath = `${targetFile}.${process.pid}.${Date.now()}.tmp`;
      try {
        await fs.promises.writeFile(tmpPath, content, 'utf8');
        await fs.promises.rename(tmpPath, targetFile);
      } catch (writeErr) {
        try { await fs.promises.unlink(tmpPath); } catch {}
        throw writeErr;
      }
      return true;
    } catch (err: any) {
      throw new Error(`Failed to save file: ${err.message}`);
    }
  });

  guardedHandle('workspace:create-file', getMainWindow, async (_, raw) => {
    const parsed = WorkspaceCreateFileSchema.safeParse(raw);
    if (!parsed.success) {
      throw new Error('Invalid workspace:create-file payload');
    }
    const { filePath, content } = parsed.data;
    try {
      const target = assertPathInsideWorkspace(filePath, getActiveWorkspacePath());
      const dir = path.dirname(target);
      await fs.promises.mkdir(dir, { recursive: true });
      try {
        await fs.promises.writeFile(target, content || '', { encoding: 'utf8', flag: 'wx' });
      } catch (e: any) {
        if (e?.code === 'EEXIST') {
          throw new Error('File already exists.');
        }
        throw e;
      }
      return true;
    } catch (err: any) {
      throw new Error(`Failed to create file: ${err.message}`);
    }
  });

  guardedHandle('workspace:create-directory', getMainWindow, async (_, raw) => {
    const parsed = WorkspaceCreateDirectorySchema.safeParse(raw);
    if (!parsed.success) {
      throw new Error('Invalid workspace:create-directory payload');
    }
    const { dirPath } = parsed.data;
    try {
      const target = assertPathInsideWorkspace(dirPath, getActiveWorkspacePath());
      if (fs.existsSync(target)) {
        throw new Error('Directory already exists.');
      }
      await fs.promises.mkdir(target, { recursive: true });
      return true;
    } catch (err: any) {
      throw new Error(`Failed to create directory: ${err.message}`);
    }
  });

  guardedHandle('workspace:rename', getMainWindow, async (_, raw) => {
    const parsed = WorkspaceRenameSchema.safeParse(raw);
    if (!parsed.success) {
      throw new Error('Invalid workspace:rename payload');
    }
    const { oldPath, newPath } = parsed.data;
    try {
      const active = getActiveWorkspacePath();
      const targetOld = assertPathInsideWorkspace(oldPath, active);
      const targetNew = assertPathInsideWorkspace(newPath, active);
      const realRoot = fs.realpathSync.native(active!);
      if (isSamePath(targetOld, realRoot) || isSamePath(targetNew, realRoot)) {
        throw new Error('Cannot rename workspace root directory.');
      }
      if (!fs.existsSync(targetOld)) {
        throw new Error('Source does not exist.');
      }
      const isCaseOnlyRename = process.platform === 'win32'
        && path.resolve(oldPath).toLowerCase() === path.resolve(newPath).toLowerCase()
        && path.basename(oldPath) !== path.basename(newPath);
      const finalTargetNew = isCaseOnlyRename
        ? path.join(path.dirname(targetOld), path.basename(newPath))
        : targetNew;
      if (!isCaseOnlyRename && fs.existsSync(finalTargetNew)) {
        throw new Error('Destination already exists.');
      }
      await fs.promises.rename(targetOld, finalTargetNew);
      return true;
    } catch (err: any) {
      throw new Error(`Failed to rename: ${err.message}`);
    }
  });

  guardedHandle('workspace:delete', getMainWindow, async (_, raw) => {
    const parsed = WorkspaceDeleteSchema.safeParse(raw);
    if (!parsed.success) {
      throw new Error('Invalid workspace:delete payload');
    }
    const { targetPath } = parsed.data;
    try {
      const active = getActiveWorkspacePath();
      const target = assertPathInsideWorkspace(targetPath, active);
      const realRoot = fs.realpathSync.native(active!);
      if (isSamePath(target, realRoot)) {
        throw new Error('Cannot delete workspace root directory.');
      }
      if (!fs.existsSync(target)) {
        throw new Error('Target does not exist.');
      }
      const st = await fs.promises.stat(target);
      if (st.isDirectory()) {
        await fs.promises.rm(target, { recursive: true, force: true });
      } else {
        await fs.promises.unlink(target);
      }
      return true;
    } catch (err: any) {
      throw new Error(`Failed to delete: ${err.message}`);
    }
  });

  guardedHandle('workspace:reveal', getMainWindow, async (_, raw) => {
    const parsed = WorkspaceRevealSchema.safeParse(raw);
    if (!parsed.success) {
      throw new Error('Invalid workspace:reveal payload');
    }
    const { targetPath } = parsed.data;
    try {
      const target = assertPathInsideWorkspace(targetPath, getActiveWorkspacePath());
      shell.showItemInFolder(target);
      return true;
    } catch (err: any) {
      throw new Error(`Failed to reveal item: ${err.message}`);
    }
  });

  guardedHandle('workspace:get-xlaude-md', getMainWindow, async (_, raw) => {
    const parsed = WorkspaceGetXlaudeMdSchema.safeParse(raw);
    if (!parsed.success) {
      throw new Error('Invalid workspace:get-xlaude-md payload');
    }
    const active = getActiveWorkspacePath();
    if (!active) return null;
    const xenideMd = path.join(active, 'XENIDE.md');
    const xcodeMd = path.join(active, 'XCODE.md');
    const xlaudeMd = path.join(active, 'XLAUDE.md');
    const target = fs.existsSync(xenideMd)
      ? xenideMd
      : fs.existsSync(xcodeMd)
        ? xcodeMd
        : fs.existsSync(xlaudeMd)
          ? xlaudeMd
          : null;
    if (target) {
      const readRes = safeReadTrustedFile(target, active, 20 * 1024);
      return readRes.content;
    }
    return null;
  });

  guardedHandle('workspace:create-xlaude-md', getMainWindow, async (_, raw) => {
    const parsed = WorkspaceCreateXlaudeMdSchema.safeParse(raw);
    if (!parsed.success) {
      throw new Error('Invalid workspace:create-xlaude-md payload');
    }
    const active = getActiveWorkspacePath();
    if (!active) throw new Error('No active workspace');
    const xenideMd = path.join(active, 'XENIDE.md');
    const xcodeMd = path.join(active, 'XCODE.md');
    const xlaudeMd = path.join(active, 'XLAUDE.md');
    if (fs.existsSync(xenideMd) || fs.existsSync(xcodeMd) || fs.existsSync(xlaudeMd)) return false;
    const template = `# Project Guidelines (XENIDE)

## Overview
Describe project structure, architecture, and technology stack.

## Build and Test Commands
- Build: \`npm run build\`
- Test: \`npm test\`

## Conventions & Rules
- Keep changes minimal and focused.
- Run build and tests before concluding tasks.
`;
    await fs.promises.writeFile(xenideMd, template, 'utf8');
    return true;
  });

  const getTrustUserDataDir = () =>
    process.env.XLAUDE_USER_DATA_DIR || (app && app.getPath ? app.getPath('userData') : process.cwd());

  guardedHandle('workspace:get-trust', getMainWindow, (_, raw) => {
    if (raw !== undefined && raw !== null) throw new Error('Invalid workspace:get-trust payload');
    const active = getActiveWorkspacePath();
    if (!active) return false;
    return isWorkspaceTrusted(getTrustUserDataDir(), active);
  });

  guardedHandle('workspace:set-trust', getMainWindow, async (_, raw) => {
    if (!raw || typeof raw !== 'object' || typeof raw.trusted !== 'boolean') {
      throw new Error('Invalid workspace:set-trust payload');
    }
    const active = getActiveWorkspacePath();
    if (!active) throw new Error('No active workspace');
    if (raw.trusted) {
      const win = getMainWindow();
      const opts = {
        type: 'warning' as const,
        buttons: ['Cancel', 'Trust Workspace'],
        defaultId: 0,
        cancelId: 0,
        title: 'Trust Workspace',
        message: 'Trust this workspace?',
        detail: `Trusting "${active}" enables project-level instructions (XENIDE.md) and workspace skills.`,
      };
      const res = win && !win.isDestroyed()
        ? await dialog.showMessageBox(win, opts)
        : await dialog.showMessageBox(opts);
      if (res.response !== 1) {
        return isWorkspaceTrusted(getTrustUserDataDir(), active);
      }
    }
    setWorkspaceTrusted(getTrustUserDataDir(), active, raw.trusted);
    return isWorkspaceTrusted(getTrustUserDataDir(), active);
  });

  guardedHandle('workspace:list-files', getMainWindow, async (_, raw) => {
    const parsed = WorkspaceListFilesSchema.safeParse(raw);
    if (!parsed.success) {
      throw new Error('Invalid workspace:list-files payload');
    }
    const active = getActiveWorkspacePath();
    if (!active) return [];
    return indexWorkspaceFiles(active, parsed.data?.query, parsed.data?.limit ?? 2500);
  });
}
