import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';
import { spawn, ChildProcess } from 'child_process';
import { chromium, Browser } from 'playwright';
import AxeBuilder from '@axe-core/playwright';
import { RotatingLogger, redactLogText, sanitizeUserError } from '../../electron/services/logger';

function relativeLuminance(hex: string): number {
  const clean = hex.replace('#', '');
  const r = parseInt(clean.slice(0, 2), 16) / 255;
  const g = parseInt(clean.slice(2, 4), 16) / 255;
  const b = parseInt(clean.slice(4, 6), 16) / 255;
  const toLin = (c: number) => (c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
  return 0.2126 * toLin(r) + 0.7152 * toLin(g) + 0.0722 * toLin(b);
}

function contrastRatio(fgHex: string, bgHex: string): number {
  const l1 = relativeLuminance(fgHex);
  const l2 = relativeLuminance(bgHex);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

let hasBrowser = true;
try {
  const b = await chromium.launch({ headless: true });
  await b.close();
} catch {
  hasBrowser = false;
}

describe('Section C: Logging, Error Sanitization, Contrast & Axe A11y', () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'xenide-sec-c-'));
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('C9: RotatingLogger rotates up to 5 files and redacts API keys, tokens, and Authorization headers', () => {
    const logger = new RotatingLogger(tmpDir, 200, 5);
    for (let i = 0; i < 20; i++) {
      logger.write('INFO', `Req ${i} Authorization: Bearer supersecrettoken1234567890 key=sk-FAKEkey1234567890`);
    }
    const logDir = logger.getLogDir();
    const files = fs.readdirSync(logDir).filter((f) => f.startsWith('xenide.log'));
    expect(files.length).toBeLessThanOrEqual(5);
    expect(files.length).toBeGreaterThanOrEqual(2);

    const content = fs.readFileSync(path.join(logDir, 'xenide.log'), 'utf8');
    expect(content).not.toContain('supersecrettoken1234567890');
    expect(content).not.toContain('sk-FAKEkey1234567890');
    expect(content).toContain('[REDACTED]');

    const redacted = redactLogText('ghp_FAKE1234567890abcdef and AIzaSyFAKE1234567890abcdef');
    expect(redacted).not.toContain('ghp_FAKE');
    expect(redacted).not.toContain('AIzaSyFAKE');
  });

  it('C3: sanitizeUserError strips stack traces and secrets and returns human-readable causes', () => {
    const withStack = new Error('Request failed: 401 unauthorized with sk-FAKEsecretkey123456\n    at Client.run (C:\\secret\\path.ts:10:5)');
    const out401 = sanitizeUserError(withStack);
    expect(out401).toContain('401');
    expect(out401).not.toContain('at Client.run');
    expect(out401).not.toContain('sk-FAKEsecretkey123456');

    expect(sanitizeUserError(new Error('ETIMEDOUT connecting'))).toContain('timed out');
    expect(sanitizeUserError(new Error('getaddrinfo ENOTFOUND api.example.com'))).toContain('DNS');
    expect(sanitizeUserError(new Error('HTTP 404 Not Found at http://localhost/v1/x'))).toContain('404');
  });

  it('C7: CSS text tokens meet >= 4.5:1 contrast against --bg-app (#121212)', () => {
    const css = fs.readFileSync(path.resolve(__dirname, '../../src/index.css'), 'utf8');
    const bgMatch = css.match(/--bg-app:\s*(#[0-9a-fA-F]{6})/);
    const primMatch = css.match(/--text-primary:\s*(#[0-9a-fA-F]{6})/);
    const secMatch = css.match(/--text-secondary:\s*(#[0-9a-fA-F]{6})/);
    const mutMatch = css.match(/--text-muted:\s*(#[0-9a-fA-F]{6})/);
    expect(bgMatch && primMatch && secMatch && mutMatch).toBeTruthy();

    const bg = bgMatch![1];
    expect(contrastRatio(primMatch![1], bg)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(secMatch![1], bg)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(mutMatch![1], bg)).toBeGreaterThanOrEqual(4.5);
    expect(css).toContain('prefers-reduced-motion: reduce');
  });

  it.skipIf(!hasBrowser && !process.env.CI)(
    'C7: axe-core reports 0 critical and 0 serious violations in Chat, IDE, and SettingsModal',
    async () => {
      const port = 5217;
      let viteProc: ChildProcess | null = null;
      let browser: Browser | null = null;
      const rootDir = path.resolve(__dirname, '../..');

      try {
        viteProc = spawn(
          process.execPath,
          [path.join(rootDir, 'node_modules', 'vite', 'bin', 'vite.js'), '--port', String(port), '--strictPort'],
          { cwd: rootDir, stdio: 'pipe', windowsHide: true }
        );

        await new Promise<void>((resolve, reject) => {
          const t = setTimeout(() => reject(new Error('Vite startup timeout')), 25000);
          viteProc!.stdout?.on('data', (d) => {
            if (d.toString().includes(String(port))) {
              clearTimeout(t);
              resolve();
            }
          });
          viteProc!.stderr?.on('data', () => {});
        });

        browser = await chromium.launch({ headless: true });
        const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
        const page = await ctx.newPage();
        await page.addInitScript(() => {
          const base: Record<string, any> = {
            getConfig: async () => ({
              baseUrl: 'https://openrouter.ai/api/v1',
              selectedModel: 'gpt-4o',
              availableModels: ['gpt-4o'],
              hasApiKey: true,
              permissionMode: 'ask',
              effortMode: 'medium',
              profileName: 'User',
            }),
            getThreads: async () => [],
            getActiveWorkspace: async () => null,
            getSkills: async () => [],
            isWindowMaximized: async () => false,
          };
          (window as any).xlaude = new Proxy(base, {
            get(target, prop: string) {
              if (prop in target) return target[prop];
              if (prop.startsWith('on')) return () => () => {};
              return async () => null;
            },
          });
        });

        await page.goto(`http://localhost:${port}/`, { waitUntil: 'networkidle' });
        await page.waitForSelector('textarea', { timeout: 10000 });

        const checkAxe = async (label: string) => {
          const res = await new AxeBuilder({ page })
            .withTags(['wcag2a', 'wcag2aa'])
            .analyze();
          const severe = res.violations.filter((v) => v.impact === 'critical' || v.impact === 'serious');
          expect(
            severe,
            `${label} axe violations: ${JSON.stringify(
              severe.map((v) => ({ id: v.id, impact: v.impact, html: v.nodes.map((n) => n.html) }))
            )}`
          ).toEqual([]);
        };

        await checkAxe('ChatMode');

        // Open SettingsModal
        await page.locator('button[title="Settings"]').first().click();
        await page.waitForSelector('h2:has-text("Settings")', { timeout: 15000 });
        await page.waitForTimeout(350);
        await checkAxe('SettingsModal');
        await page.keyboard.press('Escape');

        // Switch to IDE Mode
        await page.click('button[title="IDE Agent Mode"]');
        await page.waitForSelector('button:has-text("Open Project")', { timeout: 15000 });
        await page.waitForTimeout(350);
        await checkAxe('IdeMode');
      } finally {
        await browser?.close().catch(() => {});
        viteProc?.kill();
      }
    },
    45000
  );
});
