// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Md Rashedul Islam

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const SKIP_DIRS = new Set(['node_modules', 'dist', 'dist-electron', 'output', '.git', '.dist-staging', '.dist-electron-staging']);

function collectMarkdownFiles(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (SKIP_DIRS.has(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) collectMarkdownFiles(full, out);
    else if (entry.isFile() && entry.name.toLowerCase().endsWith('.md')) out.push(full);
  }
  return out;
}

function headingSlug(text) {
  return text
    .toLowerCase()
    .replace(/`([^`]+)`/g, '$1')
    .replace(/[^\w\s-]/g, '')
    .trim()
    .replace(/\s+/g, '-');
}

function getAnchors(content) {
  const anchors = new Set();
  let inFence = false;
  for (const line of content.split(/\r?\n/)) {
    if (/^\s*```/.test(line)) {
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;
    const m = line.match(/^#{1,6}\s+(.+)$/);
    if (m) anchors.add(headingSlug(m[1]));
  }
  return anchors;
}

const mdFiles = collectMarkdownFiles(rootDir);
const anchorCache = new Map();
for (const f of mdFiles) {
  anchorCache.set(f, getAnchors(fs.readFileSync(f, 'utf8')));
}

const errors = [];
for (const file of mdFiles) {
  const rel = path.relative(rootDir, file);
  const content = fs.readFileSync(file, 'utf8');
  const lines = content.split(/\r?\n/);
  let inFence = false;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (/^\s*```/.test(line)) {
      if (!inFence && line.trim() === '```') {
        errors.push(`${rel}:${i + 1}: Fenced code block missing language tag`);
      }
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;

    // Match markdown links [label](target) ignoring images/http/mailto
    const linkRe = /!?\[[^\]]*\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g;
    let match;
    while ((match = linkRe.exec(line)) !== null) {
      const target = match[1];
      if (/^(https?:|mailto:|tel:|data:|#?$)/i.test(target)) continue;

      const [filePart, hashPart] = target.split('#');
      if (!filePart && hashPart) {
        const anchors = anchorCache.get(file);
        if (!anchors?.has(hashPart.toLowerCase())) {
          errors.push(`${rel}:${i + 1}: Broken local anchor #${hashPart}`);
        }
        continue;
      }

      const resolved = path.resolve(path.dirname(file), filePart);
      if (!fs.existsSync(resolved)) {
        errors.push(`${rel}:${i + 1}: Broken relative link "${target}"`);
      } else if (hashPart && resolved.toLowerCase().endsWith('.md')) {
        const targetAnchors = anchorCache.get(resolved) || getAnchors(fs.readFileSync(resolved, 'utf8'));
        if (!targetAnchors.has(hashPart.toLowerCase())) {
          errors.push(`${rel}:${i + 1}: Broken anchor "${target}"`);
        }
      }
    }
  }
}

if (errors.length > 0) {
  console.error('Markdown lint failed:\n' + errors.join('\n'));
  process.exit(1);
}
console.log(`Checked ${mdFiles.length} markdown files: 0 broken links, 0 untagged code fences.`);
