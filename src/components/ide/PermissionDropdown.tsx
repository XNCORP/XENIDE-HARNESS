// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Md Rashedul Islam

import React, { useState, useRef, useEffect } from 'react';
import { ChevronDown, Check } from 'lucide-react';
import { PermissionMode } from '../../types';
import { useAnimatedPresence } from '../../hooks/useAnimatedPresence';

export interface PermissionDropdownProps {
  permissionMode: PermissionMode;
  onChangeMode: (mode: PermissionMode) => void;
  disabled?: boolean;
  collapseLabel?: boolean;
  menuPlacement?: 'top' | 'bottom';
  className?: string;
}

interface OptionConfig {
  id: PermissionMode;
  label: string;
  shortLabel: string;
  dotColor: string;
  description: string;
}

const OPTIONS: OptionConfig[] = [
  {
    id: 'plan',
    label: 'Plan',
    shortLabel: 'Plan',
    dotColor: 'bg-emerald-500',
    description: 'Read-only exploration & planning (no edits or commands)',
  },
  {
    id: 'ask',
    label: 'Ask',
    shortLabel: 'Ask',
    dotColor: 'bg-zinc-400',
    description: 'Ask before every edit and command',
  },
  {
    id: 'auto-edit',
    label: 'Auto-Edit',
    shortLabel: 'Edit',
    dotColor: 'bg-blue-500',
    description: 'Apply edits automatically, ask before commands',
  },
  {
    id: 'auto-all',
    label: 'Auto-All',
    shortLabel: 'All',
    dotColor: 'bg-amber-500',
    description: 'Run everything without asking (use with care)',
  },
];

export const PermissionDropdown: React.FC<PermissionDropdownProps> = ({
  permissionMode,
  onChangeMode,
  disabled = false,
  collapseLabel = false,
  menuPlacement = 'bottom',
  className = '',
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const { shouldRender, isVisible } = useAnimatedPresence(isOpen, 150);
  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const [menuStyle, setMenuStyle] = useState<React.CSSProperties>({});

  const currentOption = OPTIONS.find((o) => o.id === permissionMode) || OPTIONS[0];

  useEffect(() => {
    if (!isOpen) return;

    const handleClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsOpen(false);
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen || !triggerRef.current) return;
    const updatePosition = () => {
      if (!triggerRef.current) return;
      const triggerRect = triggerRef.current.getBoundingClientRect();
      const menuWidth = 300;
      const padding = 16;
      let leftOffset = 0;

      // Check collision with right window boundary
      if (triggerRect.left + menuWidth > window.innerWidth - padding) {
        leftOffset = (window.innerWidth - padding) - (triggerRect.left + menuWidth);
      }
      // Check collision with left window boundary
      if (triggerRect.left + leftOffset < padding) {
        leftOffset = padding - triggerRect.left;
      }

      setMenuStyle({
        left: `${leftOffset}px`,
        width: '300px',
        minWidth: '260px',
        maxWidth: 'calc(100vw - 32px)',
      });
    };
    updatePosition();
    window.addEventListener('resize', updatePosition);
    return () => window.removeEventListener('resize', updatePosition);
  }, [isOpen]);

  const handleSelect = (mode: PermissionMode) => {
    setIsOpen(false);
    onChangeMode(mode);
  };

  const isAutoAll = permissionMode === 'auto-all';

  return (
    <div ref={containerRef} className={`relative inline-block shrink-0 ${className}`}>
      {/* Dropdown Trigger */}
      <button
        ref={triggerRef}
        type="button"
        tabIndex={0}
        disabled={disabled}
        onClick={() => {
          if (disabled) return;
          setIsOpen((prev) => !prev);
        }}
        className={`h-8 ${collapseLabel ? 'w-8 px-0 justify-center' : 'px-3'} rounded-[8px] bg-app hover:bg-hover flex items-center gap-2 text-sm font-medium transition-colors select-none shrink-0 whitespace-nowrap focus:outline-none focus-visible:outline-none focus:ring-0 focus-visible:ring-1 focus-visible:ring-accent/40 focus-visible:ring-offset-0 outline-none ${
          disabled ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'
        } ${
          isAutoAll ? 'text-amber-500' : 'text-secondary hover:text-primary'
        }`}
        title={disabled ? `Permission Mode: ${currentOption.label} (stop task to change)` : `Permission Mode: ${currentOption.label}`}
        aria-haspopup="menu"
        aria-expanded={isOpen}
      >
        <span
          className={`w-2 h-2 rounded-full shrink-0 ${currentOption.dotColor}`}
        />
        {!collapseLabel && (
          <>
            <span className="text-sm font-medium">{currentOption.label}</span>
            <ChevronDown
              className={`w-4 h-4 text-muted transition-transform duration-150 ease-smooth shrink-0 ${isOpen ? 'rotate-180' : ''}`}
            />
          </>
        )}
      </button>

      {/* Dropdown Menu */}
      {shouldRender && (
        <div
          ref={menuRef}
          role="menu"
          aria-orientation="vertical"
          style={menuStyle}
          className={`absolute ${
            menuPlacement === 'top' ? 'bottom-full mb-2 origin-bottom-left' : 'top-full mt-2 origin-top-left'
          } rounded-[12px] bg-elevated border border-divider shadow-2xl p-1.5 z-50 flex flex-col gap-1 select-none transition-[opacity,transform] duration-150 ease-smooth ${
            isVisible
              ? 'opacity-100 scale-100 translate-y-0 pointer-events-auto'
              : `opacity-0 scale-95 ${menuPlacement === 'top' ? 'translate-y-1' : '-translate-y-1'} pointer-events-none`
          }`}
        >
          {OPTIONS.map((opt) => {
            const isSelected = permissionMode === opt.id;
            return (
              <button
                key={opt.id}
                role="menuitem"
                type="button"
                tabIndex={0}
                onClick={() => handleSelect(opt.id)}
                className="w-full flex items-start px-3 py-2 gap-3 rounded-[8px] text-left transition-colors cursor-pointer hover:bg-hover focus:bg-hover focus:outline-none focus-visible:bg-hover focus-visible:outline-none"
              >
                {/* Leading colored dot (16px container) with mt-0.5 */}
                <div className="w-4 h-4 flex items-center justify-center shrink-0 mt-0.5">
                  <span className={`w-2 h-2 rounded-full shrink-0 ${opt.dotColor}`} />
                </div>

                {/* Text block min-w-0 flex-1 */}
                <div className="min-w-0 flex-1 flex flex-col gap-0.5">
                  <div
                    className={`text-sm font-medium ${
                      isSelected && opt.id === 'auto-all' ? 'text-amber-500' : 'text-primary'
                    }`}
                  >
                    {opt.label}
                  </div>
                  <div className="text-xs leading-4 text-muted whitespace-normal break-words">
                    {opt.description}
                  </div>
                </div>

                {/* Check icon right-aligned (ml-auto, shrink-0, text-accent) and never touching the title */}
                <div className="w-4 shrink-0 flex items-center justify-end ml-auto mt-0.5">
                  {isSelected && <Check className="w-4 h-4 text-accent shrink-0" />}
                </div>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};
