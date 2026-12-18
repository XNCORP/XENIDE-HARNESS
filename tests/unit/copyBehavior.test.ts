import { describe, it, expect, vi, beforeAll, afterAll } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';
import { createServer, ViteDevServer } from 'vite';
import { chromium, Browser, Page } from 'playwright';
import { copyTextToClipboard } from '../../src/lib/clipboard';
import { registerClipboardIpc, MAX_CLIPBOARD_TEXT_LENGTH } from '../../electron/ipc/clipboard';

let hasPlaywrightBrowser = false;
try {
  hasPlaywrightBrowser = fs.existsSync(chromium.executablePath());
} catch {
  hasPlaywrightBrowser = false;
}
if (!hasPlaywrightBrowser) {
  console.warn('Skipping Playwright SEC 11 copy tests: Chromium browser executable not found.');
}

describe('SEC 10 & SEC 11: Clipboard Hardening & Real Copy Verification', () => {
  describe('SEC 10: Clipboard IPC hardening (mocked ipcMain)', () => {
    function setupMockClipboardIpc() {
      const handlers = new Map<string, (...args: any[]) => any>();
      const mockIpc = {
        handle: (channel: string, handler: (...args: any[]) => any) => {
          handlers.set(channel, handler);
        },
      };
      const writeSpy = vi.fn();
      const mainFrame = { url: 'file:///app/dist/index.html#chat?v=1' };
      const subFrame = { url: 'file:///app/dist/index.html#subframe' };
      const mainWebContents = { mainFrame, getURL: () => mainFrame.url };
      const otherWebContents = { mainFrame, getURL: () => mainFrame.url };
      const mockWin = {
        isDestroyed: () => false,
        webContents: mainWebContents,
      } as any;

      registerClipboardIpc(() => mockWin, mockIpc as any, writeSpy);
      return {
        handler: handlers.get('clipboard:write-text')!,
        writeSpy,
        mainFrame,
        subFrame,
        mainWebContents,
        otherWebContents,
      };
    }

    it('rejects oversized text (> 5,000,000 chars) and returns false', () => {
      const { handler, writeSpy, mainWebContents, mainFrame } = setupMockClipboardIpc();
      const huge = 'a'.repeat(MAX_CLIPBOARD_TEXT_LENGTH + 1);
      const ok = handler({ sender: mainWebContents, senderFrame: mainFrame }, huge);
      expect(ok).toBe(false);
      expect(writeSpy).not.toHaveBeenCalled();
    });

    it('rejects non-string payloads and returns false', () => {
      const { handler, writeSpy, mainWebContents, mainFrame } = setupMockClipboardIpc();
      const ok = handler({ sender: mainWebContents, senderFrame: mainFrame }, { text: 'bad' });
      expect(ok).toBe(false);
      expect(writeSpy).not.toHaveBeenCalled();
    });

    it('rejects other webContents and returns false', () => {
      const { handler, writeSpy, otherWebContents, mainFrame } = setupMockClipboardIpc();
      const ok = handler({ sender: otherWebContents, senderFrame: mainFrame }, 'hello');
      expect(ok).toBe(false);
      expect(writeSpy).not.toHaveBeenCalled();
    });

    it('rejects subframe sender and returns false', () => {
      const { handler, writeSpy, mainWebContents, subFrame } = setupMockClipboardIpc();
      const ok = handler({ sender: mainWebContents, senderFrame: subFrame }, 'hello');
      expect(ok).toBe(false);
      expect(writeSpy).not.toHaveBeenCalled();
    });

    it('allows valid string from main webContents mainFrame even with hash/query URL', () => {
      const { handler, writeSpy, mainWebContents, mainFrame } = setupMockClipboardIpc();
      const ok = handler({ sender: mainWebContents, senderFrame: mainFrame }, 'hello world');
      expect(ok).toBe(true);
      expect(writeSpy).toHaveBeenCalledWith('hello world');
    });

    it('removes clipboard-read permission, clipboard:read-text IPC, and readClipboard preload API', () => {
      const mainSrc = fs.readFileSync(path.resolve(__dirname, '../../electron/main.ts'), 'utf8');
      const preloadSrc = fs.readFileSync(path.resolve(__dirname, '../../electron/preload.ts'), 'utf8');
      const typesSrc = fs.readFileSync(path.resolve(__dirname, '../../src/types.ts'), 'utf8');

      expect(mainSrc).not.toContain('clipboard-read');
      expect(mainSrc).not.toContain('clipboard:read-text');
      expect(preloadSrc).not.toContain('readClipboard');
      expect(preloadSrc).not.toContain('clipboard:read-text');
      expect(typesSrc).not.toContain('readClipboard');
    });

    it('copyTextToClipboard invokes native window.xlaude.copyToClipboard when available', async () => {
      const mockCopy = vi.fn().mockResolvedValue(true);
      (global as any).window = { xlaude: { copyToClipboard: mockCopy } };
      const res = await copyTextToClipboard('const test = 123;');
      expect(res).toBe(true);
      expect(mockCopy).toHaveBeenCalledWith('const test = 123;');
    });

    it('copyTextToClipboard falls back to navigator.clipboard when native IPC is unavailable', async () => {
      (global as any).window = {};
      const mockWriteText = vi.fn().mockResolvedValue(undefined);
      Object.defineProperty(global, 'navigator', {
        value: { clipboard: { writeText: mockWriteText } },
        configurable: true,
        writable: true,
      });
      const res = await copyTextToClipboard('sample code block');
      expect(res).toBe(true);
      expect(mockWriteText).toHaveBeenCalledWith('sample code block');
    });
  });

  describe.skipIf(!hasPlaywrightBrowser && !process.env.CI)('SEC 11: Real Playwright Copy Button & Drag-Select Ctrl+C', () => {
    let server: ViteDevServer;
    let browser: Browser;
    let page: Page;
    const PORT = 5199;

    beforeAll(async () => {
      server = await createServer({
        server: { port: PORT },
        root: path.resolve(__dirname, '../..'),
      });
      await server.listen();

      browser = await chromium.launch({ headless: true });
      page = await browser.newPage();
      await page.addInitScript(() => {
        (window as any).__clipboardSpy = [];
        (window as any).xlaude = {
          copyToClipboard: (text: string) => {
            (window as any).__clipboardSpy.push(text);
            return Promise.resolve(true);
          },
        };
      });
      await page.setViewportSize({ width: 1200, height: 900 });
      await page.goto(`http://localhost:${PORT}/tests/test-harness.html`);
      await page.waitForSelector('#msg-row-assistant-rich button[title="Copy code"]');
    }, 45000);

    afterAll(async () => {
      if (browser) await browser.close();
      if (server) await server.close();
    });

    it('clicking Copy button on code block sends exact code text to clipboard:write-text spy', async () => {
      const copyBtn = page.locator('#msg-row-assistant-rich button[title="Copy code"]');
      await copyBtn.click();

      const copiedItems: string[] = await page.evaluate(() => (window as any).__clipboardSpy);
      expect(copiedItems.length).toBeGreaterThanOrEqual(1);
      expect(copiedItems[copiedItems.length - 1]).toBe(
        'export function greet(name: string): string {\n  return `Hello, ${name}!`;\n}'
      );
    });

    it('drag-selects text in assistant message and Ctrl+C preserves selection text', async () => {
      const pLocator = page.locator('#msg-row-assistant-rich p').first();
      const box = await pLocator.boundingBox();
      expect(box).not.toBeNull();

      await page.mouse.move(box!.x + 4, box!.y + box!.height / 2);
      await page.mouse.down();
      await page.mouse.move(box!.x + box!.width - 4, box!.y + box!.height / 2, { steps: 10 });
      await page.mouse.up();

      await page.keyboard.press('Control+c');

      const selectedText = await page.evaluate(() => window.getSelection()?.toString() || '');
      expect(selectedText.length).toBeGreaterThan(10);
      expect(selectedText).toContain('structured overview');
    });
  });
});
