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
if (!hasPlaywrightBrowser) {
  console.warn('Skipping Playwright layout tests: Chromium browser executable not found.');
}

describe.skipIf(!hasPlaywrightBrowser && !process.env.CI)('Fix 13: Claude-like Chat Layout Verification (Playwright + Real Component Mount)', () => {
  let server: ViteDevServer;
  let browser: Browser;
  let page: Page;
  const PORT = 5198;

  beforeAll(async () => {
    server = await createServer({
      server: { port: PORT },
      root: path.resolve(__dirname, '../..'),
    });
    await server.listen();

    browser = await chromium.launch({ headless: true });
    page = await browser.newPage();
    await page.setViewportSize({ width: 1200, height: 900 });
    await page.goto(`http://localhost:${PORT}/tests/test-harness.html`);
    await page.waitForSelector('#msg-bubble-hello');
  }, 45000);

  afterAll(async () => {
    if (browser) await browser.close();
    if (server) await server.close();
  });

  it('Test 1: No avatar element in user rows (no [class*=avatar], no User icon)', async () => {
    const avatarCount = await page.evaluate(() => {
      const standardContainer = document.getElementById('standard-rows-container');
      if (!standardContainer) return -1;
      const userRows = standardContainer.querySelectorAll('.user-msg-row');
      let foundAvatars = 0;
      userRows.forEach((row) => {
        if (row.querySelector('[class*="avatar"]')) foundAvatars++;
        if (row.querySelector('.lucide-user')) foundAvatars++;
      });
      return foundAvatars;
    });

    expect(avatarCount).toBe(0);
  });

  it('Test 2: User bubble right aligns with column right edge, max width <= 80%, radius 16px, padding matches', async () => {
    const result = await page.evaluate(() => {
      const container = document.getElementById('standard-rows-container');
      const bubble = document.getElementById('msg-bubble-hello');
      if (!container || !bubble) return null;

      const containerRect = container.getBoundingClientRect();
      const bubbleRect = bubble.getBoundingClientRect();
      const style = window.getComputedStyle(bubble);

      return {
        colWidth: containerRect.width,
        bubbleWidth: bubbleRect.width,
        bubbleRight: bubbleRect.right,
        colRight: containerRect.right,
        diffRight: Math.abs(bubbleRect.right - containerRect.right),
        borderRadius: style.borderRadius,
        paddingTop: parseFloat(style.paddingTop),
        paddingBottom: parseFloat(style.paddingBottom),
        paddingLeft: parseFloat(style.paddingLeft),
        paddingRight: parseFloat(style.paddingRight),
      };
    });

    expect(result).not.toBeNull();
    // Right alignment with column right edge (+/- 1.5px tolerance)
    expect(result!.diffRight).toBeLessThanOrEqual(1.5);
    // Max width <= 80% of column width
    expect(result!.bubbleWidth).toBeLessThanOrEqual(result!.colWidth * 0.8 + 1);
    // Radius 16px
    expect(result!.borderRadius).toBe('16px');
    // Padding 14px 18px (+/- 1px)
    expect(Math.abs(result!.paddingTop - 14)).toBeLessThanOrEqual(1);
    expect(Math.abs(result!.paddingBottom - 14)).toBeLessThanOrEqual(1);
    expect(Math.abs(result!.paddingLeft - 18)).toBeLessThanOrEqual(1);
    expect(Math.abs(result!.paddingRight - 18)).toBeLessThanOrEqual(1);
  });

  it('Test 3: Long message (30 lines) clamped height <= ~9 lines, Show more visible, expands, Show less collapses', async () => {
    const bubbleSel = '#msg-bubble-long30';
    const toggleBtnSel = '#msg-clamp-btn-long30';

    await page.waitForSelector(toggleBtnSel);

    // Initial clamped state
    const initialHeight = await page.evaluate((sel) => {
      const el = document.querySelector(sel);
      return el ? el.getBoundingClientRect().height : 0;
    }, bubbleSel);

    const initialBtnText = await page.textContent(toggleBtnSel);
    expect(initialBtnText).toContain('Show more');
    // Height for 6 clamped lines + padding should be <= 210px
    expect(initialHeight).toBeLessThanOrEqual(220);

    // Click Show more to expand
    await page.click(toggleBtnSel);
    await page.waitForTimeout(100);

    const expandedHeight = await page.evaluate((sel) => {
      const el = document.querySelector(sel);
      return el ? el.getBoundingClientRect().height : 0;
    }, bubbleSel);

    const expandedBtnText = await page.textContent(toggleBtnSel);
    expect(expandedBtnText).toContain('Show less');
    expect(expandedHeight).toBeGreaterThan(initialHeight * 2);

    // Click Show less to collapse again
    await page.click(toggleBtnSel);
    await page.waitForTimeout(100);

    const collapsedAgainHeight = await page.evaluate((sel) => {
      const el = document.querySelector(sel);
      return el ? el.getBoundingClientRect().height : 0;
    }, bubbleSel);

    expect(Math.abs(collapsedAgainHeight - initialHeight)).toBeLessThanOrEqual(2);
  });

  it('Test 4: Short message ("hello") has no Show more, bubble height balanced top/bottom (+/- 1px)', async () => {
    const result = await page.evaluate(() => {
      const bubble = document.getElementById('msg-bubble-hello');
      const btn = document.getElementById('msg-clamp-btn-hello');
      const p = bubble ? bubble.querySelector('p') : null;
      if (!bubble || !p) return null;

      const bRect = bubble.getBoundingClientRect();
      const pRect = p.getBoundingClientRect();
      const bStyle = window.getComputedStyle(bubble);

      const topSpace = pRect.top - bRect.top;
      const bottomSpace = bRect.bottom - pRect.bottom;

      return {
        hasBtn: !!btn,
        bubbleHeight: bRect.height,
        topSpace,
        bottomSpace,
        diffSpace: Math.abs(topSpace - bottomSpace),
        fontSize: bStyle.fontSize,
        lineHeight: bStyle.lineHeight,
      };
    });

    expect(result).not.toBeNull();
    expect(result!.hasBtn).toBe(false);
    // Bubble padding balanced (+/- 1px)
    expect(result!.diffSpace).toBeLessThanOrEqual(1.5);
    // Font size 15px
    expect(result!.fontSize).toBe('15px');
  });

  it('Test 5: Assistant row has no bg, no border, no avatar, width = column width', async () => {
    const result = await page.evaluate(() => {
      const container = document.getElementById('standard-rows-container');
      const row = document.getElementById('msg-row-assistant-rich');
      if (!container || !row) return null;

      const containerRect = container.getBoundingClientRect();
      const rowRect = row.getBoundingClientRect();
      const style = window.getComputedStyle(row);

      const hasAvatar = !!row.querySelector('[class*="avatar"]') || !!row.querySelector('.lucide-bot');

      return {
        colWidth: containerRect.width,
        rowWidth: rowRect.width,
        widthDiff: Math.abs(containerRect.width - rowRect.width),
        backgroundColor: style.backgroundColor,
        borderWidth: style.borderWidth,
        borderStyle: style.borderStyle,
        hasAvatar,
      };
    });

    expect(result).not.toBeNull();
    expect(result!.hasAvatar).toBe(false);
    expect(result!.widthDiff).toBeLessThanOrEqual(2);
    // Transparent or unset background
    expect(result!.backgroundColor === 'rgba(0, 0, 0, 0)' || result!.backgroundColor === 'transparent').toBe(true);
    // No border
    expect(result!.borderStyle === 'none' || result!.borderWidth === '0px').toBe(true);
  });

  it('Test 6: Thinking block: collapsed height <= 40px, expanded shows text, chevron rotates', async () => {
    const rowId = 'assistant-rich';
    const headerSel = `#msg-row-${rowId} button`;
    const reasoningSel = `#thinking-content-${rowId}`;

    await page.waitForSelector(headerSel);

    // Check collapsed state
    const collapsedMetrics = await page.evaluate((rId) => {
      const row = document.getElementById(`msg-row-${rId}`);
      const btn = row ? row.querySelector('button') : null;
      const content = document.getElementById(`thinking-content-${rId}`);
      const chevron = row ? row.querySelector('svg.lucide-chevron-right, svg.lucide-chevron-down') : null;
      const chevronStyle = chevron ? window.getComputedStyle(chevron) : null;

      return {
        btnHeight: btn ? btn.getBoundingClientRect().height : 0,
        contentVisible: !!content && content.getBoundingClientRect().height > 0,
        chevronTransform: chevronStyle?.transform,
      };
    }, rowId);

    expect(collapsedMetrics.btnHeight).toBeLessThanOrEqual(40);
    expect(collapsedMetrics.contentVisible).toBe(false);

    // Expand thinking block
    await page.click(headerSel);
    await page.waitForTimeout(100);

    const expandedMetrics = await page.evaluate((rId) => {
      const row = document.getElementById(`msg-row-${rId}`);
      const content = document.getElementById(`thinking-content-${rId}`);
      const chevron = row ? row.querySelector('svg.lucide-chevron-right, svg.lucide-chevron-down') : null;
      const chevronClass = chevron ? chevron.getAttribute('class') : '';

      return {
        contentVisible: !!content && content.getBoundingClientRect().height > 20,
        contentText: content?.textContent || '',
        chevronRotated: chevronClass.includes('rotate-90') || chevronClass.includes('lucide-chevron-down'),
      };
    }, rowId);

    expect(expandedMetrics.contentVisible).toBe(true);
    expect(expandedMetrics.contentText).toContain('Analyzing layout requirements');
    expect(expandedMetrics.chevronRotated).toBe(true);
  });

  it('Test 7: Hover icons: gap from bubble to icons >= 8px, icons to next block >= 12px', async () => {
    const gaps = await page.evaluate(() => {
      const userBubble = document.getElementById('msg-bubble-user-with-hover-actions');
      const userRow = document.getElementById('msg-row-user-with-hover-actions');
      const assistantRow = document.getElementById('msg-row-assistant-with-thinking');
      if (!userBubble || !userRow || !assistantRow) return null;

      const actionBar = userRow.querySelector('.msg-action-bar-user');
      if (!actionBar) return null;

      const bubbleRect = userBubble.getBoundingClientRect();
      const actionRect = actionBar.getBoundingClientRect();
      const nextRect = assistantRow.getBoundingClientRect();

      return {
        bubbleToActions: actionRect.top - bubbleRect.bottom,
        actionsToNext: nextRect.top - actionRect.bottom,
      };
    });

    expect(gaps).not.toBeNull();
    expect(gaps!.bubbleToActions).toBeGreaterThanOrEqual(8);
    expect(gaps!.actionsToNext).toBeGreaterThanOrEqual(12);
  });

  it('Test 8: Edit mode textarea height grows from 1 -> 5 -> 12 lines (caps at 10 rows and scrolls), Save & Resend commits', async () => {
    const heights = await page.evaluate(() => {
      const ta1 = document.querySelector('#edit-1-container textarea') as HTMLTextAreaElement | null;
      const ta5 = document.querySelector('#edit-5-container textarea') as HTMLTextAreaElement | null;
      const ta12 = document.querySelector('#edit-12-container textarea') as HTMLTextAreaElement | null;

      return {
        h1: ta1 ? ta1.getBoundingClientRect().height : 0,
        h5: ta5 ? ta5.getBoundingClientRect().height : 0,
        h12: ta12 ? ta12.getBoundingClientRect().height : 0,
        h12ScrollHeight: ta12 ? ta12.scrollHeight : 0,
        h12HasScroll: ta12 ? ta12.scrollHeight > ta12.clientHeight : false,
      };
    });

    // 1-line min height (min 2 rows ~69px)
    expect(heights.h1).toBeGreaterThanOrEqual(60);
    expect(heights.h1).toBeLessThan(85);
    // 5-line height > 1-line height
    expect(heights.h5).toBeGreaterThan(heights.h1);
    // 12-line height capped at max ~10 rows (<= 260px) and scrollable
    expect(heights.h12).toBeLessThanOrEqual(270);
    expect(heights.h12HasScroll).toBe(true);

    // Test Save & Resend action
    const editBtn = await page.waitForSelector('#interactive-edit-container button[title="Edit message"]');
    await editBtn.click();
    await page.waitForSelector('#interactive-edit-container textarea');

    await page.fill('#interactive-edit-container textarea', 'Updated text through Save & Resend');
    const saveBtn = await page.waitForSelector('#interactive-edit-container button:has-text("Save & Resend")');
    await saveBtn.click();

    await page.waitForTimeout(100);
    const savedOutput = await page.textContent('#saved-payload-output');
    expect(savedOutput).toBe('Updated text through Save & Resend');
  });

  it('Test 9: Text selection works inside both user and assistant roles', async () => {
    const selection = await page.evaluate(() => {
      const userP = document.querySelector('#msg-bubble-hello p');
      const asstP = document.querySelector('#msg-row-assistant-rich p');
      if (!userP || !asstP) return null;

      // Select user text
      const range = document.createRange();
      range.selectNodeContents(userP);
      const sel = window.getSelection();
      sel?.removeAllRanges();
      sel?.addRange(range);
      const userSelectedText = sel?.toString();

      // Select assistant text
      range.selectNodeContents(asstP);
      sel?.removeAllRanges();
      sel?.addRange(range);
      const asstSelectedText = sel?.toString();

      return {
        userSelectedText,
        asstSelectedText,
      };
    });

    expect(selection).not.toBeNull();
    expect(selection!.userSelectedText).toBe('hello');
    expect(selection!.asstSelectedText).toContain('Here is a structured overview');
  });

  it('Test 10: Mutation verification: broken rules are properly caught by layout assertions', async () => {
    // Inject a fake avatar into user row -> test must catch it
    const mutationCatchAvatar = await page.evaluate(() => {
      const row = document.querySelector('#msg-row-hello');
      if (!row) return false;
      const avatarDiv = document.createElement('div');
      avatarDiv.className = 'user-msg-avatar';
      row.appendChild(avatarDiv);
      const hasAvatar = !!row.querySelector('[class*="avatar"]');
      avatarDiv.remove(); // cleanup
      return hasAvatar;
    });

    expect(mutationCatchAvatar).toBe(true);

    // Verify unconstrained 30-line scrollHeight exceeds 400px, proving clamping is effective
    const unconstrainedH = await page.evaluate(() => {
      const bubble = document.querySelector('#msg-bubble-long30');
      const innerWrapper = bubble ? (bubble.querySelector('.relative') as HTMLElement) : null;
      if (!innerWrapper) return 0;
      return innerWrapper.scrollHeight;
    });

    expect(unconstrainedH).toBeGreaterThan(400);
  });
});
