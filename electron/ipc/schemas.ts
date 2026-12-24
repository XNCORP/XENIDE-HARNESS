// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Md Rashedul Islam

import { z } from 'zod';

export const ContentPartSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('text'),
    text: z.string(),
  }).strict(),
  z.object({
    type: z.literal('image'),
    mediaType: z.string(),
    data: z.string(),
  }).strict(),
]);

export const ChatMessageContentSchema = z.union([z.string(), z.array(ContentPartSchema)]).nullable();

export const ConfigGetSchema = z.void().or(z.undefined());

export const ConfigSaveSchema = z.object({
  baseUrl: z
    .string()
    .url()
    .refine(
      (val) => {
        try {
          const u = new URL(val);
          return u.protocol === 'http:' || u.protocol === 'https:';
        } catch {
          return false;
        }
      },
      { message: 'baseUrl must parse with http: or https:' }
    )
    .optional(),
  selectedModel: z.string().optional(),
  availableModels: z.array(z.string()).optional(),
  systemPrompt: z.string().optional(),
  temperature: z.number().min(0).max(2).optional(),
  permissionMode: z.enum(['plan', 'ask', 'auto-edit', 'auto-all']).optional(),
  effortMode: z.enum(['balanced', 'medium', 'high', 'ultra']).optional(),
  profileName: z.string().max(50).optional(),
  modelTierFilter: z.enum(['all', 'free', 'paid']).optional(),
  theme: z.enum([
    'system',
    'dark',
    'light',
    'obsidian',
    'graphite',
    'tokyo-night',
    'nord',
    'dracula',
    'catppuccin',
    'emerald',
    'amber',
    'paper',
    'solar-light',
    'frost',
  ]).optional(),
  maxTokens: z.number().int().min(1).max(200000).optional(),
  contextLimit: z.number().int().min(1000).max(1000000).optional(),
  apiKey: z.string().optional(),
  clearApiKey: z.boolean().optional(),
  supportsImages: z.boolean().optional(),
  keepImagesInHistory: z.boolean().optional(),
  serifAssistantText: z.boolean().optional(),
  commandTimeout: z.number().int().min(5).max(900).optional(),
  maxTurns: z.union([z.literal(0), z.number().int().min(5).max(200)]).optional(),
  provider: z.string().optional(),
  chatHistoryPath: z.string().optional(),
  ideHistoryPath: z.string().optional(),
  permissionRules: z.array(z.object({
    id: z.string(),
    tool: z.string(),
    pattern: z.string().optional(),
    action: z.enum(['allow', 'ask', 'deny']),
    description: z.string().optional(),
  })).optional(),
  mcpReadOnlyTools: z.array(z.string()).optional(),
  chatMcpEnabled: z.boolean().optional(),
  chatMcpAccessMode: z.enum(['restricted', 'unrestricted']).optional(),
  chatFileAccessEnabled: z.boolean().optional(),
  chatFileAccessMode: z.enum(['restricted', 'unrestricted']).optional(),
  mcpServers: z.record(z.string(), z.object({
    command: z.string(),
    args: z.array(z.string()).optional(),
    env: z.record(z.string(), z.string()).optional(),
    secretEnv: z.record(z.string(), z.string()).optional(),
    secretEnvMeta: z.record(z.string(), z.object({ hasValue: z.boolean() })).optional(),
    disabled: z.boolean().optional(),
  }).strict()).optional(),
}).strict();

export const McpGetStatusSchema = z.void().or(z.undefined());
export const UpdateVoidSchema = z.void().or(z.undefined());
export const McpRestartServerSchema = z.object({
  serverName: z.string().min(1),
}).strict();

export const SkillInstallSchema = z.object({
  url: z.string().min(1),
  workspacePath: z.string().optional(),
  global: z.boolean().optional(),
}).strict();

export const SkillDeleteSchema = z.object({
  name: z.string().min(1),
  workspacePath: z.string().optional(),
  global: z.boolean().optional(),
}).strict();

export const FetchModelsSchema = z.object({
  baseUrl: z.string().min(1).refine((val) => {
    try {
      const u = new URL(val);
      return u.protocol === 'http:' || u.protocol === 'https:';
    } catch {
      return false;
    }
  }, { message: 'baseUrl must parse with http: or https:' }),
  apiKey: z.string().optional(),
}).strict();

export const ChatMessageSchema = z.object({
  id: z.string().optional(),
  role: z.enum(['user', 'assistant', 'system', 'tool']),
  content: ChatMessageContentSchema,
  timestamp: z.number().optional(),
  tool_calls: z.array(z.any()).optional(),
  tool_call_id: z.string().optional(),
  reasoning: z.string().optional(),
  isStreaming: z.boolean().optional(),
  isStopped: z.boolean().optional(),
  error: z.string().optional(),
}).strict();

export const ChatSendSchema = z.object({
  threadId: z.string().min(1),
  messages: z.array(ChatMessageSchema).min(1).max(5000),
  model: z.string().optional(),
  effort: z.enum(['balanced', 'medium', 'high', 'ultra']).optional(),
}).strict();

export const ChatStopSchema = z.object({
  streamId: z.string().min(1),
}).strict();

export const ThreadListSchema = z.void().or(z.undefined());

export const ThreadGetSchema = z.object({
  id: z.string().min(1),
}).strict();

export const ThreadDeleteSchema = z.object({
  id: z.string().min(1),
}).strict();

