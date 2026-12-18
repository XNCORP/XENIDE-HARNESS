// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Md Rashedul Islam

import { Provider, ProviderStreamParams, ProviderResult, ThinkingBlock } from './types';
import { parseSSELine, ChatMessagePayload } from '../services/aiClient';

export interface NormalizedAnthropicResult {
  systemPrompt: string;
  messages: Array<{
    role: 'user' | 'assistant';
    content: any[];
  }>;
}

import { pruneImageHistory } from './imageHistory';
export { pruneImageHistory };

export function normalizeAnthropicMessages(
  inputMessages: ChatMessagePayload[],
  initialSystemPrompt = ''
): NormalizedAnthropicResult {
  let systemPrompt = (initialSystemPrompt || '').trim();

  // 1. Separate system messages vs conversation messages
  const conversationMessages: ChatMessagePayload[] = [];
  for (const m of inputMessages) {
    if (m.role === 'system') {
      const text = typeof m.content === 'string' ? m.content.trim() : '';
      if (text) {
        systemPrompt = systemPrompt ? `${systemPrompt}\n\n${text}` : text;
      }
    } else {
      conversationMessages.push(m);
    }
  }

  // 2. Build intermediate turns
  interface RawTurn {
    role: 'user' | 'assistant';
    contentBlocks: any[];
    toolResults: any[];
    toolCalls: Array<{ id: string; name: string; input: any }>;
  }

  const rawTurns: RawTurn[] = [];

  for (const msg of conversationMessages) {
    if (msg.role === 'tool') {
      const toolCallId = (msg as any).tool_call_id || '';
      let textContent = '';
      if (typeof msg.content === 'string') {
        textContent = msg.content;
      } else if (msg.content !== null && msg.content !== undefined) {
        textContent = JSON.stringify(msg.content);
      }
      rawTurns.push({
        role: 'user',
        contentBlocks: [],
        toolResults: [
          {
            type: 'tool_result',
            tool_use_id: toolCallId,
            content: textContent,
          },
        ],
        toolCalls: [],
      });
      continue;
    }

    if (msg.role === 'assistant') {
      const contentBlocks: any[] = [];
      const toolCalls: Array<{ id: string; name: string; input: any }> = [];

      const thinkingBlocks = (msg as any).thinking_blocks;
      if (Array.isArray(thinkingBlocks)) {
        for (const tb of thinkingBlocks) {
          if (tb && (tb.type === 'thinking' || tb.type === 'redacted_thinking')) {
            contentBlocks.push({ ...tb });
          }
        }
      }

      if (typeof msg.content === 'string') {
        if (msg.content.trim()) {
          contentBlocks.push({ type: 'text', text: msg.content });
        }
      } else if (Array.isArray(msg.content)) {
        for (const p of msg.content) {
          if (p.type === 'text' && typeof p.text === 'string' && p.text.trim()) {
            contentBlocks.push({ type: 'text', text: p.text });
          }
        }
      }

      if (msg.tool_calls && Array.isArray(msg.tool_calls)) {
        for (const tc of msg.tool_calls) {
          let input = {};
          try {
            input = typeof tc.function.arguments === 'string'
              ? JSON.parse(tc.function.arguments)
              : tc.function.arguments || {};
          } catch {
            input = {};
          }
          toolCalls.push({
            id: tc.id,
            name: tc.function.name,
            input,
          });
        }
      }

      rawTurns.push({
        role: 'assistant',
        contentBlocks,
        toolResults: [],
        toolCalls,
      });
      continue;
    }

    // Role is user
    const contentBlocks: any[] = [];
    if (typeof msg.content === 'string') {
      if (msg.content.trim()) {
        contentBlocks.push({ type: 'text', text: msg.content });
      }
    } else if (Array.isArray(msg.content)) {
      for (const p of msg.content) {
        if (p.type === 'text') {
          if (typeof p.text === 'string' && p.text.trim()) {
            contentBlocks.push({ type: 'text', text: p.text });
          }
        } else if (p.type === 'image') {
          contentBlocks.push({
            type: 'image',
            source: {
              type: 'base64',
              media_type: p.mediaType,
              data: p.data,
            },
          });
        }
      }
    }

    rawTurns.push({
      role: 'user',
      contentBlocks,
      toolResults: [],
      toolCalls: [],
    });
  }

  // 3. Process assistant tool calls and connect with tool results
  const stagedMessages: Array<{ role: 'user' | 'assistant'; blocks: any[] }> = [];

  let i = 0;
  while (i < rawTurns.length) {
    const turn = rawTurns[i];

    if (turn.role === 'assistant') {
      const blocks: any[] = [];
      blocks.push(...turn.contentBlocks);
      for (const tc of turn.toolCalls) {
        blocks.push({
          type: 'tool_use',
          id: tc.id,
          name: tc.name,
          input: tc.input,
        });
      }

      if (blocks.length > 0) {
        stagedMessages.push({ role: 'assistant', blocks });
      }

      if (turn.toolCalls.length > 0) {
        const expectedIds = new Map<string, boolean>();
        for (const tc of turn.toolCalls) {
          expectedIds.set(tc.id, false);
        }

        const collectedResults: any[] = [];
        const collectedUserBlocks: any[] = [];

        let nextIdx = i + 1;
        while (nextIdx < rawTurns.length && rawTurns[nextIdx].role === 'user') {
          const nextTurn = rawTurns[nextIdx];
          for (const tr of nextTurn.toolResults) {
            if (expectedIds.has(tr.tool_use_id)) {
              collectedResults.push(tr);
              expectedIds.set(tr.tool_use_id, true);
            }
          }
          collectedUserBlocks.push(...nextTurn.contentBlocks);
          nextIdx++;
        }

        for (const [id, seen] of expectedIds.entries()) {
          if (!seen) {
            collectedResults.push({
              type: 'tool_result',
              tool_use_id: id,
              content: '[no result]',
            });
          }
        }

        const combinedUserBlocks = [...collectedResults, ...collectedUserBlocks];
        if (combinedUserBlocks.length > 0) {
          stagedMessages.push({ role: 'user', blocks: combinedUserBlocks });
        }

        i = nextIdx;
        continue;
      }

      i++;
      continue;
    }

    const blocks = [...turn.toolResults, ...turn.contentBlocks];
    if (blocks.length > 0) {
      stagedMessages.push({ role: 'user', blocks });
    }
    i++;
  }

  // 4. Merge consecutive same-role messages
  const mergedMessages: Array<{ role: 'user' | 'assistant'; blocks: any[] }> = [];
  for (const msg of stagedMessages) {
    if (mergedMessages.length > 0 && mergedMessages[mergedMessages.length - 1].role === msg.role) {
      const prev = mergedMessages[mergedMessages.length - 1];
      if (msg.role === 'user') {
        const prevResults = prev.blocks.filter((b) => b.type === 'tool_result');
        const prevOther = prev.blocks.filter((b) => b.type !== 'tool_result');
        const newResults = msg.blocks.filter((b) => b.type === 'tool_result');
        const newOther = msg.blocks.filter((b) => b.type !== 'tool_result');
        prev.blocks = [...prevResults, ...newResults, ...prevOther, ...newOther];
      } else {
        prev.blocks.push(...msg.blocks);
      }
    } else {
      mergedMessages.push({ role: msg.role, blocks: [...msg.blocks] });
    }
  }

  // 5. Drop empty text blocks
  const cleanedMessages: Array<{ role: 'user' | 'assistant'; content: any[] }> = [];
  for (const m of mergedMessages) {
    const validBlocks = m.blocks.filter((b) => {
      if (b.type === 'text') {
        return typeof b.text === 'string' && b.text.trim().length > 0;
      }
      return true;
    });

    if (validBlocks.length > 0) {
      cleanedMessages.push({ role: m.role, content: validBlocks });
    }
  }

  // 6. First message must be user
  if (cleanedMessages.length === 0 || cleanedMessages[0].role !== 'user') {
    cleanedMessages.unshift({
      role: 'user',
      content: [{ type: 'text', text: 'Hello' }],
    });
  }

  return { systemPrompt, messages: cleanedMessages };
}

