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

import { AgentEngine, pruneContextHistory } from '../../electron/agent/agentEngine';
import type { AppConfig } from '../../electron/types';

describe('N-04: pruneContextHistory pins first user message and compaction notice', () => {
  let tmpDir: string;
  let wsDir: string;
  let udDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'xcode-n04-'));
    wsDir = path.join(tmpDir, 'ws');
    udDir = path.join(tmpDir, 'ud');
    fs.mkdirSync(wsDir, { recursive: true });
    fs.mkdirSync(udDir, { recursive: true });
    streamChatMock.mockReset();
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('keeps the first user message and [Context compacted:] notice pinned while dropping subsequent units', () => {
    const messages: any[] = [
      { role: 'system', content: 'sys' },
      { role: 'user', content: 'ORIGINAL_GOAL_MUST_STAY' },
      { role: 'user', content: '[Context compacted: 4 earlier messages elided due to context length limit.]' },
      { role: 'assistant', content: 'old step 1' },
      { role: 'user', content: 'follow-up 1 ' + 'x'.repeat(1200) },
      {
        role: 'assistant',
        content: '',
        tool_calls: [{ id: 'tc1', type: 'function', function: { name: 'list_dir', arguments: '{}' } }],
      },
      { role: 'tool', tool_call_id: 'tc1', content: 'DIR_DATA_' + 'y'.repeat(1200) },
      { role: 'assistant', content: 'latest answer' },
    ];

    pruneContextHistory(messages, 400);

    expect(messages[0]).toEqual({ role: 'system', content: 'sys' });
    expect(messages[1]).toEqual({ role: 'user', content: 'ORIGINAL_GOAL_MUST_STAY' });
    expect(messages[2].content).toContain('[Context compacted:');
    expect(messages.some((m) => m.content === 'old step 1')).toBe(false);
    expect(messages.some((m) => m.content === 'latest answer')).toBe(true);
  });

  it('preserves original goal in provider request body across long multi-turn run over low contextLimit', async () => {
    fs.writeFileSync(path.join(wsDir, 'file.txt'), 'content_' + 'a'.repeat(500));
    const config: AppConfig = {
      baseUrl: 'https://api.openai.com/v1',
      apiKey: 'sk-test',
      selectedModel: 'gpt-4o',
      profileName: 'Default',
      temperature: 0.2,
      maxTokens: 512,
      contextLimit: 450,
      permissionMode: 'auto-all',
      permissionRules: [],
      mcpReadOnlyTools: [],
    };
    const engine = new AgentEngine(wsDir, config, undefined, undefined, udDir);

    for (let t = 0; t < 4; t++) {
      streamChatMock.mockResolvedValueOnce({
        content: `Turn ${t} ` + 'm'.repeat(300),
        reasoning: '',
        toolCalls: [{ id: `tc_${t}`, name: 'read_file', arguments: { path: 'file.txt' } }],
        cutOff: false,
      });
    }
    streamChatMock.mockResolvedValueOnce({
      content: 'Finished task.',
      reasoning: '',
      toolCalls: [],
      cutOff: false,
    });

    const originalGoal = 'KEEP_ORIGINAL_GOAL_IN_LONG_RUN';
    const res = await engine.runTask({ goal: originalGoal });

    expect(res.reason).toBe('done');
    expect(streamChatMock).toHaveBeenCalledTimes(5);
    const lastCallMsgs = streamChatMock.mock.calls[4][0].messages as any[];
    expect(lastCallMsgs.some((m) => m.role === 'user' && typeof m.content === 'string' && m.content.includes(originalGoal))).toBe(true);
  });
});
