// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Md Rashedul Islam

import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach, vi } from 'vitest';
import * as http from 'http';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { ipcMain } from 'electron';
import { ConfigManager } from '../../electron/services/configManager';
import { ConfigSaveSchema } from '../../electron/ipc/schemas';
import { ChatStreamManager } from '../../electron/ipc/chat';

describe('Chat MCP permission mode (restricted vs unrestricted)', () => {
  describe('ConfigManager & schema & tamper protection', () => {
    let tmpDir: string;

    beforeEach(() => {
      tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'xenide-chat-mcp-cfg-'));
    });

    afterEach(() => {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    });

    it('defaults chatMcpAccessMode to restricted, persists unrestricted, and validates schema', () => {
      const cm = new ConfigManager(tmpDir);
      expect(cm.getPublic().chatMcpAccessMode).toBe('restricted');

      cm.save({ chatMcpAccessMode: 'unrestricted' });
      const cm2 = new ConfigManager(tmpDir);
      expect(cm2.getPublic().chatMcpAccessMode).toBe('unrestricted');

      expect(ConfigSaveSchema.safeParse({ chatMcpAccessMode: 'restricted' }).success).toBe(true);
      expect(ConfigSaveSchema.safeParse({ chatMcpAccessMode: 'unrestricted' }).success).toBe(true);
      expect(ConfigSaveSchema.safeParse({ chatMcpAccessMode: 'invalid' }).success).toBe(false);
    });

    it('keeps existing signed configs valid when chatMcpAccessMode is omitted/restricted', () => {
      const cm = new ConfigManager(tmpDir);
      cm.save({ baseUrl: 'https://openrouter.ai/api/v1' });

      const configPath = path.join(tmpDir, 'xlaude_config.json');
      const stored = JSON.parse(fs.readFileSync(configPath, 'utf8'));
      delete stored.chatMcpAccessMode;
      fs.writeFileSync(configPath, JSON.stringify(stored, null, 2), 'utf8');

      const cm2 = new ConfigManager(tmpDir);
      expect(cm2.hasPendingSecurityConfirmation()).toBe(false);
      expect(cm2.getPublic().chatMcpAccessMode).toBe('restricted');
    });

    it('resets tampered chatMcpAccessMode=unrestricted to restricted and restores on confirmation', async () => {
      const cm = new ConfigManager(tmpDir);
      cm.save({ baseUrl: 'https://openrouter.ai/api/v1', chatMcpAccessMode: 'restricted' });

      const configPath = path.join(tmpDir, 'xlaude_config.json');
      const stored = JSON.parse(fs.readFileSync(configPath, 'utf8'));
      stored.chatMcpAccessMode = 'unrestricted';
      fs.writeFileSync(configPath, JSON.stringify(stored, null, 2), 'utf8');

      const cm2 = new ConfigManager(tmpDir);
      expect(cm2.hasPendingSecurityConfirmation()).toBe(true);
      expect(cm2.getPublic().chatMcpAccessMode).toBe('restricted');
      expect(cm2.getPendingSecuritySummary()).toContain('Chat MCP Permission: unrestricted');

      await cm2.confirmLoadedSecurityConfig(true);
      expect(cm2.getPublic().chatMcpAccessMode).toBe('unrestricted');
    });
  });

  describe('ChatStreamManager MCP approval & deny enforcement', () => {
    let server: http.Server;
    let serverUrl: string;
    let userDataDir: string;
    let configManager: ConfigManager;
    let chatStreamManager: ChatStreamManager;
    const registeredHandlers: Record<string, (...args: any[]) => any> = {};
    let responseIndex = 0;

    const sendSseToolCall = (res: http.ServerResponse, id: string, name: string, argsObj: any) => {
      res.writeHead(200, { 'Content-Type': 'text/event-stream' });
      res.write(`data: ${JSON.stringify({
        choices: [{ delta: { tool_calls: [{ index: 0, id, function: { name, arguments: JSON.stringify(argsObj) } }] } }],
      })}\n\n`);
      res.write(`data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: 'tool_calls' }] })}\n\n`);
      res.write('data: [DONE]\n\n');
      res.end();
    };

    const sendSseText = (res: http.ServerResponse, text: string) => {
      res.writeHead(200, { 'Content-Type': 'text/event-stream' });
      res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: text } }] })}\n\n`);
      res.write(`data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: 'stop' }] })}\n\n`);
      res.write('data: [DONE]\n\n');
      res.end();
    };

    beforeAll(async () => {
      (ipcMain.handle as any).mockImplementation((channel: string, handler: any) => {
        registeredHandlers[channel] = handler;
      });

      server = http.createServer((req, res) => {
        let raw = '';
        req.on('data', (c) => (raw += c));
        req.on('end', () => {
          responseIndex++;
          if (responseIndex % 2 === 1) {
            sendSseToolCall(res, `tc_${responseIndex}`, 'mcp__demo__read_data', { key: 'abc', path: 'secret.txt' });
          } else {
            sendSseText(res, 'Done.');
          }
        });
      });

      await new Promise<void>((resolve) => {
        server.listen(0, '127.0.0.1', () => {
          const addr = server.address() as any;
          serverUrl = `http://127.0.0.1:${addr.port}/v1`;
          resolve();
        });
      });
    });

    afterAll(async () => {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    });

    beforeEach(() => {
      responseIndex = 0;
      userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'xenide-chat-mcp-e2e-'));
      configManager = new ConfigManager(userDataDir);
      chatStreamManager = new ChatStreamManager();
    });

    afterEach(() => {
      chatStreamManager.killAllChatStreams();
      fs.rmSync(userDataDir, { recursive: true, force: true });
    });

    const createMockMcp = () => {
      const callTool = vi.fn(async () => 'mcp-result-ok');
      const mcp = {
        getOpenAiTools: () => [
          {
            type: 'function',
            function: {
              name: 'mcp__demo__read_data',
              description: 'Read demo data',
              parameters: { type: 'object', properties: { key: { type: 'string' } } },
            },
          },
        ],
        getMapping: (name: string) =>
          name === 'mcp__demo__read_data'
            ? { serverName: 'demo', originalName: 'read_data' }
            : undefined,
        callTool,
      };
      return { mcp: mcp as any, callTool };
    };

    const makeMockWin = (onApprovalReq?: (req: any) => void) => {
      const webContents = {
        id: 1,
        mainFrame: { routingId: 1, processId: 1 },
        isDestroyed: () => false,
        send: vi.fn((ch: string, payload: any) => {
          if (ch === 'chat:approval-request') {
            onApprovalReq?.(payload);
          }
        }),
      };
      return {
        isDestroyed: () => false,
        webContents,
      } as any;
    };

    const makeEvent = (win: any) => ({
      sender: win.webContents,
      senderFrame: win.webContents.mainFrame,
    });

    it('restricted mode prompts even for mcpReadOnlyTools and runs on approval', async () => {
      configManager.save({
        baseUrl: serverUrl,
        apiKey: 'k',
        selectedModel: 'gpt-4o',
        chatMcpEnabled: true,
        chatMcpAccessMode: 'restricted',
        mcpReadOnlyTools: ['demo:read_data'],
      });
      const { mcp, callTool } = createMockMcp();
      const approvalRequests: any[] = [];
      const win = makeMockWin((payload) => {
        approvalRequests.push(payload);
        void registeredHandlers['chat:approve'](makeEvent(win), {
          id: payload.request.id,
          allow: true,
          remember: false,
        });
      });

      chatStreamManager.registerIpc(configManager, () => mcp, () => win);
      const res = await registeredHandlers['chat:send'](makeEvent(win), {
        threadId: 'th-1',
        messages: [{ role: 'user', content: 'run mcp' }],
      });

      expect(approvalRequests).toHaveLength(1);
      expect(approvalRequests[0].request.isMcp).toBe(true);
      expect(callTool).toHaveBeenCalledTimes(1);
      expect(res.content).toContain('mcp-result-ok');
    });

    it('restricted mode blocks MCP execution when user denies approval', async () => {
      configManager.save({
        baseUrl: serverUrl,
        apiKey: 'k',
        selectedModel: 'gpt-4o',
        chatMcpEnabled: true,
        chatMcpAccessMode: 'restricted',
      });
      const { mcp, callTool } = createMockMcp();
      const win = makeMockWin((payload) => {
        void registeredHandlers['chat:approve'](makeEvent(win), {
          id: payload.request.id,
          allow: false,
          remember: false,
        });
      });

      chatStreamManager.registerIpc(configManager, () => mcp, () => win);
      const res = await registeredHandlers['chat:send'](makeEvent(win), {
        threadId: 'th-2',
        messages: [{ role: 'user', content: 'run mcp' }],
      });

      expect(callTool).not.toHaveBeenCalled();
      expect(res.content).toContain('User denied permission');
    });

    it('unrestricted mode runs MCP tool without approval popup', async () => {
      configManager.save({
        baseUrl: serverUrl,
        apiKey: 'k',
        selectedModel: 'gpt-4o',
        chatMcpEnabled: true,
        chatMcpAccessMode: 'unrestricted',
      });
      const { mcp, callTool } = createMockMcp();
      const approvalRequests: any[] = [];
      const win = makeMockWin((payload) => approvalRequests.push(payload));

      chatStreamManager.registerIpc(configManager, () => mcp, () => win);
      const res = await registeredHandlers['chat:send'](makeEvent(win), {
        threadId: 'th-3',
        messages: [{ role: 'user', content: 'run mcp' }],
      });

      expect(approvalRequests).toHaveLength(0);
      expect(callTool).toHaveBeenCalledTimes(1);
      expect(res.content).toContain('mcp-result-ok');
    });

    it('policy deny (plan mode) blocks MCP tool in both restricted and unrestricted modes', async () => {
      for (const mode of ['restricted', 'unrestricted'] as const) {
        responseIndex = 0;
        configManager.save({
          baseUrl: serverUrl,
          apiKey: 'k',
          selectedModel: 'gpt-4o',
          chatMcpEnabled: true,
          chatMcpAccessMode: mode,
          permissionMode: 'plan',
        });
        const { mcp, callTool } = createMockMcp();
        const approvalRequests: any[] = [];
        const win = makeMockWin((payload) => approvalRequests.push(payload));

        chatStreamManager.registerIpc(configManager, () => mcp, () => win);
        const res = await registeredHandlers['chat:send'](makeEvent(win), {
          threadId: `th-deny-${mode}`,
          messages: [{ role: 'user', content: 'run mcp' }],
        });

        expect(approvalRequests).toHaveLength(0);
        expect(callTool).not.toHaveBeenCalled();
        expect(res.content).toContain('Error:');
      }
    });
  });
});
