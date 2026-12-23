// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Md Rashedul Islam

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';
import {
  ACTIVITY_WORDS,
  mapToolNameToActivityState,
  pickNextActivityWord,
} from '../../src/components/common/ActivityIndicator';

describe('Phase 3: ActivityIndicator', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('has all 10 required rotating words and never repeats the previous word', () => {
    expect(ACTIVITY_WORDS).toEqual([
      'Thinking',
      'Pondering',
      'Conjugating',
      'Brewing',
      'Noodling',
      'Untangling',
      'Assembling',
      'Percolating',
      'Tinkering',
      'Synthesizing',
    ]);

    for (const prev of ACTIVITY_WORDS) {
      for (const r of [0, 0.25, 0.5, 0.99]) {
        const next = pickNextActivityWord(prev, () => r);
        expect(next).not.toBe(prev);
        expect(ACTIVITY_WORDS).toContain(next);
      }
    }
  });

  it('maps built-in tool names to real activity states', () => {
    expect(mapToolNameToActivityState('read_file')).toBe('Reading file');
    expect(mapToolNameToActivityState('list_dir')).toBe('Reading file');
    expect(mapToolNameToActivityState('write_file')).toBe('Editing');
    expect(mapToolNameToActivityState('edit_file')).toBe('Editing');
    expect(mapToolNameToActivityState('multi_edit')).toBe('Editing');
    expect(mapToolNameToActivityState('run_command')).toBe('Running command');
    expect(mapToolNameToActivityState('grep')).toBe('Searching');
    expect(mapToolNameToActivityState('glob')).toBe('Searching');
    expect(mapToolNameToActivityState('unknown_tool')).toBeUndefined();
  });

  it('supports reduced motion and screen-reader single announcement pattern', () => {
    const src = fs.readFileSync(
      path.resolve(__dirname, '../../src/components/common/ActivityIndicator.tsx'),
      'utf8'
    );
    expect(src).toContain('prefers-reduced-motion: reduce');
    expect(src).toContain('aria-live="polite"');
    expect(src).toContain('aria-hidden="true"');
  });
});
