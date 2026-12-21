// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Md Rashedul Islam

import React from 'react';
import { Settings } from 'lucide-react';
import { AppConfig } from '../../types';
import { WindowControls } from './WindowControls';
import { useThemedLogo } from '../../lib/useThemedLogo';

interface HeaderProps {
  mode: 'chat' | 'ide';
  onModeChange: (mode: 'chat' | 'ide') => void;
  config: AppConfig | null;
  onOpenSettings: () => void;
  workspacePath: string | null;
  onSelectWorkspace?: () => void;
  isSidebarOpen?: boolean;
  onToggleSidebar?: () => void;
}

export const Header: React.FC<HeaderProps> = ({
  onOpenSettings,
}) => {
  const logoUrl = useThemedLogo();

  return (
    <header className="h-10 bg-app border-b border-divider flex items-center justify-between pl-4 pr-0 select-none app-drag shrink-0 z-30 flex-nowrap min-w-0 overflow-hidden">
      {/* Left: Logo & "XENIDE" */}
      <div className="flex items-center gap-2 no-drag shrink-0 whitespace-nowrap brand-lockup">
        <img
          src={logoUrl}
          alt="XENIDE"
          className="w-6 h-6 block shrink-0 flex-shrink-0 rounded-[5px] object-contain shadow-xs select-none"
        />
        <span className="h-6 inline-flex items-center translate-y-[2px] text-[13.5px] font-semibold text-primary tracking-[0.02em] leading-none">
          XENIDE
        </span>
      </div>

      {/* Right: Settings gear (icon button, unboxed) & Window Controls */}
      <div className="flex items-center no-drag shrink-0 whitespace-nowrap">
        <button
          type="button"
          onClick={onOpenSettings}
          className="w-8 h-8 flex items-center justify-center rounded-[8px] hover:bg-hover text-secondary hover:text-primary transition-colors focus-visible:ring-2 focus-visible:ring-border-focus focus:outline-none cursor-pointer mr-3 shrink-0"
          title="Settings"
          aria-label="Open Settings"
        >
          <Settings className="w-[18px] h-[18px]" />
        </button>

        <WindowControls />
      </div>
    </header>
  );
};
