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

import { AgentEngine, pruneContextHistory, repairToolCallHistory } from '../../electron/agent/agentEngine';
import type { AppConfig } from '../../electron/types';

describe('R-01: Dangling tool_calls repair, early exits, and pair-boundary compaction', () => {
  let tmpDir: string;
  let wsDir: string;
  let udDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'xcode-r01-'));
    wsDir = path.join(tmpDir, 'ws');
    udDir = path.join(tmpDir, 'ud');
    fs.mkdirSync(wsDir, { recursive: true });
    fs.mkdirSync(udDir, { recursive: true });
    streamChatMock.mockReset();
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('aborts between two tool calls -> injects Error: not executed for remaining calls and keeps next task valid', async () => {
    const config: AppConfig = {
      baseUrl: 'https://api.openai.com/v1',
      apiKey: 'sk-test',
      selectedModel: 'gpt-4o',
      profileName: 'Default',
      temperature: 0.2,
      maxTokens: 4096,
      permissionMode: 'auto-all',
      permissionRules: [],
      mcpReadOnlyTools: [],
    };
    fs.writeFileSync(path.join(wsDir, 'a.txt'), 'hello');

    const engine = new AgentEngine(wsDir, config, undefined, undefined, udDir);

    // First task: assistant requests 2 tool calls; abort right after first tool finishes
    streamChatMock.mockResolvedValueOnce({
      content: 'Running two tools',
      reasoning: '',
      toolCalls: [
        { id: 'tc_1', name: 'read_file', arguments: { path: 'a.txt' } },
        { id: 'tc_2', name: 'read_file', arguments: { path: 'a.txt' } },
      ],
      cutOff: false,
    });

    const firstRes = await engine.runTask({
      goal: 'read twice',
      onToolCallComplete: (tc) => {
        if (tc.id === 'tc_1') {
          engine.abort();
        }
      },
    });

    expect(firstRes.reason).toBe('aborted');
    const msgs = firstRes.messages!;
    const assistantIdx = msgs.findIndex((m: any) => m.role === 'assistant' && m.tool_calls?.length === 2);
    expect(assistantIdx).toBeGreaterThanOrEqual(0);
    const toolMsgsAfter = msgs.slice(assistantIdx + 1).filter((m: any) => m.role === 'tool');
    expect(toolMsgsAfter.map((m: any) => m.tool_call_id)).toEqual(['tc_1', 'tc_2']);
    expect(toolMsgsAfter[1].content).toContain('Error: not executed (task stopped)');

    // Second task using firstRes.messages -> mock provider receives valid paired history
    streamChatMock.mockResolvedValueOnce({
      content: 'Continued cleanly.',
      reasoning: '',
      toolCalls: [],
      cutOff: false,
    });
    await engine.runTask({
      goal: 'continue',
      existingHistory: firstRes.messages as any,
    });

    const sentMessages = streamChatMock.mock.calls[1][0].messages;
    const sentAssistant = sentMessages.find((m: any) => m.role === 'assistant' && m.tool_calls?.length === 2);
    expect(sentAssistant).toBeDefined();
    const sentTools = sentMessages.filter((m: any) => m.role === 'tool');
    expect(sentTools.map((m: any) => m.tool_call_id)).toEqual(['tc_1', 'tc_2']);
  });

  it('repairs orphan tool messages and unanswered tool_calls when loading history', () => {
    const broken = [
      { role: 'tool', tool_call_id: 'orphan_0', content: 'stale' },
      { role: 'user', content: 'hi' },
      {
        role: 'assistant',
        content: '',
        tool_calls: [
          { id: 'tc_a', type: 'function', function: { name: 'list_dir', arguments: '{}' } },
          { id: 'tc_b', type: 'function', function: { name: 'read_file', arguments: '{}' } },
        ],
      },
      { role: 'tool', tool_call_id: 'tc_a', content: 'ok' },
      { role: 'tool', tool_call_id: 'orphan_mid', content: 'stray' },
      { role: 'user', content: 'next' },
    ];
    const repaired = repairToolCallHistory(broken);
    expect(repaired[0].role).not.toBe('tool');
    expect(repaired.some((m: any) => m.tool_call_id === 'orphan_0')).toBe(false);
    expect(repaired.some((m: any) => m.tool_call_id === 'orphan_mid')).toBe(false);
    const tcB = repaired.find((m: any) => m.tool_call_id === 'tc_b');
    expect(tcB).toBeDefined();
    expect(tcB.content).toContain('Error: not executed (task stopped)');
  });

  it('pruneContextHistory never splits assistant tool_calls from its tool results or starts with a tool message', () => {
    const messages: any[] = [
      { role: 'system', content: 'sys' },
      { role: 'user', content: 'u1' },
      {
        role: 'assistant',
        content: '',
        tool_calls: [{ id: 't1', type: 'function', function: { name: 'read_file', arguments: '{}' } }],
      },
      { role: 'tool', tool_call_id: 't1', content: 'A'.repeat(2000) },
      { role: 'assistant', content: 'done 1' },
      { role: 'user', content: 'u2' },
      {
        role: 'assistant',
        content: '',
        tool_calls: [{ id: 't2', type: 'function', function: { name: 'read_file', arguments: '{}' } }],
      },
      { role: 'tool', tool_call_id: 't2', content: 'B'.repeat(2000) },
    ];

    pruneContextHistory(messages, 500);

    // Every assistant tool_calls in remaining messages has matching tool results, and zero orphan tools exist
    const nonSystem = messages.filter((m) => m.role !== 'system');
    expect(nonSystem[0]?.role).not.toBe('tool');
    for (let i = 0; i < messages.length; i++) {
      if (messages[i].role === 'assistant' && messages[i].tool_calls?.length) {
        const expectedIds = messages[i].tool_calls.map((tc: any) => tc.id);
        const followingIds: string[] = [];
        for (let j = i + 1; j < messages.length && messages[j].role === 'tool'; j++) {
          followingIds.push(messages[j].tool_call_id);
        }
        expect(followingIds).toEqual(expectedIds);
      }
      if (messages[i].role === 'tool') {
        expect(i).toBeGreaterThan(0);
      }
    }
  });
});
