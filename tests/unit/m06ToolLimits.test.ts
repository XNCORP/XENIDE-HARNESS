import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';
import { AgentEngine } from '../../electron/agent/agentEngine';
import { CheckpointManager } from '../../electron/agent/checkpointManager';

describe('M-06: Agent tool limits (streaming read_file, list/glob caps, async bounded regex grep)', () => {
  let tmpDir: string;
  let wsDir: string;
  let udDir: string;
  let engine: AgentEngine;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'xcode-m06-'));
    wsDir = path.join(tmpDir, 'ws');
    udDir = path.join(tmpDir, 'ud');
    fs.mkdirSync(wsDir, { recursive: true });
    fs.mkdirSync(udDir, { recursive: true });
    engine = new AgentEngine(
      wsDir,
      {
        baseUrl: 'https://api.openai.com/v1',
        apiKey: 'k',
        selectedModel: 'gpt-4o',
        permissionMode: 'auto-all',
      } as any,
      new CheckpointManager(udDir)
    );
  });

  afterEach(() => {
    try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch {}
  });

  it('read_file with offset/limit streams large files fast and provides next offset hint', async () => {
    const bigPath = path.join(wsDir, 'big.txt');
    // ~25MB file (~500,000 lines)
    const chunk = Array.from({ length: 10000 }, (_, i) => `line_data_${i}_${'x'.repeat(35)}`).join('\n') + '\n';
    const fd = fs.openSync(bigPath, 'w');
    for (let i = 0; i < 50; i++) {
      fs.writeSync(fd, chunk);
    }
    fs.closeSync(fd);

    const t0 = performance.now();
    const out = await (engine as any).executeTool('read_file', {
      path: 'big.txt',
      offset: 50,
      limit: 5,
    });
    const elapsed = performance.now() - t0;

    expect(elapsed).toBeLessThan(1500);
    expect(out).toContain('50\t');
    expect(out).toContain('54\t');
    expect(out).not.toContain('55\t');
    expect(out).toMatch(/offset[=:\s]+55/i);
  });

  it('list_dir and glob include visible truncation notices at cap', async () => {
    const manyDir = path.join(wsDir, 'many');
    fs.mkdirSync(manyDir, { recursive: true });
    for (let i = 0; i < 2050; i++) {
      fs.writeFileSync(path.join(manyDir, `f_${String(i).padStart(4, '0')}.txt`), '', 'utf8');
    }

    const listOut = await (engine as any).executeTool('list_dir', { path: 'many' });
    expect(listOut).toContain('truncated at 2000');

    const globOut = await (engine as any).executeTool('glob', { pattern: '**/*.txt', path: 'many' });
    expect(globOut).toContain('truncated at 500');
  });

  it('grep stops catastrophic ReDoS pattern via time limit without hanging', async () => {
    fs.writeFileSync(path.join(wsDir, 'evil.txt'), 'a'.repeat(26) + '!\n', 'utf8');
    const t0 = performance.now();
    const out = await (engine as any).executeTool('grep', {
      query: '(a+)+$',
      is_regex: true,
    });
    const elapsed = performance.now() - t0;

    expect(elapsed).toBeLessThan(6000);
    expect(out).toMatch(/timed out|time limit/i);
  }, 15000);
});
