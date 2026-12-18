import { describe, it, expect, beforeAll } from 'vitest';
import * as os from 'os';
import * as path from 'path';
import * as fs from 'fs';
import {
  evaluateToolPolicy,
  canonicalizePath,
  isCommandBlockedBySafety,
} from '../../electron/agent/permissionPolicy';
import { checkToolHasSecret } from '../../electron/agent/agentEngine';

describe('Part C: Microbenchmarks', () => {
  const ws = path.resolve(os.tmpdir(), 'bench-ws');
  const user = path.resolve(os.tmpdir(), 'bench-usr');

  beforeAll(() => {
    try { fs.mkdirSync(ws, { recursive: true }); } catch {}
    try { fs.mkdirSync(user, { recursive: true }); } catch {}
    fs.writeFileSync(path.join(ws, 'file.txt'), 'content');
  });

  it('evaluateToolPolicy: 10,000 iterations (10x headroom)', () => {
    const input = { path: 'file.txt' };
    const rules = [{ id: 'r1', tool: 'write_file', pattern: '*.txt', action: 'ask' as const }];

    // Warmup
    for (let i = 0; i < 100; i++) {
      evaluateToolPolicy({
        tool: 'write_file',
        input,
        mode: 'ask',
        workspaceRoot: ws,
        userDataPath: user,
        rules,
      });
    }

    const t0 = performance.now();
    for (let i = 0; i < 10000; i++) {
      evaluateToolPolicy({
        tool: 'write_file',
        input,
        mode: 'ask',
        workspaceRoot: ws,
        userDataPath: user,
        rules,
      });
    }
    const duration = performance.now() - t0;
    console.log(`evaluateToolPolicy 10k (uncached FS) took: ${duration.toFixed(2)}ms`);
    expect(duration).toBeLessThan(15000);
  }, 30000);

  it('canonicalizePath: 1,000 iterations (uncached FS, 10x headroom)', () => {
    const t0 = performance.now();
    for (let i = 0; i < 1000; i++) {
      canonicalizePath('file.txt', ws);
    }
    const duration = performance.now() - t0;
    console.log(`canonicalizePath 1k (uncached FS) took: ${duration.toFixed(2)}ms`);
    expect(duration).toBeLessThan(5000);
  });

  it('isCommandBlockedBySafety: 10,000 iterations < 500ms', () => {
    const t0 = performance.now();
    for (let i = 0; i < 10000; i++) {
      isCommandBlockedBySafety('git status --short');
    }
    const duration = performance.now() - t0;
    console.log(`isCommandBlockedBySafety 10k took: ${duration.toFixed(2)}ms`);
    expect(duration).toBeLessThan(500);
  });

  it('checkToolHasSecret: 1,000 iterations (uncached FS, 10x headroom)', () => {
    const t0 = performance.now();
    for (let i = 0; i < 1000; i++) {
      checkToolHasSecret('read_file', { path: 'src/components/index.ts' }, ws);
    }
    const duration = performance.now() - t0;
    console.log(`checkToolHasSecret 1k (uncached FS) took: ${duration.toFixed(2)}ms`);
    expect(duration).toBeLessThan(3000);
  });
});
