// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Md Rashedul Islam

import React, { useEffect, useState } from 'react';
import { formatElapsed } from '../../lib/formatElapsed';

export const ACTIVITY_WORDS = [
  'Thinking',
  'Pondering',
  'Conjugating',
  'Brewing',
  'Noodling',
  'Untangling',
  'Assembling',
  'Percolating',
  'Tinkering',
  'Synthesizing',
] as const;

export type RealActivityState =
  | 'Reading file'
  | 'Editing'
  | 'Running command'
  | 'Searching'
  | 'Waiting for approval';

export function mapToolNameToActivityState(toolName?: string): RealActivityState | undefined {
  switch (toolName) {
    case 'read_file':
    case 'list_dir':
      return 'Reading file';
    case 'write_file':
    case 'edit_file':
    case 'multi_edit':
      return 'Editing';
    case 'run_command':
      return 'Running command';
    case 'grep':
    case 'glob':
      return 'Searching';
    default:
      return undefined;
  }
}

export function pickNextActivityWord(prevWord: string, rng: () => number = Math.random): string {
  const candidates = ACTIVITY_WORDS.filter((w) => w !== prevWord);
  const idx = Math.floor(rng() * candidates.length);
  return candidates[Math.max(0, Math.min(candidates.length - 1, idx))] || ACTIVITY_WORDS[0];
}

function usePrefersReducedMotion(): boolean {
  const [reduced, setReduced] = useState<boolean>(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  });

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    setReduced(mq.matches);
    const onChange = (e: MediaQueryListEvent) => setReduced(e.matches);
    if (typeof mq.addEventListener === 'function') {
      mq.addEventListener('change', onChange);
      return () => mq.removeEventListener('change', onChange);
    }
    mq.addListener(onChange);
    return () => mq.removeListener(onChange);
  }, []);

  return reduced;
}

interface ActivityIndicatorProps {
  active: boolean;
  stateLabel?: RealActivityState | string;
  elapsedSecs?: number;
  tokenCount?: number;
  compact?: boolean;
  className?: string;
}

export const ActivityIndicator: React.FC<ActivityIndicatorProps> = ({
  active,
  stateLabel,
  elapsedSecs,
  tokenCount,
  compact = false,
  className = '',
}) => {
  const reducedMotion = usePrefersReducedMotion();
  const [word, setWord] = useState<string>(ACTIVITY_WORDS[0]);

  useEffect(() => {
    if (!active || stateLabel || reducedMotion) return;
    const timer = setInterval(() => {
      setWord((prev) => pickNextActivityWord(prev));
    }, 3000);
    return () => clearInterval(timer);
  }, [active, stateLabel, reducedMotion]);

  if (!active) return null;

  const displayLabel = stateLabel || (reducedMotion ? ACTIVITY_WORDS[0] : word);
  const announcement = stateLabel || 'Working';

  return (
    <span className={`inline-flex items-center gap-2 text-xs text-secondary ${className}`}>
      {/* Screen reader announces real state changes once, not every decorative word rotation */}
      <span className="sr-only" aria-live="polite" aria-atomic="true">
        {announcement}
      </span>

      {/* Original animated dots -> star SVG glyph */}
      <svg
        viewBox="0 0 16 16"
        className={`w-3.5 h-3.5 text-accent shrink-0 ${reducedMotion ? '' : 'xenide-activity-glyph'}`}
        aria-hidden="true"
      >
        <circle cx="8" cy="3" r="1.4" fill="currentColor" className="xenide-glyph-dot-1" />
        <circle cx="13" cy="8" r="1.4" fill="currentColor" className="xenide-glyph-dot-2" />
        <circle cx="8" cy="13" r="1.4" fill="currentColor" className="xenide-glyph-dot-3" />
        <circle cx="3" cy="8" r="1.4" fill="currentColor" className="xenide-glyph-dot-4" />
        <path
          d="M8 2.2 L9.3 6.7 L13.8 8 L9.3 9.3 L8 13.8 L6.7 9.3 L2.2 8 L6.7 6.7 Z"
          fill="currentColor"
          className="xenide-glyph-star"
        />
      </svg>

      <span
        aria-hidden="true"
        className={`font-medium truncate ${reducedMotion ? 'text-primary' : 'xenide-shimmer-text'}`}
      >
        {displayLabel}...
      </span>

      {typeof elapsedSecs === 'number' && elapsedSecs >= 0 && (
        <span className="text-muted font-mono text-[11px] shrink-0">
          {formatElapsed(elapsedSecs)}
        </span>
      )}

      {!compact && typeof tokenCount === 'number' && tokenCount > 0 && (
        <span className="text-muted font-mono text-[11px] shrink-0">
          {tokenCount.toLocaleString()} tok
        </span>
      )}
    </span>
  );
};
