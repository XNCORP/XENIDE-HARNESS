// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Md Rashedul Islam

export * from '../shared/types';
import type {
  AppConfig,
  ContentPart,
  McpServerStatus,
  ThreadSummary,
  ThreadData,
  FileItem,
  ChatDeltaPayload,
  ChatStartedPayload,
  ChatApprovalRequestPayload,
  AgentTaskResult,
  ToolCallRecord,
  ApprovalRequest,
  SkillItem,
  IdeProjectHistory,
  IdeProjectSummary,
  StoragePathsInfo,
  WorkspaceValidationResult,
  UpdateState,
} from '../shared/types';

export interface WindowXlaude {
  getConfig: () => Promise<AppConfig>;
  saveConfig: (config: Partial<AppConfig> & { clearApiKey?: boolean }) => Promise<AppConfig>;
  fetchModels: (baseUrl: string, apiKey: string) => Promise<string[]>;

  sendChatMessage: (params: {
    threadId: string;
    messages: Array<{ role: string; content: string | ContentPart[] }>;
    model?: string;
    effort?: 'balanced' | 'medium' | 'high' | 'ultra';
  }) => Promise<{ content: string; reasoning?: string; streamId: string; cutOff?: boolean }>;
  stopChatMessage: (streamId: string) => Promise<boolean>;
  onChatDelta: (callback: (payload: ChatDeltaPayload) => void) => () => void;
  onChatStarted: (callback: (payload: ChatStartedPayload) => void) => () => void;
  onChatApprovalRequest: (callback: (payload: ChatApprovalRequestPayload) => void) => () => void;
  approveChatAction: (id: string, allow: boolean, remember?: boolean) => Promise<boolean>;

  listThreads: () => Promise<ThreadSummary[]>;
  getThread: (id: string) => Promise<ThreadData | null>;
  saveThread: (thread: ThreadData) => Promise<boolean>;
  deleteThread: (id: string) => Promise<boolean>;
  exportThreadMarkdown: (title: string, markdown: string) => Promise<boolean>;

  getIdeHistory: (workspacePath?: string) => Promise<IdeProjectHistory | null>;
  saveIdeHistory: (payload: {
    workspacePath: string;
    logs?: any[];
    todos?: any[];
    finalStatus?: string | null;
    diffs?: any[];
    prompts?: string[];
  }) => Promise<boolean>;
  clearIdeHistory: (workspacePath: string) => Promise<boolean>;
  listIdeProjects: () => Promise<IdeProjectSummary[]>;

  getStoragePaths: () => Promise<StoragePathsInfo>;
  selectStorageDirectory: () => Promise<string | null>;
  setChatStoragePath: (params: { newPath: string; migrate: boolean }) => Promise<{ success: boolean; count?: number; error?: string }>;
  setIdeStoragePath: (params: { newPath: string; migrate: boolean }) => Promise<{ success: boolean; count?: number; error?: string }>;
  restoreDefaultStoragePath: (params: { target: 'chat' | 'ide' | 'all'; migrate: boolean }) => Promise<{ success: boolean; error?: string }>;

  selectDirectory: () => Promise<string | null>;
  getActiveWorkspace: () => Promise<string | null>;
  validateWorkspace: (workspacePath: string) => Promise<WorkspaceValidationResult>;
  listDirectory: (dirPath: string) => Promise<FileItem[]>;
  listWorkspaceFiles?: (query?: string, limit?: number) => Promise<string[]>;
  readFile: (filePath: string) => Promise<string>;
  saveFile: (filePath: string, content: string) => Promise<boolean>;

  createFile: (filePath: string, content?: string) => Promise<boolean>;
  createDirectory: (dirPath: string) => Promise<boolean>;
  renamePath: (oldPath: string, newPath: string) => Promise<boolean>;
  deletePath: (targetPath: string) => Promise<boolean>;
  revealInExplorer: (targetPath: string) => Promise<boolean>;

  getXlaudeMd: () => Promise<string | null>;
  createXlaudeMd: () => Promise<boolean>;
  getWorkspaceTrust?: () => Promise<boolean>;
  setWorkspaceTrust?: (trusted: boolean) => Promise<boolean>;

  getMcpStatus: () => Promise<Record<string, McpServerStatus>>;
  restartMcpServer: (serverName: string) => Promise<boolean>;

  onWorkspaceChanged: (callback: (events: Array<{ event: string; path: string }>) => void) => () => void;
  onWorkspaceOpenExternal?: (callback: (workspacePath: string) => void) => () => void;

  runAgentTask: (params: {
    goal: string;
    workspacePath: string;
    images?: Array<{ name?: string; mimeType?: string; dataUrl: string }>;
    existingHistory?: Array<{ role: string; content: string }>;
    planMode?: boolean;
    effort?: 'balanced' | 'medium' | 'high' | 'ultra';
  }) => Promise<AgentTaskResult>;
  stopAgentTask: () => Promise<void>;
  undoAgentTask: () => Promise<{ success: boolean; message: string; restored: string[]; deleted: string[] }>;

  terminalCreate: (params: { id: string; cols?: number; rows?: number }) => Promise<{ success: boolean; isFallback?: boolean; attached?: boolean; error?: string } | boolean>;
  terminalWrite: (params: { id: string; data: string }) => Promise<boolean>;
  terminalResize: (params: { id: string; cols: number; rows: number }) => Promise<boolean>;
  terminalKill: (params: { id: string }) => Promise<boolean>;
  terminalAck?: (params: { id: string; bytes: number }) => void;
  onTerminalData: (id: string, callback: (data: string) => void) => () => void;
  onTerminalExit: (id: string, callback: (exitCode?: number) => void) => () => void;
  onAgentDelta: (callback: (delta: string) => void) => () => void;
  onAgentToolStart: (callback: (toolCall: ToolCallRecord) => void) => () => void;
  onAgentToolComplete: (callback: (toolCall: ToolCallRecord) => void) => () => void;
  onAgentApprovalRequest: (callback: (req: ApprovalRequest) => void) => () => void;
  approveAgentAction: (id: string, allow: boolean, remember?: boolean) => Promise<boolean>;

  cancelShellCommand: () => Promise<void>;

  newAgentSession: () => Promise<void>;

  openExternalLink: (url: string) => Promise<void>;

  listSkills: (workspacePath?: string) => Promise<SkillItem[]>;
  installSkill: (params: { url: string; workspacePath?: string; global?: boolean }) => Promise<{ success: boolean; installedSkills: string[]; message: string }>;
  deleteSkill: (params: { name: string; workspacePath?: string; global?: boolean }) => Promise<boolean>;

  onAppFlush: (cb: () => void) => () => void;
  flushDone: () => void;

  windowMinimize: () => Promise<void>;
  windowMaximize: () => Promise<void>;
  windowClose: () => Promise<void>;
  isWindowMaximized: () => Promise<boolean>;
  onWindowMaximizedChange: (cb: (maximized: boolean) => void) => () => void;

  copyToClipboard: (text: string) => Promise<boolean>;
  openLogsFolder?: () => Promise<boolean>;
  openThirdPartyNotices?: () => Promise<boolean>;

  // Auto-update
  getUpdateState: () => Promise<UpdateState>;
  checkForUpdates: () => Promise<UpdateState>;
  downloadUpdate: () => Promise<boolean>;
  cancelUpdateDownload: () => Promise<boolean>;
  installUpdate: () => Promise<boolean>;
  openReleasePage: () => Promise<boolean>;
  onUpdateState: (cb: (state: UpdateState) => void) => () => void;
}

declare global {
  interface Window {
    xlaude: WindowXlaude;
  }
}
