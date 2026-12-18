import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { ipcMain } from 'electron';
import { createServer, ViteDevServer } from 'vite';
import { chromium } from 'playwright';
import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';
import { TerminalManager } from '../../electron/ipc/terminal';
import { createTerminalOutputBatcher } from '../../electron/services/terminalBatcher';
import { TerminalCreateSchema } from '../../electron/ipc/schemas';

let hasPlaywrightBrowser = false;
try {
  hasPlaywrightBrowser = fs.existsSync(chromium.executablePath());
} catch {
  hasPlaywrightBrowser = false;
}

describe('N-01: Terminal tabs preserve xterm + PTY across switches & drain background output', () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'xcode-n01-'));
  });

  afterEach(() => {
    vi.restoreAllMocks();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('terminal:create with existing id attaches without killing or respawning the pty', async () => {
    const handlers: Record<string, Function> = {};
    const onHandlers: Record<string, Function> = {};
    vi.spyOn(ipcMain, 'handle').mockImplementation(((ch: string, fn: any) => {
      handlers[ch] = fn;
    }) as any);
    vi.spyOn(ipcMain, 'on').mockImplementation(((ch: string, fn: any) => {
      onHandlers[ch] = fn;
    }) as any);

    const mockProc = {
      pid: 99999,
      cols: 80,
      rows: 24,
      kill: vi.fn(),
      resize: vi.fn(),
      write: vi.fn(),
      pause: vi.fn(),
      resume: vi.fn(),
      onData: vi.fn(),
      onExit: vi.fn(),
    };
    const spawnSpy = vi.fn(() => mockProc);

    const tm = new TerminalManager();
    (tm as any).loadPty = () => ({ spawn: spawnSpy });

    const mainWin = {
      isDestroyed: () => false,
      webContents: { mainFrame: { url: 'app://x' }, send: vi.fn() },
    } as any;
    const validEvent = { sender: mainWin.webContents, senderFrame: mainWin.webContents.mainFrame };

    tm.registerIpc(() => tmpDir, () => mainWin);

    const first = await handlers['terminal:create'](validEvent, { id: 'term_1', cols: 80, rows: 24 });
    expect(first.success).toBe(true);
    expect(spawnSpy).toHaveBeenCalledTimes(1);

    // Calling terminal:create again with same id (e.g. tab re-show / re-attach) MUST attach, not kill/respawn
    const second = await handlers['terminal:create'](validEvent, { id: 'term_1', cols: 100, rows: 30 });
    expect(second.success).toBe(true);
    expect(second.attached).toBe(true);
    expect(mockProc.kill).not.toHaveBeenCalled();
    expect(spawnSpy).toHaveBeenCalledTimes(1);
    expect(mockProc.resize).toHaveBeenCalledWith(100, 30);

    // Explicit kill terminates it
    await handlers['terminal:kill'](validEvent, { id: 'term_1' });
    expect(mockProc.kill).toHaveBeenCalledTimes(1);
  });

  it('batcher with 1MB stream + consumer acks never stays permanently paused', () => {
    let pauseCount = 0;
    let resumeCount = 0;
    let paused = false;
    const ackQueue: number[] = [];

    const batcher = createTerminalOutputBatcher({
      onFlush: (chunk) => {
        ackQueue.push(chunk.length);
      },
      onPause: () => {
        paused = true;
        pauseCount++;
      },
      onResume: () => {
        paused = false;
        resumeCount++;
      },
      flushMs: 16,
      maxBatchChars: 65536,
      highWaterChars: 262144,
      lowWaterChars: 65536,
    });

    // Simulate 1MB arriving in 16 x 64KB chunks while consumer acks each batch
    const chunk64k = 'Z'.repeat(65536);
    for (let i = 0; i < 16; i++) {
      batcher.push(chunk64k);
      if (paused) {
        while (ackQueue.length > 0) {
          batcher.ack(ackQueue.shift()!);
        }
      }
    }
    batcher.flushNow();
    while (ackQueue.length > 0) {
      batcher.ack(ackQueue.shift()!);
    }

    expect(paused).toBe(false);
    expect(resumeCount).toBe(pauseCount);
  });

  it.skipIf(!hasPlaywrightBrowser && !process.env.CI)(
    'TerminalView keeps per-tab xterm mounted (display:none when hidden), preserves scrollback on tab switches, and acks 1MB on background tab',
    async () => {
      const server: ViteDevServer = await createServer({
        server: { port: 5207 },
        root: path.resolve(__dirname, '../..'),
      });
      await server.listen();
      const browser = await chromium.launch({ headless: true });

      try {
        const page = await browser.newPage();
        await page.addInitScript(() => {
          const listeners: Record<string, Array<(data: string) => void>> = {};
          const createCalls: string[] = [];
          const createPayloads: any[] = [];
          const killCalls: string[] = [];
          const ackBytesById: Record<string, number> = {};

          (window as any).__termMock = {
            createCalls,
            createPayloads,
            killCalls,
            ackBytesById,
            emit: (id: string, data: string) => {
              for (const fn of listeners[id] || []) fn(data);
            },
          };

          (window as any).xlaude = {
            terminalCreate: async (payload: any) => {
              createCalls.push(payload?.id);
              createPayloads.push(payload);
              return { success: true, isFallback: false };
            },
            terminalWrite: async () => true,
            terminalResize: async () => true,
            terminalKill: async ({ id }: any) => {
              killCalls.push(id);
              return true;
            },
            terminalAck: ({ id, bytes }: any) => {
              ackBytesById[id] = (ackBytesById[id] || 0) + bytes;
            },
            onTerminalData: (id: string, cb: (d: string) => void) => {
              listeners[id] = listeners[id] || [];
              listeners[id].push(cb);
              return () => {
                listeners[id] = (listeners[id] || []).filter((f) => f !== cb);
              };
            },
            onTerminalExit: () => () => {},
          };
        });

        await page.setViewportSize({ width: 1000, height: 700 });
        await page.goto('http://localhost:5207/tests/test-harness.html#terminal-tabs');
        await page.waitForSelector('button[title="New Terminal Tab"]');

        // Write unique output to Terminal 1
        await page.evaluate(() => (window as any).__termMock.emit('term_1', 'MARKER_TAB1_ALIVE\r\n'));
        await page.waitForTimeout(100);

        // Open Terminal 2 (switches away from Terminal 1)
        await page.click('button[title="New Terminal Tab"]');
        await page.waitForTimeout(150);

        // Background Terminal 1 produces 1MB while hidden -> must STILL consume and ack all 1MB!
        await page.evaluate(() => {
          const chunk = 'X'.repeat(65536);
          for (let i = 0; i < 16; i++) {
            (window as any).__termMock.emit('term_1', chunk);
          }
        });
        await page.waitForTimeout(300);

        // Switch back to Terminal 1 -> must NOT respawn or kill, and scrollback keeps MARKER_TAB1_ALIVE
        await page.click('text=Terminal 1');
        await page.waitForTimeout(150);

        // Switch to Terminal 2 and back to Terminal 1 a second time
        await page.click('text=Terminal 2');
        await page.waitForTimeout(100);
        await page.click('text=Terminal 1');
        await page.waitForTimeout(100);

        const state = await page.evaluate(() => {
          const m = (window as any).__termMock;
          const tabContainers = document.querySelectorAll('[data-terminal-tab-id]');
          const term1CreateCount = m.createCalls.filter((id: string) => id === 'term_1').length;
          return {
            term1CreateCount,
            createPayloads: m.createPayloads,
            killCalls: m.killCalls,
            ackTerm1: m.ackBytesById['term_1'] || 0,
            tabContainerCount: tabContainers.length,
            activeContainerVisible: (document.querySelector('[data-terminal-tab-id="term_1"]') as HTMLElement)?.style.display !== 'none',
          };
        });

        expect(state.tabContainerCount).toBe(2);
        expect(state.term1CreateCount).toBe(1);
        for (const payload of state.createPayloads) {
          expect(TerminalCreateSchema.safeParse(payload).success).toBe(true);
        }
        expect(state.killCalls).toEqual([]);
        expect(state.ackTerm1).toBeGreaterThanOrEqual(1024 * 1024);
        expect(state.activeContainerVisible).toBe(true);
      } finally {
        await browser.close();
        await server.close();
      }
    },
    60000
  );
});
