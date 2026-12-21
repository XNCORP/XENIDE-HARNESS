// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Md Rashedul Islam

import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { ConfigManager } from '../../electron/services/configManager';
import { ConfigSaveSchema } from '../../electron/ipc/schemas';
import { resolveTheme, isLightTheme, isValidThemeId, VALID_THEME_IDS } from '../../src/lib/theme';

describe('Phase 4: Themes & Appearance', () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'xenide-theme-'));
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('validates theme IDs in ConfigSaveSchema', () => {
    for (const id of VALID_THEME_IDS) {
      expect(ConfigSaveSchema.safeParse({ theme: id }).success).toBe(true);
    }
    expect(ConfigSaveSchema.safeParse({ theme: 'neon-invalid' }).success).toBe(false);
  });

  it('persists valid theme across ConfigManager reload and falls back to system on invalid stored theme', async () => {
    const cm1 = new ConfigManager(tmpDir);
    expect(cm1.getPublic().theme).toBe('system');

    await cm1.save({ theme: 'forest' });
    const cm2 = new ConfigManager(tmpDir);
    expect(cm2.getPublic().theme).toBe('forest');

    // Corrupt theme field in stored JSON
    const cfgPath = path.join(tmpDir, 'xlaude_config.json');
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
    expect(resolveTheme('midnight', false)).toBe('midnight');
    expect(resolveTheme('arctic', true)).toBe('arctic');
    expect(isValidThemeId('rose')).toBe(true);
    expect(isValidThemeId('unknown')).toBe(false);

    expect(isLightTheme('light')).toBe(true);
    expect(isLightTheme('arctic')).toBe(true);
    expect(isLightTheme('dark')).toBe(false);
    expect(isLightTheme('midnight')).toBe(false);
    expect(isLightTheme('forest')).toBe(false);
    expect(isLightTheme('rose')).toBe(false);
    expect(isLightTheme('violet')).toBe(false);
  });
});
