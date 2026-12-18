import { describe, it, expect, vi } from 'vitest';
import { ChatSendSchema, ConfigSaveSchema } from '../../electron/ipc/schemas';
import { AnthropicProvider } from '../../electron/providers/anthropic';
import { AIClient } from '../../electron/services/aiClient';

describe('Real Effort Modes and Schema Verification', () => {
  describe('Zod Schema Validation', () => {
    it('accepts valid effort modes in ChatSendSchema', () => {
      const validModes = ['balanced', 'medium', 'high', 'ultra'] as const;
      for (const mode of validModes) {
        const res = ChatSendSchema.safeParse({
          threadId: 'th_1',
          messages: [{ role: 'user', content: 'hello' }],
          effort: mode,
        });
        expect(res.success).toBe(true);
      }
    });

    it('rejects invalid effort modes in ChatSendSchema', () => {
      const res = ChatSendSchema.safeParse({
        threadId: 'th_1',
        messages: [{ role: 'user', content: 'hello' }],
        effort: 'super-ultra',
      });
      expect(res.success).toBe(false);
    });

    it('accepts valid effortMode in ConfigSaveSchema', () => {
      const res = ConfigSaveSchema.safeParse({
        baseUrl: 'https://api.anthropic.com/v1',
        effortMode: 'ultra',
        profileName: 'User',
        modelTierFilter: 'free',
      });
      expect(res.success).toBe(true);
    });

    it('validates modelTierFilter values correctly', () => {
      expect(ConfigSaveSchema.safeParse({ modelTierFilter: 'free' }).success).toBe(true);
      expect(ConfigSaveSchema.safeParse({ modelTierFilter: 'paid' }).success).toBe(true);
      expect(ConfigSaveSchema.safeParse({ modelTierFilter: 'all' }).success).toBe(true);
      expect(ConfigSaveSchema.safeParse({ modelTierFilter: 'unknown' }).success).toBe(false);
    });

    it('validates maxTurns values correctly in ConfigSaveSchema', () => {
      expect(ConfigSaveSchema.safeParse({ maxTurns: 0 }).success).toBe(true);
      expect(ConfigSaveSchema.safeParse({ maxTurns: 25 }).success).toBe(true);
      expect(ConfigSaveSchema.safeParse({ maxTurns: 100 }).success).toBe(true);
      expect(ConfigSaveSchema.safeParse({ maxTurns: 4 }).success).toBe(false);
      expect(ConfigSaveSchema.safeParse({ maxTurns: 201 }).success).toBe(false);
    });
  });

  describe('Anthropic Provider Thinking Budget Configuration', () => {
    it('configures thinking token budgets for Claude 3.7 Sonnet based on effort', async () => {
      const provider = new AnthropicProvider();
      let capturedBody: any = null;

      const mockFetch = vi.fn().mockImplementation((url: string, opts: any) => {
        capturedBody = JSON.parse(opts.body);
        return Promise.resolve({
          ok: true,
          status: 200,
          statusText: 'OK',
          headers: new Headers(),
          body: {
            getReader: () => {
              let done = false;
              return {
                releaseLock: () => {},
                read: () => {
                  if (done) return Promise.resolve({ done: true, value: undefined });
                  done = true;
                  const data = 'event: message_stop\ndata: {"type":"message_stop"}\n\n';
                  return Promise.resolve({ done: false, value: new TextEncoder().encode(data) });
                },
              };
            },
          },
        });
      });

      const origFetch = globalThis.fetch;
      globalThis.fetch = mockFetch as any;

      try {
        // Test Balanced
        await provider.streamChat({
          baseUrl: 'https://api.anthropic.com',
          apiKey: 'test-key',
          model: 'claude-3-7-sonnet-20250219',
          messages: [{ role: 'user', content: 'test' }],
          effort: 'balanced',
          onDelta: () => {},
        });
        expect(capturedBody.thinking).toEqual({ type: 'enabled', budget_tokens: 2048 });
        expect(capturedBody.max_tokens).toBeGreaterThanOrEqual(6144);
        expect(capturedBody.temperature).toBeUndefined();

        // Test Ultra
        await provider.streamChat({
          baseUrl: 'https://api.anthropic.com',
          apiKey: 'test-key',
          model: 'claude-3-7-sonnet-20250219',
          messages: [{ role: 'user', content: 'test' }],
          effort: 'ultra',
          onDelta: () => {},
        });
        expect(capturedBody.thinking).toEqual({ type: 'enabled', budget_tokens: 32768 });
        expect(capturedBody.max_tokens).toBeGreaterThanOrEqual(36864);
        expect(capturedBody.temperature).toBeUndefined();

        // Test non-thinking model: does NOT simulate or force thinking on incompatible model
        await provider.streamChat({
          baseUrl: 'https://api.anthropic.com',
          apiKey: 'test-key',
          model: 'claude-3-5-haiku-20241022',
          messages: [{ role: 'user', content: 'test' }],
          effort: 'high',
          onDelta: () => {},
        });
        expect(capturedBody.thinking).toBeUndefined();
      } finally {
        globalThis.fetch = origFetch;
      }
    });
  });

  describe('OpenAI Provider Reasoning Effort Configuration', () => {
    it('configures reasoning_effort on reasoning models like o1/o3', async () => {
      let capturedBody: any = null;

      const mockFetch = vi.fn().mockImplementation((url: string, opts: any) => {
        capturedBody = JSON.parse(opts.body);
        return Promise.resolve({
          ok: true,
          status: 200,
          statusText: 'OK',
          headers: new Headers(),
          body: {
            getReader: () => {
              let done = false;
              return {
                read: () => {
                  if (done) return Promise.resolve({ done: true, value: undefined });
                  done = true;
                  const data = 'data: [DONE]\n\n';
                  return Promise.resolve({ done: false, value: new TextEncoder().encode(data) });
                },
              };
            },
          },
        });
      });

      const origFetch = globalThis.fetch;
      globalThis.fetch = mockFetch as any;

      try {
        await AIClient.streamChat({
          baseUrl: 'https://api.openai.com/v1',
          apiKey: 'test-key',
          model: 'o3-mini',
          messages: [{ role: 'user', content: 'solve' }],
          effort: 'balanced',
          onDelta: () => {},
        });
        expect(capturedBody.reasoning_effort).toBe('low');
        expect(capturedBody.temperature).toBeUndefined();

        await AIClient.streamChat({
          baseUrl: 'https://api.openai.com/v1',
          apiKey: 'test-key',
          model: 'o3-mini',
          messages: [{ role: 'user', content: 'solve' }],
          effort: 'high',
          onDelta: () => {},
        });
        expect(capturedBody.reasoning_effort).toBe('high');
      } finally {
        globalThis.fetch = origFetch;
      }
    });
  });
});
