// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Md Rashedul Islam

import { assertPublicUrl } from './netGuard';
import type { ContentPart } from '../types';

export function isOpenAIReasoningModel(model: string): boolean {
  const baseModel = (model.split('/').pop() || model).trim();
  return /^(o1|o3|o4)(?:$|-)/i.test(baseModel);
}

export function buildOpenAIChatPayload(params: {
  baseUrl: string;
  model: string;
  messages: any[];
  temperature?: number;
  maxTokens?: number;
  effort?: 'balanced' | 'medium' | 'high' | 'ultra';
  tools?: any[];
}): Record<string, any> {
  const mappedMessages = mapOpenAIMessages(params.messages);

  const payload: Record<string, any> = {
    model: params.model,
    messages: mappedMessages,
    stream: true,
    temperature: params.temperature ?? 0.7,
  };

  // Configure reasoning effort for OpenAI o1/o3/o4 and compatible reasoning models (strip vendor prefix)
  const isReasoningModel = isOpenAIReasoningModel(params.model);
  if (isReasoningModel) {
    const eff = params.effort || 'medium';
    payload.reasoning_effort = eff === 'balanced' ? 'low' : eff === 'ultra' ? 'high' : eff;
    delete payload.temperature;
    if (params.maxTokens !== undefined && params.maxTokens > 0) {
      payload.max_completion_tokens = params.maxTokens;
    } else if (params.effort) {
      const effortTokens: Record<'balanced' | 'medium' | 'high' | 'ultra', number> = {
        balanced: 4096,
        medium: 8192,
        high: 16384,
        ultra: 32768,
      };
      payload.max_completion_tokens = effortTokens[params.effort] || 16384;
    }
  } else {
    if (params.maxTokens !== undefined && params.maxTokens > 0) {
      payload.max_tokens = params.maxTokens;
    } else if (params.effort) {
      const effortTokens: Record<'balanced' | 'medium' | 'high' | 'ultra', number> = {
        balanced: 4096,
        medium: 8192,
        high: 16384,
        ultra: 32768,
      };
      payload.max_tokens = effortTokens[params.effort] || 8192;
    }
  }

  try {
    const host = new URL(params.baseUrl).hostname.toLowerCase();
    if ((host === 'openrouter.ai' || host.endsWith('.openrouter.ai')) && params.effort) {
      const eff = params.effort;
      const openRouterEffort = eff === 'balanced' ? 'low' : eff === 'ultra' ? 'high' : eff;
      payload.reasoning = {
        effort: openRouterEffort,
      };
    }
  } catch {}

  if (params.tools && params.tools.length > 0) {
    payload.tools = params.tools;
    payload.tool_choice = 'auto';
  }
  return payload;
}

export interface ModelOption {
  id: string;
  name?: string;
  owned_by?: string;
}

export interface ChatMessagePayload {
  role: 'system' | 'user' | 'assistant' | 'tool' | string;
  content: string | ContentPart[] | any | null;
  tool_calls?: Array<{
    id: string;
    type: 'function';
    function: {
      name: string;
      arguments: string;
    };
  }>;
  tool_call_id?: string;
  name?: string;
}

export function mapOpenAIMessages(messages: ChatMessagePayload[]): any[] {
  return messages.map((msg) => {
    if (Array.isArray(msg.content)) {
      const parts = msg.content.map((p: any) => {
        if (p.type === 'image') {
          return {
            type: 'image_url',
            image_url: {
              url: `data:${p.mediaType};base64,${p.data}`,
            },
          };
        } else if (p.type === 'text') {
          return {
            type: 'text',
            text: p.text,
          };
        }
        return p;
      });
      return { ...msg, content: parts };
    }
    return msg;
  });
}

export interface ParsedSSELine {
  data?: string;
  isDone?: boolean;
  isComment?: boolean;
}

// B1: Small tested SSE line parser function exported for tests
export function parseSSELine(line: string): ParsedSSELine | null {
  const trimmed = line.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith(':')) return { isComment: true };
  if (trimmed === 'data:[DONE]' || trimmed === 'data: [DONE]') {
    return { isDone: true };
  }
  if (trimmed.startsWith('data:')) {
    const rawData = trimmed.startsWith('data: ') ? trimmed.slice(6) : trimmed.slice(5);
    if (rawData === '[DONE]') {
      return { isDone: true };
    }
    return { data: rawData };
  }
  return null;
}

