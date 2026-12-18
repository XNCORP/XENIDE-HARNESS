// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Md Rashedul Islam

import { BrowserWindow, dialog } from 'electron';
import { guardedHandle } from './senderGuard';
import * as fs from 'fs';
import { ConfigManager } from '../services/configManager';
import { CheckpointManager } from '../agent/checkpointManager';
import { McpManager } from '../mcp/mcpManager';
import { IdeHistoryManager } from '../services/ideHistoryManager';
import { AgentEngine, pathsEqual, repairToolCallHistory } from '../agent/agentEngine';
import { ApprovalManager } from '../agent/approvalManager';
import { ApprovalRequest, ChatMessagePayload } from '../types';
import {
  AgentRunTaskSchema,
  AgentApproveSchema,
  AgentStopTaskSchema,
  AgentUndoTaskSchema,
  AgentNewSessionSchema,
} from './schemas';

export class AgentIpcManager {
  private approvalManager = new ApprovalManager();
  private sessionAllowedByWorkspace = new Map<string, Set<string>>();
  private sessionConfirmedAutoAll = new Set<string>();
  private agentSessions = new Map<string, ChatMessagePayload[]>();
  private currentAgentEngine: AgentEngine | null = null;

  public clearPendingApprovals(reason = 'aborted') {
    this.approvalManager.abortAll(reason);
  }

  public clearSessionAllowedForWorkspace(workspacePath: string) {
    for (const key of Array.from(this.sessionAllowedByWorkspace.keys())) {
      if (pathsEqual(key, workspacePath)) {
        this.sessionAllowedByWorkspace.delete(key);
      }
    }
    try {
      const real = fs.realpathSync.native(workspacePath);
      for (const key of Array.from(this.sessionAllowedByWorkspace.keys())) {
        try {
          if (pathsEqual(fs.realpathSync.native(key), real)) {
            this.sessionAllowedByWorkspace.delete(key);
          }
        } catch {}
      }
    } catch {}
  }

  public abortCurrentEngine() {
    if (this.currentAgentEngine) {
      this.currentAgentEngine.abort();
      this.currentAgentEngine = null;
    }
  }

  public isTaskRunning(): boolean {
    return this.currentAgentEngine !== null;
  }

  public confirmAutoAllForWorkspace(workspacePath: string | null): void {
    if (!workspacePath) return;
    this.sessionConfirmedAutoAll.add(workspacePath);
    try {
      this.sessionConfirmedAutoAll.add(fs.realpathSync.native(workspacePath));
    } catch {}
  }

