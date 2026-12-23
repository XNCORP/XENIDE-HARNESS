// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Md Rashedul Islam

import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { ConfigManager } from '../../electron/services/configManager';
import { ConfigSaveSchema } from '../../electron/ipc/schemas';
import { resolveTheme, isLightTheme, isValidThemeId, migrateThemeId, VALID_THEME_IDS } from '../../src/lib/theme';

describe('Phase 1: Themes & Appearance', () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'xenide-theme-'));
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('validates all 14 theme IDs in ConfigSaveSchema', () => {
    expect(VALID_THEME_IDS).toHaveLength(14);
    for (const id of VALID_THEME_IDS) {
      expect(ConfigSaveSchema.safeParse({ theme: id }).success).toBe(true);
    }
    expect(ConfigSaveSchema.safeParse({ theme: 'neon-invalid' }).success).toBe(false);
  });

  it('persists valid theme across ConfigManager reload and migrates legacy theme IDs without warning', async () => {
    const cm1 = new ConfigManager(tmpDir);
    expect(cm1.getPublic().theme).toBe('system');

    await cm1.save({ theme: 'tokyo-night' });
    const cm2 = new ConfigManager(tmpDir);
    expect(cm2.getPublic().theme).toBe('tokyo-night');

    const cfgPath = path.join(tmpDir, 'xlaude_config.json');
    for (const [legacy, expected] of [
      ['midnight', 'tokyo-night'],
      ['forest', 'emerald'],
      ['rose', 'dracula'],
      ['violet', 'catppuccin'],
      ['arctic', 'frost'],
    ] as const) {
      const raw = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
      raw.theme = legacy;
      fs.writeFileSync(cfgPath, JSON.stringify(raw, null, 2), 'utf8');

      const cmMig = new ConfigManager(tmpDir);
      expect(cmMig.getPublic().theme).toBe(expected);
      expect(cmMig.getPublic().configWarnings ?? []).toEqual([]);
    }

    // Corrupt theme field falls back to 'system'
    const raw = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
    raw.theme = 'invalid-theme-xyz';
    fs.writeFileSync(cfgPath, JSON.stringify(raw, null, 2), 'utf8');

    const cm3 = new ConfigManager(tmpDir);
    expect(cm3.getPublic().theme).toBe('system');
  });

  it('resolves system theme from OS preference and identifies light vs dark themes', () => {
    expect(resolveTheme('system', true)).toBe('dark');
    expect(resolveTheme('system', false)).toBe('light');
    expect(resolveTheme(undefined, false)).toBe('light');
    expect(resolveTheme('tokyo-night', false)).toBe('tokyo-night');
    expect(resolveTheme('frost', true)).toBe('frost');
    expect(migrateThemeId('midnight')).toBe('tokyo-night');
    expect(isValidThemeId('dracula')).toBe(true);
    expect(isValidThemeId('midnight')).toBe(false);

    for (const lightId of ['light', 'paper', 'solar-light', 'frost'] as const) {
      expect(isLightTheme(lightId)).toBe(true);
    }
    for (const darkId of ['dark', 'obsidian', 'graphite', 'tokyo-night', 'nord', 'dracula', 'catppuccin', 'emerald', 'amber'] as const) {
      expect(isLightTheme(darkId)).toBe(false);
    }
  });
});
