// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Md Rashedul Islam

import React from 'react';
import { ZoomIn, Edit2, Copy, Check } from 'lucide-react';
import { ContentPart } from '../../types';
import { LazyMarkdownRenderer } from './LazyMarkdownRenderer';

export interface UserMessageProps {
  id: string;
  content: string | ContentPart[];
  compact?: boolean;
  isEditing?: boolean;
  editingContent?: string;
  onEditChange?: (val: string) => void;
  onEditCancel?: () => void;
  onEditSave?: (id?: string) => void;
  onEditStart?: (id?: string) => void;
  onCopy?: (text: string, id: string) => void;
  isCopied?: boolean;
  onZoomImage?: (url: string) => void;
}

export function extractUserMessageText(content: string | ContentPart[] | undefined): string {
  if (!content) return '';
  if (typeof content === 'string') return content;
  return content
    .map((p) => (p.type === 'text' ? p.text : ''))
    .filter(Boolean)
    .join('\n\n');
}

export const UserMessage: React.FC<UserMessageProps> = React.memo(({
  id,
  content,
  compact = false,
  isEditing = false,
  editingContent = '',
  onEditChange,
  onEditCancel,
  onEditSave,
  onEditStart,
  onCopy,
  isCopied = false,
  onZoomImage,
}) => {
  const textareaRef = React.useRef<HTMLTextAreaElement>(null);
  const contentRef = React.useRef<HTMLDivElement>(null);

  const [isClamped, setIsClamped] = React.useState(false);
  const [isExpanded, setIsExpanded] = React.useState(false);
  const [clampMaxPx, setClampMaxPx] = React.useState<number>(140);

  const fontSizePx = compact ? 14 : 15;
  const lineHeightRatio = 1.55;
  const approxLinePx = fontSizePx * lineHeightRatio;
  const minEditHeight = Math.round(approxLinePx * 2 + 22); // 2 rows + 20px v-pad + 2px border
  const maxEditHeight = Math.round(approxLinePx * 10 + 22); // 10 rows + 20px v-pad + 2px border

  const adjustTextareaHeight = React.useCallback(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    const scrollH = el.scrollHeight + 2;
    const targetH = Math.min(Math.max(scrollH, minEditHeight), maxEditHeight);
    el.style.height = `${targetH}px`;
  }, [minEditHeight, maxEditHeight]);

  React.useLayoutEffect(() => {
    if (isEditing) {
      adjustTextareaHeight();
    }
  }, [isEditing, editingContent, adjustTextareaHeight]);

  const textContent = extractUserMessageText(content);

  const measureClamp = React.useCallback(() => {
    const el = contentRef.current;
    if (!el) return;
    const cs = window.getComputedStyle(el);
    const lh = parseFloat(cs.lineHeight) || approxLinePx;
    const sixLines = Math.round(lh * 6);
    const nineLines = Math.round(lh * 9);
    setClampMaxPx(sixLines);
    setIsClamped(el.scrollHeight > nineLines + 2);
  }, [approxLinePx]);

  React.useLayoutEffect(() => {
    if (!isEditing) {
      measureClamp();
    }
  }, [isEditing, textContent, compact, measureClamp]);

  React.useEffect(() => {
    const el = contentRef.current;
    if (!el || isEditing || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => measureClamp());
    observer.observe(el);
    return () => observer.disconnect();
  }, [isEditing, measureClamp]);

  const imageParts = Array.isArray(content)
    ? content.filter((p): p is { type: 'image'; mediaType: string; data: string } => p.type === 'image')
    : [];

  return (
    <div
      id={`msg-row-${id}`}
      className={`group user-msg-row ${compact ? 'user-msg-row-compact' : ''}`}
    >
      <div
        id={`msg-bubble-${id}`}
        className={`relative select-text min-w-0 bg-elevated text-primary shadow-xs break-words user-msg-bubble ${
          compact ? 'user-msg-bubble-compact' : ''
        } ${isEditing ? 'user-msg-bubble-editing' : ''}`}
      >
        {isEditing ? (
          <div className="w-full">
            <textarea
              ref={textareaRef}
              rows={2}
              value={editingContent}
              onChange={(e) => {
                onEditChange?.(e.target.value);
                adjustTextareaHeight();
              }}
              style={{
                display: 'block',
                width: '100%',
                minHeight: `${minEditHeight}px`,
                maxHeight: `${maxEditHeight}px`,
                padding: '10px 12px',
                lineHeight: String(lineHeightRatio),
                fontSize: `${fontSizePx}px`,
                boxSizing: 'border-box',
                resize: 'none',
                overflowY: 'auto',
              }}
              className="edit-msg-textarea block w-full bg-input border border-accent rounded-[8px] text-primary focus:outline-none resize-none box-border"
              placeholder="Edit message..."
            />
            <div
              className="edit-buttons-row flex justify-end items-center"
              style={{ marginTop: '10px', gap: '8px' }}
            >
              <button
                type="button"
                onClick={onEditCancel}
                className="px-3 py-1.5 rounded-[8px] text-xs text-muted hover:text-primary hover:bg-hover transition-colors cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => onEditSave?.(id)}
                className="px-3 py-1.5 rounded-[8px] bg-accent hover:bg-accent-hover text-xs text-primary font-medium transition-colors cursor-pointer"
              >
                Save &amp; Resend
              </button>
            </div>
          </div>
        ) : (
          <div className="select-text">
            {imageParts.length > 0 && (
              <div className="flex flex-wrap gap-2 mb-2">
                {imageParts.map((imgPart, pIdx) => (
                  <button
                    key={pIdx}
                    type="button"
                    onClick={() => onZoomImage?.(`data:${imgPart.mediaType};base64,${imgPart.data}`)}
                    className="group/img relative cursor-pointer overflow-hidden rounded-lg border border-divider bg-app hover:border-accent transition-all duration-150 p-0"
                    title="Click to zoom image"
                    aria-label={`Zoom attachment ${pIdx + 1}`}
                  >
                    <img
                      src={`data:${imgPart.mediaType};base64,${imgPart.data}`}
                      alt="Attachment thumbnail"
                      className="h-20 w-20 object-cover block"
                    />
                    <span className="absolute inset-0 bg-black/40 opacity-0 group-hover/img:opacity-100 flex items-center justify-center transition-opacity">
                      <ZoomIn className="w-4 h-4 text-primary" />
                    </span>
                  </button>
                ))}
              </div>
            )}

            <div
              ref={contentRef}
              className="relative"
              style={
                isClamped && !isExpanded
                  ? { maxHeight: `${clampMaxPx}px`, overflow: 'hidden' }
                  : undefined
              }
            >
              <LazyMarkdownRenderer
                id={id}
                variant="user"
                compact={compact}
                content={textContent}
              />
              {isClamped && !isExpanded && (
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-x-0 bottom-0 h-10"
                  style={{
                    background: 'linear-gradient(to bottom, transparent, var(--bg-elevated))',
                  }}
                />
              )}
            </div>

            {isClamped && (
              <button
                id={`msg-clamp-btn-${id}`}
                type="button"
                onClick={() => setIsExpanded((prev) => !prev)}
                className="mt-2 text-[12px] font-medium text-accent hover:text-accent-hover transition-colors cursor-pointer block text-left"
              >
                {isExpanded ? 'Show less' : 'Show more'}
              </button>
            )}
          </div>
        )}
      </div>

      {!isEditing && (
        <div
          id={`msg-actions-${id}`}
          className="msg-action-bar msg-action-bar-user flex items-center justify-end gap-1 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity"
        >
          {onEditStart && (
            <button
              type="button"
              onClick={() => onEditStart(id)}
              className="p-1 rounded text-muted hover:text-primary hover:bg-elevated transition-all cursor-pointer"
              title="Edit message"
              aria-label="Edit message"
            >
              <Edit2 className="w-3.5 h-3.5" />
            </button>
          )}
          {Boolean(textContent) && onCopy && (
            <button
              type="button"
              onClick={() => onCopy(textContent, id)}
              className="p-1 rounded text-muted hover:text-primary hover:bg-elevated transition-all cursor-pointer"
              title="Copy message"
              aria-label="Copy message"
            >
              {isCopied ? (
                <Check className="w-3.5 h-3.5 text-success xenide-pop" />
              ) : (
                <Copy className="w-3.5 h-3.5" />
              )}
            </button>
          )}
        </div>
      )}
    </div>
  );
});
