// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Md Rashedul Islam

import * as fs from 'fs';
import * as path from 'path';

export interface ActivateWorkspaceDeps {
  getActiveWorkspacePath: () => string | null;
  setActiveWorkspacePath: (p: string | null) => void;
  stopWorkspaceWatcher: () => void;
  startWorkspaceWatcher: (p: string) => void;
  killLastShellProcess?: () => void;
  killAllPtyProcesses: () => void;
  clearPendingApprovals: (reason: string) => void;
  clearSessionAllowedForWorkspace: (p: string) => void;
  isTaskRunning: () => boolean;
  abortCurrentTask?: () => void;
  confirmAbortRunningTask?: (targetPath: string) => Promise<boolean>;
}

export interface ActivateWorkspaceResult {
  activated: boolean;
  workspacePath?: string;
  reason?: string;
}

function canonicalizeExistingDir(targetPath: string): string | null {
  try {
    if (!targetPath || typeof targetPath !== 'string') return null;
    if (!fs.existsSync(targetPath)) return null;
    const st = fs.statSync(targetPath);
    if (!st.isDirectory()) return null;
    return fs.realpathSync.native(targetPath);
  } catch {
    return null;
  }
}

function safeRealpath(p: string): string {
  try {
    return fs.realpathSync.native(p);
  } catch {
    return path.resolve(p);
  }
}

export function createWorkspaceActivator(deps: ActivateWorkspaceDeps) {
  let lockTail: Promise<unknown> = Promise.resolve();

  async function runActivation(targetPath: string): Promise<ActivateWorkspaceResult> {
    const resolved = canonicalizeExistingDir(targetPath);
    if (!resolved) {
      return { activated: false, reason: 'invalid_workspace' };
    }

    if (deps.isTaskRunning()) {
      if (!deps.confirmAbortRunningTask) {
        return { activated: false, reason: 'agent_task_running' };
      }
      const proceed = await deps.confirmAbortRunningTask(resolved);
      if (!proceed) {
        return { activated: false, reason: 'agent_task_running' };
      }
      deps.abortCurrentTask?.();
    }

    const current = deps.getActiveWorkspacePath();

    deps.stopWorkspaceWatcher();
    deps.killLastShellProcess?.();
    deps.killAllPtyProcesses();
    deps.clearPendingApprovals('workspace_changed');

    if (current) {
      deps.clearSessionAllowedForWorkspace(safeRealpath(current));
    }
    deps.clearSessionAllowedForWorkspace(resolved);

    deps.setActiveWorkspacePath(resolved);
    deps.startWorkspaceWatcher(resolved);

    return { activated: true, workspacePath: resolved };
  }

  return function activateWorkspace(targetPath: string): Promise<ActivateWorkspaceResult> {
    const run = lockTail.then(
      () => runActivation(targetPath),
      () => runActivation(targetPath)
    );
    lockTail = run.catch(() => {});
    return run;
  };
}
