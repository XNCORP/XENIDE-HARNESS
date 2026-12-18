// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Md Rashedul Islam

import { Provider } from './types';
import { OpenAIProvider } from './openai';
import { AnthropicProvider } from './anthropic';

const openaiProvider = new OpenAIProvider();
const anthropicProvider = new AnthropicProvider();

export function getProvider(providerName?: string, baseUrl?: string, model?: string): Provider {
  const norm = (providerName || '').toLowerCase().trim();
  const url = (baseUrl || '').toLowerCase().trim();
  const m = (model || '').toLowerCase().trim();

  if (norm === 'anthropic' || url.includes('anthropic.com')) {
    return anthropicProvider;
  }
  if (!norm && !url && m.startsWith('claude-')) {
    return anthropicProvider;
  }
  return openaiProvider;
}

export * from './types';
export { OpenAIProvider, mapOpenAIMessages } from './openai';
export { AnthropicProvider, normalizeAnthropicMessages, pruneImageHistory } from './anthropic';