export interface StreamChatResult {
  content: string;
  reasoning: string;
  toolCalls: Array<{ id: string; name: string; arguments: Record<string, any>; parseError?: boolean }>;
  finishReason?: string;
  cutOff?: boolean;
}

export class AIClient {
  public static cleanBaseUrl(url: string): string {
    let clean = url.trim();
    if (clean.endsWith('/')) {
      clean = clean.slice(0, -1);
    }
    return clean;
  }

  public static async fetchModels(baseUrl: string, apiKey: string): Promise<string[]> {
    const base = this.cleanBaseUrl(baseUrl);
    try {
      await assertPublicUrl(base);
    } catch (err: any) {
      // Allow localhost/loopback for Ollama / local LLMs
      let isLocalhost = false;
      try {
        const u = new URL(base);
        const h = u.hostname.toLowerCase();
        isLocalhost = (u.protocol === 'http:' || u.protocol === 'https:') &&
          (h === 'localhost' || h === '127.0.0.1' || h === '::1' || h === '[::1]');
      } catch {}
      if (!isLocalhost) {
        throw new Error(`SSRF blocked: ${err?.message || 'target URL is not public'}`);
      }
    }
    const candidateUrls = [
      `${base}/models`,
      `${base}/v1/models`,
    ];

    let lastError: Error | null = null;
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    if (apiKey) {
      headers['Authorization'] = `Bearer ${apiKey.trim()}`;
      headers['x-api-key'] = apiKey.trim();
    }

    for (const url of candidateUrls) {
      const controller = new AbortController();
      const timeoutTimer = setTimeout(() => controller.abort(), 10000);
      try {
        const res = await fetch(url, {
          method: 'GET',
          headers,
          redirect: 'manual',
          signal: controller.signal,
        });
        if (res.status >= 300 && res.status < 400) {
          lastError = new Error(`Redirect blocked (HTTP ${res.status})`);
          continue;
        }
        if (res.ok) {
          const json = await res.json() as any;
          if (json && Array.isArray(json.data)) {
            const models = json.data
              .map((m: any) => typeof m === 'string' ? m : m.id)
              .filter(Boolean)
              .sort();
            if (models.length > 0) {
              return models;
            }
          } else if (json && Array.isArray(json.models)) {
            const models = json.models
              .map((m: any) => typeof m === 'string' ? m : (m.id || m.name))
              .filter(Boolean)
              .sort();
            if (models.length > 0) {
              return models;
            }
          }
        } else {
          lastError = new Error(`HTTP ${res.status}: ${res.statusText}`);
        }
      } catch (err: any) {
        lastError = err;
      } finally {
        clearTimeout(timeoutTimer);
      }
    }

    throw lastError || new Error('No models found at base URL');
  }

