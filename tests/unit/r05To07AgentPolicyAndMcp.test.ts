import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';

const { streamChatMock } = vi.hoisted(() => ({
  streamChatMock: vi.fn(),
}));

vi.mock('../../electron/providers', () => ({
  getProvider: () => ({
    name: 'openai',
    streamChat: streamChatMock,
    fetchModels: async () => ['gpt-4o'],
  }),
}));

import { evaluateToolPolicy } from '../../electron/agent/permissionPolicy';
import { AgentEngine } from '../../electron/agent/agentEngine';
import type { AppConfig } from '../../electron/types';

describe('R-05, R-06, R-07: Structured policy flags, outside-read modes, MCP abort signal, and cut-off wording', () => {
  let tmpDir: string;
  let wsDir: string;
  let udDir: string;
  let outDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'xcode-r05-'));
    wsDir = path.join(tmpDir, 'ws');
    udDir = path.join(tmpDir, 'ud');
    outDir = path.join(tmpDir, 'outside');
    fs.mkdirSync(wsDir, { recursive: true });
    fs.mkdirSync(udDir, { recursive: true });
    fs.mkdirSync(outDir, { recursive: true });
    fs.writeFileSync(path.join(outDir, 'readme.txt'), 'outside content');
    streamChatMock.mockReset();
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('R-05: evaluateToolPolicy returns structured isSecret, isOutside, isCompound flags and enforces outside-read across all 4 modes', () => {
    // 1. Secret file -> isSecret: true
    const secretRes = evaluateToolPolicy({
      tool: 'read_file',
      input: { path: '.env' },
      mode: 'ask',
      workspaceRoot: wsDir,
      userDataPath: udDir,
    });
    expect(secretRes.action).toBe('ask');
    expect(secretRes.isSecret).toBe(true);
    expect(secretRes.isOutside).toBe(false);

    // 2. Compound command -> isCompound: true (asks in ask/auto-edit, allowed in auto-all)
    const cmpRes = evaluateToolPolicy({
      tool: 'run_command',
      input: { command: 'echo ok && dir' },
      mode: 'ask',
      workspaceRoot: wsDir,
      userDataPath: udDir,
    });
    expect(cmpRes.action).toBe('ask');
    expect(cmpRes.isCompound).toBe(true);

    // 3. Outside read across plan / ask / auto-edit / auto-all
    const outsidePath = path.join(outDir, 'readme.txt');
    for (const mode of ['plan', 'ask', 'auto-edit'] as const) {
      const res = evaluateToolPolicy({
        tool: 'read_file',
        input: { path: outsidePath },
        mode,
        workspaceRoot: wsDir,
        userDataPath: udDir,
      });
      expect(res.action).toBe('ask');
      expect(res.isOutside).toBe(true);
    }

    const autoAllOut = evaluateToolPolicy({
      tool: 'read_file',
      input: { path: outsidePath },
      mode: 'auto-all',
      workspaceRoot: wsDir,
      userDataPath: udDir,
    });
    expect(autoAllOut.action).toBe('allow');
    expect(autoAllOut.isOutside).toBe(true);
  });

  it('R-06: auto-allowed MCP call receives this.abortController.signal so Stop cancels it', async () => {
    const config: AppConfig = {
      baseUrl: 'https://api.openai.com/v1',
      apiKey: 'sk-test',
      selectedModel: 'gpt-4o',
      profileName: 'Default',
      temperature: 0.2,
      maxTokens: 4096,
      permissionMode: 'auto-all',
      permissionRules: [],
      mcpReadOnlyTools: ['srv:search'],
    };

    let receivedSignal: AbortSignal | undefined;
    const mockMcp = {
      getOpenAiTools: () => [
        { type: 'function', function: { name: 'mcp_srv_search', description: 'search', parameters: {} } },
      ],
      isMcpTool: (n: string) => n === 'mcp_srv_search',
      getMapping: () => ({ serverName: 'srv', originalName: 'search' }),
      callTool: vi.fn((_name: string, _args: any, signal?: AbortSignal) => {
        receivedSignal = signal;
        return new Promise<string>((resolve) => {
          if (!signal) {
            setTimeout(() => resolve('Error: no abort signal'), 200);
            return;
          }
          signal.addEventListener('abort', () => resolve('Error: aborted by signal'), { once: true });
        });
      }),
    } as any;

    const engine = new AgentEngine(wsDir, config, undefined, mockMcp, udDir);
    streamChatMock
      .mockResolvedValueOnce({
        content: '',
        reasoning: '',
        toolCalls: [{ id: 'm1', name: 'mcp_srv_search', arguments: { q: 'hi' } }],
        cutOff: false,
      })
      .mockResolvedValueOnce({
        content: 'Done',
        reasoning: '',
        toolCalls: [],
        cutOff: false,
      });

    const taskPromise = engine.runTask({
      goal: 'run mcp',
      onToolCallStart: () => {
        setTimeout(() => engine.abort(), 30);
      },
    });
    const res = await taskPromise;

    expect(receivedSignal).toBeDefined();
    expect(receivedSignal?.aborted).toBe(true);
    expect(res.reason).toBe('aborted');
  });

  it('R-07: cut-off parseError message suggests edit_file or multi_edit instead of patch_file', async () => {
    const config: AppConfig = {
      baseUrl: 'https://api.openai.com/v1',
      apiKey: 'sk-test',
      selectedModel: 'gpt-4o',
      profileName: 'Default',
      temperature: 0.2,
      maxTokens: 4096,
      permissionMode: 'ask',
      permissionRules: [],
      mcpReadOnlyTools: [],
    };
    const engine = new AgentEngine(wsDir, config, undefined, undefined, udDir);
    streamChatMock
      .mockResolvedValueOnce({
        content: '',
        reasoning: '',
        toolCalls: [{ id: 'c1', name: 'write_file', arguments: {}, parseError: true }],
        cutOff: true,
      })
      .mockResolvedValueOnce({
        content: 'Recovered',
        reasoning: '',
        toolCalls: [],
        cutOff: false,
      });

    let toolOutput = '';
    await engine.runTask({
      goal: 'cut off test',
      onToolCallComplete: (tc) => {
        toolOutput = tc.output || '';
      },
    });

    expect(toolOutput).not.toContain('patch_file');
    expect(toolOutput).toContain('edit_file or multi_edit');
  });
});
