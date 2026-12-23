// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Md Rashedul Islam

import React from 'react';
import { Check } from 'lucide-react';
import { THEMES, ThemeMeta } from '../../../lib/theme';
import { ThemeId } from '../../../types';
import { Card, Section } from '../SettingsPrimitives';

interface AppearanceTabProps {
  theme: ThemeId;
  onThemeChange: (theme: ThemeId) => void;
}

const DARK_THEMES = THEMES.filter((t) => t.base === 'dark');
const LIGHT_THEMES = THEMES.filter((t) => t.base === 'light');
const ORDERED_THEMES: readonly ThemeMeta[] = [...DARK_THEMES, ...LIGHT_THEMES];

export const AppearanceTab: React.FC<AppearanceTabProps> = ({ theme, onThemeChange }) => {
  const handleKeyDown = (e: React.KeyboardEvent, themeId: ThemeId) => {
    const idx = ORDERED_THEMES.findIndex((t) => t.id === themeId);
    if (idx < 0) return;
    let nextIdx: number | null = null;
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
      nextIdx = (idx + 1) % ORDERED_THEMES.length;
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
      nextIdx = (idx - 1 + ORDERED_THEMES.length) % ORDERED_THEMES.length;
    } else if (e.key === 'Home') {
      nextIdx = 0;
    } else if (e.key === 'End') {
      nextIdx = ORDERED_THEMES.length - 1;
    }
    if (nextIdx !== null) {
      e.preventDefault();
      const next = ORDERED_THEMES[nextIdx];
      onThemeChange(next.id);
      document.getElementById(`theme-radio-${next.id}`)?.focus();
    }
  };

  const renderGroup = (label: string, items: readonly ThemeMeta[]) => (
    <div className="space-y-2">
      <div className="text-[11px] font-semibold uppercase tracking-wider text-muted px-0.5">
        {label}
      </div>
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
        {items.map((item) => {
          const selected = theme === item.id;
          return (
            <button
              key={item.id}
              id={`theme-radio-${item.id}`}
              type="button"
              role="radio"
              aria-checked={selected}
              tabIndex={selected ? 0 : -1}
              onClick={() => onThemeChange(item.id)}
              onKeyDown={(e) => handleKeyDown(e, item.id)}
              className={`group flex flex-col gap-2 p-2 rounded-[10px] border text-left transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-border-focus ${
                selected
                  ? 'border-accent bg-accent-soft'
                  : 'border-border-strong bg-app hover:bg-hover'
              }`}
            >
              {/* Mini app preview */}
              <div
                className="w-full h-11 rounded-[6px] overflow-hidden border border-divider flex relative"
                style={{ backgroundColor: item.preview.app }}
              >
                <div
                  className="w-1/3 h-full border-r border-divider flex flex-col justify-between p-1.5"
                  style={{ backgroundColor: item.preview.sidebar }}
                >
                  <span
                    className="w-2 h-2 rounded-full"
                    style={{ backgroundColor: item.preview.accent }}
                  />
                  <span
                    className="w-4/5 h-1 rounded-full opacity-50"
                    style={{ backgroundColor: item.preview.text }}
                  />
                </div>
                <div
                  className="flex-1 h-full p-1.5 flex flex-col justify-center gap-1"
                  style={{ backgroundColor: item.preview.main }}
                >
                  <span
                    className="w-3/4 h-1.5 rounded-full opacity-80"
                    style={{ backgroundColor: item.preview.text }}
                  />
                  <span
                    className="w-1/2 h-1 rounded-full opacity-40"
                    style={{ backgroundColor: item.preview.text }}
                  />
                </div>
              </div>

              {/* Label + check */}
              <div className="flex items-center justify-between gap-1.5 px-0.5">
                <span
                  className={`text-[12px] font-medium truncate ${
                    selected ? 'text-accent' : 'text-primary'
                  }`}
                >
                  {item.name}
                </span>
                {selected && <Check className="w-3.5 h-3.5 text-accent shrink-0" />}
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );

  return (
    <div className="space-y-5">
      <Section
        title="Color Theme"
        description="Choose a color palette for XENIDE. Selecting a theme previews it immediately."
      >
        <Card className="p-4">
          <div role="radiogroup" aria-label="Color theme" className="space-y-4">
            {renderGroup('Dark', DARK_THEMES)}
            {renderGroup('Light', LIGHT_THEMES)}
          </div>
        </Card>
      </Section>
    </div>
  );
};
