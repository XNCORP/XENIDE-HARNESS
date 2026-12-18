// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Md Rashedul Islam

import { ChatMessagePayload } from '../services/aiClient';

export interface ThinkingBlock {
  type: 'thinking' | 'redacted_thinking';
  thinking?: string;
  signature?: string;
  data?: string;
}

export interface ProviderStreamParams {
  baseUrl: string;
  apiKey: string;
  model: string;
  messages: ChatMessagePayload[];
  temperature?: number;
  maxTokens?: number;
  effort?: 'balanced' | 'medium' | 'high' | 'ultra';
  supportsThinking?: boolean;
  tools?: any[];
  signal?: AbortSignal;
  keepImagesInHistory?: boolean;
  onDelta: (delta: string, kind: 'content' | 'reasoning') => void;
}

export interface ProviderResult {
  content: string;
  reasoning?: string;
  thinkingBlocks?: ThinkingBlock[];
  toolCalls?: Array<{
    id: string;
    name: string;
    arguments: Record<string, any>;
    parseError?: boolean;
  }>;
  cutOff?: boolean;
}

export interface Provider {
  name: string;
  streamChat(params: ProviderStreamParams): Promise<ProviderResult>;
  fetchModels(baseUrl: string, apiKey: string): Promise<string[]>;
}
