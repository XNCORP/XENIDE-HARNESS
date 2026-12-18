import { describe, it, expect } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';

const ROOT = path.resolve(__dirname, '../..');

function collectFiles(): string[] {
  const targets = [
    'README.md',
    'SECURITY.md',
    'CODE_OF_CONDUCT.md',
    'CONTRIBUTING.md',
    'RELEASE_CHECKLIST.md',
    'CHANGELOG.md',
    'package.json',
    'CITATION.cff',
  ];

  const files: string[] = [];
  for (const rel of targets) {
    const full = path.join(ROOT, rel);
    if (fs.existsSync(full)) files.push(full);
  }

  const walk = (dir: string, skipSubdir?: string) => {
    if (!fs.existsSync(dir)) return;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (skipSubdir && full === skipSubdir) continue;
        walk(full, skipSubdir);
      } else if (entry.isFile()) {
        files.push(full);
      }
    }
  };

  walk(path.join(ROOT, 'docs'), path.join(ROOT, 'docs', 'dev'));
  // Only include .md files from docs/** (excluding docs/dev/**)
  const filteredDocs = files.filter(
    (f) => !f.startsWith(path.join(ROOT, 'docs') + path.sep) || f.endsWith('.md'),
  );

  const ghDir = path.join(ROOT, '.github');
  const ghFiles: string[] = [];
  const walkGh = (dir: string) => {
    if (!fs.existsSync(dir)) return;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walkGh(full);
      else if (entry.isFile()) ghFiles.push(full);
    }
  };
  walkGh(ghDir);

  return [...filteredDocs, ...ghFiles];
}

describe('Release placeholders & security contact', () => {
  it('contains no leftover placeholders or TODO:/FIXME markers in release docs and metadata', () => {
    const forbidden = [
      'SECURITY_EMAIL',
      'OWNER_NAME',
      'GITHUB_USER',
      'REPO_NAME',
      '<ADDRESS>',
      'lorem ipsum',
      'TODO:',
      'FIXME',
    ];

    const files = collectFiles();
    const hits: string[] = [];

    for (const file of files) {
      const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/);
      const rel = path.relative(ROOT, file).replace(/\\/g, '/');
      lines.forEach((line, idx) => {
        for (const token of forbidden) {
          const matched =
            token === 'lorem ipsum'
              ? line.toLowerCase().includes(token)
              : line.includes(token);
          if (matched) {
            hits.push(`${rel}:${idx + 1} (${token})`);
          }
        }
      });
    }

    expect(hits).toEqual([]);
  });

  it('sets xenide.harness@gmail.com in SECURITY.md and CODE_OF_CONDUCT.md', () => {
    const securityMd = fs.readFileSync(path.join(ROOT, 'SECURITY.md'), 'utf8');
    const cocMd = fs.readFileSync(path.join(ROOT, 'CODE_OF_CONDUCT.md'), 'utf8');

    expect(securityMd).toContain('xenide.harness@gmail.com');
    expect(cocMd).toContain('xenide.harness@gmail.com');
  });
});
