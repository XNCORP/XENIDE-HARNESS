// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Md Rashedul Islam

import React, { useState, useEffect } from 'react';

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

  const handleMinimize = (e: React.MouseEvent<HTMLButtonElement>) => {
    e.currentTarget.blur();
    window.xlaude?.windowMinimize?.();
  };

  const handleMaximize = (e: React.MouseEvent<HTMLButtonElement>) => {
    e.currentTarget.blur();
    window.xlaude?.windowMaximize?.();
  };

  const handleClose = (e: React.MouseEvent<HTMLButtonElement>) => {
    e.currentTarget.blur();
    window.xlaude?.windowClose?.();
  };

  return (
    <div
      className="group/controls inline-flex items-center gap-2 no-drag h-10 pr-3.5 pl-1 select-none"
      role="group"
      aria-label="Window controls"
    >
      {/* Maximize / Restore Button */}
      <button
        type="button"
        onClick={handleMaximize}
        className="w-[14px] h-[14px] rounded-full bg-[#27C93F] border border-[#1AAB29] flex items-center justify-center cursor-pointer transition-transform active:scale-90 focus:outline-none focus-visible:ring-2 focus-visible:ring-border-focus"
        title={isMaximized ? 'Restore' : 'Maximize'}
        aria-label={isMaximized ? 'Restore Window' : 'Maximize Window'}
      >
        <svg
          viewBox="0 0 12 12"
          className="w-[8px] h-[8px] opacity-0 group-hover/controls:opacity-100 transition-opacity duration-100"
          aria-hidden="true"
        >
          <polygon points="3.5,2.2 9.8,2.2 9.8,8.5" fill="#006500" />
          <polygon points="2.2,3.5 2.2,9.8 8.5,9.8" fill="#006500" />
        </svg>
      </button>

      {/* Minimize Button */}
      <button
        type="button"
        onClick={handleMinimize}
        className="w-[14px] h-[14px] rounded-full bg-[#FFBD2E] border border-[#DEA123] flex items-center justify-center cursor-pointer transition-transform active:scale-90 focus:outline-none focus-visible:ring-2 focus-visible:ring-border-focus"
        title="Minimize"
        aria-label="Minimize Window"
      >
        <svg
          viewBox="0 0 12 12"
          className="w-[8px] h-[8px] opacity-0 group-hover/controls:opacity-100 transition-opacity duration-100"
          aria-hidden="true"
        >
          <path
            d="M2 6H10"
            stroke="#995700"
            strokeWidth="1.8"
            strokeLinecap="round"
          />
        </svg>
      </button>

      {/* Close Button */}
      <button
        type="button"
        onClick={handleClose}
        className="w-[14px] h-[14px] rounded-full bg-[#FF5F56] border border-[#E0443E] flex items-center justify-center cursor-pointer transition-transform active:scale-90 focus:outline-none focus-visible:ring-2 focus-visible:ring-border-focus"
        title="Close"
        aria-label="Close Window"
      >
        <svg
          viewBox="0 0 12 12"
          className="w-[8px] h-[8px] opacity-0 group-hover/controls:opacity-100 transition-opacity duration-100"
          aria-hidden="true"
        >
          <path
            d="M2.5 2.5L9.5 9.5M9.5 2.5L2.5 9.5"
            stroke="#4D0000"
            strokeWidth="1.8"
            strokeLinecap="round"
          />
        </svg>
      </button>
    </div>
  );
};
