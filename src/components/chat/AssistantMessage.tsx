// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Md Rashedul Islam

import React from 'react';
import {
  AlertCircle,
  Loader2,
  RotateCcw,
  Copy,
  Check,
  Sparkles,
  ChevronRight,
} from 'lucide-react';
import { ContentPart } from '../../types';
import { LazyMarkdownRenderer } from './LazyMarkdownRenderer';
import { formatElapsed } from '../../lib/formatElapsed';
import { extractUserMessageText } from './UserMessage';

export interface AssistantMessageProps {
  id: string;
  content: string | ContentPart[];
  reasoning?: string;
  isStreaming?: boolean;
  isStopped?: boolean;
  cutOff?: boolean;
  error?: string;
  reasoningElapsed?: number;
  compact?: boolean;
  serif?: boolean;
  onRegenerate?: (id: string) => void;
  onCopy?: (text: string, id: string) => void;
  isCopied?: boolean;
}

export const ThinkingBlock: React.FC<{
  id?: string;
  reasoning: string;
  isStreaming: boolean;
  elapsedSecs?: number;
}> = ({ id, reasoning, isStreaming, elapsedSecs }) => {
  const [collapsed, setCollapsed] = React.useState(true);

  const summaryLabel = isStreaming
    ? 'Thinking...'
    : elapsedSecs
      ? `Thought for ${formatElapsed(elapsedSecs)}`
      : 'Thinking process';

  return (
    <div className="mb-[12px] text-xs text-muted">
      <button
        type="button"
        onClick={() => setCollapsed((c) => !c)}
        aria-expanded={!collapsed}
        className="w-full h-8 px-1 py-1 rounded-[6px] flex items-center justify-between text-muted hover:text-secondary hover:bg-hover/60 transition-colors cursor-pointer"
      >
        <span className="flex items-center gap-1.5 min-w-0 truncate">
          <Sparkles className={`w-3.5 h-3.5 shrink-0 ${isStreaming ? 'text-accent animate-pulse' : 'text-muted'}`} />
          <span className="truncate">{summaryLabel}</span>
        </span>
        <ChevronRight
          className={`w-3.5 h-3.5 shrink-0 text-muted transition-transform duration-150 ${
            collapsed ? '' : 'rotate-90'
          }`}
        />
      </button>
      {!collapsed && (
        <div
          id={id ? `thinking-content-${id}` : undefined}
          className="mt-1.5 pl-3 ml-1.5 border-l border-divider whitespace-pre-wrap font-sans text-[13px] leading-[1.55] text-[#9a9a9a] select-text"
        >
          {reasoning}
        </div>
      )}
    </div>
  );
};

export const AssistantMessage: React.FC<AssistantMessageProps> = React.memo(({
  id,
  content,
  reasoning,
  isStreaming = false,
  isStopped = false,
  cutOff = false,
  error,
  reasoningElapsed,
  compact = false,
  serif = false,
  onRegenerate,
  onCopy,
  isCopied = false,
}) => {
  const textContent = extractUserMessageText(content);

  return (
    <div
      id={`msg-row-${id}`}
      className={`group assistant-msg-row ${compact ? 'assistant-msg-row-compact' : ''}`}
    >
      <div
        id={`msg-bubble-${id}`}
        className={`w-full min-w-0 text-left select-text chat-message-assistant text-primary ${
          compact ? 'text-[14px]' : 'text-[15px]'
        } leading-[1.65]`}
      >
        {reasoning && (
          <ThinkingBlock
            id={id}
            reasoning={reasoning}
            isStreaming={isStreaming}
            elapsedSecs={reasoningElapsed}
          />
        )}

        <div className="select-text">
          {textContent ? (
            <LazyMarkdownRenderer
              id={id}
              variant="assistant"
              compact={compact}
              serif={serif}
              isStreaming={isStreaming}
              content={textContent}
            />
          ) : null}

          {error && (
            <div className="mt-[8px] p-3 rounded-[8px] bg-rose-500/10 border border-rose-500/20 text-xs text-rose-300 flex items-start gap-2">
              <AlertCircle className="w-3.5 h-3.5 text-rose-400 shrink-0 mt-0.5" />
              <span className="leading-relaxed select-text">{error}</span>
            </div>
          )}

          {isStreaming && !textContent && !reasoning && !error && (
            <span className="text-muted inline-flex items-center gap-1.5 text-xs">
              <Loader2 className="w-3.5 h-3.5 animate-spin text-accent" />
              <span>Thinking...</span>
            </span>
          )}

          {isStreaming && (Boolean(textContent) || Boolean(reasoning)) && (
            <span className="inline-block w-1.5 h-4 ml-0.5 align-middle bg-accent animate-pulse" />
          )}

          {(isStopped || cutOff) && (
            <div className="mt-[8px] flex flex-wrap items-center gap-2">
              {isStopped && (
                <span className="inline-flex items-center text-[10px] uppercase font-mono px-1.5 py-0.5 rounded bg-rose-500/10 border border-rose-500/20 text-rose-400">
                  Stopped
                </span>
              )}

              {cutOff && (
                <span className="inline-flex items-center text-[10px] font-mono px-1.5 py-0.5 rounded bg-amber-500/10 border border-amber-500/20 text-amber-400">
                  Response cut off (max tokens)
                </span>
              )}
            </div>
          )}
        </div>
      </div>

      {!isStreaming && (
        <div
          id={`msg-actions-${id}`}
          className="msg-action-bar msg-action-bar-assistant flex items-center justify-start gap-1 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity"
        >
          {Boolean(textContent) && onCopy && (
            <button
              type="button"
              onClick={() => onCopy(textContent, id)}
              className="p-1 rounded text-muted hover:text-primary hover:bg-elevated transition-all cursor-pointer"
              title="Copy message"
              aria-label="Copy message"
            >
              {isCopied ? (
                <Check className="w-3.5 h-3.5 text-emerald-400" />
              ) : (
                <Copy className="w-3.5 h-3.5" />
              )}
            </button>
          )}
          {onRegenerate && (
            <button
              type="button"
              onClick={() => onRegenerate(id)}
              className="p-1 rounded text-muted hover:text-primary hover:bg-elevated transition-all cursor-pointer"
              title="Regenerate response"
              aria-label="Regenerate response"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      )}
    </div>
  );
});
