// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Md Rashedul Islam

import * as fs from 'fs';
import * as path from 'path';

export const IGNORED_NESTED_DIRS = new Set([
  'node_modules',
  '.git',
  '.venv',
  'venv',
  'target',
  '__pycache__',
  '.next',
  '.turbo',
  'coverage',
  '.vite',
  '.cache',
  'playwright-report',
  'test-results',
  'obj',
  'bin',
]);

export const IGNORED_ROOT_DIRS = new Set([
  'dist',
  'dist-electron',
  'dist-build',
  '.dist-staging',
  '.dist-electron-staging',
  'release',
  'checkpoints',
  'build',
  'output',
  'out',
  'win-unpacked',
]);

export function shouldIgnoreWatchPath(rootPath: string, targetPath: string): boolean {
  if (!rootPath || !targetPath) return false;
  const rel = path.relative(rootPath, targetPath).replace(/\\/g, '/');
  if (!rel || rel === '.') return false;
  if (rel.startsWith('..')) return true;
  const parts = rel.split('/').filter(Boolean);
  if (parts.length === 0) return false;
  if (IGNORED_ROOT_DIRS.has(parts[0])) return true;
  for (const part of parts) {
    if (IGNORED_NESTED_DIRS.has(part)) return true;
  }
  return false;
}

export interface WatcherEvent {
  event: string;
  path: string;
}

export function createWatcherBatcher(
  onFlush: (events: WatcherEvent[]) => void,
  delayMs = 200,
  maxEvents = 200
) {
  let timer: NodeJS.Timeout | null = null;
  let pending: WatcherEvent[] = [];
  let seen = new Set<string>();
  let overflowed = false;

  const flush = () => {
    timer = null;
    if (overflowed) {
      pending = [];
      seen.clear();
      overflowed = false;
      onFlush([{ event: 'refresh-all', path: '' }]);
      return;
    }
    const events = pending;
    pending = [];
    seen.clear();
    if (events.length > 0) {
      onFlush(events);
    }
  };

  return {
    push(event: string, relPath: string) {
      if (!overflowed) {
        const key = `${event}\0${relPath}`;
        if (!seen.has(key)) {
          seen.add(key);
          pending.push({ event, path: relPath });
          if (pending.length > maxEvents) {
            overflowed = true;
            pending = [];
            seen.clear();
          }
        }
      }
      if (!timer) {
        timer = setTimeout(flush, delayMs);
      }
    },
    clear() {
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
      pending = [];
      seen.clear();
      overflowed = false;
    },
  };
}

export async function indexWorkspaceFiles(
  rootPath: string,
  query?: string,
  limit = 2500
): Promise<string[]> {
  if (!rootPath) return [];
  const results: string[] = [];
  const qLower = query ? query.trim().toLowerCase() : '';
  const maxEntries = Math.max(1, Math.min(limit, 5000));

  async function walk(dir: string, isRoot: boolean) {
    if (results.length >= maxEntries) return;
    let entries: fs.Dirent[];
    try {
      entries = await fs.promises.readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (results.length >= maxEntries) return;
      if (entry.isSymbolicLink()) continue;
      if (entry.isDirectory()) {
        if (IGNORED_NESTED_DIRS.has(entry.name)) continue;
        if (isRoot && IGNORED_ROOT_DIRS.has(entry.name)) continue;
        await walk(path.join(dir, entry.name), false);
      } else if (entry.isFile()) {
        const fullPath = path.join(dir, entry.name);
        if (!qLower || fullPath.toLowerCase().includes(qLower)) {
          results.push(fullPath);
        }
      }
    }
  }

  await walk(rootPath, true);
  return results;
}
