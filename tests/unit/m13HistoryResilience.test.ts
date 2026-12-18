import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';
import { IdeHistoryManager } from '../../electron/services/ideHistoryManager';
import { ThreadManager } from '../../electron/services/threadManager';

describe('M-13: History managers backup on corrupt read, startup tmp cleanup, single-read save', () => {
  let tmpDir: string;
  let wsDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'xcode-m13-'));
    wsDir = path.join(tmpDir, 'ws');
    fs.mkdirSync(wsDir, { recursive: true });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch {}
  });

  it('cleans up stale .tmp files on startup in both IdeHistoryManager and ThreadManager', () => {
    const ideDir = path.join(tmpDir, 'ide-history');
    const threadsDir = path.join(tmpDir, 'threads');
    fs.mkdirSync(ideDir, { recursive: true });
    fs.mkdirSync(threadsDir, { recursive: true });
    const stale1 = path.join(ideDir, 'abc.json.123.tmp');
    const stale2 = path.join(threadsDir, 't1.json.456.tmp');
    fs.writeFileSync(stale1, 'partial', 'utf8');
    fs.writeFileSync(stale2, 'partial', 'utf8');

    new IdeHistoryManager(tmpDir);
    new ThreadManager(tmpDir);

    expect(fs.existsSync(stale1)).toBe(false);
    expect(fs.existsSync(stale2)).toBe(false);
  });

  it('preserves corrupt file as .corrupt.* and recovers from .bak on parse failure', async () => {
    const im = new IdeHistoryManager(tmpDir);
    await im.saveHistory(wsDir, { logs: [{ id: '1', type: 'message', content: 'good' }], prompts: ['p1'] });
    await im.saveHistory(wsDir, { logs: [{ id: '2', type: 'message', content: 'good2' }], prompts: ['p1', 'p2'] });

    const projectId = im.getProjectId(wsDir);
    const ideDir = im.getStoragePath();
    const filePath = path.join(ideDir, `${projectId}.json`);
    expect(fs.existsSync(`${filePath}.bak`)).toBe(true);

    // Corrupt main file
    fs.writeFileSync(filePath, '{corrupt json!!!', 'utf8');
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});

    const recovered = await im.getHistory(wsDir);
    expect(recovered).not.toBeNull();
    expect(recovered?.prompts).toContain('p1');
    const files = fs.readdirSync(ideDir);
    expect(files.some((f) => f.startsWith(`${projectId}.json.corrupt.`))).toBe(true);
    expect(warnSpy).toHaveBeenCalled();
  });

  it('saveSessionMessages does not read the history file twice', async () => {
    const im = new IdeHistoryManager(tmpDir);
    await im.saveHistory(wsDir, { logs: [{ id: '1', type: 'message', content: 'init' }] });

    const readSpy = vi.spyOn(fs.promises, 'readFile');
    await im.saveSessionMessages(wsDir, [{ role: 'user', content: 'hi' }], [], [], 'ok');
    const historyReads = readSpy.mock.calls.filter((c) => String(c[0]).endsWith('.json') && !String(c[0]).endsWith('index.json'));
    expect(historyReads.length).toBeLessThanOrEqual(1);
  });
});
