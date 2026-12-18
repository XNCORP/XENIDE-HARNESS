import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import * as os from 'os';
import * as path from 'path';
import * as fs from 'fs';
import { ipcMain } from 'electron';
import { pruneContextHistory, truncateOutput, AgentEngine } from '../../electron/agent/agentEngine';
import { CheckpointManager } from '../../electron/agent/checkpointManager';
import { ConfigManager } from '../../electron/services/configManager';
import { ChatStreamManager } from '../../electron/ipc/chat';
import { getProvider } from '../../electron/providers';

describe('H-08: Context overflow, image token counting, and chat trimming', () => {
  it('truncateOutput preserves head and tail near 30,000 chars', () => {
    const huge = 'HEAD_START_' + 'a'.repeat(1_000_000) + '_TAIL_END';
    const capped = truncateOutput(huge, 30000);
    expect(capped.length).toBeLessThanOrEqual(30100);
    expect(capped).toContain('HEAD_START_');
    expect(capped).toContain('_TAIL_END');
    expect(capped).toContain('[truncated');
  });

  it('pruneContextHistory counts images as fixed token weight, not base64 length', () => {
    const hugeBase64 = 'data:image/png;base64,' + 'A'.repeat(600_000);
    const messages: any[] = [
      { role: 'user', content: [{ type: 'text', text: 'Look at this' }, { type: 'image_url', image_url: { url: hugeBase64 } }] },
      { role: 'assistant', content: null, tool_calls: [{ id: 'tc1', type: 'function', function: { name: 'read_file', arguments: '{}' } }] },
      { role: 'tool', tool_call_id: 'tc1', content: 'important earlier tool output' },
      { role: 'assistant', content: null, tool_calls: [{ id: 'tc2', type: 'function', function: { name: 'read_file', arguments: '{}' } }] },
      { role: 'tool', tool_call_id: 'tc2', content: 'latest tool output' },
    ];

    // With 100k contextLimit, 1 image (~1000 tokens) + tiny text is way under 70,000 tokens -> must NOT elide tc1
    pruneContextHistory(messages, 100000);
    expect(messages[2].content).toBe('important earlier tool output');
  });

  it('pruneContextHistory shortens latest tool result when still over limit after eliding old ones', () => {
    const messages: any[] = [
      { role: 'user', content: 'hi' },
      { role: 'assistant', content: null, tool_calls: [{ id: 'tc1', type: 'function', function: { name: 'read_file', arguments: '{}' } }] },
      { role: 'tool', tool_call_id: 'tc1', content: 'old'.repeat(200) },
      { role: 'assistant', content: null, tool_calls: [{ id: 'tc2', type: 'function', function: { name: 'read_file', arguments: '{}' } }] },
      { role: 'tool', tool_call_id: 'tc2', content: 'LATEST_HEAD_' + 'x'.repeat(20000) + '_LATEST_TAIL' },
    ];

    pruneContextHistory(messages, 1000); // budget ~700 tokens (~2800 chars)
    expect(messages[2].content).toBe('[old output elided]');
    expect(messages[4].content.length).toBeLessThan(4000);
    expect(messages[4].content).toContain('[truncated');
  });

  it('chat:send trims old messages when over contextLimit with notice and rejects oversized individual images clearly', async () => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'xcode-h08-chat-'));
    process.env.XLAUDE_USER_DATA_DIR = tempDir;
    const cm = new ConfigManager(tempDir);
    await cm.save({
      baseUrl: 'https://api.openai.com/v1',
      apiKey: 'test-key',
      selectedModel: 'gpt-4o',
      contextLimit: 1000, // small limit to trigger trimming
    });

    const handlers: Record<string, Function> = {};
    vi.spyOn(ipcMain, 'handle').mockImplementation(((ch: string, fn: any) => {
      handlers[ch] = fn;
    }) as any);

    const deltas: string[] = [];
    const fakeEvent = {
      sender: {
        isDestroyed: () => false,
        send: (ch: string, payload: any) => {
          if (ch === 'chat:delta' && payload?.delta) deltas.push(payload.delta);
        },
      },
    };
    const fakeWin: any = { isDestroyed: () => false, webContents: fakeEvent.sender };

    const manager = new ChatStreamManager();
    manager.registerIpc(cm, () => null, () => fakeWin);
    const sendHandler = handlers['chat:send'];

    // 1. Oversized single image gives clear per-image message, not "exceeds 2MB limit"
    const oversizedImg = 'B'.repeat(2_200_000);
    await expect(
      sendHandler(fakeEvent, {
        threadId: 't-img',
        messages: [{ role: 'user', content: [{ type: 'image', mediaType: 'image/png', data: oversizedImg }] }],
      })
    ).rejects.toThrow(/image exceeds/i);

    // 2. Long thread over contextLimit trims old messages and emits notice
    const longMessages = Array.from({ length: 10 }, (_, i) => ({
      role: i % 2 === 0 ? 'user' : 'assistant',
      content: `Msg ${i}: ` + 'z'.repeat(800),
    }));

    const provider = getProvider('openai', 'https://api.openai.com/v1', 'gpt-4o');
    const streamSpy = vi.spyOn(provider, 'streamChat').mockImplementation(async (p: any) => {
      p.onDelta?.('Trimmed reply', 'content');
      return {
        content: 'Trimmed reply',
        reasoning: '',
        toolCalls: [],
        cutOff: false,
      };
    });

    // Wait > 250ms rate limit or use different threadId
    const res = await sendHandler(fakeEvent, {
      threadId: 't-trim',
      messages: longMessages,
    });

    expect(streamSpy).toHaveBeenCalled();
    const sentMsgs = streamSpy.mock.calls[0][0].messages;
    // system + fewer than 10 user/assistant messages
    expect(sentMsgs.length).toBeLessThan(11);
    expect(deltas.join('')).toMatch(/trimmed/i);
    expect(res.content).toContain('Trimmed reply');

    streamSpy.mockRestore();
    vi.restoreAllMocks();
    try { fs.rmSync(tempDir, { recursive: true, force: true }); } catch {}
  });
});