export class AnthropicProvider implements Provider {
  public name = 'anthropic';

  public async streamChat(params: ProviderStreamParams): Promise<ProviderResult> {
    const { baseUrl, apiKey, model, messages, temperature, maxTokens, tools, signal, keepImagesInHistory, onDelta } = params;

    // Normalize URL
    let endpoint = baseUrl.replace(/\/+$/, '');
    if (!endpoint.endsWith('/v1/messages')) {
      if (endpoint.endsWith('/v1')) {
        endpoint += '/messages';
      } else {
        endpoint += '/v1/messages';
      }
    }

    // Prune images in history older than last 4 user turns (unless keepImagesInHistory is true)
    const prunedMessages = pruneImageHistory(messages, keepImagesInHistory);
    const { systemPrompt, messages: anthropicMessages } = normalizeAnthropicMessages(prunedMessages);

    // Map tools to Anthropic format
    let anthropicTools: any[] | undefined = undefined;
    if (tools && tools.length > 0) {
      anthropicTools = tools.map((t) => ({
        name: t.function.name,
        description: t.function.description,
        input_schema: t.function.parameters,
      }));
    }

    const body: Record<string, any> = {
      model,
      messages: anthropicMessages,
      max_tokens: maxTokens || 8192,
      stream: true,
    };
    if (systemPrompt) body.system = systemPrompt;
    if (temperature !== undefined) body.temperature = temperature;
    if (anthropicTools && anthropicTools.length > 0) body.tools = anthropicTools;

    const effortTokens: Record<'balanced' | 'medium' | 'high' | 'ultra', number> = {
      balanced: 2048,
      medium: 8192,
      high: 16384,
      ultra: 32768,
    };
    const selectedEffort = params.effort || 'medium';
    const budgetTokens = effortTokens[selectedEffort] || 8192;

    // Support extended thinking on explicit setting or known thinking models
    const isThinkingModel = params.supportsThinking !== undefined
      ? Boolean(params.supportsThinking)
      : (/claude-(sonnet-4|opus-4|haiku-4|3[.-]7)/i.test(model) || /thinking/i.test(model));
    if (isThinkingModel) {
      body.thinking = {
        type: 'enabled',
        budget_tokens: budgetTokens,
      };
      const userMax = maxTokens || 4096;
      body.max_tokens = Math.max(userMax, budgetTokens + 4096);
      delete body.temperature;
    }

    const headers: Record<string, string> = {
      'content-type': 'application/json',
      'x-api-key': apiKey,
      'anthropic-version': '2023-06-01',
    };

    const RETRYABLE_STATUSES = new Set([429, 500, 502, 503, 504, 529]);
    const MAX_RETRIES = 2;
    let response: Response | undefined;

    for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
      if (signal?.aborted) {
        const abortErr = new Error('Aborted');
        abortErr.name = 'AbortError';
        throw abortErr;
      }

      const attemptController = new AbortController();
      const onParentAbort = () => attemptController.abort();
      signal?.addEventListener('abort', onParentAbort, { once: true });
      const connectTimer = setTimeout(() => attemptController.abort(new Error('connect_timeout')), 30_000);

      try {
        response = await fetch(endpoint, {
          method: 'POST',
          headers,
          body: JSON.stringify(body),
          signal: attemptController.signal,
          redirect: 'manual',
        });
        clearTimeout(connectTimer);
      } catch (err: any) {
        clearTimeout(connectTimer);
        signal?.removeEventListener('abort', onParentAbort);
        if (signal?.aborted || err.name === 'AbortError') {
          if (attemptController.signal.reason instanceof Error && attemptController.signal.reason.message === 'connect_timeout') {
            if (attempt < MAX_RETRIES) {
              await new Promise((r) => setTimeout(r, 400 * Math.pow(2, attempt)));
              continue;
            }
            throw new Error(`API error: connection timed out for ${endpoint}`);
          }
          throw err;
        }
        if (attempt < MAX_RETRIES) {
          await new Promise((r) => setTimeout(r, 400 * Math.pow(2, attempt)));
          continue;
        }
        throw new Error(`API error: failed to connect to ${endpoint}: ${err.message}`);
      }

      if (response.status >= 300 && response.status < 400) {
        throw new Error(`API error: redirect (${response.status}) blocked for security`);
      }

      if (!response.ok) {
        let errBody = '';
        try {
          errBody = await response.text();
          const json = JSON.parse(errBody);
          errBody = json.error?.message || json.message || errBody;
        } catch {}
        if (RETRYABLE_STATUSES.has(response.status) && attempt < MAX_RETRIES) {
          await new Promise((r) => setTimeout(r, 400 * Math.pow(2, attempt)));
          continue;
        }
        throw new Error(`API error ${response.status} ${response.statusText}: ${errBody}`);
      }
      break;
    }