  public static async streamChat(params: {
    baseUrl: string;
    apiKey: string;
    model: string;
    messages: ChatMessagePayload[];
    tools?: Array<{
      type: 'function';
      function: {
        name: string;
        description: string;
        parameters: Record<string, any>;
      };
    }>;
    temperature?: number;
    maxTokens?: number;
    effort?: 'balanced' | 'medium' | 'high' | 'ultra';
    signal?: AbortSignal;
    connectTimeoutMs?: number;
    onDelta: (delta: string, kind: 'content' | 'reasoning') => void;
    onToolCalls?: (calls: Array<{ id: string; name: string; arguments: string }>) => void;
  }): Promise<StreamChatResult> {
    const base = this.cleanBaseUrl(params.baseUrl);
    const endpoint = base.endsWith('/v1') ? `${base}/chat/completions` : `${base}/v1/chat/completions`;

    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    if (params.apiKey) {
      headers['Authorization'] = `Bearer ${params.apiKey.trim()}`;
    }

    const payload = buildOpenAIChatPayload(params);

    // B4: Retry with backoff (500ms, 1500ms, 4000ms) on network error before first byte, 429 and 5xx; honor Retry-After.
    const retryDelays = [500, 1500, 4000];
    let res: Response | null = null;
    let attempt = 0;

    const sleep = (ms: number, signal?: AbortSignal): Promise<void> => {
      return new Promise((resolve, reject) => {
        if (signal?.aborted) return reject(new Error('AbortError'));
        let timer: NodeJS.Timeout | null = null;
        const onAbort = () => {
          if (timer) clearTimeout(timer);
          reject(new Error('AbortError'));
        };
        timer = setTimeout(() => {
          signal?.removeEventListener('abort', onAbort);
          resolve();
        }, ms);
        signal?.addEventListener('abort', onAbort, { once: true });
      });
    };

    const connectTimeoutMs = params.connectTimeoutMs && params.connectTimeoutMs > 0 ? params.connectTimeoutMs : 30000;

    while (attempt <= retryDelays.length) {
      res = null;
      if (params.signal?.aborted) {
        throw new Error('AbortError');
      }

      const attemptController = new AbortController();
      const onParentAbort = () => attemptController.abort(params.signal?.reason);
      params.signal?.addEventListener('abort', onParentAbort, { once: true });
      const connectTimer = setTimeout(() => {
        attemptController.abort(new Error('connect_timeout'));
      }, connectTimeoutMs);

      try {
        res = await fetch(endpoint, {
          method: 'POST',
          headers,
          body: JSON.stringify(payload),
          signal: attemptController.signal,
          redirect: 'manual',
        });
        clearTimeout(connectTimer);

        if (res.status >= 300 && res.status < 400) {
          params.signal?.removeEventListener('abort', onParentAbort);
          try { await res.body?.cancel(); } catch {}
          throw new Error(`API error: redirect (${res.status}) blocked for security`);
        }

        if (res.ok) {
          break; // success, keep onParentAbort linked during stream read
        }
        params.signal?.removeEventListener('abort', onParentAbort);

        // Check if retryable status
        const isRetryable = res.status === 429 || (res.status >= 500 && res.status < 600);
        if (isRetryable && attempt < retryDelays.length) {
          let delay = retryDelays[attempt];
          const retryAfter = res.headers.get('retry-after');
          if (retryAfter) {
            const parsedSeconds = parseInt(retryAfter, 10);
            if (!isNaN(parsedSeconds) && parsedSeconds > 0) {
              delay = Math.min(parsedSeconds * 1000, 10000);
            }
          }
          attempt++;
          try { await res.body?.cancel(); } catch {}
          await sleep(delay, params.signal);
          continue;
        }

        // B7: Clean error formatting: "API error <status> <statusText>: <message>", never headers, never key
        const errText = await res.text();
        let detail = res.statusText || 'Request failed';
        try {
          const parsed = JSON.parse(errText);
          if (parsed?.error?.message) {
            detail = parsed.error.message;
          } else if (typeof parsed?.error === 'string') {
            detail = parsed.error;
          } else if (parsed?.message) {
            detail = parsed.message;
          }
        } catch {
          if (errText && errText.length < 200 && !errText.includes('{')) {
            detail = errText.trim();
          }
        }
        const statusDesc = res.statusText ? ` ${res.statusText}` : '';
        throw new Error(`API error ${res.status}${statusDesc}: ${detail}`);
      } catch (fetchErr: any) {
        clearTimeout(connectTimer);
        params.signal?.removeEventListener('abort', onParentAbort);
        if (attemptController.signal.reason instanceof Error && attemptController.signal.reason.message === 'connect_timeout') {
          throw new Error(`API error: connection timed out after ${connectTimeoutMs}ms`);
        }
        if (params.signal?.aborted || fetchErr.name === 'AbortError' || fetchErr.message === 'AbortError') {
          throw fetchErr;
        }
        if (res === null && attempt < retryDelays.length) {
          // Network error before response received
          const delay = retryDelays[attempt];
          attempt++;
          await sleep(delay, params.signal);
          continue;
        }
        throw fetchErr;
      }
    }

    if (!res || !res.ok) {
      throw new Error('Failed to obtain a valid API response.');
    }

    if (!res.body) {
      throw new Error('Response body is null');
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder('utf-8');
    let buffer = '';
    let accumulatedContent = '';
    let accumulatedReasoning = '';
    let finishReason: string | undefined = undefined;
    const pendingToolCalls: Map<number, { id: string; name: string; arguments: string }> = new Map();

    // B3: Idle timeout - abort and throw "Stream stalled (no data for 60s)" if no bytes for 60s
    const activeIndexMap = new Map<number, number>();
    let idleTimer: NodeJS.Timeout | null = null;
    let stalled = false;

    const resetIdleTimer = () => {
      if (idleTimer) clearTimeout(idleTimer);
      idleTimer = setTimeout(() => {
        stalled = true;
        reader.cancel('Stream stalled (no data for 60s)').catch(() => {});
      }, 60000);
    };

    resetIdleTimer();

    const processLine = (line: string) => {
      const parsedLine = parseSSELine(line);
      if (!parsedLine || parsedLine.isComment || parsedLine.isDone) return;
      if (!parsedLine.data) return;

      const jsonStr = parsedLine.data;
      try {
        const parsed = JSON.parse(jsonStr);

        // B2: If chunk contains { error }, throw Error("API error: <message>")
        if (parsed.error) {
          const msg = parsed.error.message || (typeof parsed.error === 'string' ? parsed.error : 'API returned stream error');
          throw new Error(`API error: ${msg}`);
        }

        const choice = parsed.choices?.[0];
        if (!choice) return;

        if (choice.finish_reason) {
          finishReason = choice.finish_reason;
        }

        const delta = choice.delta;
        const reasoningDelta = delta?.reasoning_content || delta?.reasoning || delta?.thought;
        if (reasoningDelta) {
          accumulatedReasoning += reasoningDelta;
          params.onDelta(reasoningDelta, 'reasoning');
        }

        if (delta?.content) {
          accumulatedContent += delta.content;
          params.onDelta(delta.content, 'content');
        }

        // B6: Tool-call accumulation: if two chunks reuse index with different ids, treat as new call
        if (delta?.tool_calls && Array.isArray(delta.tool_calls)) {
          for (const tc of delta.tool_calls) {
            const rawIndex = tc.index ?? 0;
            const mappedIndex = activeIndexMap.get(rawIndex) ?? rawIndex;
            const existing = pendingToolCalls.get(mappedIndex);
            if (!existing) {
              pendingToolCalls.set(mappedIndex, {
                id: tc.id || `call_${Date.now()}_${mappedIndex}`,
                name: tc.function?.name || '',
                arguments: tc.function?.arguments || '',
              });
              activeIndexMap.set(rawIndex, mappedIndex);
            } else if (tc.id && existing.id && tc.id !== existing.id) {
              // Reused index with different ID -> treat as new call at next free index
              const nextIndex = pendingToolCalls.size > 0 ? Math.max(...pendingToolCalls.keys()) + 1 : 0;
              pendingToolCalls.set(nextIndex, {
                id: tc.id,
                name: tc.function?.name || '',
                arguments: tc.function?.arguments || '',
              });
              activeIndexMap.set(rawIndex, nextIndex);
            } else {
              if (tc.id) existing.id = tc.id;
              if (tc.function?.name) existing.name += tc.function.name;
              if (tc.function?.arguments) existing.arguments += tc.function.arguments;
            }
          }
        }
      } catch (err: any) {
        if (err.message?.startsWith('API error:')) {
          throw err;
        }
        // Ignore JSON parse errors on partial chunks
      }
    };

    try {
      while (true) {
        let readResult: ReadableStreamReadResult<Uint8Array>;
        try {
          readResult = await reader.read();
        } catch (readErr: any) {
          if (stalled) {
            throw new Error('Stream stalled (no data for 60s)');
          }
          throw readErr;
        }

        if (stalled) {
          throw new Error('Stream stalled (no data for 60s)');
        }

        resetIdleTimer();

        const { done, value } = readResult;
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() ?? '';

        for (const line of lines) {
          processLine(line);
        }
      }

      // B1: Process leftover buffer after stream ends
      buffer += decoder.decode();
      if (buffer.trim()) {
        processLine(buffer);
        buffer = '';
      }
    } finally {
      if (idleTimer) clearTimeout(idleTimer);
      try { reader.releaseLock(); } catch {}
    }

    // B6: Drop tool calls with empty name
    const finalToolCalls: Array<{ id: string; name: string; arguments: Record<string, any>; parseError?: boolean }> = [];
    for (const [_, tc] of pendingToolCalls.entries()) {
      const cleanName = tc.name ? tc.name.trim() : '';
      if (!cleanName) continue; // Drop tool call with empty name

      let parsedArgs: Record<string, any> = {};
      let parseError = false;
      try {
        parsedArgs = JSON.parse(tc.arguments || '{}');
      } catch {
        parsedArgs = {};
        parseError = true;
      }
      finalToolCalls.push({
        id: tc.id,
        name: cleanName,
        arguments: parsedArgs,
        parseError,
      });
    }

    // B2: Surface finish_reason 'length' as returned flag
    const cutOff = finishReason === 'length';

    return {
      content: accumulatedContent,
      reasoning: accumulatedReasoning,
      toolCalls: finalToolCalls,
      finishReason,
      cutOff,
    };
  }
}
