import { describe, it, expect, vi, afterEach } from 'vitest';
import { AnthropicProvider, normalizeAnthropicMessages } from '../../electron/providers/anthropic';

describe('H-09: Anthropic provider gaps', () => {
  const origFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = origFetch;
    vi.restoreAllMocks();
  });

  function makeSseResponse(events: string[]) {
    const payload = events.join('');
    return {
      ok: true,
      status: 200,
      statusText: 'OK',
      headers: new Headers(),
      body: {
        getReader: () => {
          let sent = false;
          return {
            releaseLock: () => {},
            read: () => {
              if (sent) return Promise.resolve({ done: true, value: undefined });
              sent = true;
              return Promise.resolve({ done: false, value: new TextEncoder().encode(payload) });
            },
          };
        },
      },
    };
  }

  it('captures thinking/redacted_thinking blocks with signature and preserves them in normalizeAnthropicMessages', async () => {
    const provider = new AnthropicProvider();
    globalThis.fetch = vi.fn().mockResolvedValue(
      makeSseResponse([
        'data: {"type":"content_block_start","index":0,"content_block":{"type":"thinking","thinking":""}}\n\n',
        'data: {"type":"content_block_delta","index":0,"delta":{"type":"thinking_delta","thinking":"Step 1"}}\n\n',
        'data: {"type":"content_block_delta","index":0,"delta":{"type":"signature_delta","signature":"sig_abc123"}}\n\n',
        'data: {"type":"content_block_start","index":1,"content_block":{"type":"redacted_thinking","data":"enc_xyz"}}\n\n',
        'data: {"type":"content_block_start","index":2,"content_block":{"type":"tool_use","id":"tu_1","name":"read_file"}}\n\n',
        'data: {"type":"content_block_delta","index":2,"delta":{"type":"input_json_delta","partial_json":"{\\"path\\":\\"a.ts\\"}"}}\n\n',
        'data: {"type":"message_delta","delta":{"stop_reason":"tool_use"}}\n\n',
      ])
    ) as any;

    const result = await provider.streamChat({
      baseUrl: 'https://api.anthropic.com',
      apiKey: 'sk-ant',
      model: 'claude-3-7-sonnet-20250219',
      messages: [{ role: 'user', content: 'Read a.ts' }],
      onDelta: () => {},
    });

    expect((result as any).thinkingBlocks).toEqual([
      { type: 'thinking', thinking: 'Step 1', signature: 'sig_abc123' },
      { type: 'redacted_thinking', data: 'enc_xyz' },
    ]);

    const normalized = normalizeAnthropicMessages([
      { role: 'user', content: 'Read a.ts' },
      {
        role: 'assistant',
        content: null,
        thinking_blocks: (result as any).thinkingBlocks,
        tool_calls: [{ id: 'tu_1', type: 'function', function: { name: 'read_file', arguments: '{"path":"a.ts"}' } }],
      } as any,
      { role: 'tool', tool_call_id: 'tu_1', content: 'file contents' } as any,
    ]);

    const assistantTurn = normalized.messages.find((m) => m.role === 'assistant');
    expect(assistantTurn?.content[0]).toEqual({ type: 'thinking', thinking: 'Step 1', signature: 'sig_abc123' });
    expect(assistantTurn?.content[1]).toEqual({ type: 'redacted_thinking', data: 'enc_xyz' });
    expect(assistantTurn?.content[2].type).toBe('tool_use');
  });

  it('throws on SSE error event', async () => {
    const provider = new AnthropicProvider();
    globalThis.fetch = vi.fn().mockResolvedValue(
      makeSseResponse([
        'event: error\ndata: {"type":"error","error":{"type":"overloaded_error","message":"Overloaded"}}\n\n',
      ])
    ) as any;

    await expect(
      provider.streamChat({
        baseUrl: 'https://api.anthropic.com',
        apiKey: 'sk-ant',
        model: 'claude-3-5-sonnet-20241022',
        messages: [{ role: 'user', content: 'hi' }],
        onDelta: () => {},
      })
    ).rejects.toThrow(/Overloaded/i);
  });

  it('retries on 529 overloaded response and succeeds', async () => {
    const provider = new AnthropicProvider();
    let calls = 0;
    globalThis.fetch = vi.fn().mockImplementation(() => {
      calls++;
      if (calls === 1) {
        return Promise.resolve({
          ok: false,
          status: 529,
          statusText: 'Overloaded',
          headers: new Headers(),
          text: async () => JSON.stringify({ error: { message: 'Overloaded' } }),
        });
      }
      return Promise.resolve(
        makeSseResponse([
          'data: {"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"Recovered"}}\n\n',
        ])
      );
    }) as any;

    const result = await provider.streamChat({
      baseUrl: 'https://api.anthropic.com',
      apiKey: 'sk-ant',
      model: 'claude-3-5-sonnet-20241022',
      messages: [{ role: 'user', content: 'hi' }],
      onDelta: () => {},
    });

    expect(calls).toBe(2);
    expect(result.content).toBe('Recovered');
  });

  it('fetchModels queries /v1/models and falls back on error', async () => {
    const provider = new AnthropicProvider();
    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ data: [{ id: 'claude-sonnet-4-20250514' }, { id: 'claude-3-7-sonnet-20250219' }] }),
    }) as any;

    const models = await provider.fetchModels('https://api.anthropic.com', 'sk-ant');
    expect(models).toEqual(['claude-sonnet-4-20250514', 'claude-3-7-sonnet-20250219']);

    globalThis.fetch = vi.fn().mockRejectedValue(new Error('Network down')) as any;
    const fallback = await provider.fetchModels('https://api.anthropic.com', 'sk-ant');
    expect(fallback.length).toBeGreaterThan(0);
    expect(fallback).toContain('claude-3-7-sonnet-20250219');
  });

  it('respects explicit supportsThinking override instead of relying solely on model name regex', async () => {
    const provider = new AnthropicProvider();
    let capturedBody: any = null;
    globalThis.fetch = vi.fn().mockImplementation((_u: string, opts: any) => {
      capturedBody = JSON.parse(opts.body);
      return Promise.resolve(makeSseResponse(['data: {"type":"message_stop"}\n\n']));
    }) as any;

    await provider.streamChat({
      baseUrl: 'https://api.anthropic.com',
      apiKey: 'sk-ant',
      model: 'custom-claude-model',
      supportsThinking: true,
      messages: [{ role: 'user', content: 'hi' }],
      effort: 'medium',
      onDelta: () => {},
    } as any);
    expect(capturedBody.thinking).toEqual({ type: 'enabled', budget_tokens: 8192 });

    await provider.streamChat({
      baseUrl: 'https://api.anthropic.com',
      apiKey: 'sk-ant',
      model: 'claude-3-7-sonnet-20250219',
      supportsThinking: false,
      messages: [{ role: 'user', content: 'hi' }],
      effort: 'medium',
      onDelta: () => {},
    } as any);
    expect(capturedBody.thinking).toBeUndefined();
  });
});
