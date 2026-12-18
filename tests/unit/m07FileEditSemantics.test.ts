import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';
import { AgentEngine, atomicWriteFileSync } from '../../electron/agent/agentEngine';
import { CheckpointManager } from '../../electron/agent/checkpointManager';

describe('M-07: File edit semantics (mixed endings, binary guard, BOM/CRLF write_file, multi_edit rollback)', () => {
  let tmpDir: string;
  let wsDir: string;
  let udDir: string;
  let engine: AgentEngine;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'xcode-m07-'));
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
    vi.restoreAllMocks();
    try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch {}
  });

  it('keeps unchanged lines byte-identical in a mixed-ending file during edit_file', async () => {
    const filePath = path.join(wsDir, 'mixed.txt');
    // line1 has CRLF, line2 has LF, line3 has CRLF
    fs.writeFileSync(filePath, 'line1\r\nline2\nline3\r\n', 'utf8');

    const res = await (engine as any).executeTool('edit_file', {
      path: 'mixed.txt',
      target: 'line2',
      replacement: 'line2_updated',
    });
    expect(res).toContain('Successfully replaced');
    const after = fs.readFileSync(filePath, 'utf8');
    expect(after).toBe('line1\r\nline2_updated\nline3\r\n');
  });

  it('refuses binary / non-UTF-8 files in edit_file and multi_edit', async () => {
    const binPath = path.join(wsDir, 'bin.dat');
    const original = Buffer.from([0x41, 0x42, 0x00, 0x43, 0xff, 0xfe]);
    fs.writeFileSync(binPath, original);

    const res1 = await (engine as any).executeTool('edit_file', {
      path: 'bin.dat',
      target: 'AB',
      replacement: 'XY',
    });
    expect(res1).toMatch(/error.*binary|non-utf-8/i);
    expect(fs.readFileSync(binPath).equals(original)).toBe(true);

    const res2 = await (engine as any).executeTool('multi_edit', {
      edits: [{ path: 'bin.dat', target: 'AB', replacement: 'XY' }],
    });
    expect(res2).toMatch(/error.*binary|non-utf-8/i);
    expect(fs.readFileSync(binPath).equals(original)).toBe(true);
  });

  it('write_file preserves existing UTF-8 BOM and consistent CRLF', async () => {
    const filePath = path.join(wsDir, 'bom_crlf.txt');
    const bom = Buffer.from([0xef, 0xbb, 0xbf]);
    fs.writeFileSync(filePath, Buffer.concat([bom, Buffer.from('a\r\nb\r\n', 'utf8')]));

    await (engine as any).executeTool('write_file', {
      path: 'bom_crlf.txt',
      content: 'x\ny\n',
    });

    const after = fs.readFileSync(filePath);
    expect(after[0]).toBe(0xef);
    expect(after[1]).toBe(0xbb);
    expect(after[2]).toBe(0xbf);
    expect(after.slice(3).toString('utf8')).toBe('x\r\ny\r\n');
  });

  it('multi_edit rolls back file 1 if writing file 2 fails (platform-independent write injection)', async () => {
    const f1 = path.join(wsDir, 'f1.txt');
    const f2 = path.join(wsDir, 'f2.txt');
    fs.writeFileSync(f1, 'orig1', 'utf8');
    fs.writeFileSync(f2, 'orig2', 'utf8');

    (engine as any).atomicWrite = (targetPath: string, data: Buffer | string) => {
      if (targetPath.toLowerCase().endsWith('f2.txt')) {
        throw new Error('Injected write failure for file 2');
      }
      return atomicWriteFileSync(targetPath, data);
    };

    const res = await (engine as any).executeTool('multi_edit', {
      edits: [
        { path: 'f1.txt', target: 'orig1', replacement: 'changed1' },
        { path: 'f2.txt', target: 'orig2', replacement: 'changed2' },
      ],
    });

    expect(res).toMatch(/error|rolled back/i);
    expect(fs.readFileSync(f1, 'utf8')).toBe('orig1');
    expect(fs.readFileSync(f2, 'utf8')).toBe('orig2');
  });
});
