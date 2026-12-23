// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Md Rashedul Islam

import { useEffect, useState } from 'react';
import type { ThemeId } from '../types';

export type ResolvedThemeId = Exclude<ThemeId, 'system'>;

export interface ThemeMeta {
  id: ThemeId;
  name: string;
  base: 'dark' | 'light';
  preview: {
    app: string;
    sidebar: string;
    main: string;
    elevated: string;
    text: string;
    accent: string;
  };
}

export const VALID_THEME_IDS: readonly ThemeId[] = [
  'system',
  'dark',
  'light',
  'obsidian',
  'graphite',
  'tokyo-night',
  'nord',
  'dracula',
  'catppuccin',
  'emerald',
  'amber',
  'paper',
  'solar-light',
  'frost',
] as const;

export const LEGACY_THEME_MIGRATIONS: Record<string, ThemeId> = {
  midnight: 'tokyo-night',
  forest: 'emerald',
  rose: 'dracula',
  violet: 'catppuccin',
  arctic: 'frost',
};

export const THEMES: readonly ThemeMeta[] = [
  {
    id: 'system',
    name: 'System',
    base: 'dark',
    preview: {
      app: '#121212',
      sidebar: '#171717',
      main: '#1b1b1b',
      elevated: '#222222',
      text: '#ececec',
      accent: '#d97757',
    },
  },
  {
    id: 'dark',
    name: 'Dark',
    base: 'dark',
    preview: {
      app: '#121212',
      sidebar: '#171717',
      main: '#1b1b1b',
      elevated: '#222222',
      text: '#ececec',
      accent: '#d97757',
    },
  },
  {
    id: 'obsidian',
    name: 'Obsidian',
    base: 'dark',
    preview: {
      app: '#000000',
      sidebar: '#060607',
      main: '#0b0b0c',
      elevated: '#141416',
      text: '#f2f2f2',
      accent: '#3ecfcf',
    },
  },
  {
    id: 'graphite',
    name: 'Graphite',
    base: 'dark',
    preview: {
      app: '#1a1c1f',
      sidebar: '#1e2024',
      main: '#22252a',
      elevated: '#2a2e35',
      text: '#e6e8eb',
      accent: '#7aa2f7',
    },
  },
  {
    id: 'tokyo-night',
    name: 'Tokyo Night',
    base: 'dark',
    preview: {
      app: '#16161e',
      sidebar: '#181822',
      main: '#1a1b26',
      elevated: '#232535',
      text: '#c0caf5',
      accent: '#bb9af7',
    },
  },
  {
    id: 'nord',
    name: 'Nord',
    base: 'dark',
    preview: {
      app: '#272c36',
      sidebar: '#2a303b',
      main: '#2e3440',
      elevated: '#373e4c',
      text: '#eceff4',
      accent: '#88c0d0',
    },
  },
  {
    id: 'dracula',
    name: 'Dracula',
    base: 'dark',
    preview: {
      app: '#21222c',
      sidebar: '#242631',
      main: '#282a36',
      elevated: '#323544',
      text: '#f8f8f2',
      accent: '#ff79c6',
    },
  },
  {
    id: 'catppuccin',
    name: 'Catppuccin',
    base: 'dark',
    preview: {
      app: '#181825',
      sidebar: '#1b1b29',
      main: '#1e1e2e',
      elevated: '#27273a',
      text: '#cdd6f4',
      accent: '#cba6f7',
    },
  },
  {
    id: 'emerald',
    name: 'Emerald',
    base: 'dark',
    preview: {
      app: '#0b1210',
      sidebar: '#0e1613',
      main: '#111a17',
      elevated: '#182420',
      text: '#e3f1ea',
      accent: '#34d399',
    },
  },
  {
    id: 'amber',
    name: 'Amber',
    base: 'dark',
    preview: {
      app: '#14100b',
      sidebar: '#18130d',
      main: '#1c1710',
      elevated: '#251f16',
      text: '#f3ead9',
      accent: '#f5a524',
    },
  },
  {
    id: 'light',
    name: 'Light',
    base: 'light',
    preview: {
      app: '#f6f6f7',
      sidebar: '#fbfbfc',
      main: '#ffffff',
      elevated: '#ffffff',
      text: '#1c1c1f',
      accent: '#4f3fc7',
    },
  },
  {
    id: 'paper',
    name: 'Paper',
    base: 'light',
    preview: {
      app: '#f3eee3',
      sidebar: '#f7f3ea',
      main: '#fbf8f1',
      elevated: '#ffffff',
      text: '#2b2620',
      accent: '#9a5b13',
    },
  },
  {
    id: 'solar-light',
    name: 'Solar Light',
    base: 'light',
    preview: {
      app: '#eee8d5',
      sidebar: '#f5f0e0',
      main: '#fdf6e3',
      elevated: '#fffdf7',
      text: '#073642',
      accent: '#196196',
    },
  },
  {
    id: 'frost',
    name: 'Frost',
    base: 'light',
    preview: {
      app: '#e8eef5',
      sidebar: '#f0f5fa',
      main: '#f8fbff',
      elevated: '#ffffff',
      text: '#14202e',
      accent: '#095eb5',
    },
  },
] as const;

export function isValidThemeId(val: unknown): val is ThemeId {
  return typeof val === 'string' && (VALID_THEME_IDS as readonly string[]).includes(val);
}

export function migrateThemeId(val: unknown): ThemeId {
  if (isValidThemeId(val)) return val;
  if (typeof val === 'string' && val in LEGACY_THEME_MIGRATIONS) {
    return LEGACY_THEME_MIGRATIONS[val];
  }
  return 'system';
}

export function resolveTheme(theme: ThemeId | undefined, prefersDark = true): ResolvedThemeId {
  const normalized = migrateThemeId(theme);
  if (normalized === 'system') {
    return prefersDark ? 'dark' : 'light';
  }
  return normalized;
}

export function isLightTheme(resolved: ResolvedThemeId): boolean {
  return resolved === 'light' || resolved === 'paper' || resolved === 'solar-light' || resolved === 'frost';
}

export function getSystemPrefersDark(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return true;
  }
  return window.matchMedia('(prefers-color-scheme: dark)').matches;
}

export function applyThemeToDocument(theme: ThemeId | undefined, prefersDark = getSystemPrefersDark()): ResolvedThemeId {
  const resolved = resolveTheme(theme, prefersDark);
  if (typeof document !== 'undefined') {
    const root = document.documentElement;
    root.setAttribute('data-theme', resolved);
    root.setAttribute('data-theme-base', isLightTheme(resolved) ? 'light' : 'dark');
  }
  return resolved;
}

export function useTheme(theme: ThemeId | undefined) {
  const [prefersDark, setPrefersDark] = useState<boolean>(() => getSystemPrefersDark());

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    setPrefersDark(mq.matches);
    const onChange = (e: MediaQueryListEvent) => setPrefersDark(e.matches);
    if (typeof mq.addEventListener === 'function') {
      mq.addEventListener('change', onChange);
      return () => mq.removeEventListener('change', onChange);
    }
    mq.addListener(onChange);
    return () => mq.removeListener(onChange);
  }, []);

  const resolvedTheme = resolveTheme(theme, prefersDark);
  const isLight = isLightTheme(resolvedTheme);

  useEffect(() => {
    applyThemeToDocument(theme, prefersDark);
  }, [theme, prefersDark]);

  return { resolvedTheme, isLight };
}