  public registerIpc(options: {
    configManager: ConfigManager;
    checkpointManager: CheckpointManager;
    ideHistoryManager?: IdeHistoryManager;
    getMcpManager: () => McpManager | null;
    getActiveWorkspacePath: () => string | null;
    getMainWindow: () => BrowserWindow | null;
  }) {
    const {
      configManager,
      checkpointManager,
      ideHistoryManager,
      getMcpManager,
      getActiveWorkspacePath,
      getMainWindow,
    } = options;

    guardedHandle('agent:run-task', getMainWindow, async (event, raw) => {
      const parsed = AgentRunTaskSchema.safeParse(raw);
      if (!parsed.success) {
        throw new Error('Invalid agent:run-task payload');
      }
      const { goal, workspacePath, existingHistory, planMode, images, effort } = parsed.data;

      const config = configManager.getPublic();
      const rawApiKey = configManager.getRawApiKey();
      if (!config.baseUrl) {
        throw new Error('Base URL is not configured. Please configure your custom API in Settings.');
      }
      if (!config.selectedModel) {
        throw new Error('No model selected. Please select a model in Settings.');
      }

      const activeWorkspacePath = getActiveWorkspacePath();
      if (!activeWorkspacePath) {
        throw new Error('Access denied: no active workspace selected.');
      }

      let realRequested: string;
      try {
        realRequested = fs.realpathSync.native(workspacePath);
      } catch {
        throw new Error('Workspace path does not exist.');
      }
      const realActive = fs.realpathSync.native(activeWorkspacePath);
      if (!pathsEqual(realRequested, realActive)) {
        throw new Error('Access denied: workspacePath does not equal active workspace.');
      }

      // Validate payload size cap 200KB
      let history: Array<{ role: string; content: string | any[] }> = [];
      if (existingHistory != null) {
        const histSize = JSON.stringify(existingHistory).length;
        if (histSize > 204800) {
          throw new Error('existingHistory payload exceeds 200KB');
        }
        history = existingHistory;
      }

      // Fix 11: verify config integrity before running task (UI confirmation modal handles user consent)
      const integrity = configManager.verifyConfigIntegrity();
      if (integrity.tampered) {
        const win = getMainWindow();
        if (win && !win.isDestroyed()) {
          event.sender.send('agent:delta', `\n[Security Alert]: ${integrity.message}\n\n`);
        }
      }

      if (config.permissionMode === 'auto-all') {
        this.sessionConfirmedAutoAll.add(activeWorkspacePath);
      }

      this.clearPendingApprovals('new_task_started');

      if (this.currentAgentEngine) {
        this.currentAgentEngine.abort();
      }

      // Prepend stored session messages (load from persistent IdeHistoryManager if not in memory)
      let sessionMsgs = this.agentSessions.get(activeWorkspacePath);
      if (!sessionMsgs && ideHistoryManager) {
        try {
          const persisted = await ideHistoryManager.getHistory(activeWorkspacePath);
          if (persisted?.sessionMessages && Array.isArray(persisted.sessionMessages)) {
            sessionMsgs = repairToolCallHistory(persisted.sessionMessages);
            this.agentSessions.set(activeWorkspacePath, sessionMsgs);
          }
        } catch { }
      }
      if (!sessionMsgs) sessionMsgs = [];
      const combinedHistory = repairToolCallHistory([...sessionMsgs, ...history]);

      const engineConfig = {
        ...config,
        apiKey: rawApiKey,
        ...(effort ? { effortMode: effort } : {}),
      };

      const mcp = getMcpManager() || undefined;
      const thisEngine = new AgentEngine(realActive, engineConfig, checkpointManager, mcp);
      this.currentAgentEngine = thisEngine;

      try {
        const finalResult = await thisEngine.runTask({
          goal,
          images,
          existingHistory: combinedHistory,
          planMode: Boolean(planMode),
          onMessageUpdate: (msg) => {
            const win = getMainWindow();
            if (win && !win.isDestroyed() && !event.sender.isDestroyed()) {
              event.sender.send('agent:delta', msg);
            }
          },
          onToolCallStart: (tc) => {
            const win = getMainWindow();
            if (win && !win.isDestroyed() && !event.sender.isDestroyed()) {
              event.sender.send('agent:tool-start', tc);
            }
          },
          onToolCallComplete: (tc) => {
            const win = getMainWindow();
            if (win && !win.isDestroyed() && !event.sender.isDestroyed()) {
              event.sender.send('agent:tool-complete', tc);
            }
          },
          getPermissionMode: () => {
            return configManager.getPublic().permissionMode || 'ask';
          },
          isToolAllowed: (tool: string) => {
            const allowed = this.sessionAllowedByWorkspace.get(activeWorkspacePath);
            return allowed ? allowed.has(tool) : false;
          },
          rememberToolAllowed: (tool: string) => {
            let allowed = this.sessionAllowedByWorkspace.get(activeWorkspacePath);
            if (!allowed) {
              allowed = new Set();
              this.sessionAllowedByWorkspace.set(activeWorkspacePath, allowed);
            }
            allowed.add(tool);
          },
          requestApproval: (req) => {
            const win = getMainWindow();
            if (!win || win.isDestroyed()) {
              throw new Error('Window closed or unavailable');
            }
            return this.approvalManager.enqueueRequest(
              {
                ...req,
                workspace: activeWorkspacePath,
              },
              (rendererPayload: ApprovalRequest) => {
                const w = getMainWindow();
                if (w && !w.isDestroyed()) {
                  w.webContents.send('agent:approval-request', rendererPayload);
                }
              }
            );
          },
        });

        if (finalResult.messages && activeWorkspacePath) {
          this.agentSessions.set(activeWorkspacePath, finalResult.messages);
          if (ideHistoryManager) {
            try {
              await ideHistoryManager.saveSessionMessages(
                activeWorkspacePath,
                finalResult.messages,
                finalResult.todos,
                finalResult.diffs,
                finalResult.text,
              );
            } catch (saveErr) {
              console.warn('AgentIpcManager: error persisting session messages:', saveErr);
            }
          }
        }

        return finalResult;
      } finally {
        if (this.currentAgentEngine === thisEngine) {
          this.clearPendingApprovals('task_ended');
          this.currentAgentEngine = null;
        }
      }
    });

    guardedHandle('agent:stop-task', getMainWindow, async (_, raw) => {
      const parsed = AgentStopTaskSchema.safeParse(raw);
      if (!parsed.success) {
        throw new Error('Invalid agent:stop-task payload');
      }
      this.clearPendingApprovals('aborted');
      if (this.currentAgentEngine) {
        this.currentAgentEngine.abort();
        this.currentAgentEngine = null;
      }
    });

    guardedHandle('agent:undo-task', getMainWindow, async (_, raw) => {
      const parsed = AgentUndoTaskSchema.safeParse(raw);
      if (!parsed.success) {
        throw new Error('Invalid agent:undo-task payload');
      }
      if (this.isTaskRunning()) {
        throw new Error('Cannot undo while an agent task is running.');
      }
      const activeWorkspacePath = getActiveWorkspacePath();
      if (!activeWorkspacePath) {
        throw new Error('Access denied: no active workspace selected.');
      }
      const res = checkpointManager.undoLastTask(activeWorkspacePath);
      if (res.needsConfirmation) {
        const win = getMainWindow();
        const opts: Electron.MessageBoxOptions = {
          type: 'warning',
          title: 'Confirm Undo (File Edits Only)',
          message: 'Overwrite edits made after the agent finished?',
          detail: `${res.message}\nNote: Undo restores file edits only and does not revert shell commands.`,
          buttons: ['Overwrite & Undo', 'Cancel'],
          defaultId: 1,
          cancelId: 1,
        };
        const dlgRes = win && !win.isDestroyed()
          ? await dialog.showMessageBox(win, opts)
          : await dialog.showMessageBox(opts);
        if (dlgRes.response !== 0) {
          return { success: false, message: 'Undo cancelled by user.', restored: [], deleted: [] };
        }
        return checkpointManager.undoLastTask(activeWorkspacePath, { force: true });
      }
      return res;
    });

    guardedHandle('agent:new-session', getMainWindow, async (_, raw) => {
      const parsed = AgentNewSessionSchema.safeParse(raw);
      if (!parsed.success) {
        throw new Error('Invalid agent:new-session payload');
      }
      const activeWorkspacePath = getActiveWorkspacePath();
      if (activeWorkspacePath) {
        this.agentSessions.delete(activeWorkspacePath);
        if (ideHistoryManager) {
          try {
            await ideHistoryManager.clearSessionMessages(activeWorkspacePath);
          } catch { }
        }
      }
    });

    guardedHandle('agent:approve', getMainWindow, async (_, raw) => {
      const parsed = AgentApproveSchema.safeParse(raw);
      if (!parsed.success) {
        throw new Error('Invalid agent:approve payload');
      }
      const payload = parsed.data;
      if (!this.currentAgentEngine) {
        throw new Error('No active agent task');
      }
      const result = await this.approvalManager.handleApprovalResponse(payload);
      return result.allow;
    });
  }
}
