import { describe, it, expect, vi, beforeEach } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';
import { contextBridge, ipcRenderer } from 'electron';
import * as schemas from '../../electron/ipc/schemas';
import { MAX_CLIPBOARD_TEXT_LENGTH } from '../../electron/ipc/clipboard';
import {
  buildTerminalCreatePayload,
  buildTerminalWritePayload,
  buildTerminalResizePayload,
  buildTerminalKillPayload,
  buildTerminalAckPayload,
} from '../../src/components/ide/TerminalView';

describe('IPC Contract: every preload invoke/send matches strict main Zod schemas', () => {
  beforeEach(() => {
    vi.resetModules();
    vi.restoreAllMocks();
  });

  it('validates every invoke/send channel in electron/preload.ts against its main schema and rejects extra keys', async () => {
    const preloadPath = path.resolve(__dirname, '../../electron/preload.ts');
    const preloadSrc = fs.readFileSync(preloadPath, 'utf8');

    const discoveredChannels = new Set<string>();
    const invokeRe = /ipcRenderer\.(?:invoke|send)\(\s*['"`]([^'"`]+)['"`]/g;
    let m: RegExpExecArray | null;
    while ((m = invokeRe.exec(preloadSrc)) !== null) {
      discoveredChannels.add(m[1]);
    }

    expect(discoveredChannels.size).toBeGreaterThanOrEqual(45);

    const captured: Array<{ channel: string; args: any[] }> = [];
    let exposedApi: any = null;

    vi.spyOn(ipcRenderer, 'invoke').mockImplementation((async (ch: string, ...args: any[]) => {
      captured.push({ channel: ch, args });
      return {};
    }) as any);
    vi.spyOn(ipcRenderer, 'send').mockImplementation(((ch: string, ...args: any[]) => {
      captured.push({ channel: ch, args });
    }) as any);
    vi.spyOn(contextBridge, 'exposeInMainWorld').mockImplementation((name: string, api: any) => {
      if (name === 'xlaude') exposedApi = api;
    });

    await import('../../electron/preload');
    expect(exposedApi).toBeTruthy();

    // Exact realistic renderer invocations matching component call sites
    await exposedApi.getConfig();
    await exposedApi.saveConfig({ selectedModel: 'gpt-4o', temperature: 0.7 });
    await exposedApi.fetchModels('https://api.openai.com/v1', 'sk-test');
    await exposedApi.sendChatMessage({
      threadId: 'thread-1',
      messages: [{ role: 'user', content: 'hello' }],
      model: 'gpt-4o',
      effort: 'medium',
    });
    await exposedApi.stopChatMessage('stream-1');
    await exposedApi.approveChatAction('11111111-1111-4111-8111-111111111111', true, false);
    await exposedApi.listThreads();
    await exposedApi.getThread('thread-1');
    await exposedApi.saveThread({
      id: 'thread-1',
      title: 'Test Thread',
      createdAt: Date.now(),
      updatedAt: Date.now(),
      messages: [{ id: 'm1', role: 'user', content: 'hi', timestamp: Date.now() }],
    });
    await exposedApi.deleteThread('thread-1');
    await exposedApi.exportThreadMarkdown('Title', '# Hello');
    await exposedApi.getIdeHistory('/mock/ws');
    await exposedApi.saveIdeHistory({
      workspacePath: '/mock/ws',
      logs: [{ id: 'l1', type: 'message', content: 'ok' }],
      todos: [{ task: 't1', status: 'pending' }],
      finalStatus: null,
      diffs: [],
    });
    await exposedApi.clearIdeHistory('/mock/ws');
    await exposedApi.listIdeProjects();
    await exposedApi.getStoragePaths();
    await exposedApi.selectStorageDirectory();
    await exposedApi.setChatStoragePath({ newPath: '/tmp/chat', migrate: false });
    await exposedApi.setIdeStoragePath({ newPath: '/tmp/ide', migrate: false });
    await exposedApi.restoreDefaultStoragePath({ target: 'all', migrate: false });
    await exposedApi.selectDirectory();
    await exposedApi.getActiveWorkspace();
    await exposedApi.validateWorkspace('/mock/ws');
    await exposedApi.listDirectory('/mock/ws');
    await exposedApi.listWorkspaceFiles(undefined, 2500);
    await exposedApi.readFile('/mock/ws/a.ts');
    await exposedApi.saveFile('/mock/ws/a.ts', 'export const x = 1;\n');
    await exposedApi.createFile('/mock/ws/b.ts', '');
    await exposedApi.createDirectory('/mock/ws/sub');
    await exposedApi.renamePath('/mock/ws/b.ts', '/mock/ws/c.ts');
    await exposedApi.deletePath('/mock/ws/c.ts');
    await exposedApi.revealInExplorer('/mock/ws/a.ts');
    await exposedApi.getXlaudeMd();
    await exposedApi.createXlaudeMd();
    await exposedApi.getWorkspaceTrust();
    await exposedApi.setWorkspaceTrust(true);
    await exposedApi.getMcpStatus();
    await exposedApi.restartMcpServer('sqlite');
    await exposedApi.runAgentTask({
      goal: 'inspect repo',
      workspacePath: '/mock/ws',
      planMode: false,
      images: [],
    });
    await exposedApi.stopAgentTask();
    await exposedApi.undoAgentTask();
    await exposedApi.listSkills('/mock/ws');
    await exposedApi.installSkill({ url: 'https://example.com/skill', workspacePath: '/mock/ws', global: false });
    await exposedApi.deleteSkill({ name: 'demo', workspacePath: '/mock/ws', global: false });
    await exposedApi.terminalCreate(buildTerminalCreatePayload('term_1', 80, 24));
    await exposedApi.terminalWrite(buildTerminalWritePayload('term_1', 'echo hello\r'));
    await exposedApi.terminalResize(buildTerminalResizePayload('term_1', 100, 30));
    await exposedApi.terminalKill(buildTerminalKillPayload('term_1'));
    exposedApi.terminalAck(buildTerminalAckPayload('term_1', 128));
    await exposedApi.newAgentSession();
    await exposedApi.approveAgentAction('11111111-1111-4111-8111-111111111111', true, false);
    await exposedApi.cancelShellCommand();
    await exposedApi.openExternalLink('https://example.com');
    exposedApi.flushDone();
    await exposedApi.windowMinimize();
    await exposedApi.windowMaximize();
    await exposedApi.windowClose();
    await exposedApi.isWindowMaximized();
    await exposedApi.getUpdateState();
    await exposedApi.checkForUpdates();
    await exposedApi.downloadUpdate();
    await exposedApi.cancelUpdateDownload();
    await exposedApi.installUpdate();
    await exposedApi.openReleasePage();
    await exposedApi.openLogsFolder();
    await exposedApi.openThirdPartyNotices();
    await exposedApi.copyToClipboard('copied text');

    const schemaByChannel: Record<string, (payload: unknown) => boolean> = {
      'config:get': (p) => schemas.ConfigGetSchema.safeParse(p).success,
      'config:save': (p) => schemas.ConfigSaveSchema.safeParse(p).success,
      'ai:fetch-models': (p) => schemas.FetchModelsSchema.safeParse(p).success,
      'chat:send': (p) => schemas.ChatSendSchema.safeParse(p).success,
      'chat:stop': (p) => schemas.ChatStopSchema.safeParse(p).success,
      'chat:approve': (p) => schemas.AgentApproveSchema.safeParse(p).success,
      'thread:list': (p) => schemas.ThreadListSchema.safeParse(p).success,
      'thread:get': (p) => schemas.ThreadGetSchema.safeParse(p).success,
      'thread:save': (p) => schemas.ThreadSaveSchema.safeParse(p).success,
      'thread:delete': (p) => schemas.ThreadDeleteSchema.safeParse(p).success,
      'thread:export-markdown': (p) => schemas.ThreadExportMarkdownSchema.safeParse(p).success,
      'ide-history:get': (p) => schemas.IdeHistoryGetSchema.safeParse(p).success,
      'ide-history:save': (p) => schemas.IdeHistorySaveSchema.safeParse(p).success,
      'ide-history:clear': (p) => schemas.IdeHistoryClearSchema.safeParse(p).success,
      'ide-history:list': (p) => p === undefined,
      'storage:get-paths': (p) => p === undefined,
      'storage:select-directory': (p) => p === undefined,
      'storage:set-chat-path': (p) => schemas.StorageSetPathSchema.safeParse(p).success,
      'storage:set-ide-path': (p) => schemas.StorageSetPathSchema.safeParse(p).success,
      'storage:restore-default': (p) => schemas.StorageRestoreDefaultSchema.safeParse(p).success,
      'workspace:select-directory': (p) => schemas.WorkspaceSelectDirectorySchema.safeParse(p).success,
      'workspace:get-active': (p) => schemas.WorkspaceGetActiveSchema.safeParse(p).success,
      'workspace:validate': (p) => schemas.WorkspaceValidateSchema.safeParse(p).success,
      'workspace:list-directory': (p) => schemas.WorkspaceListDirectorySchema.safeParse(p).success,
      'workspace:list-files': (p) => schemas.WorkspaceListFilesSchema.safeParse(p).success,
      'workspace:read-file': (p) => schemas.WorkspaceReadFileSchema.safeParse(p).success,
      'workspace:save-file': (p) => schemas.WorkspaceSaveFileSchema.safeParse(p).success,
      'workspace:create-file': (p) => schemas.WorkspaceCreateFileSchema.safeParse(p).success,
      'workspace:create-directory': (p) => schemas.WorkspaceCreateDirectorySchema.safeParse(p).success,
      'workspace:rename': (p) => schemas.WorkspaceRenameSchema.safeParse(p).success,
      'workspace:delete': (p) => schemas.WorkspaceDeleteSchema.safeParse(p).success,
      'workspace:reveal': (p) => schemas.WorkspaceRevealSchema.safeParse(p).success,
      'workspace:get-xlaude-md': (p) => schemas.WorkspaceGetXlaudeMdSchema.safeParse(p).success,
      'workspace:create-xlaude-md': (p) => schemas.WorkspaceCreateXlaudeMdSchema.safeParse(p).success,
      'workspace:get-trust': (p) => p === undefined || p === null,
      'workspace:set-trust': (p) => Boolean(p && typeof p === 'object' && typeof (p as any).trusted === 'boolean'),
      'mcp:get-status': (p) => schemas.McpGetStatusSchema.safeParse(p).success,
      'mcp:restart-server': (p) => schemas.McpRestartServerSchema.safeParse(p).success,
      'agent:run-task': (p) => schemas.AgentRunTaskSchema.safeParse(p).success,
      'agent:stop-task': (p) => schemas.AgentStopTaskSchema.safeParse(p).success,
      'agent:undo-task': (p) => schemas.AgentUndoTaskSchema.safeParse(p).success,
      'skills:list': (p) => p === undefined || p === null || typeof p === 'string',
      'skills:install': (p) => schemas.SkillInstallSchema.safeParse(p).success,
      'skills:delete': (p) => schemas.SkillDeleteSchema.safeParse(p).success,
      'terminal:create': (p) => schemas.TerminalCreateSchema.safeParse(p).success,
      'terminal:write': (p) => schemas.TerminalWriteSchema.safeParse(p).success,
      'terminal:resize': (p) => schemas.TerminalResizeSchema.safeParse(p).success,
      'terminal:kill': (p) => schemas.TerminalKillSchema.safeParse(p).success,
      'terminal:ack': (p) => schemas.TerminalAckSchema.safeParse(p).success,
      'agent:new-session': (p) => schemas.AgentNewSessionSchema.safeParse(p).success,
      'agent:approve': (p) => schemas.AgentApproveSchema.safeParse(p).success,
      'shell:cancel': (p) => schemas.ShellCancelSchema.safeParse(p).success,
      'link:open-external': (p) => schemas.LinkOpenExternalSchema.safeParse(p).success,
      'app:flush-done': (p) => schemas.AppFlushDoneSchema.safeParse(p).success,
      'window:minimize': (p) => p === undefined,
      'window:maximize': (p) => p === undefined,
      'window:close': (p) => p === undefined,
      'window:isMaximized': (p) => p === undefined,
      'app:open-logs': (p) => p === undefined,
      'app:open-notices': (p) => p === undefined,
      'clipboard:write-text': (p) => typeof p === 'string' && p.length <= MAX_CLIPBOARD_TEXT_LENGTH,
      'update:get-state': (p) => schemas.UpdateVoidSchema.safeParse(p).success,
      'update:check': (p) => schemas.UpdateVoidSchema.safeParse(p).success,
      'update:download': (p) => schemas.UpdateVoidSchema.safeParse(p).success,
      'update:cancel-download': (p) => schemas.UpdateVoidSchema.safeParse(p).success,
      'update:install': (p) => schemas.UpdateVoidSchema.safeParse(p).success,
      'update:open-release-page': (p) => schemas.UpdateVoidSchema.safeParse(p).success,
    };

    // Every channel in preload.ts MUST be present in schemaByChannel and captured
    for (const ch of discoveredChannels) {
      expect(schemaByChannel[ch], `Missing contract validator for preload channel "${ch}"`).toBeTypeOf('function');
      const call = captured.find((c) => c.channel === ch);
      expect(call, `Preload channel "${ch}" was not exercised in contract test`).toBeDefined();
      const valid = schemaByChannel[ch](call!.args[0]);
      expect(valid, `Preload payload for "${ch}" failed strict schema: ${JSON.stringify(call!.args[0])}`).toBe(true);
    }

    // Extra keys on .strict() schemas MUST fail
    expect(schemas.TerminalCreateSchema.safeParse({ id: 'term_1', cols: 80, rows: 24, cwd: '/mock/ws' }).success).toBe(false);
    expect(schemas.TerminalWriteSchema.safeParse({ id: 'term_1', data: 'ls', extra: 1 }).success).toBe(false);
    expect(schemas.ConfigSaveSchema.safeParse({ selectedModel: 'gpt-4o', evilExtra: true }).success).toBe(false);
    expect(schemas.AgentRunTaskSchema.safeParse({ goal: 'x', workspacePath: '/ws', unexpected: 1 }).success).toBe(false);
  });
});