    if (!response || !response.body) {
      throw new Error('API error: response body is empty');
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';

    let content = '';
    let reasoning = '';
    let cutOff = false;

    const toolCallsMap = new Map<number, { id: string; name: string; argsJson: string }>();
    const thinkingBlocksMap = new Map<number, ThinkingBlock>();

    const handleSseLine = (line: string) => {
      const parsed = parseSSELine(line);
      if (!parsed || parsed.isComment || parsed.isDone || !parsed.data) return;

      let evt: any;
      try {
        evt = JSON.parse(parsed.data);
      } catch {
        return;
      }

      if (evt.type === 'error') {
        const msg = evt.error?.message || evt.message || JSON.stringify(evt);
        throw new Error(`Anthropic stream error: ${msg}`);
      }

      if (evt.type === 'content_block_start') {
        if (evt.content_block?.type === 'tool_use') {
          toolCallsMap.set(evt.index, {
            id: evt.content_block.id || '',
            name: evt.content_block.name || '',
            argsJson: '',
          });
        } else if (evt.content_block?.type === 'thinking') {
          thinkingBlocksMap.set(evt.index, {
            type: 'thinking',
            thinking: evt.content_block.thinking || '',
            signature: evt.content_block.signature || '',
          });
        } else if (evt.content_block?.type === 'redacted_thinking') {
          thinkingBlocksMap.set(evt.index, {
            type: 'redacted_thinking',
            data: evt.content_block.data || '',
          });
        }
      } else if (evt.type === 'content_block_delta') {
        const delta = evt.delta;
        if (!delta) return;

        if (delta.type === 'text_delta' && typeof delta.text === 'string' && delta.text.length > 0) {
          content += delta.text;
          onDelta(delta.text, 'content');
        } else if (delta.type === 'thinking_delta' && typeof delta.thinking === 'string' && delta.thinking.length > 0) {
          reasoning += delta.thinking;
          const tb = thinkingBlocksMap.get(evt.index);
          if (tb && tb.type === 'thinking') {
            tb.thinking = (tb.thinking || '') + delta.thinking;
          }
          onDelta(delta.thinking, 'reasoning');
        } else if (delta.type === 'signature_delta' && typeof delta.signature === 'string') {
          const tb = thinkingBlocksMap.get(evt.index);
          if (tb && tb.type === 'thinking') {
            tb.signature = (tb.signature || '') + delta.signature;
          }
        } else if (delta.type === 'input_json_delta' && typeof delta.partial_json === 'string') {
          const current = toolCallsMap.get(evt.index);
          if (current) {
            current.argsJson += delta.partial_json;
          }
        }
      } else if (evt.type === 'message_delta') {
        if (evt.delta?.stop_reason === 'max_tokens') {
          cutOff = true;
        }
      }
    };

    const IDLE_TIMEOUT_MS = 60_000;
    try {
      while (true) {
        let idleTimer: ReturnType<typeof setTimeout> | undefined;
        const readPromise = reader.read();
        const timeoutPromise = new Promise<never>((_, reject) => {
          idleTimer = setTimeout(() => reject(new Error('Stream idle timeout exceeded')), IDLE_TIMEOUT_MS);
        });
        let chunk: ReadableStreamReadResult<Uint8Array>;
        try {
          chunk = await Promise.race([readPromise, timeoutPromise]);
        } finally {
          if (idleTimer) clearTimeout(idleTimer);
        }
        const { done, value } = chunk;
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() || '';

        for (const line of lines) {
          handleSseLine(line);
        }
      }
      buffer += decoder.decode();
      if (buffer.trim()) {
        handleSseLine(buffer);
        buffer = '';
      }
    } finally {
      reader.releaseLock();
    }

    const toolCalls: Array<{ id: string; name: string; arguments: any; parseError?: boolean }> = [];
    for (const [_, tc] of toolCallsMap.entries()) {
      let parsed = {};
      let parseError = false;
      try {
        parsed = JSON.parse(tc.argsJson || '{}');
      } catch {
        parseError = true;
      }
      toolCalls.push({
        id: tc.id,
        name: tc.name,
        arguments: parsed,
        parseError,
      });
    }

    const thinkingBlocks = Array.from(thinkingBlocksMap.entries())
      .sort((a, b) => a[0] - b[0])
      .map(([, b]) => b);

    return {
      content,
      reasoning,
      ...(thinkingBlocks.length > 0 ? { thinkingBlocks } : {}),
      cutOff,
      toolCalls: toolCalls.length > 0 ? toolCalls : undefined,
    };
  }

  public async fetchModels(baseUrl: string, apiKey: string): Promise<string[]> {
    const fallback = [
      'claude-sonnet-4-20250514',
      'claude-3-7-sonnet-20250219',
      'claude-3-5-sonnet-20241022',
      'claude-3-5-haiku-20241022',
      'claude-3-opus-20240229',
    ];
    try {
      const cleanBase = baseUrl.replace(/\/+$/, '');
      const endpoint = cleanBase.endsWith('/v1') ? `${cleanBase}/models` : `${cleanBase}/v1/models`;
      const res = await fetch(endpoint, {
        method: 'GET',
        headers: {
          'x-api-key': apiKey,
          'anthropic-version': '2023-06-01',
        },
        redirect: 'manual',
        signal: AbortSignal.timeout(10_000),
      });
      if (!res.ok) return fallback;
      const json: any = await res.json();
      const ids = Array.isArray(json?.data)
        ? json.data.map((m: any) => m?.id).filter((id: any): id is string => typeof id === 'string' && id.length > 0)
        : [];
      return ids.length > 0 ? ids : fallback;
    } catch {
      return fallback;
    }
  }
}
