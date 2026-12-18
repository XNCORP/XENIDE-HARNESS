import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';
import { ThreadManager } from '../../electron/services/threadManager';

describe('M-14: Externalized image blobs and tolerant thread reads', () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'xcode-m14-'));
  });

  afterEach(() => {
    try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch {}
  });

  it('externalizes image data by hash so image-heavy threads stay well under 20MB and rehydrates on read', async () => {
    const tm = new ThreadManager(tmpDir);
    const bigImg1 = Buffer.alloc(12 * 1024 * 1024, 0x41).toString('base64');
    const bigImg2 = Buffer.alloc(12 * 1024 * 1024, 0x42).toString('base64');

    const ok = await tm.saveThread({
      id: 'img-heavy',
      title: 'Heavy Images',
      createdAt: 1000,
      updatedAt: 2000,
      messages: [
        {
          id: 'm1',
          role: 'user',
          timestamp: 1000,
          content: [
            { type: 'text', text: 'Analyze these' },
            { type: 'image', mediaType: 'image/png', data: bigImg1 },
            { type: 'image', mediaType: 'image/png', data: bigImg2 },
          ],
        },
      ],
    });
    expect(ok).toBe(true);

    const jsonSize = fs.statSync(path.join(tm.getThreadsDir(), 'img-heavy.json')).size;
    expect(jsonSize).toBeLessThan(100 * 1024);

    const loaded = await tm.getThread('img-heavy');
    expect(loaded).not.toBeNull();
    const parts = loaded!.messages[0].content as any[];
    expect(parts[1].data).toBe(bigImg1);
    expect(parts[2].data).toBe(bigImg2);
  });

  it('tolerantly reads legacy thread JSON over 20MB without refusing access', async () => {
    const tm = new ThreadManager(tmpDir);
    const bigText = 'X'.repeat(21 * 1024 * 1024);
    const filePath = path.join(tm.getThreadsDir(), 'legacy-big.json');
    fs.writeFileSync(
      filePath,
      JSON.stringify({
        id: 'legacy-big',
        title: 'Legacy Big',
        createdAt: 1000,
        updatedAt: 2000,
        messages: [{ id: 'm1', role: 'user', content: bigText, timestamp: 1000 }],
      }),
      'utf8'
    );

    const loaded = await tm.getThread('legacy-big');
    expect(loaded?.id).toBe('legacy-big');
    expect(loaded?.messages[0].content).toBe(bigText);
  });
});
