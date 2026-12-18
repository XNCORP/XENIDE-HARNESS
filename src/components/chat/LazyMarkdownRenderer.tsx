// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Md Rashedul Islam

import React, { Suspense, lazy } from 'react';

const MarkdownRendererLazy = lazy(() =>
  import('./MarkdownRenderer').then((m) => ({ default: m.MarkdownRenderer }))
);

export interface LazyMarkdownRendererProps {
  id: string;
  content: string;
  className?: string;
  compact?: boolean;
  variant?: 'user' | 'assistant';
  serif?: boolean;
  isStreaming?: boolean;
}

export const LazyMarkdownRenderer: React.FC<LazyMarkdownRendererProps> = (props) => {
  const { content, className, compact, variant, serif } = props;
  const resolvedVariant: 'user' | 'assistant' = variant || (compact ? 'user' : 'assistant');
  const isUserStyle = resolvedVariant === 'user';

  return (
    <Suspense
      fallback={
        <div
          className={`md-body ${compact ? 'md-body--compact' : ''} ${
            isUserStyle ? 'md-body--user' : ''
          } ${className || ''}`}
          style={!isUserStyle && serif ? { fontFamily: 'Georgia, "Source Serif 4", serif' } : undefined}
        >
          <p className="whitespace-pre-wrap">{content}</p>
        </div>
      }
    >
      <MarkdownRendererLazy {...props} />
    </Suspense>
  );
};
