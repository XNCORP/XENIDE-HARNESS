// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Md Rashedul Islam

import React, { useState, useEffect } from 'react';
import { Minus, Square, Copy, X } from 'lucide-react';

export const WindowControls: React.FC = () => {
  const [isMaximized, setIsMaximized] = useState(false);

  useEffect(() => {
    if (window.xlaude?.isWindowMaximized) {
      window.xlaude.isWindowMaximized().then(setIsMaximized).catch(() => {});
    }

    if (window.xlaude?.onWindowMaximizedChange) {
      const unsub = window.xlaude.onWindowMaximizedChange((max) => {
        setIsMaximized(max);
      });
      return unsub;
    }
  }, []);

  const handleMinimize = () => {
    window.xlaude?.windowMinimize?.();
  };

  const handleMaximize = () => {
    window.xlaude?.windowMaximize?.();
  };

  const handleClose = () => {
    window.xlaude?.windowClose?.();
  };

  return (
    <div
      className="inline-flex items-center no-drag h-10 select-none"
      role="group"
      aria-label="Window controls"
    >
      {/* Minimize Button */}
      <button
        type="button"
        onClick={handleMinimize}
        className="h-10 w-[46px] flex items-center justify-center text-secondary hover:text-primary hover:bg-hover transition-colors cursor-pointer focus:outline-none"
        title="Minimize"
        aria-label="Minimize Window"
      >
        <Minus className="w-3 h-3" />
      </button>

      {/* Maximize / Restore Button */}
      <button
        type="button"
        onClick={handleMaximize}
        className="h-10 w-[46px] flex items-center justify-center text-secondary hover:text-primary hover:bg-hover transition-colors cursor-pointer focus:outline-none"
        title={isMaximized ? 'Restore' : 'Maximize'}
        aria-label={isMaximized ? 'Restore Window' : 'Maximize Window'}
      >
        {isMaximized ? (
          <Copy className="w-3 h-3 rotate-180" />
        ) : (
          <Square className="w-3 h-3" />
        )}
      </button>

      {/* Close Button */}
      <button
        type="button"
        onClick={handleClose}
        className="h-10 w-[46px] flex items-center justify-center text-secondary hover:text-white hover:bg-[#e81123] transition-colors cursor-pointer focus:outline-none"
        title="Close"
        aria-label="Close Window"
      >
        <X className="w-3 h-3" />
      </button>
    </div>
  );
};
