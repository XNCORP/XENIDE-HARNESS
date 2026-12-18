// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Md Rashedul Islam

import React from 'react';
import { ArrowUp, Square } from 'lucide-react';

export interface SendStopButtonProps {
  isRunning: boolean;
  canSend: boolean;
  onSend: () => void;
  onStop: () => void;
  className?: string;
}

export const SendStopButton: React.FC<SendStopButtonProps> = ({
  isRunning,
  canSend,
  onSend,
  onStop,
  className = '',
}) => {
  if (isRunning) {
    return (
      <button
        type="button"
        tabIndex={0}
        onClick={onStop}
        className={`w-8 h-8 rounded-[8px] bg-elevated hover:bg-hover border border-divider text-primary flex items-center justify-center transition-colors cursor-pointer shadow-xs shrink-0 focus:outline-none focus-visible:outline-none focus:ring-0 focus-visible:ring-1 focus-visible:ring-accent/40 focus-visible:ring-offset-0 outline-none ${className}`}
        title="Stop"
        aria-label="Stop"
      >
        <Square className="w-3.5 h-3.5 fill-current" />
      </button>
    );
  }

  if (canSend) {
    return (
      <button
        type="button"
        tabIndex={0}
        onClick={onSend}
        className={`w-8 h-8 rounded-[8px] bg-accent hover:bg-accent-hover text-primary flex items-center justify-center transition-colors cursor-pointer shadow-xs shrink-0 focus:outline-none focus-visible:outline-none focus:ring-0 focus-visible:ring-1 focus-visible:ring-accent/40 focus-visible:ring-offset-0 outline-none ${className}`}
        title="Send"
        aria-label="Send"
      >
        <ArrowUp className="w-4 h-4 stroke-[2.5]" />
      </button>
    );
  }

  return (
    <button
      type="button"
      tabIndex={0}
      disabled
      className={`w-8 h-8 rounded-[8px] bg-hover text-muted flex items-center justify-center transition-colors cursor-not-allowed shrink-0 focus:outline-none focus-visible:outline-none focus:ring-0 focus-visible:ring-1 focus-visible:ring-accent/40 focus-visible:ring-offset-0 outline-none ${className}`}
      title="Send"
      aria-label="Send"
    >
      <ArrowUp className="w-4 h-4 stroke-[2]" />
    </button>
  );
};
