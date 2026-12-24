// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Md Rashedul Islam

export type PermissionMode = 'plan' | 'ask' | 'auto-edit' | 'auto-all';
export type EffortMode = 'balanced' | 'medium' | 'high' | 'ultra';
export type ModelTierFilter = 'all' | 'free' | 'paid';
export type ThemeId =
  | 'system'
  | 'dark'
  | 'light'
  | 'obsidian'
  | 'graphite'
  | 'tokyo-night'
  | 'nord'
  | 'dracula'
  | 'catppuccin'
  | 'emerald'
  | 'amber'
  | 'paper'
  | 'solar-light'
  | 'frost';

export interface SkillItem {
  name: string;
  description: string;
  path: string;
  scope: 'workspace' | 'global';
  content?: string;
}

export interface ApprovalPreview {
  path?: string;
  target?: string;
  replacement?: string;
  newContent?: string;
  oldContent?: string | null;
  isBinary?: boolean;
  fileSize?: number;
  command?: string;
  cwd?: string;
  edits?: Array<{ path: string; target: string; replacement: string }>;
  url?: string;
  global?: boolean;
}

export interface McpServerStatus {
  status: 'connecting' | 'ready' | 'error' | 'disabled';
  error?: string;
  toolCount: number;
  stderr: string[];
}

export interface McpServerConfig {
  command: string;
  args?: string[];
  env?: Record<string, string>;
  secretEnv?: Record<string, string>;
  secretEnvMeta?: Record<string, { hasValue: boolean }>;
  disabled?: boolean;
}

export interface ApprovalRequest {
  id: string;
  tool: string;
  preview?: ApprovalPreview;
  reason?: string;
  isSecret?: boolean;
  isCompound?: boolean;
  isMcp?: boolean;
  isOutside?: boolean;
  serverName?: string;
}

export interface AppConfig {
  baseUrl: string;
  apiKey: string;
  selectedModel: string;
  availableModels: string[];
  systemPrompt?: string;
  temperature?: number;
  hasApiKey?: boolean;
  permissionMode?: PermissionMode;
  effortMode?: EffortMode;
  maxTokens?: number;
  contextLimit?: number;
  safeStorageAvailable?: boolean;
  supportsImages?: boolean;
  commandTimeout?: number;
  maxTurns?: number;
  provider?: string;
  mcpServers?: Record<string, McpServerConfig>;
  keepImagesInHistory?: boolean;
  serifAssistantText?: boolean;
  profileName?: string;
  defaultProfileName?: string;
  modelTierFilter?: ModelTierFilter;
  theme?: ThemeId;
  chatHistoryPath?: string;
  ideHistoryPath?: string;
  permissionRules?: any[];
  mcpReadOnlyTools?: string[];
  chatMcpEnabled?: boolean;
  chatMcpAccessMode?: 'restricted' | 'unrestricted';
  chatFileAccessEnabled?: boolean;
  chatFileAccessMode?: 'restricted' | 'unrestricted';
  configWarnings?: string[];
  hasDroppedPermissionRules?: boolean;
}

export interface FileDiffItem {
  path: string;
  before: string;
  after: string;
  additions: number;
  deletions: number;
}

export interface TodoItem {
  task: string;
  status: 'pending' | 'in_progress' | 'completed' | 'cancelled';
}

export interface AgentTaskResult {
  text: string;
  reason: 'done' | 'max_turns' | 'aborted' | 'error';
  error?: string;
  messages?: any[];
  diffs?: FileDiffItem[];
  todos?: TodoItem[];
  loadedInstructionFiles?: string[];
  instructionNotices?: string[];
}

export interface ChatDeltaPayload {
  streamId: string;
  threadId: string;
  delta: string;
  kind: 'content' | 'reasoning';
}

export interface ChatStartedPayload {
  threadId: string;
  streamId: string;
}

export interface ThreadSummary {
  id: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  titleEdited?: boolean;
  projectPath?: string;
  projectName?: string;
}

export interface ToolCallRecord {
  id: string;
  name: string;
  tool?: string;
  input: Record<string, any>;
  output?: string;
  status: 'running' | 'done' | 'error' | 'success' | 'denied';
  durationMs?: number;
  isMcp?: boolean;
  serverName?: string;
}

export type ContentPart =
  | { type: 'text'; text: string }
  | { type: 'image'; mediaType: string; data: string };

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant' | 'system';
  content: string | ContentPart[];
  timestamp: number;
  reasoning?: string;
  isStreaming?: boolean;
  isStopped?: boolean;
  error?: string;
  cutOff?: boolean;
  toolCalls?: ToolCallRecord[];
  attachments?: Array<{
    name: string;
    type: 'image' | 'text';
    data: string;
    size: number;
  }>;
}

export interface ThreadData {
  id: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  titleEdited?: boolean;
  projectPath?: string;
  projectName?: string;
  messages: ChatMessage[];
}

export interface IdeProjectSummary {
  projectId: string;
  projectPath: string;
  projectName: string;
  updatedAt: number;
  createdAt?: number;
  taskCount?: number;
  todoCount?: number;
}

export interface IdeProjectHistory {
  projectId: string;
  projectPath: string;
  projectName: string;
  createdAt: number;
  updatedAt: number;
  logs: any[];
  todos: TodoItem[];
  finalStatus: string | null;
  diffs?: FileDiffItem[];
  sessionMessages?: any[];
  prompts?: string[];
}

export interface StoragePathsInfo {
  chatHistoryPath: string;
  defaultChatHistoryPath: string;
  ideHistoryPath: string;
  defaultIdeHistoryPath: string;
  chatThreadsCount?: number;
  ideProjectsCount?: number;
}

export interface FileItem {
  name: string;
  path: string;
  isDirectory: boolean;
  isSecret?: boolean;
  size?: number;
}

export type WorkspaceValidationStatus =
  | 'ok'
  | 'missing'
  | 'inaccessible'
  | 'not_directory'
  | 'invalid';

export interface WorkspaceValidationResult {
  valid: boolean;
  status: WorkspaceValidationStatus;
  resolvedPath?: string;
  message?: string;
}

export interface RunCommandResult {
  stdout: string;
  stderr: string;
  exitCode: number;
}

export interface AgentTaskRequest {
  taskId: string;
  workspacePath: string;
  goal: string;
  model: string;
}

export type UpdateStatus =
  | 'idle'
  | 'checking'
  | 'available'
  | 'not-available'
  | 'downloading'
  | 'downloaded'
  | 'error';

export interface UpdateProgressInfo {
  percent: number;
  transferred: number;
  total: number;
  bytesPerSecond: number;
}

export interface ChatApprovalRequestPayload {
  threadId: string;
  streamId: string;
  request: ApprovalRequest;
}

export interface UpdateState {
  status: UpdateStatus;
  currentVersion: string;
  availableVersion: string | null;
  releaseNotes: string | null;
  releaseDate: string | null;
  progress: UpdateProgressInfo | null;
  error: string | null;
  isPortable: boolean;
  isPackaged: boolean;
  isManualCheck: boolean;
  activeWorkRunning?: boolean;
}
