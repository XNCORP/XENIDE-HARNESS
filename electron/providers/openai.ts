// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Md Rashedul Islam

import { AIClient, mapOpenAIMessages } from '../services/aiClient';
import { Provider, ProviderStreamParams, ProviderResult } from './types';
import { pruneImageHistory } from './imageHistory';

export class OpenAIProvider implements Provider {
  public name = 'openai';

  public async streamChat(params: ProviderStreamParams): Promise<ProviderResult> {
    const pruned = pruneImageHistory(params.messages, params.keepImagesInHistory);
    return AIClient.streamChat({
      ...params,
      messages: pruned,
    });
  }

  public async fetchModels(baseUrl: string, apiKey: string): Promise<string[]> {
    return AIClient.fetchModels(baseUrl, apiKey);
  }
}

export { mapOpenAIMessages };
