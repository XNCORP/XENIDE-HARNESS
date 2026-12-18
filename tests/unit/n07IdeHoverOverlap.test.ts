import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { createServer, ViteDevServer } from 'vite';
import { chromium, Browser, Page } from 'playwright';
import * as fs from 'fs';
import * as path from 'path';

let hasPlaywrightBrowser = false;
try {
  hasPlaywrightBrowser = fs.existsSync(chromium.executablePath());
} catch {
  hasPlaywrightBrowser = false;
}

const skipPlaywright = !hasPlaywrightBrowser && !process.env.CI;

describe.skipIf(skipPlaywright)('N-07: Hover action bar must not cover first line at 400px width in IDE log', () => {
  let server: ViteDevServer;
  let browser: Browser;
  let page: Page;
  const PORT = 5208;

  beforeAll(async () => {
    server = await createServer({
      server: { port: PORT },
      root: path.resolve(__dirname, '../..'),
    });
    await server.listen();

    browser = await chromium.launch({ headless: true });
    page = await browser.newPage();
    await page.addInitScript(() => {
      (window as any).xlaude = {
        getConfig: async () => ({ permissionMode: 'ask', availableModels: ['Nemotron 3.5'], selectedModel: 'Nemotron 3.5' }),
        saveConfig: async (p: any) => p,
        validateWorkspace: async () => ({ valid: true, status: 'ok', resolvedPath: '/mock/n07-ws' }),
        listDirectory: async () => [],
        listWorkspaceFiles: async () => [],
        getXlaudeMd: async () => null,
        getWorkspaceTrust: async () => true,
        getMcpStatus: async () => ({}),
        getIdeHistory: async () => ({
          logs: [
            { id: 'ide-u1', type: 'user', content: 'Inspect src/index.ts carefully and fix all hover spacing issues.' },
            {
              id: 'ide-m1',
              type: 'message',
              content: 'Reading configuration files and checking every path inside the project right now so the first line spans the full column width cleanly.',
            },
            {
              id: 'ide-t1',
              type: 'tool',
              tool: { id: 'ide-t1', name: 'read_file', input: { path: 'src/index.ts' }, output: 'ok', status: 'done' },
            },
            {
              id: 'ide-t2',
              type: 'tool',
              tool: { id: 'ide-t2', name: 'grep', input: { pattern: 'foo' }, output: 'line 1', status: 'done' },
            },
            {
              id: 'ide-m2',
              type: 'message',
              content: 'Finished checking next entries.',
            },
          ],
          todos: [],
          finalStatus: 'Task finished successfully.',
        }),
        saveIdeHistory: async () => true,
        onWorkspaceChanged: () => () => {},
        onAgentDelta: () => () => {},
        onAgentToolStart: () => () => {},
        onAgentToolComplete: () => () => {},
        onAgentApprovalRequest: () => () => {},
        onTerminalData: () => () => {},
        onTerminalExit: () => () => {},
        terminalCreate: async () => ({ success: true }),
        terminalWrite: async () => true,
        terminalResize: async () => true,
        terminalKill: async () => true,
        writeClipboard: async () => true,
      };
    });
    await page.setViewportSize({ width: 400, height: 900 });
    await page.goto(`http://localhost:${PORT}/tests/test-harness.html#batch9`);
    await page.waitForSelector('.ide-log-list', { timeout: 15000 });
    await page.waitForSelector('#msg-row-ide-m1', { timeout: 15000 });
    await page.waitForFunction(
      () => document.querySelectorAll('.ide-log-list .md-body:not([data-md-ready="true"])').length === 0,
      { timeout: 15000 }
    );
    await page.waitForTimeout(250);
  }, 45000);

  afterAll(async () => {
    if (browser) await browser.close();
    if (server) await server.close();
  });

  it('at 400px width, hovered .msg-action-bar in .ide-log-list does not overlap first line text', async () => {
    await page.evaluate(() => {
      const mP = document.querySelector('#msg-row-ide-m1 .md-body p') as HTMLElement | null;
      if (mP) {
        mP.textContent = 'WWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWW second line text follows cleanly.';
      }
    });

    const ssDir = path.resolve(__dirname, '../../output/test-artifacts/screenshots');
    fs.mkdirSync(ssDir, { recursive: true });

    // Record offsetTop of next 3 entries AFTER #msg-row-ide-m1 before hovering
    const getNext3OffsetTops = () =>
      page.evaluate(() => {
        const logList = document.querySelector('.ide-log-list')!;
        const children = Array.from(logList.children).filter(
          (el): el is HTMLElement => el.getBoundingClientRect().height > 0
        );
        const m1Idx = children.findIndex((el) => el.id === 'msg-row-ide-m1' || el.querySelector('#msg-row-ide-m1'));
        return children.slice(m1Idx + 1, m1Idx + 4).map((el) => el.offsetTop);
      });

    // Move mouse away first so idle positions are measured
    await page.mouse.move(0, 0);
    await page.waitForTimeout(100);
    const beforeOffsetTops = await getNext3OffsetTops();
    expect(beforeOffsetTops.length).toBe(3);

    const measureHoverOverlap = async (rowId: string) => {
      await page.locator(`#${rowId}`).scrollIntoViewIfNeeded();
      await page.hover(`#${rowId}`);
      await page.waitForTimeout(150);
      return page.evaluate((id) => {
        const row = document.getElementById(id)!;
        const bar = row.querySelector('.msg-action-bar') as HTMLElement;
        const textEl = (row.querySelector('.md-body p') || row.querySelector('.user-msg-bubble')) as HTMLElement;
        const barRect = bar.getBoundingClientRect();
        const range = document.createRange();
        range.selectNodeContents(textEl);
        const firstLine = Array.from(range.getClientRects())[0];
        const overlapX = barRect.left < firstLine.right && barRect.right > firstLine.left;
        const overlapY = barRect.top < firstLine.bottom && barRect.bottom > firstLine.top;
        return {
          id,
          overlap: overlapX && overlapY,
          barRect: { top: barRect.top, bottom: barRect.bottom, left: barRect.left, right: barRect.right, height: barRect.height },
          firstLine: { top: firstLine.top, bottom: firstLine.bottom, left: firstLine.left, right: firstLine.right },
        };
      }, rowId);
    };

    const uMetrics = await measureHoverOverlap('msg-row-ide-u1');
    const mMetrics = await measureHoverOverlap('msg-row-ide-m1');
    const afterOffsetTops = await getNext3OffsetTops();
    await page.screenshot({ path: path.join(ssDir, 'n07-ide-hover-400.png'), fullPage: false });

    console.log('[N-07 hovered 400px check]', { beforeOffsetTops, afterOffsetTops, uMetrics, mMetrics });
    expect(afterOffsetTops).toEqual(beforeOffsetTops);
    expect(uMetrics.barRect.height).toBeGreaterThan(0);
    expect(uMetrics.overlap).toBe(false);
    expect(mMetrics.barRect.height).toBeGreaterThan(0);
    expect(mMetrics.overlap).toBe(false);
  });
});
