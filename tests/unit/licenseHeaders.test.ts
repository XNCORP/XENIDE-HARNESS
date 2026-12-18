import { describe, it, expect } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';

function collectSourceFiles(dir: string, exts: Set<string>, out: string[] = []): string[] {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      collectSourceFiles(full, exts, out);
    } else if (entry.isFile() && exts.has(path.extname(entry.name).toLowerCase())) {
      out.push(full);
    }
  }
  return out;
}

describe('A6: LICENSE, NOTICE, and SPDX headers', () => {
  const root = path.resolve(__dirname, '../..');

  it('LICENSE is unmodified Apache-2.0 and NOTICE names copyright holder and year', () => {
    const license = fs.readFileSync(path.join(root, 'LICENSE'), 'utf8');
    expect(license).toContain('Apache License');
    expect(license).toContain('Version 2.0, January 2004');
    expect(license).toContain('http://www.apache.org/licenses/');
    expect(license).toContain('END OF TERMS AND CONDITIONS');

    const notice = fs.readFileSync(path.join(root, 'NOTICE'), 'utf8');
    expect(notice).toContain('XENIDE');
    expect(notice).toContain('Copyright 2026 Md Rashedul Islam');
  });

  it('every first-party .ts/.tsx/.cjs/.mjs file under electron/, src/, shared/, scripts/ has 2-line SPDX header', () => {
    const exts = new Set(['.ts', '.tsx', '.cjs', '.mjs']);
    const dirs = ['electron', 'src', 'shared', 'scripts'];
    const files = dirs.flatMap((d) => collectSourceFiles(path.join(root, d), exts));
    expect(files.length).toBeGreaterThan(50);

    const missing: string[] = [];
    for (const file of files) {
      const text = fs.readFileSync(file, 'utf8');
      const lines = text.split(/\r?\n/);
      const hasSpdx = lines[0]?.trim() === '// SPDX-License-Identifier: Apache-2.0';
      const hasCopyright = lines[1]?.trim() === '// Copyright (c) 2026 Md Rashedul Islam';
      if (!hasSpdx || !hasCopyright) {
        missing.push(path.relative(root, file));
      }
    }
    expect(missing).toEqual([]);
  });

  it('contains no XENON CORPORATION mentions outside docs/dev/*.md', () => {
    const skipDirs = new Set(['node_modules', '.git', 'dist', 'dist-electron', 'output', '.dist-staging', '.dist-electron-staging']);
    const skipFiles = new Set(['package-lock.json', 'THIRD_PARTY_NOTICES.md', 'LICENSE']);
    const hits: string[] = [];

    const walk = (dir: string) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        if (entry.isDirectory()) {
          if (skipDirs.has(entry.name)) continue;
          const relDir = path.relative(root, path.join(dir, entry.name)).replace(/\\/g, '/');
          if (relDir === 'docs/dev') continue;
          walk(path.join(dir, entry.name));
        } else if (entry.isFile()) {
          if (skipFiles.has(entry.name)) continue;
          const full = path.join(dir, entry.name);
          const rel = path.relative(root, full).replace(/\\/g, '/');
          if (rel === 'tests/unit/licenseHeaders.test.ts') continue;
          const ext = path.extname(entry.name).toLowerCase();
          if (['.png', '.jpg', '.jpeg', '.ico', '.woff2', '.ttf', '.zip', '.exe'].includes(ext)) continue;
          const text = fs.readFileSync(full, 'utf8');
          if (/xenon corporation/i.test(text)) {
            hits.push(rel);
          }
        }
      }
    };

    walk(root);
    expect(hits).toEqual([]);
  });
});
