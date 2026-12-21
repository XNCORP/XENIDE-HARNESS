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
  'midnight',
  'forest',
  'rose',
  'violet',
  'arctic',
] as const;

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
    id: 'light',
    name: 'Light',
    base: 'light',
    preview: {
      app: '#f4f3f1',
      sidebar: '#faf9f7',
      main: '#ffffff',
      elevated: '#ffffff',
      text: '#1f1e1d',
      accent: '#b4532f',
    },
  },
  {
    id: 'midnight',
    name: 'Midnight',
    base: 'dark',
    preview: {
      app: '#0b1020',
      sidebar: '#10172a',
      main: '#141c33',
      elevated: '#1c2540',
      text: '#e6e9f5',
      accent: '#6c8cff',
    },
  },
  {
    id: 'forest',
    name: 'Forest',
    base: 'dark',
    preview: {
      app: '#0e1512',
      sidebar: '#131c18',
      main: '#17231d',
      elevated: '#1f2e26',
      text: '#e4efe8',
      accent: '#4cc38a',
    },
  },
  {
    id: 'rose',
    name: 'Rose',
    base: 'dark',
    preview: {
      app: '#161013',
      sidebar: '#1d151a',
      main: '#241a20',
      elevated: '#2e2129',
      text: '#f3e8ec',
      accent: '#f0719b',
    },
  },
  {
    id: 'violet',
    name: 'Violet',
    base: 'dark',
    preview: {
      app: '#110f18',
      sidebar: '#171422',
      main: '#1d192b',
      elevated: '#262137',
      text: '#ebe8f6',
      accent: '#a78bfa',
    },
  },
  {
    id: 'arctic',
    name: 'Arctic',
    base: 'light',
    preview: {
      app: '#eaf0f6',
      sidebar: '#f3f7fb',
      main: '#ffffff',
      elevated: '#ffffff',
      text: '#16222e',
      accent: '#1d6fa5',
    },
  },
] as const;

export function isValidThemeId(val: unknown): val is ThemeId {
  return typeof val === 'string' && (VALID_THEME_IDS as readonly string[]).includes(val);
}

export function resolveTheme(theme: ThemeId | undefined, prefersDark = true): ResolvedThemeId {
  const normalized: ThemeId = isValidThemeId(theme) ? theme : 'system';
  if (normalized === 'system') {
    return prefersDark ? 'dark' : 'light';
  }
  return normalized;
}

export function isLightTheme(resolved: ResolvedThemeId): boolean {
  return resolved === 'light' || resolved === 'arctic';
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
