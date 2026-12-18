import { describe, it, expect, vi, beforeEach } from 'vitest';
import { isOpenAIReasoningModel, buildOpenAIChatPayload } from '../../electron/services/aiClient';

describe('M-17 Provider quirks: reasoning-model regex & payload caps', () => {
  it('detects vendor-prefixed o1/o3/o4 models without false-matching unrelated models', () => {
    expect(isOpenAIReasoningModel('o3-mini')).toBe(true);
    expect(isOpenAIReasoningModel('openai/o3-mini')).toBe(true);
    expect(isOpenAIReasoningModel('openrouter/openai/o4-mini')).toBe(true);
    expect(isOpenAIReasoningModel('openai/o1')).toBe(true);

    expect(isOpenAIReasoningModel('openai/gpt-4o')).toBe(false);
    expect(isOpenAIReasoningModel('anthropic/claude-sonnet-4')).toBe(false);
    expect(isOpenAIReasoningModel('some-vendor/foo-o1-bar')).toBe(false);
  });

  it('uses max_completion_tokens and omits temperature for openai/o3-mini', () => {
    const payload = buildOpenAIChatPayload({
      baseUrl: 'https://api.openai.com/v1',
      model: 'openai/o3-mini',
      messages: [{ role: 'user', content: 'hi' }],
      effort: 'high',
      maxTokens: 4096,
    });

    expect(payload.temperature).toBeUndefined();
    expect(payload.reasoning_effort).toBe('high');
    expect(payload.max_completion_tokens).toBe(4096);
    expect(payload.max_tokens).toBeUndefined();
  });

  it('uses max_tokens and temperature for standard non-reasoning models', () => {
    const payload = buildOpenAIChatPayload({
      baseUrl: 'https://api.openai.com/v1',
      model: 'openai/gpt-4o',
      messages: [{ role: 'user', content: 'hi' }],
      effort: 'high',
      temperature: 0.3,
    });

    expect(payload.temperature).toBe(0.3);
    expect(payload.max_tokens).toBe(16384);
    expect(payload.max_completion_tokens).toBeUndefined();
    expect(payload.reasoning_effort).toBeUndefined();
  });
});
