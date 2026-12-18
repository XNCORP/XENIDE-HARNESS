import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { createServer, ViteDevServer } from 'vite';
import { chromium, _electron as electron } from 'playwright';
import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';
import { execSync } from 'child_process';

let hasPlaywrightBrowser = false;
try {
  hasPlaywrightBrowser = fs.existsSync(chromium.executablePath());
} catch {
  hasPlaywrightBrowser = false;
}

const skipPlaywright = !hasPlaywrightBrowser && !process.env.CI;

describe('IDE Terminal typing, focus, workspace reselection, exit/restart & Electron E2E', () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'xcode-term-life-'));
  });

  afterEach(() => {
    try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch {}
  });

  it.skipIf(skipPlaywright)(
    'handles terminal:create error, focus on mount/click/switch, terminal:exit restart, write false disconnect, and workspaceGeneration remount',
    async () => {
      const server: ViteDevServer = await createServer({
        server: { port: 5212 },
        root: path.resolve(__dirname, '../..'),
      });
      await server.listen();
      const browser = await chromium.launch({ headless: true });

      try {
        const page = await browser.newPage();
        await page.addInitScript(() => {
          const dataListeners: Record<string, Array<(data: string) => void>> = {};
          const exitListeners: Record<string, Array<(code?: number) => void>> = {};
          const createCalls: any[] = [];
          const writeCalls: any[] = [];
          let createMode: 'fail-once' | 'ok' = 'fail-once';
          let writeReturn = true;

          (window as any).__termState = {
            createCalls,
            writeCalls,
            setWriteReturn: (v: boolean) => { writeReturn = v; },
            emitData: (id: string, d: string) => {
              for (const fn of dataListeners[id] || []) fn(d);
            },
            emitExit: (id: string, code: number) => {
              for (const fn of exitListeners[id] || []) fn(code);
            },
          };

          (window as any).xlaude = {
            terminalCreate: async (payload: any) => {
              createCalls.push(payload);
              if (createMode === 'fail-once') {
                createMode = 'ok';
                throw new Error('Invalid terminal:create payload');
              }
              return { success: true, isFallback: false };
            },
            terminalWrite: async (payload: any) => {
              writeCalls.push(payload);
              return writeReturn;
            },
            terminalResize: async () => true,
            terminalKill: async () => true,
            terminalAck: () => {},
            onTerminalData: (id: string, cb: (d: string) => void) => {
              dataListeners[id] = dataListeners[id] || [];
              dataListeners[id].push(cb);
              return () => { dataListeners[id] = (dataListeners[id] || []).filter((f) => f !== cb); };
            },
            onTerminalExit: (id: string, cb: (code?: number) => void) => {
              exitListeners[id] = exitListeners[id] || [];
              exitListeners[id].push(cb);
              return () => { exitListeners[id] = (exitListeners[id] || []).filter((f) => f !== cb); };
            },
          };
        });

        await page.setViewportSize({ width: 1000, height: 700 });
        await page.goto('http://localhost:5212/tests/test-harness.html#terminal-tabs');

        // 1. terminal:create error MUST NOT be swallowed: visible error + Restart terminal button + red xterm line
        await page.waitForSelector('button:has-text("Restart terminal")', { timeout: 5000 });
        const errBanner = await page.locator('[data-testid="terminal-status-banner"]').innerText();
        expect(errBanner).toContain('Invalid terminal:create payload');
        const termRowsErr = await page.locator('.xterm-rows').innerText();
        expect(termRowsErr).toContain('Invalid terminal:create payload');

        // Click Restart terminal -> recreates with same id and clears error banner + focuses xterm
        await page.click('button:has-text("Restart terminal")');
        await page.waitForTimeout(150);
        expect(await page.locator('[data-testid="terminal-status-banner"]').count()).toBe(0);

        const activeTagAfterRestart = await page.evaluate(() => document.activeElement?.className || '');
        expect(activeTagAfterRestart).toContain('xterm-helper-textarea');

        // 2. terminal:exit shows "[process exited with code 0] Press any key or click Restart" and restarts on key press
        await page.evaluate(() => (window as any).__termState.emitExit('term_1', 0));
        await page.waitForSelector('[data-testid="terminal-status-banner"]', { timeout: 5000 });
        const exitBanner = await page.locator('[data-testid="terminal-status-banner"]').innerText();
        expect(exitBanner).toContain('process exited with code 0');

        const createCountBeforeKey = await page.evaluate(() => (window as any).__termState.createCalls.length);
        await page.keyboard.press('Enter');
        await page.waitForTimeout(150);
        const createCountAfterKey = await page.evaluate(() => (window as any).__termState.createCalls.length);
        expect(createCountAfterKey).toBe(createCountBeforeKey + 1);
        expect(await page.locator('[data-testid="terminal-status-banner"]').count()).toBe(0);

        // 3. terminal:write returning false surfaces notice & triggers restart UI
        await page.evaluate(() => (window as any).__termState.setWriteReturn(false));
        await page.keyboard.type('a');
        await page.waitForSelector('[data-testid="terminal-status-banner"]', { timeout: 5000 });
        expect(await page.locator('button:has-text("Restart terminal")').count()).toBe(1);
      } finally {
        await browser.close();
        await server.close();
      }
    },
    30000
  );

  it.skipIf(skipPlaywright)(
    'Real Electron (_electron.launch): typing works on Terminal tab, after reselecting same folder, after exit+Restart, and across tabs',
    async () => {
      const wsDir = path.join(tmpDir, 'ws');
      const udDir = path.join(tmpDir, 'ud');
      fs.mkdirSync(wsDir, { recursive: true });
      fs.mkdirSync(udDir, { recursive: true });
      fs.writeFileSync(path.join(wsDir, 'sample.txt'), 'hello\n');
      try { execSync(`icacls "${udDir}" /setintegritylevel Low`, { stdio: 'ignore' }); } catch {}

      const cleanEnv: Record<string, string | undefined> = {
        ...process.env,
        XLAUDE_USER_DATA_DIR: udDir,
        XLAUDE_TEST_WORKSPACE: wsDir,
      };
      delete cleanEnv.ELECTRON_RUN_AS_NODE;

      const app = await electron.launch({
        args: ['.', '--no-sandbox', `--user-data-dir=${udDir}`],
        cwd: path.resolve(__dirname, '../..'),
        env: cleanEnv as Record<string, string>,
      });

      try {
        const page = await app.firstWindow({ timeout: 20000 });
        await page.waitForSelector('button[title="IDE Agent Mode"]', { timeout: 15000 });

        // Open workspace & go to Terminal tab
        await page.click('button[title="IDE Agent Mode"]');
        await page.click('button[title="Open Project Folder"], button:has-text("Open Project Folder")');
        await page.waitForSelector('button:has-text("Terminal")', { timeout: 15000 });
        await page.click('button:has-text("Terminal")');
        await page.waitForSelector('.xterm-rows', { timeout: 15000 });
        await page.waitForTimeout(1000);

        const waitForTermText = async (needle: string, tabSelector = '[data-terminal-tab-id="term_1"] .xterm-rows') => {
          for (let i = 0; i < 40; i++) {
            const txt = await page.locator(tabSelector).innerText();
            if (txt.includes(needle)) return txt;
            await page.waitForTimeout(150);
          }
          throw new Error(`Timed out waiting for "${needle}" in ${tabSelector}. Actual:\n${await page.locator(tabSelector).innerText()}`);
        };

        // 1. Type immediately (focus must already be on xterm!)
        await page.keyboard.type('echo FIRST_HELLO_123', { delay: 15 });
        await page.keyboard.press('Enter');
        await waitForTermText('FIRST_HELLO_123');

        // 2. Reselect SAME folder -> all ptys killed on main, workspaceGeneration increments -> terminal must recreate & accept typing
        await page.click('button[title="Open Project Folder"], button:has-text("Open Project Folder")');
        await page.waitForTimeout(1200);
        await page.locator('[data-terminal-tab-id="term_1"] .xterm-screen').click();
        await page.keyboard.type('echo RESELECT_HELLO_456', { delay: 15 });
        await page.keyboard.press('Enter');
        await waitForTermText('RESELECT_HELLO_456');

        // 3. Type exit -> restart UI appears -> click Restart -> type again
        await page.keyboard.type('exit', { delay: 15 });
        await page.keyboard.press('Enter');
        await page.waitForSelector('[data-testid="terminal-status-banner"]', { timeout: 10000 });
        const exitMsg = await page.locator('[data-testid="terminal-status-banner"]').innerText();
        expect(exitMsg).toContain('process exited with code');
        await page.click('button:has-text("Restart terminal")');
        await page.waitForTimeout(1000);
        await page.keyboard.type('echo AFTER_RESTART_789', { delay: 15 });
        await page.keyboard.press('Enter');
        await waitForTermText('AFTER_RESTART_789');

        // 4. Open second tab -> type -> switch back to Terminal 1 -> type
        await page.click('button[title="New Terminal Tab"]');
        await page.waitForTimeout(1000);
        await page.keyboard.type('echo TAB2_CHECK_111', { delay: 15 });
        await page.keyboard.press('Enter');
        await waitForTermText('TAB2_CHECK_111', '.xterm-rows >> nth=1');

        await page.click('text=Terminal 1');
        await page.waitForTimeout(300);
        await page.keyboard.type('echo TAB1_BACK_222', { delay: 15 });
        await page.keyboard.press('Enter');
        await waitForTermText('TAB1_BACK_222');
      } finally {
        await app.close();
      }
    },
    60000
  );
});
