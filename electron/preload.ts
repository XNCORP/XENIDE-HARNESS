// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Md Rashedul Islam

import { contextBridge, ipcRenderer } from 'electron';
import {
  AppConfig,
  ToolCallRecord,
  AgentTaskResult,
  ApprovalRequest,
  ChatDeltaPayload,
  ChatStartedPayload,
  ChatApprovalRequestPayload,
  ThreadSummary,
  ThreadData,
  IdeProjectHistory,
  IdeProjectSummary,
  StoragePathsInfo,
  WorkspaceValidationResult,
  UpdateState,
} from './types';

contextBridge.exposeInMainWorld('xlaude', {
  // Config
  getConfig: (): Promise<AppConfig> => ipcRenderer.invoke('config:get'),
  saveConfig: (config: Partial<AppConfig>): Promise<AppConfig> => ipcRenderer.invoke('config:save', config),
  fetchModels: (baseUrl: string, apiKey: string): Promise<string[]> =>
    ipcRenderer.invoke('ai:fetch-models', { baseUrl, apiKey }),

  // Chat
  sendChatMessage: (params: {
    threadId: string;
    messages: Array<{ role: string; content: string }>;
    model?: string;
    effort?: 'balanced' | 'medium' | 'high' | 'ultra';
  }): Promise<{ content: string; reasoning?: string; streamId: string; cutOff?: boolean }> =>
    ipcRenderer.invoke('chat:send', params),

  stopChatMessage: (streamId: string): Promise<boolean> =>
    ipcRenderer.invoke('chat:stop', { streamId }),

  onChatDelta: (callback: (payload: ChatDeltaPayload) => void) => {
    const handler = (_: any, payload: ChatDeltaPayload) => callback(payload);
    ipcRenderer.on('chat:delta', handler);
    return () => ipcRenderer.removeListener('chat:delta', handler);
  },

  onChatStarted: (callback: (payload: ChatStartedPayload) => void) => {
    const handler = (_: any, payload: ChatStartedPayload) => callback(payload);
    ipcRenderer.on('chat:started', handler);
    return () => ipcRenderer.removeListener('chat:started', handler);
  },

  onChatApprovalRequest: (callback: (payload: ChatApprovalRequestPayload) => void) => {
    const handler = (_: any, payload: ChatApprovalRequestPayload) => callback(payload);
    ipcRenderer.on('chat:approval-request', handler);
    return () => ipcRenderer.removeListener('chat:approval-request', handler);
  },

  approveChatAction: (id: string, allow: boolean, remember?: boolean): Promise<boolean> =>
    ipcRenderer.invoke('chat:approve', { id, allow, remember }),

  // Thread Persistence
  listThreads: (): Promise<ThreadSummary[]> => ipcRenderer.invoke('thread:list'),
  getThread: (id: string): Promise<ThreadData | null> => ipcRenderer.invoke('thread:get', { id }),
  saveThread: (thread: ThreadData): Promise<boolean> => ipcRenderer.invoke('thread:save', thread),
  deleteThread: (id: string): Promise<boolean> => ipcRenderer.invoke('thread:delete', { id }),
  exportThreadMarkdown: (title: string, markdown: string): Promise<boolean> =>
    ipcRenderer.invoke('thread:export-markdown', { title, markdown }),

  // IDE History & Project Persistence
  getIdeHistory: (workspacePath?: string): Promise<IdeProjectHistory | null> =>
    ipcRenderer.invoke('ide-history:get', { workspacePath }),
  saveIdeHistory: (payload: {
    workspacePath: string;
    logs?: any[];
    todos?: any[];
    finalStatus?: string | null;
    diffs?: any[];
    prompts?: string[];
  }): Promise<boolean> => ipcRenderer.invoke('ide-history:save', payload),
  clearIdeHistory: (workspacePath: string): Promise<boolean> =>
    ipcRenderer.invoke('ide-history:clear', { workspacePath }),
  listIdeProjects: (): Promise<IdeProjectSummary[]> => ipcRenderer.invoke('ide-history:list'),

  // Storage Location Configuration
  getStoragePaths: (): Promise<StoragePathsInfo> => ipcRenderer.invoke('storage:get-paths'),
  selectStorageDirectory: (): Promise<string | null> => ipcRenderer.invoke('storage:select-directory'),
  setChatStoragePath: (params: { newPath: string; migrate: boolean }): Promise<{ success: boolean; count?: number; error?: string }> =>
    ipcRenderer.invoke('storage:set-chat-path', params),
  setIdeStoragePath: (params: { newPath: string; migrate: boolean }): Promise<{ success: boolean; count?: number; error?: string }> =>
    ipcRenderer.invoke('storage:set-ide-path', params),
  restoreDefaultStoragePath: (params: { target: 'chat' | 'ide' | 'all'; migrate: boolean }): Promise<{ success: boolean; error?: string }> =>
    ipcRenderer.invoke('storage:restore-default', params),

  // Workspace / Filesystem
  selectDirectory: (): Promise<string | null> => ipcRenderer.invoke('workspace:select-directory'),
  getActiveWorkspace: (): Promise<string | null> => ipcRenderer.invoke('workspace:get-active'),
  validateWorkspace: (workspacePath: string): Promise<WorkspaceValidationResult> =>
    ipcRenderer.invoke('workspace:validate', { workspacePath }),
  listDirectory: (dirPath: string): Promise<Array<{ name: string; path: string; isDirectory: boolean; isSecret?: boolean; size?: number }>> =>
    ipcRenderer.invoke('workspace:list-directory', dirPath),
  listWorkspaceFiles: (query?: string, limit?: number): Promise<string[]> =>
    ipcRenderer.invoke('workspace:list-files', { query, limit }),
  readFile: (filePath: string): Promise<string> => ipcRenderer.invoke('workspace:read-file', filePath),
  saveFile: (filePath: string, content: string): Promise<boolean> =>
    ipcRenderer.invoke('workspace:save-file', { filePath, content }),

  createFile: (filePath: string, content?: string): Promise<boolean> =>
    ipcRenderer.invoke('workspace:create-file', { filePath, content }),
  createDirectory: (dirPath: string): Promise<boolean> =>
    ipcRenderer.invoke('workspace:create-directory', { dirPath }),
  renamePath: (oldPath: string, newPath: string): Promise<boolean> =>
    ipcRenderer.invoke('workspace:rename', { oldPath, newPath }),
  deletePath: (targetPath: string): Promise<boolean> =>
    ipcRenderer.invoke('workspace:delete', { targetPath }),
  revealInExplorer: (targetPath: string): Promise<boolean> =>
    ipcRenderer.invoke('workspace:reveal', { targetPath }),

  getXlaudeMd: (): Promise<string | null> => ipcRenderer.invoke('workspace:get-xlaude-md'),
  createXlaudeMd: (): Promise<boolean> => ipcRenderer.invoke('workspace:create-xlaude-md'),
  getWorkspaceTrust: (): Promise<boolean> => ipcRenderer.invoke('workspace:get-trust'),
  setWorkspaceTrust: (trusted: boolean): Promise<boolean> => ipcRenderer.invoke('workspace:set-trust', { trusted }),

  getMcpStatus: () => ipcRenderer.invoke('mcp:get-status'),
  restartMcpServer: (serverName: string) => ipcRenderer.invoke('mcp:restart-server', { serverName }),

  onWorkspaceChanged: (callback: (events: Array<{ event: string; path: string }>) => void) => {
    const handler = (_: any, events: Array<{ event: string; path: string }>) => callback(events);
    ipcRenderer.on('workspace:changed', handler);
    return () => ipcRenderer.removeListener('workspace:changed', handler);
  },

  onWorkspaceOpenExternal: (callback: (workspacePath: string) => void) => {
    const handler = (_: any, workspacePath: string) => callback(workspacePath);
    ipcRenderer.on('workspace:open-external', handler);
    return () => ipcRenderer.removeListener('workspace:open-external', handler);
  },

  // Agent / IDE Mode
  runAgentTask: (params: {
    goal: string;
    workspacePath: string;
    images?: Array<{ name?: string; mimeType?: string; dataUrl: string }>;
    existingHistory?: Array<{ role: string; content: string }>;
    planMode?: boolean;
    effort?: 'balanced' | 'medium' | 'high' | 'ultra';
  }): Promise<AgentTaskResult> => ipcRenderer.invoke('agent:run-task', params),

  stopAgentTask: (): Promise<void> => ipcRenderer.invoke('agent:stop-task'),
  undoAgentTask: (): Promise<{ success: boolean; message: string; restored: string[]; deleted: string[] }> =>
    ipcRenderer.invoke('agent:undo-task'),

  // Skills System
  listSkills: (workspacePath?: string) => ipcRenderer.invoke('skills:list', workspacePath),
  installSkill: (params: { url: string; workspacePath?: string; global?: boolean }) =>
    ipcRenderer.invoke('skills:install', params),
  deleteSkill: (params: { name: string; workspacePath?: string; global?: boolean }) =>
    ipcRenderer.invoke('skills:delete', params),

  // Terminal (node-pty)
  terminalCreate: (params: { id: string; cols?: number; rows?: number }): Promise<{ success: boolean; isFallback?: boolean } | boolean> =>
    ipcRenderer.invoke('terminal:create', params),
  terminalWrite: (params: { id: string; data: string }): Promise<boolean> =>
    ipcRenderer.invoke('terminal:write', params),
  terminalResize: (params: { id: string; cols: number; rows: number }): Promise<boolean> =>
    ipcRenderer.invoke('terminal:resize', params),
  terminalKill: (params: { id: string }): Promise<boolean> =>
    ipcRenderer.invoke('terminal:kill', params),
  terminalAck: (params: { id: string; bytes: number }): void =>
    ipcRenderer.send('terminal:ack', params),

  onTerminalData: (id: string, callback: (data: string) => void) => {
    const channel = `terminal:data:${id}`;
    const handler = (_: any, data: string) => callback(data);
    ipcRenderer.on(channel, handler);
    return () => ipcRenderer.removeListener(channel, handler);
  },

  onTerminalExit: (id: string, callback: (exitCode?: number) => void) => {
    const channel = `terminal:exit:${id}`;
    const handler = (_: any, exitCode?: number) => callback(typeof exitCode === 'number' ? exitCode : 0);
    ipcRenderer.on(channel, handler);
    return () => ipcRenderer.removeListener(channel, handler);
  },

  // A15: New agent session
  newAgentSession: (): Promise<void> => ipcRenderer.invoke('agent:new-session'),

  onAgentDelta: (callback: (delta: string) => void) => {
    const handler = (_: any, delta: string) => callback(delta);
    ipcRenderer.on('agent:delta', handler);
    return () => ipcRenderer.removeListener('agent:delta', handler);
  },

  onAgentToolStart: (callback: (toolCall: ToolCallRecord) => void) => {
    const handler = (_: any, tc: ToolCallRecord) => callback(tc);
    ipcRenderer.on('agent:tool-start', handler);
    return () => ipcRenderer.removeListener('agent:tool-start', handler);
  },

  onAgentToolComplete: (callback: (toolCall: ToolCallRecord) => void) => {
    const handler = (_: any, tc: ToolCallRecord) => callback(tc);
    ipcRenderer.on('agent:tool-complete', handler);
    return () => ipcRenderer.removeListener('agent:tool-complete', handler);
  },

  onAgentApprovalRequest: (callback: (req: ApprovalRequest) => void) => {
    const handler = (_: any, req: ApprovalRequest) => callback(req);
    ipcRenderer.on('agent:approval-request', handler);
    return () => ipcRenderer.removeListener('agent:approval-request', handler);
  },

  approveAgentAction: (id: string, allow: boolean, remember?: boolean): Promise<boolean> =>
    ipcRenderer.invoke('agent:approve', { id, allow, remember }),

  // A11: Cancel shell command
  cancelShellCommand: (): Promise<void> => ipcRenderer.invoke('shell:cancel'),

  // A3: Open external link
  openExternalLink: (url: string): Promise<void> => ipcRenderer.invoke('link:open-external', url),

  // A16: App flush
  onAppFlush: (cb: () => void): (() => void) => {
    const handler = () => cb();
    ipcRenderer.on('app:flush', handler);
    return () => ipcRenderer.removeListener('app:flush', handler);
  },

  flushDone: (): void => {
    ipcRenderer.send('app:flush-done');
  },

  // Window controls
  windowMinimize: (): Promise<void> => ipcRenderer.invoke('window:minimize'),
  windowMaximize: (): Promise<void> => ipcRenderer.invoke('window:maximize'),
  windowClose: (): Promise<void> => ipcRenderer.invoke('window:close'),
  isWindowMaximized: (): Promise<boolean> => ipcRenderer.invoke('window:isMaximized'),
  onWindowMaximizedChange: (cb: (maximized: boolean) => void): (() => void) => {
    const handler = (_: any, isMax: boolean) => cb(isMax);
    ipcRenderer.on('window:maximized-change', handler);
    return () => ipcRenderer.removeListener('window:maximized-change', handler);
  },

  // Native clipboard
  copyToClipboard: (text: string): Promise<boolean> => ipcRenderer.invoke('clipboard:write-text', text),

  // App utilities
  openLogsFolder: (): Promise<boolean> => ipcRenderer.invoke('app:open-logs'),
  openThirdPartyNotices: (): Promise<boolean> => ipcRenderer.invoke('app:open-notices'),

  // Auto-update
  getUpdateState: (): Promise<UpdateState> => ipcRenderer.invoke('update:get-state'),
  checkForUpdates: (): Promise<UpdateState> => ipcRenderer.invoke('update:check'),
  downloadUpdate: (): Promise<boolean> => ipcRenderer.invoke('update:download'),
  cancelUpdateDownload: (): Promise<boolean> => ipcRenderer.invoke('update:cancel-download'),
  installUpdate: (): Promise<boolean> => ipcRenderer.invoke('update:install'),
  openReleasePage: (): Promise<boolean> => ipcRenderer.invoke('update:open-release-page'),
  onUpdateState: (callback: (state: UpdateState) => void): (() => void) => {
    const handler = (_: any, state: UpdateState) => callback(state);
    ipcRenderer.on('update:state', handler);
    return () => ipcRenderer.removeListener('update:state', handler);
  },
});
