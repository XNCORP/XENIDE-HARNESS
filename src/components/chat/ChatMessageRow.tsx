// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Md Rashedul Islam

import React from 'react';
import { ChatMessage } from '../../types';
import { UserMessage, extractUserMessageText } from './UserMessage';
import { AssistantMessage, ThinkingBlock } from './AssistantMessage';

export interface ChatMessageRowProps {
  msg: ChatMessage;
  index?: number;
  compact?: boolean;
  serif?: boolean;
  isEditing?: boolean;
  editingContent?: string;
  onEditChange?: (val: string) => void;
  onEditCancel?: () => void;
  onEditSave?: () => void;
  onEditStart?: () => void;
  onRegenerate?: (id: string) => void;
  onCopy?: (text: string, id: string) => void;
  isCopied?: boolean;
  onZoomImage?: (url: string) => void;
  reasoningElapsed?: number;
}

export function getMessageText(content: ChatMessage['content'] | undefined): string {
  return extractUserMessageText(content);
}

export { ThinkingBlock, UserMessage, AssistantMessage };

export const ChatMessageRow: React.FC<ChatMessageRowProps> = React.memo(({
  msg,
  compact = false,
  serif = false,
  isEditing = false,
  editingContent = '',
  onEditChange,
  onEditCancel,
  onEditSave,
  onEditStart,
  onRegenerate,
  onCopy,
  isCopied = false,
  onZoomImage,
  reasoningElapsed,
}) => {
  if (msg.role === 'user') {
    return (
      <UserMessage
        id={msg.id}
        content={msg.content}
        compact={compact}
        isEditing={isEditing}
        editingContent={editingContent}
        onEditChange={onEditChange}
        onEditCancel={onEditCancel}
        onEditSave={onEditSave}
        onEditStart={onEditStart}
        onCopy={onCopy}
        isCopied={isCopied}
        onZoomImage={onZoomImage}
      />
    );
  }

  return (
    <AssistantMessage
      id={msg.id}
      content={msg.content}
      reasoning={msg.reasoning}
      isStreaming={Boolean(msg.isStreaming)}
      isStopped={Boolean(msg.isStopped)}
      cutOff={Boolean(msg.cutOff)}
      error={msg.error}
      reasoningElapsed={reasoningElapsed}
      compact={compact}
      serif={serif}
      onRegenerate={onRegenerate}
      onCopy={onCopy}
      isCopied={isCopied}
    />
  );
});