export const ThreadSaveSchema = z.object({
  id: z.string().min(1),
  title: z.string().max(500),
  createdAt: z.number().optional(),
  updatedAt: z.number().optional(),
  titleEdited: z.boolean().optional(),
  projectPath: z.string().optional(),
  projectName: z.string().optional(),
  messagesLoaded: z.boolean().optional(),
  messages: z.array(ChatMessageSchema).max(5000),
}).strict();

export const ThreadExportMarkdownSchema = z.object({
  title: z.string(),
  markdown: z.string(),
}).strict();

export const IdeHistoryGetSchema = z.object({
  workspacePath: z.string().optional(),
}).strict().optional();

export const IdeHistorySaveSchema = z.object({
  workspacePath: z.string().min(1),
  logs: z.array(z.record(z.string(), z.any())).max(2000).optional(),
  todos: z.array(z.object({
    task: z.string().max(4000),
    status: z.enum(['pending', 'in_progress', 'completed', 'cancelled']),
  }).passthrough()).max(500).optional(),
  finalStatus: z.string().max(10000).nullable().optional(),
  diffs: z.array(z.object({
    path: z.string(),
    before: z.string(),
    after: z.string(),
    additions: z.number(),
    deletions: z.number(),
  }).passthrough()).max(500).optional(),
  prompts: z.array(z.string().max(50000)).max(500).optional(),
}).strict();

export const IdeHistoryClearSchema = z.object({
  workspacePath: z.string().min(1),
}).strict();

export const StorageSetPathSchema = z.object({
  newPath: z.string().min(1),
  migrate: z.boolean(),
}).strict();

export const StorageRestoreDefaultSchema = z.object({
  target: z.enum(['chat', 'ide', 'all']),
  migrate: z.boolean(),
}).strict();

export const WorkspaceSelectDirectorySchema = z.void().or(z.undefined());
export const WorkspaceGetActiveSchema = z.void().or(z.undefined());
export const WorkspaceValidateSchema = z.object({
  workspacePath: z.string(),
}).strict();
export const WorkspaceListDirectorySchema = z.string().min(1);
export const WorkspaceListFilesSchema = z.object({
  query: z.string().max(200).optional(),
  limit: z.number().int().min(1).max(5000).optional(),
}).strict().optional();
export const WorkspaceReadFileSchema = z.string().min(1);

export const WorkspaceSaveFileSchema = z.object({
  filePath: z.string().min(1),
  content: z.string().max(10 * 1024 * 1024),
}).strict();

export const WorkspaceCreateFileSchema = z.object({
  filePath: z.string().min(1),
  content: z.string().max(10 * 1024 * 1024).optional(),
}).strict();

export const WorkspaceCreateDirectorySchema = z.object({
  dirPath: z.string().min(1),
}).strict();

export const WorkspaceRenameSchema = z.object({
  oldPath: z.string().min(1),
  newPath: z.string().min(1),
}).strict();

export const WorkspaceDeleteSchema = z.object({
  targetPath: z.string().min(1),
}).strict();

export const WorkspaceRevealSchema = z.object({
  targetPath: z.string().min(1),
}).strict();

export const WorkspaceGetXlaudeMdSchema = z.void().or(z.undefined());
export const WorkspaceCreateXlaudeMdSchema = z.void().or(z.undefined());

export const AgentRunTaskSchema = z.object({
  goal: z.string().min(1),
  workspacePath: z.string().min(1),
  images: z.array(z.object({
    name: z.string().optional(),
    mimeType: z.string().optional(),
    dataUrl: z.string().max(15 * 1024 * 1024),
  }).strict()).max(10).optional(),
  existingHistory: z.array(z.object({
    role: z.enum(['user', 'assistant']),
    content: z.union([z.string(), z.array(z.any())]),
  }).strict()).max(200).optional(),
  planMode: z.boolean().optional(),
  effort: z.enum(['balanced', 'medium', 'high', 'ultra']).optional(),
}).strict();

export const AgentStopTaskSchema = z.void().or(z.undefined());
export const AgentUndoTaskSchema = z.void().or(z.undefined());
export const AgentNewSessionSchema = z.void().or(z.undefined());

export const AgentApproveSchema = z.object({
  id: z.string().uuid(),
  allow: z.boolean(),
  remember: z.boolean().optional(),
}).strict();

export const TerminalCreateSchema = z.object({
  id: z.string().regex(/^[a-zA-Z0-9_-]{1,64}$/),
  cols: z.number().int().min(1).max(500).optional(),
  rows: z.number().int().min(1).max(500).optional(),
}).strict();

export const TerminalWriteSchema = z.object({
  id: z.string().regex(/^[a-zA-Z0-9_-]{1,64}$/),
  data: z.string().max(64 * 1024),
}).strict();

export const TerminalResizeSchema = z.object({
  id: z.string().regex(/^[a-zA-Z0-9_-]{1,64}$/),
  cols: z.number().int().min(1).max(500),
  rows: z.number().int().min(1).max(500),
}).strict();

export const TerminalKillSchema = z.object({
  id: z.string().regex(/^[a-zA-Z0-9_-]{1,64}$/),
}).strict();

export const TerminalAckSchema = z.object({
  id: z.string().regex(/^[a-zA-Z0-9_-]{1,64}$/),
  bytes: z.number().int().min(0).max(10 * 1024 * 1024),
}).strict();

export const ShellCancelSchema = z.void().or(z.undefined());
export const LinkOpenExternalSchema = z.string().max(2048);
export const AppFlushDoneSchema = z.void().or(z.undefined());
