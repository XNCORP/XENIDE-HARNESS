import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';
import {
  shouldIgnoreWatchPath,
  createWatcherBatcher,
  indexWorkspaceFiles,
} from '../../electron/services/workspaceWatcherUtils';

describe('M-15 Workspace watcher & file index', () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'xcode-m15-'));
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('ignores nested build/venv/cache dirs and root-only dist/release/checkpoints while keeping nested user dist dirs', () => {
    expect(shouldIgnoreWatchPath(tmpDir, path.join(tmpDir, 'node_modules', 'pkg', 'index.js'))).toBe(true);
    expect(shouldIgnoreWatchPath(tmpDir, path.join(tmpDir, '.venv', 'Lib', 'site.py'))).toBe(true);
    expect(shouldIgnoreWatchPath(tmpDir, path.join(tmpDir, 'src', '__pycache__', 'a.pyc'))).toBe(true);
    expect(shouldIgnoreWatchPath(tmpDir, path.join(tmpDir, 'target', 'debug', 'app.exe'))).toBe(true);
    expect(shouldIgnoreWatchPath(tmpDir, path.join(tmpDir, '.turbo', 'cache.json'))).toBe(true);
    expect(shouldIgnoreWatchPath(tmpDir, path.join(tmpDir, 'coverage', 'lcov.info'))).toBe(true);
    expect(shouldIgnoreWatchPath(tmpDir, path.join(tmpDir, '.vite', 'deps.json'))).toBe(true);

    // Root-only output dirs are ignored
    expect(shouldIgnoreWatchPath(tmpDir, path.join(tmpDir, 'dist', 'bundle.js'))).toBe(true);
    expect(shouldIgnoreWatchPath(tmpDir, path.join(tmpDir, 'release', 'setup.exe'))).toBe(true);
    expect(shouldIgnoreWatchPath(tmpDir, path.join(tmpDir, 'checkpoints', 'cp1.json'))).toBe(true);

    // Nested user dirs named dist or build are NOT ignored
    expect(shouldIgnoreWatchPath(tmpDir, path.join(tmpDir, 'src', 'dist', 'helper.ts'))).toBe(false);
    expect(shouldIgnoreWatchPath(tmpDir, path.join(tmpDir, 'packages', 'ui', 'build', 'config.ts'))).toBe(false);
  });

  it('collapses a 5000-event burst into a single refresh-all IPC batch instead of sending 5000 events', async () => {
    vi.useFakeTimers();
    const sentBatches: Array<Array<{ event: string; path: string }>> = [];
    const batcher = createWatcherBatcher((events) => {
      sentBatches.push(events);
    }, 200, 200);

    for (let i = 0; i < 5000; i++) {
      batcher.push('add', `src/file-${i}.ts`);
    }

    await vi.advanceTimersByTimeAsync(250);
    vi.useRealTimers();

    expect(sentBatches.length).toBe(1);
    expect(sentBatches[0]).toEqual([{ event: 'refresh-all', path: '' }]);
  });

  it('tracks addDir and unlinkDir events in normal small batches', async () => {
    vi.useFakeTimers();
    const sentBatches: Array<Array<{ event: string; path: string }>> = [];
    const batcher = createWatcherBatcher((events) => {
      sentBatches.push(events);
    }, 200, 200);

    batcher.push('addDir', 'src/new-folder');
    batcher.push('unlinkDir', 'src/old-folder');
    await vi.advanceTimersByTimeAsync(250);
    vi.useRealTimers();

    expect(sentBatches.length).toBe(1);
    expect(sentBatches[0]).toEqual([
      { event: 'addDir', path: 'src/new-folder' },
      { event: 'unlinkDir', path: 'src/old-folder' },
    ]);
  });

  it('indexes workspace files in main process ignoring build/venv dirs and supporting query filtering', async () => {
    fs.mkdirSync(path.join(tmpDir, 'src'), { recursive: true });
    fs.mkdirSync(path.join(tmpDir, '.venv'), { recursive: true });
    fs.mkdirSync(path.join(tmpDir, 'dist'), { recursive: true });
    fs.writeFileSync(path.join(tmpDir, 'src', 'app.ts'), 'export const a = 1;');
    fs.writeFileSync(path.join(tmpDir, 'src', 'utils.ts'), 'export const b = 2;');
    fs.writeFileSync(path.join(tmpDir, '.venv', 'ignore.py'), 'x = 1');
    fs.writeFileSync(path.join(tmpDir, 'dist', 'ignore.js'), 'x = 1');

    const allFiles = await indexWorkspaceFiles(tmpDir);
    expect(allFiles.length).toBe(2);
    expect(allFiles.some((f) => f.endsWith('app.ts'))).toBe(true);
    expect(allFiles.some((f) => f.includes('.venv') || f.includes('dist'))).toBe(false);

    const filtered = await indexWorkspaceFiles(tmpDir, 'utils');
    expect(filtered.length).toBe(1);
    expect(filtered[0]).toContain('utils.ts');
  });
});
