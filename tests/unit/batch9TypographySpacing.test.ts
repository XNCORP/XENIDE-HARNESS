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

describe.skipIf(skipPlaywright)('Batch 9: Typography & Spacing (Real Components in Playwright)', () => {
  let server: ViteDevServer;
  let browser: Browser;
  let page: Page;
  const PORT = 5205;

  beforeAll(async () => {
    server = await createServer({
      server: { port: PORT },
      root: path.resolve(__dirname, '../..'),
    });
    await server.listen();

    browser = await chromium.launch({ headless: true });
    page = await browser.newPage();
    page.on('pageerror', (err) => console.error('[Batch9 pageerror]', err.message));
    await page.addInitScript(() => {
      const fake15Lines = Array.from({ length: 15 }, (_, i) => `line ${i + 1}: tool output entry`).join('\n');
      (window as any).xlaude = {
        getConfig: async () => ({ permissionMode: 'ask', availableModels: ['Nemotron 3.5'], selectedModel: 'Nemotron 3.5' }),
        saveConfig: async (p: any) => p,
        validateWorkspace: async () => ({ valid: true, status: 'ok', resolvedPath: '/mock/b9-ws' }),
        listDirectory: async () => [],
        listWorkspaceFiles: async () => [],
        getXlaudeMd: async () => null,
        getWorkspaceTrust: async () => true,
        getMcpStatus: async () => ({}),
        getIdeHistory: async () => ({
          logs: [
            { id: 'ide-u1', type: 'user', content: 'Inspect src/index.ts' },
            { id: 'ide-m1', type: 'message', content: 'Reading the file and running checks.' },
            {
              id: 'ide-t1',
              type: 'tool',
              tool: { id: 'ide-t1', name: 'read_file', input: { path: 'src/index.ts' }, output: fake15Lines, status: 'done' },
            },
            {
              id: 'ide-t2',
              type: 'tool',
              tool: { id: 'ide-t2', name: 'grep', input: { pattern: 'foo' }, output: 'src/index.ts:1:foo', status: 'done' },
            },
            {
              id: 'ide-a1',
              type: 'approval',
              approval: {
                id: 'ide-a1',
                tool: 'run_command',
                input: { command: 'npm run build -- --verbose --mode production' },
                preview: { command: 'npm run build -- --verbose --mode production' },
                reason: 'Build check',
              },
              decision: 'pending',
            },
            { id: 'ide-m2', type: 'message', content: 'Completed inspection.\n\nEverything looks clean.' },
          ],
          todos: [{ task: 'Verify typography', status: 'completed' }],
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
    await page.setViewportSize({ width: 1200, height: 900 });
    await page.goto(`http://localhost:${PORT}/tests/test-harness.html#batch9`);
    await page.waitForSelector('#msg-row-b9-seed-a', { timeout: 15000 });
    await page.waitForSelector('#msg-row-b9-seed-b h2', { timeout: 15000 });
    await page.waitForSelector('.ide-log-list', { timeout: 15000 });
    await page.waitForTimeout(300);
  }, 45000);

  afterAll(async () => {
    if (browser) await browser.close();
    if (server) await server.close();
  });

  it('Seed A/B: paragraph gap 12px +/-1, h2 >= body+2px, li gap 6px, block gaps 12..24px', async () => {
    const metrics = await page.evaluate(() => {
      const aRow = document.getElementById('msg-row-b9-seed-a')!;
      const aParas = Array.from(aRow.querySelectorAll('.md-body p'));
      const pGap = aParas[1].getBoundingClientRect().top - aParas[0].getBoundingClientRect().bottom;

      const bRow = document.getElementById('msg-row-b9-seed-b')!;
      const bodyFontSize = parseFloat(getComputedStyle(bRow.querySelector('.md-body')!).fontSize);
      const h2 = bRow.querySelector('h2')!;
      const h2FontSize = parseFloat(getComputedStyle(h2).fontSize);

      const ol = bRow.querySelector('.md-body > ol')!;
      const olLis = Array.from(ol.children).filter((el) => el.tagName === 'LI');
      const liGap = olLis[1].getBoundingClientRect().top - olLis[0].getBoundingClientRect().bottom;
      const ulListStyle = getComputedStyle(bRow.querySelector('.md-body > ul')!).listStyleType;
      const nestedUl = bRow.querySelector('.md-body > ul ul')!;
      const nestedIndent = nestedUl.getBoundingClientRect().left - bRow.querySelector('.md-body > ul')!.getBoundingClientRect().left;

      const h1 = bRow.querySelector('h1')!;
      const firstP = bRow.querySelector('.md-body > p')!;
      const h1ToP = firstP.getBoundingClientRect().top - h1.getBoundingClientRect().bottom;
      const h2MarginTop = parseFloat(getComputedStyle(h2).marginTop);

      const inlineCodeP = Array.from(bRow.querySelectorAll('.md-body > p')).find((p) => p.querySelector('code'))!;
      const inlineCodeLineHeight = inlineCodeP.getBoundingClientRect().height;
      const plainLineHeight = aParas[0].getBoundingClientRect().height;
      const inlineCodeDelta = Math.abs(inlineCodeLineHeight - plainLineHeight);

      const bq = bRow.querySelector('blockquote')!;
      const hr = bRow.querySelector('hr')!;
      const bqToHr = hr.getBoundingClientRect().top - bq.getBoundingClientRect().bottom;

      const codeBlk = bRow.querySelector('.md-code-block')!;
      const tableWrap = bRow.querySelector('.md-table-wrap')!;
      const codeToTable = tableWrap.getBoundingClientRect().top - codeBlk.getBoundingClientRect().bottom;

      return { pGap, bodyFontSize, h2FontSize, h2MarginTop, liGap, ulListStyle, nestedIndent, inlineCodeDelta, h1ToP, bqToHr, codeToTable };
    });

    console.log('[Batch9 Seed A/B]', metrics);
    expect(metrics.pGap).toBeGreaterThanOrEqual(11);
    expect(metrics.pGap).toBeLessThanOrEqual(13);
    expect(metrics.h2FontSize).toBeGreaterThanOrEqual(metrics.bodyFontSize + 2);
    expect(metrics.h2MarginTop).toBeGreaterThanOrEqual(16);
    expect(metrics.liGap).toBeGreaterThanOrEqual(5);
    expect(metrics.liGap).toBeLessThanOrEqual(7);
    expect(metrics.ulListStyle).not.toBe('none');
    expect(metrics.nestedIndent).toBeGreaterThanOrEqual(20);
    expect(metrics.inlineCodeDelta).toBeLessThanOrEqual(2);
    expect(metrics.h1ToP).toBeGreaterThanOrEqual(9);
    expect(metrics.h1ToP).toBeLessThanOrEqual(24);
    expect(metrics.bqToHr).toBeGreaterThanOrEqual(12);
    expect(metrics.bqToHr).toBeLessThanOrEqual(24);
    expect(metrics.codeToTable).toBeGreaterThanOrEqual(12);
    expect(metrics.codeToTable).toBeLessThanOrEqual(24);
  });

  it('Seed C (R-12): IDE log wrapper & visible-content gaps (message->tool 12..16px, tool->tool 8px, footer 16px, no extra void)', async () => {
    const ideMetrics = await page.evaluate(() => {
      const logList = document.querySelector('.ide-log-list')!;
      const children = Array.from(logList.children).filter(
        (el) => el.getBoundingClientRect().height > 0
      );
      const gaps: number[] = [];
      for (let i = 1; i < children.length; i++) {
        gaps.push(children[i].getBoundingClientRect().top - children[i - 1].getBoundingClientRect().bottom);
      }
      // Visible text bottom of first assistant message to first tool card top
      const msg1Text = document.querySelector('#msg-row-ide-m1 .md-body')!;
      const tool1Card = children[2];
      const msgToToolVisibleGap = tool1Card.getBoundingClientRect().top - msg1Text.getBoundingClientRect().bottom;

      // Visible text bottom of second assistant message to "Task finished" footer top
      const msg2Text = document.querySelector('#msg-row-ide-m2 .md-body')!;
      const footer = children[children.length - 1];
      const msgToFooterVisibleGap = footer.getBoundingClientRect().top - msg2Text.getBoundingClientRect().bottom;

      return { count: children.length, gaps, msgToToolVisibleGap, msgToFooterVisibleGap };
    });

    console.log('[Batch9 Seed C IDE R-12]', ideMetrics);
    expect(ideMetrics.count).toBe(7);
    // [user->msg1, msg1->tool1, tool1->tool2, tool2->approval, approval->msg2, msg2->footer]
    expect(ideMetrics.gaps[0]).toBeGreaterThanOrEqual(11);
    expect(ideMetrics.gaps[0]).toBeLessThanOrEqual(16);
    expect(ideMetrics.gaps[1]).toBeGreaterThanOrEqual(11);
    expect(ideMetrics.gaps[1]).toBeLessThanOrEqual(16.5);
    expect(ideMetrics.gaps[2]).toBeGreaterThanOrEqual(7.5);
    expect(ideMetrics.gaps[2]).toBeLessThanOrEqual(8.5);
    expect(ideMetrics.gaps[3]).toBeGreaterThanOrEqual(7.5);
    expect(ideMetrics.gaps[3]).toBeLessThanOrEqual(12.5);
    expect(ideMetrics.gaps[4]).toBeGreaterThanOrEqual(11);
    expect(ideMetrics.gaps[4]).toBeLessThanOrEqual(16.5);
    expect(ideMetrics.gaps[5]).toBeGreaterThanOrEqual(15);
    expect(ideMetrics.gaps[5]).toBeLessThanOrEqual(17);

    expect(ideMetrics.msgToToolVisibleGap).toBeGreaterThanOrEqual(11);
    expect(ideMetrics.msgToToolVisibleGap).toBeLessThanOrEqual(17);
    expect(ideMetrics.msgToFooterVisibleGap).toBeGreaterThanOrEqual(15);
    expect(ideMetrics.msgToFooterVisibleGap).toBeLessThanOrEqual(17);
  });

  it('Seed D: Stopped badge >= 8px below last text line, hover actions >= 12px from next message', async () => {
    const dMetrics = await page.evaluate(() => {
      const dRow = document.getElementById('msg-row-b9-seed-d')!;
      const lastP = dRow.querySelector('.md-body p:last-of-type')!;
      const stoppedBadge = Array.from(dRow.querySelectorAll('span')).find(
        (el) => el.textContent?.trim() === 'Stopped'
      )!;
      const badgeGap = stoppedBadge.getBoundingClientRect().top - lastP.getBoundingClientRect().bottom;

      const actions = document.getElementById('msg-actions-b9-seed-d')!;
      const nextRow = document.getElementById('msg-row-b9-next')!;
      const actionsToNext = nextRow.getBoundingClientRect().top - actions.getBoundingClientRect().bottom;
      return { badgeGap, actionsToNext };
    });

    console.log('[Batch9 Seed D]', dMetrics);
    expect(dMetrics.badgeGap).toBeGreaterThanOrEqual(7.5);
    expect(dMetrics.actionsToNext).toBeGreaterThanOrEqual(12);
  });

  it('No horizontal overflow at 1200, 800, 400 widths and captures screenshots', async () => {
    const ssDir = path.resolve(__dirname, '../../output/test-artifacts/screenshots');
    fs.mkdirSync(ssDir, { recursive: true });

    for (const width of [1200, 800, 400]) {
      await page.setViewportSize({ width, height: 900 });
      await page.waitForTimeout(100);
      const overflow = await page.evaluate(() => {
        return document.documentElement.scrollWidth - document.documentElement.clientWidth;
      });
      console.log(`[Batch9 overflow @ ${width}px]: ${overflow}px`);
      expect(overflow).toBeLessThanOrEqual(0);
      if (width === 1200 || width === 400) {
        await page.screenshot({ path: path.join(ssDir, `batch9-${width}.png`), fullPage: false });
      }
    }

    // N-07: At 400px width, hovering an IDE log message must not cause .msg-action-bar to overlap line 1 text
    await page.setViewportSize({ width: 400, height: 900 });
    await page.locator('#msg-row-ide-m1').scrollIntoViewIfNeeded();
    await page.hover('#msg-row-ide-m1');
    await page.waitForTimeout(100);
    await page.screenshot({ path: path.join(ssDir, 'n07-ide-400.png'), fullPage: false });
    const n07Overlap = await page.evaluate(() => {
      const row = document.getElementById('msg-row-ide-m1')!;
      const bar = row.querySelector('.msg-action-bar') as HTMLElement | null;
      const p = row.querySelector('.md-body p') as HTMLElement | null;
      if (!bar || !p) return { missing: true, overlap: false };
      const barRect = bar.getBoundingClientRect();
      const range = document.createRange();
      range.selectNodeContents(p);
      const lineRects = Array.from(range.getClientRects());
      const firstLine = lineRects[0];
      if (!firstLine) return { missing: false, overlap: false };
      const overlapX = barRect.left < firstLine.right && barRect.right > firstLine.left;
      const overlapY = barRect.top < firstLine.bottom && barRect.bottom > firstLine.top;
      return {
        missing: false,
        overlap: overlapX && overlapY,
        barRect: { top: barRect.top, bottom: barRect.bottom, left: barRect.left, right: barRect.right },
        firstLine: { top: firstLine.top, bottom: firstLine.bottom, left: firstLine.left, right: firstLine.right },
      };
    });
    console.log('[N-07 hover @ 400px]', n07Overlap);
    expect(n07Overlap.missing).toBe(false);
    expect(n07Overlap.overlap).toBe(false);

    await page.setViewportSize({ width: 1200, height: 900 });
  });

  it('Stream-end layout shift <= 1px for first 3 blocks & container when isStreaming flips from true to false', async () => {
    const before = await page.evaluate(() => {
      const body = document.querySelector('#msg-bubble-b9-stream .md-body')!;
      const bodyTop = body.getBoundingClientRect().top;
      const blocks = Array.from(body.children).slice(0, 3).map((el) => el.getBoundingClientRect().top - bodyTop);
      return { height: body.getBoundingClientRect().height, blocks };
    });
    await page.click('#toggle-stream-btn');
    await page.waitForTimeout(100);
    const after = await page.evaluate(() => {
      const body = document.querySelector('#msg-bubble-b9-stream .md-body')!;
      const bodyTop = body.getBoundingClientRect().top;
      const blocks = Array.from(body.children).slice(0, 3).map((el) => el.getBoundingClientRect().top - bodyTop);
      return { height: body.getBoundingClientRect().height, blocks };
    });
    const shift = Math.abs(after.height - before.height);
    const maxBlockShift = Math.max(...before.blocks.map((t, i) => Math.abs(t - after.blocks[i])));
    console.log(`[Batch9 stream shift]: before=${before.height}, after=${after.height}, shift=${shift}, maxBlockShift=${maxBlockShift}`);
    expect(shift).toBeLessThanOrEqual(1);
    expect(maxBlockShift).toBeLessThanOrEqual(1);
  });
});
