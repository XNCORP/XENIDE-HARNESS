// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Md Rashedul Islam

import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';

function collectFiles(dir: string, out: string[] = []): string[] {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      collectFiles(full, out);
    } else if (/\.(ts|tsx|css)$/.test(entry.name)) {
      out.push(full);
    }
  }
  return out;
}

const FORBIDDEN_PATTERNS: Array<{ name: string; regex: RegExp }> = [
  { name: 'hex literal', regex: /#[0-9a-fA-F]{3,8}\b/g },
  { name: 'rgb/rgba literal', regex: /\brgba?\s*\(/gi },
  { name: 'hsl/hsla literal', regex: /\bhsla?\s*\(/gi },
  { name: 'hwb literal', regex: /\bhwb\s*\(/gi },
  {
    name: 'Tailwind arbitrary color class',
    regex: /\b(?:bg|text|border|ring|from|to|via|fill|stroke|outline|shadow)-\[[^\]]*(?:#|rgb|hsl|hwb|var\(--xs-)[^\]]*\]/gi,
  },
  {
    name: 'named color in style prop',
    regex: /style=\{\{[^}]*\b(?:color|background|backgroundColor|borderColor|fill|stroke)\s*:\s*['"](?:white|black|red|green|blue|gray|grey|orange|yellow|purple|pink|cyan|transparent)['"]/gi,
  },
];

describe('Step 1c: Settings uses only app color tokens (no hardcoded colors)', () => {
  it('src/components/settings/** contains zero hex, rgb, hsl, hwb, arbitrary color classes, or named style colors', () => {
    const settingsDir = path.resolve(process.cwd(), 'src/components/settings');
    const files = collectFiles(settingsDir);
    expect(files.length).toBeGreaterThan(0);

    const violations: string[] = [];
    for (const file of files) {
      const content = fs.readFileSync(file, 'utf8');
      const rel = path.relative(process.cwd(), file).replace(/\\/g, '/');
      const lines = content.split(/\r?\n/);
      lines.forEach((line, idx) => {
        for (const { name, regex } of FORBIDDEN_PATTERNS) {
          regex.lastIndex = 0;
          const match = line.match(regex);
          if (match) {
            violations.push(`${rel}:${idx + 1} [${name}] -> ${match.join(', ')}`);
          }
        }
      });
    }

    expect(violations).toEqual([]);
  });
});
