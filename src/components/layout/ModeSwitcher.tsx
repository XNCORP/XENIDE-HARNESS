// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Md Rashedul Islam

import React from 'react';
import { MessageSquare, Code2 } from 'lucide-react';

interface ModeSwitcherProps {
  mode: 'chat' | 'ide';
  onModeChange?: (mode: 'chat' | 'ide') => void;
  className?: string;
  variant?: 'default' | 'compact' | 'icon';
}

export const ModeSwitcher: React.FC<ModeSwitcherProps> = ({
  mode,
  onModeChange,
  className = '',
  variant = 'default',
}) => {
  const isCompact = variant === 'compact' || variant === 'icon';

  if (isCompact) {
    return (
      <div
        className={`h-[32px] p-0.5 rounded-[8px] bg-app border border-divider flex items-center gap-0.5 select-none shrink-0 ${className}`}
        role="group"
        aria-label="Mode switch"
      >
        <button
          type="button"
          onClick={() => onModeChange?.('chat')}
          className={`w-[30px] h-[26px] rounded-[6px] transition-all duration-150 flex items-center justify-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50 cursor-pointer ${
            mode === 'chat'
              ? 'bg-elevated text-primary border border-divider shadow-sm'
              : 'text-muted hover:bg-hover hover:text-secondary border border-transparent'
          }`}
          title="Chat Mode"
          aria-label="Chat Mode"
          aria-pressed={mode === 'chat'}
        >
          <MessageSquare className={`w-4 h-4 ${mode === 'chat' ? 'text-primary' : 'text-muted'}`} />
        </button>

        <button
          type="button"
          onClick={() => onModeChange?.('ide')}
          className={`w-[30px] h-[26px] rounded-[6px] transition-all duration-150 flex items-center justify-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50 cursor-pointer ${
            mode === 'ide'
              ? 'bg-elevated text-primary border border-divider shadow-sm'
              : 'text-muted hover:bg-hover hover:text-secondary border border-transparent'
          }`}
          title="IDE Agent Mode"
          aria-label="IDE Agent Mode"
          aria-pressed={mode === 'ide'}
        >
          <Code2 className={`w-4 h-4 ${mode === 'ide' ? 'text-primary' : 'text-muted'}`} />
        </button>
      </div>
    );
  }

  return (
    <div
      className={`w-full h-[44px] p-1 rounded-[12px] bg-app border border-divider grid grid-cols-2 gap-1 items-center select-none ${className}`}
      style={{ gridTemplateColumns: '1fr 1fr' }}
      role="group"
      aria-label="Mode switch"
    >
      <button
        type="button"
        onClick={() => onModeChange?.('chat')}
        aria-pressed={mode === 'chat'}
        className={`h-[34px] rounded-[8px] text-[13px] font-medium transition-all duration-150 flex items-center justify-center gap-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50 cursor-pointer ${
          mode === 'chat'
            ? 'bg-elevated text-primary border border-divider shadow-sm'
            : 'text-muted hover:bg-hover hover:text-secondary'
        }`}
        title="Chat Mode"
      >
        <MessageSquare className={`w-3.5 h-3.5 ${mode === 'chat' ? 'text-accent' : 'text-muted'}`} />
        <span>Chat</span>
      </button>

      <button
        type="button"
        onClick={() => onModeChange?.('ide')}
        aria-pressed={mode === 'ide'}
        className={`h-[34px] rounded-[8px] text-[13px] font-medium transition-all duration-150 flex items-center justify-center gap-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50 cursor-pointer ${
          mode === 'ide'
            ? 'bg-elevated text-primary border border-divider shadow-sm'
            : 'text-muted hover:bg-hover hover:text-secondary'
        }`}
        title="IDE Agent Mode"
      >
        <Code2 className={`w-3.5 h-3.5 ${mode === 'ide' ? 'text-accent' : 'text-muted'}`} />
        <span>IDE Agent</span>
      </button>
    </div>
  );
};
