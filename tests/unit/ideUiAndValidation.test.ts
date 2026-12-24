import { describe, it, expect, beforeEach, afterEach, beforeAll, afterAll, vi } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';
import { createServer, ViteDevServer } from 'vite';
import { chromium, Browser, Page } from 'playwright';
import { ipcMain } from 'electron';

import {
  registerWorkspaceIpc,
  validateWorkspaceDirectory,
} from '../../electron/ipc/workspace';

let hasPlaywrightBrowser = false;
try {
  hasPlaywrightBrowser = fs.existsSync(chromium.executablePath());
} catch {
  hasPlaywrightBrowser = false;
}

describe('IDE UI & Workspace Folder Validation', () => {
  let tmpDir: string;
  let validWs: string;
  let missingWs: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'xcode_ws_val_'));
    validWs = path.join(tmpDir, 'valid-project');
    missingWs = path.join(tmpDir, 'deleted-project');
    fs.mkdirSync(validWs, { recursive: true });
    fs.writeFileSync(path.join(validWs, 'index.ts'), 'export const ok = true;\n');
  });

  afterEach(() => {
    vi.restoreAllMocks();
    try {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    } catch {}
  });

  it('validateWorkspaceDirectory detects ok, missing, not_directory, invalid, and inaccessible folders', async () => {
    const okRes = await validateWorkspaceDirectory(validWs);
    expect(okRes.valid).toBe(true);
    expect(okRes.status).toBe('ok');
    expect(okRes.resolvedPath).toBe(fs.realpathSync.native(validWs));

    const missingRes = await validateWorkspaceDirectory(missingWs);
    expect(missingRes.valid).toBe(false);
    expect(missingRes.status).toBe('missing');
    expect(missingRes.message).toBe('Project folder missing — Possibly moved to a new location or deleted.');

    const filePath = path.join(validWs, 'index.ts');
    const fileRes = await validateWorkspaceDirectory(filePath);
    expect(fileRes.valid).toBe(false);
    expect(fileRes.status).toBe('not_directory');

    const emptyRes = await validateWorkspaceDirectory('   ');
    expect(emptyRes.valid).toBe(false);
    expect(emptyRes.status).toBe('invalid');

    const opendirSpy = vi.spyOn(fs.promises, 'opendir').mockRejectedValueOnce(
      Object.assign(new Error('EACCES: permission denied'), { code: 'EACCES' })
    );
    const permRes = await validateWorkspaceDirectory(validWs);
    expect(opendirSpy).toHaveBeenCalledTimes(1);
    expect(permRes.valid).toBe(false);
    expect(permRes.status).toBe('inaccessible');
    expect(permRes.message).toMatch(/inaccessible|permission/i);
  });

  it('workspace:validate IPC activates valid workspace and clears stale missing workspace without throwing', async () => {
    let activeWs: string | null = missingWs;
    const watcherCalls: string[] = [];
    const handlers = new Map<string, (...args: any[]) => any>();
    vi.spyOn(ipcMain, 'handle').mockImplementation(((ch: string, fn: any) => {
      handlers.set(ch, fn);
    }) as any);

    registerWorkspaceIpc({
      getActiveWorkspacePath: () => activeWs,
      setActiveWorkspacePath: (p) => { activeWs = p; },
      getMainWindow: () => null,
      killLastShellProcess: () => {},
      killAllPtyProcesses: () => {},
      clearPendingApprovals: () => {},
      startWorkspaceWatcher: (p) => { watcherCalls.push(p); },
      clearSessionAllowedForWorkspace: () => {},
    });

    const validateHandler = handlers.get('workspace:validate')!;
    expect(typeof validateHandler).toBe('function');

    const missingResult = await validateHandler({}, { workspacePath: missingWs });
    expect(missingResult.valid).toBe(false);
    expect(missingResult.status).toBe('missing');
    expect(activeWs).toBeNull();
    expect(watcherCalls).toContain('');

    const validResult = await validateHandler({}, { workspacePath: validWs });
    expect(validResult.valid).toBe(true);
    expect(validResult.status).toBe('ok');
    expect(activeWs).toBe(fs.realpathSync.native(validWs));
    expect(watcherCalls[watcherCalls.length - 1]).toBe(fs.realpathSync.native(validWs));

    const getActiveHandler = handlers.get('workspace:get-active');
    expect(typeof getActiveHandler).toBe('function');
    expect(await getActiveHandler!({})).toBe(fs.realpathSync.native(validWs));
  });

  describe.skipIf(!hasPlaywrightBrowser && !process.env.CI)('Playwright Real IDE UI Checks', () => {
    let server: ViteDevServer;
    let browser: Browser;
    let page: Page;
    let baseUrl: string;

    beforeAll(async () => {
      const PORT = 5201;
      server = await createServer({
        root: path.resolve(__dirname, '../..'),
        server: { port: PORT, host: '127.0.0.1' },
        logLevel: 'silent',
      });
      await server.listen();
      baseUrl = `http://127.0.0.1:${PORT}/tests/test-harness.html#ide-validation`;

      browser = await chromium.launch({ headless: true });
      const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
      page = await context.newPage();

      await page.addInitScript(() => {
        const listeners: Record<string, any[]> = {};
        (window as any).__listDirCalls = [] as string[];
        (window as any).xlaude = {
          getConfig: async () => ({
            baseUrl: 'https://api.example.com/v1',
            apiKey: 'test',
            selectedModel: 'Nemotron 3.5',
            availableModels: ['Nemotron 3.5'],
            permissionMode: 'ask',
          }),
          saveConfig: async (cfg: any) => cfg,
          getActiveWorkspace: async () => '/mock/replacement-project',
          selectDirectory: async () => '/mock/replacement-project',
          validateWorkspace: async (p: string) => {
            if (p === '/mock/replacement-project') {
              return { valid: true, status: 'ok', resolvedPath: '/mock/replacement-project' };
            }
            return {
              valid: false,
              status: 'missing',
              message: 'Project folder missing — Possibly moved to a new location or deleted.',
            };
          },
          listDirectory: async (dirPath: string) => {
            (window as any).__listDirCalls.push(dirPath);
            if (dirPath === '/mock/replacement-project') {
              return [
                { name: 'src', path: '/mock/replacement-project/src', isDirectory: true },
                { name: 'replaced.ts', path: '/mock/replacement-project/replaced.ts', isDirectory: false },
              ];
            }
            return [];
          },
          getXlaudeMd: async () => null,
          listSkills: async () => [],
          getIdeHistory: async () => null,
          saveIdeHistory: async () => true,
          onWorkspaceChanged: () => () => {},
          onTerminalData: () => () => {},
          onTerminalExit: () => () => {},
          terminalCreate: async () => true,
          terminalResize: async () => true,
          terminalKill: async () => true,
          onAgentDelta: () => () => {},
          onAgentToolStart: () => () => {},
          onAgentToolComplete: () => () => {},
          onAgentApprovalRequest: () => () => {},
          onAppFlush: () => () => {},
          getMcpStatus: async () => ({}),
          listThreads: async () => [],
          onChatDelta: () => () => {},
          onChatStarted: () => () => {},
          _listeners: listeners,
        };
      });

      await page.goto(baseUrl, { waitUntil: 'networkidle' });
      await page.waitForSelector('button[aria-label="Execution mode"]');
    }, 30000);

    afterAll(async () => {
      if (browser) await browser.close();
      if (server) await server.close();
    });

    it('removes Ask dropdown from IDE top navigation while keeping Ask inside IDE chat composer', async () => {
      const counts = await page.evaluate(() => {
        const openProjectBtn = document.querySelector('button[title="Open Project Folder"]');
        const topBar = openProjectBtn?.parentElement?.parentElement;
        const topPermDropdowns = topBar
          ? topBar.querySelectorAll('button[title^="Permission Mode:"]').length
          : -1;
        const composerPermDropdowns = document.querySelectorAll(
          'button[title^="Permission Mode:"]'
        ).length;
        return { topPermDropdowns, composerPermDropdowns };
      });

      expect(counts.topPermDropdowns).toBe(0);
      expect(counts.composerPermDropdowns).toBe(1);
    });

    it('opens and closes both Act and Ask dropdowns smoothly on repeated clicks and switches cleanly', async () => {
      const actTrigger = page.locator('button[aria-label="Execution mode"]');
      const askTrigger = page.locator('button[title^="Permission Mode:"]');

      // Click Act -> opens Execution mode menu
      await actTrigger.click();
      const actMenu = page.locator('div[role="menu"][aria-label="Execution mode"]');
      await actMenu.waitFor({ state: 'visible' });

      // Click Act again -> closes cleanly
      await actTrigger.click();
      await page.waitForTimeout(220);
      expect(await actMenu.count()).toBe(0);

      // Click Ask -> opens Permission menu
      await askTrigger.click();
      const askMenu = page.locator('div[role="menu"][aria-orientation="vertical"]');
      await askMenu.waitFor({ state: 'visible' });

      // Click Ask again -> closes cleanly
      await askTrigger.click();
      await page.waitForTimeout(220);
      expect(await askMenu.count()).toBe(0);

      // Switch directly Ask -> Act -> Ask
      await askTrigger.click();
      await askMenu.waitFor({ state: 'visible' });
      await actTrigger.click();
      await actMenu.waitFor({ state: 'visible' });
      await page.waitForTimeout(220);
      expect(await askMenu.count()).toBe(0);
      await askTrigger.click();
      await askMenu.waitFor({ state: 'visible' });
      await page.waitForTimeout(220);
      expect(await actMenu.count()).toBe(0);

      // Close Ask cleanly
      await askTrigger.click();
      await page.waitForTimeout(220);
    });

    it('keeps outer software shell corners square (0px) while preserving rounded internal UI controls', async () => {
      await page.locator('button[aria-label="Execution mode"]').click();
      await page.locator('div[role="menu"][aria-label="Execution mode"]').waitFor({ state: 'visible' });

      const radii = await page.evaluate(() => {
        const rootShell = document.getElementById('test-root')?.firstElementChild as HTMLElement | null;
        const actBtn = document.querySelector('button[aria-label="Execution mode"]');
        const actMenu = document.querySelector('div[role="menu"][aria-label="Execution mode"]');
        return {
          shellRadius: rootShell ? window.getComputedStyle(rootShell).borderRadius : null,
          btnRadius: actBtn ? window.getComputedStyle(actBtn).borderRadius : null,
          menuRadius: actMenu ? window.getComputedStyle(actMenu).borderRadius : null,
        };
      });

      expect(radii.shellRadius).toBe('0px');
      expect(radii.btnRadius).toBe('8px');
      expect(radii.menuRadius).toBe('12px');

      const mainTs = fs.readFileSync(path.resolve(__dirname, '../../electron/main.ts'), 'utf8');
      expect(mainTs).toContain('roundedCorners: false');

      // Close Act menu back
      await page.locator('button[aria-label="Execution mode"]').click();
      await page.waitForTimeout(220);
    });

    it('real App keeps main window square (0px) while restoring rounded corners on model dropdown, thinking menu, search bar, buttons, panels, and dialogs across viewports', async () => {
      const appUrl = `http://127.0.0.1:5201/`;
      const appPage = await browser.newPage({ viewport: { width: 1280, height: 800 } });
      await appPage.addInitScript(() => {
        localStorage.setItem('xlaude_workspace_path', '/mock/replacement-project');
        (window as any).xlaude = {
          getConfig: async () => ({
            baseUrl: 'https://api.example.com/v1',
            apiKey: 'test',
            selectedModel: 'Nemotron 3.5',
            availableModels: ['Nemotron 3.5', 'claude-3-5-sonnet'],
            permissionMode: 'ask',
            effortMode: 'ultra',
            modelTierFilter: 'all',
          }),
          saveConfig: async (cfg: any) => cfg,
          getActiveWorkspace: async () => '/mock/replacement-project',
          selectDirectory: async () => '/mock/replacement-project',
          validateWorkspace: async (p: string) => ({ valid: true, status: 'ok', resolvedPath: p }),
          listDirectory: async () => [{ name: 'index.ts', path: '/mock/replacement-project/index.ts', isDirectory: false }],
          getXlaudeMd: async () => null,
          listSkills: async () => [],
          getIdeHistory: async () => null,
          saveIdeHistory: async () => true,
          listThreads: async () => [],
          getMcpStatus: async () => ({}),
          onWorkspaceChanged: () => () => {},
          onTerminalData: () => () => {},
          onTerminalExit: () => () => {},
          terminalCreate: async () => true,
          terminalResize: async () => true,
          terminalKill: async () => true,
          onAgentDelta: () => () => {},
          onAgentToolStart: () => () => {},
          onAgentToolComplete: () => () => {},
          onAgentApprovalRequest: () => () => {},
          onChatDelta: () => () => {},
          onChatStarted: () => () => {},
          onAppFlush: () => () => {},
          minimizeWindow: async () => {},
          maximizeWindow: async () => {},
          closeWindow: async () => {},
          isMaximized: async () => false,
          onMaximizedChange: () => () => {},
        };
      });

      try {
        await appPage.goto(appUrl, { waitUntil: 'domcontentloaded' });
        await appPage.waitForSelector('button[title="IDE Agent Mode"]', { timeout: 10000 });

        const measureCorners = async () => {
          return appPage.evaluate(() => {
            const rootShell = document.getElementById('root')?.firstElementChild as HTMLElement | null;
            const modelTrigger = Array.from(document.querySelectorAll('button')).find((b) =>
              b.textContent?.includes('Nemotron')
            ) as HTMLElement | undefined;
            const settingsBtn = document.querySelector('button[title="Settings"]') as HTMLElement | null;
            return {
              shellRadius: rootShell ? getComputedStyle(rootShell).borderRadius : null,
              modelTriggerRadius: modelTrigger ? getComputedStyle(modelTrigger).borderRadius : null,
              settingsBtnRadius: settingsBtn ? getComputedStyle(settingsBtn).borderRadius : null,
            };
          });
        };

        const chatMetrics1280 = await measureCorners();
        expect(chatMetrics1280.shellRadius).toBe('0px');
        expect(parseFloat(chatMetrics1280.modelTriggerRadius || '0')).toBeGreaterThan(0);
        expect(parseFloat(chatMetrics1280.settingsBtnRadius || '0')).toBeGreaterThan(0);

        // Open Settings dialog -> verify dialog is rounded
        await appPage.click('button[title="Settings"]', { timeout: 5000 });
        await appPage.waitForSelector('h2:has-text("Settings")', { timeout: 5000 });
        const settingsRadius = await appPage.evaluate(() => {
          const h2 = Array.from(document.querySelectorAll('h2')).find((el) => el.textContent?.includes('Settings'));
          const modal = h2?.closest('.fixed')?.firstElementChild as HTMLElement | null;
          return modal ? getComputedStyle(modal).borderRadius : null;
        });
        expect(parseFloat(settingsRadius || '0')).toBeGreaterThanOrEqual(16);
        await appPage.keyboard.press('Escape');

        // Switch to IDE mode -> check search bar, + Add XENIDE.md, Model dropdown, Thinking Effort menu at 1280x800 and 960x640
        await appPage.click('button[title="IDE Agent Mode"]', { timeout: 5000 });
        await appPage.waitForSelector('button[aria-label="Search files or run command"]:visible', { timeout: 10000 });

        for (const vp of [
          { width: 1280, height: 800 },
          { width: 960, height: 640 },
        ]) {
          await appPage.setViewportSize(vp);
          await appPage.waitForTimeout(100);

          const ideRadii = await appPage.evaluate(() => {
            const rootShell = document.getElementById('root')?.firstElementChild as HTMLElement | null;
            const addMdBtn = Array.from(document.querySelectorAll('button')).find((b) =>
              b.textContent?.includes('Add XENIDE.md') && (b as HTMLElement).offsetParent !== null
            ) as HTMLElement | undefined;
            const searchBtn = Array.from(
              document.querySelectorAll('button[aria-label="Search files or run command"]')
            ).find((b) => (b as HTMLElement).offsetParent !== null) as HTMLElement | undefined;
            const openProjectBtn = document.querySelector('button[title="Open Project Folder"]') as HTMLElement | null;
            const actBtn = document.querySelector('button[aria-label="Execution mode"]') as HTMLElement | null;
            const askBtn = document.querySelector('button[title^="Permission Mode:"]') as HTMLElement | null;
            return {
              shellRadius: rootShell ? getComputedStyle(rootShell).borderRadius : null,
              addMdRadius: addMdBtn ? getComputedStyle(addMdBtn).borderRadius : null,
              searchRadius: searchBtn ? getComputedStyle(searchBtn).borderRadius : null,
              openProjectRadius: openProjectBtn ? getComputedStyle(openProjectBtn).borderRadius : null,
              actRadius: actBtn ? getComputedStyle(actBtn).borderRadius : null,
              askRadius: askBtn ? getComputedStyle(askBtn).borderRadius : null,
            };
          });

          expect(ideRadii.shellRadius).toBe('0px');
          expect(parseFloat(ideRadii.addMdRadius || '0')).toBeGreaterThan(0);
          expect(parseFloat(ideRadii.searchRadius || '0')).toBeGreaterThan(0);
          expect(parseFloat(ideRadii.openProjectRadius || '0')).toBeGreaterThan(0);
          expect(parseFloat(ideRadii.actRadius || '0')).toBeGreaterThan(0);
          expect(parseFloat(ideRadii.askRadius || '0')).toBeGreaterThan(0);

          // Open Model dropdown & Thinking Effort submenu -> verify popup borderRadius > 0
          const modelBtn = appPage.locator('button:has-text("Nemotron"):visible').first();
          await modelBtn.click({ timeout: 5000 });
          await appPage.waitForSelector('button:has-text("Thinking Effort"):visible, div:has-text("Thinking Effort"):visible', { timeout: 5000 });
          const modelDropdownRadius = await appPage.evaluate(() => {
            const menuItem = Array.from(document.querySelectorAll('button, div')).find(
              (el) => el.textContent?.trim() === 'Thinking Effort' && (el as HTMLElement).offsetParent !== null
            );
            const popup = menuItem?.closest('.fixed, .absolute') as HTMLElement | null;
            return popup ? getComputedStyle(popup).borderRadius : null;
          });
          expect(parseFloat(modelDropdownRadius || '0')).toBeGreaterThanOrEqual(8);

          await appPage.locator('text=Thinking Effort >> visible=true').first().click({ timeout: 5000 });
          await appPage.waitForSelector('button:has-text("Balanced"):visible', { timeout: 5000 });
          const effortPopupRadius = await appPage.evaluate(() => {
            const opt = Array.from(document.querySelectorAll('button')).find(
              (el) => el.textContent?.includes('Balanced') && (el as HTMLElement).offsetParent !== null
            );
            const popup = opt?.closest('.fixed, .absolute') as HTMLElement | null;
            return popup ? getComputedStyle(popup).borderRadius : null;
          });
          expect(parseFloat(effortPopupRadius || '0')).toBeGreaterThanOrEqual(8);

          console.log('[corners-verify]', vp, JSON.stringify({ ...ideRadii, modelDropdownRadius, effortPopupRadius }));

          // Close model popover
          await appPage.keyboard.press('Escape');
          await appPage.waitForTimeout(100);
        }
      } finally {
        await appPage.close();
      }
    }, 30000);

    it('shows missing-folder bottom status without querying missing dir, and Open New Project restores IDE files', async () => {
      const banner = page.locator('[data-testid="workspace-missing-status"]');
      await banner.waitFor({ state: 'visible' });
      const bannerText = await banner.textContent();
      expect(bannerText).toContain('Project folder missing — Possibly moved to a new location or deleted.');

      const callsBefore = await page.evaluate(() => (window as any).__listDirCalls.slice());
      expect(callsBefore).not.toContain('/mock/missing-project');

      // Click Open New Project
      await banner.locator('button:has-text("Open New Project")').click();
      await banner.waitFor({ state: 'detached' });

      // FileTree should now show replacement file
      await page.locator('text=replaced.ts').waitFor({ state: 'visible', timeout: 5000 });
    });

    it('H-02: switching workspace clears stale diffs/logs immediately and blocks autosave until slow getIdeHistory resolves', async () => {
      const appUrl = `http://127.0.0.1:5201/`;
      const appPage = await browser.newPage({ viewport: { width: 1280, height: 800 } });
      await appPage.addInitScript(() => {
        localStorage.setItem('xlaude_workspace_path', '/mock/ws-a');
        (window as any).__saveCalls = [] as any[];
        let currentPicked = '/mock/ws-a';
        (window as any).xlaude = {
          getConfig: async () => ({
            baseUrl: 'https://api.example.com/v1',
            apiKey: 'test',
            selectedModel: 'Nemotron 3.5',
            availableModels: ['Nemotron 3.5'],
            permissionMode: 'ask',
          }),
          saveConfig: async (cfg: any) => cfg,
          getActiveWorkspace: async () => currentPicked,
          selectDirectory: async () => {
            currentPicked = '/mock/ws-b';
            return '/mock/ws-b';
          },
          validateWorkspace: async (p: string) => ({ valid: true, status: 'ok', resolvedPath: p }),
          listDirectory: async () => [],
          getXlaudeMd: async () => null,
          listSkills: async () => [],
          getIdeHistory: async (ws: string) => {
            if (ws === '/mock/ws-a') {
              return {
                projectId: 'a',
                projectPath: '/mock/ws-a',
                projectName: 'ws-a',
                createdAt: 1,
                updatedAt: 1,
                logs: [{ id: 'log-from-a', type: 'message', content: 'WORKSPACE_A_LOG' }],
                todos: [{ task: 'Todo A', status: 'pending' }],
                finalStatus: 'Done A',
                diffs: [{ path: 'a.ts', before: '1', after: '2', additions: 1, deletions: 1 }],
              };
            }
            // Slow load (> 400ms debounce) for workspace B with no diffs and empty logs
            await new Promise((r) => setTimeout(r, 700));
            return {
              projectId: 'b',
              projectPath: '/mock/ws-b',
              projectName: 'ws-b',
              createdAt: 2,
              updatedAt: 2,
              logs: [],
              todos: [],
              finalStatus: null,
              diffs: [],
            };
          },
          saveIdeHistory: async (payload: any) => {
            (window as any).__saveCalls.push(payload);
            return true;
          },
          onWorkspaceChanged: () => () => {},
          onTerminalData: () => () => {},
          onTerminalExit: () => () => {},
          terminalCreate: async () => true,
          terminalResize: async () => true,
          terminalKill: async () => true,
          onAgentDelta: () => () => {},
          onAgentToolStart: () => () => {},
          onAgentToolComplete: () => () => {},
          onAgentApprovalRequest: () => () => {},
          onChatDelta: () => () => {},
          onChatStarted: () => () => {},
          onAppFlush: () => () => {},
          getMcpStatus: async () => ({}),
          listThreads: async () => [],
          minimizeWindow: async () => {},
          maximizeWindow: async () => {},
          closeWindow: async () => {},
          isMaximized: async () => false,
          onMaximizedChange: () => () => {},
        };
      });

      try {
        await appPage.goto(appUrl, { waitUntil: 'domcontentloaded' });
        await appPage.waitForSelector('button[title="IDE Agent Mode"]', { timeout: 10000 });
        await appPage.click('button[title="IDE Agent Mode"]');
        await appPage.waitForSelector('text=WORKSPACE_A_LOG', { timeout: 10000 });
        await appPage.waitForSelector('button:has-text("Review changes (1)")', { timeout: 5000 });

        // Switch A -> B (getIdeHistory(B) takes 700ms > 400ms debounce)
        await appPage.click('button[title="Open Project Folder"]');

        // Wait 900ms so both the 400ms debounce window and the 700ms slow load complete
        await appPage.waitForTimeout(900);

        const saveCalls = await appPage.evaluate(() => (window as any).__saveCalls);
        const corruptedSave = saveCalls.find(
          (c: any) =>
            c.workspacePath === '/mock/ws-b' &&
            Array.isArray(c.logs) &&
            c.logs.some((l: any) => l.content === 'WORKSPACE_A_LOG')
        );
        expect(corruptedSave).toBeUndefined();

        // Pending diffs from A must be cleared
        const reviewBtnCount = await appPage.locator('button:has-text("Review changes")').count();
        expect(reviewBtnCount).toBe(0);
      } finally {
        await appPage.close();
      }
    }, 30000);

    it('H-03: simulated restart clears stale localStorage workspace when main getActiveWorkspace is null and avoids stale IPC calls', async () => {
      const appUrl = `http://127.0.0.1:5201/`;
      const appPage = await browser.newPage({ viewport: { width: 1280, height: 800 } });
      await appPage.addInitScript(() => {
        localStorage.setItem('xlaude_workspace_path', '/mock/stale-after-restart');
        (window as any).__staleIpcCalls = [] as string[];
        (window as any).xlaude = {
          getConfig: async () => ({
            baseUrl: 'https://api.example.com/v1',
            apiKey: 'test',
            selectedModel: 'Nemotron 3.5',
            availableModels: ['Nemotron 3.5'],
            permissionMode: 'ask',
          }),
          saveConfig: async (cfg: any) => cfg,
          getActiveWorkspace: async () => null,
          selectDirectory: async () => null,
          validateWorkspace: async (p: string) => {
            (window as any).__staleIpcCalls.push(`validate:${p}`);
            return { valid: true, status: 'ok', resolvedPath: p };
          },
          listDirectory: async (p: string) => {
            (window as any).__staleIpcCalls.push(`listDirectory:${p}`);
            return [];
          },
          getXlaudeMd: async () => {
            (window as any).__staleIpcCalls.push('getXlaudeMd');
            return null;
          },
          getIdeHistory: async (p: string) => {
            (window as any).__staleIpcCalls.push(`getIdeHistory:${p}`);
            return null;
          },
          saveIdeHistory: async (payload: any) => {
            (window as any).__staleIpcCalls.push(`saveIdeHistory:${payload?.workspacePath}`);
            return true;
          },
          listSkills: async () => [],
          onWorkspaceChanged: () => () => {},
          onTerminalData: () => () => {},
          onTerminalExit: () => () => {},
          terminalCreate: async () => true,
          terminalResize: async () => true,
          terminalKill: async () => true,
          onAgentDelta: () => () => {},
          onAgentToolStart: () => () => {},
          onAgentToolComplete: () => () => {},
          onAgentApprovalRequest: () => () => {},
          onChatDelta: () => () => {},
          onChatStarted: () => () => {},
          onAppFlush: () => () => {},
          getMcpStatus: async () => ({}),
          listThreads: async () => [],
          minimizeWindow: async () => {},
          maximizeWindow: async () => {},
          closeWindow: async () => {},
          isMaximized: async () => false,
          onMaximizedChange: () => () => {},
        };
      });

      try {
        await appPage.goto(appUrl, { waitUntil: 'domcontentloaded' });
        await appPage.waitForSelector('button[title="IDE Agent Mode"]', { timeout: 10000 });
        await appPage.click('button[title="IDE Agent Mode"]');
        await appPage.waitForSelector('text=Open a project to start', { timeout: 5000 });

        const stored = await appPage.evaluate(() => localStorage.getItem('xlaude_workspace_path'));
        const staleCalls = await appPage.evaluate(() => (window as any).__staleIpcCalls);
        expect(stored).toBeNull();
        expect(staleCalls).toEqual([]);
      } finally {
        await appPage.close();
      }
    }, 30000);

    it('H-01: SettingsModal shows chatMcpEnabled toggle with read-only restriction notice and saves it', async () => {
      const appUrl = `http://127.0.0.1:5201/`;
      const appPage = await browser.newPage({ viewport: { width: 1280, height: 800 } });
      await appPage.addInitScript(() => {
        (window as any).__savedConfigPatch = null;
        (window as any).xlaude = {
          getConfig: async () => ({
            baseUrl: 'https://api.example.com/v1',
            apiKey: 'test',
            selectedModel: 'Nemotron 3.5',
            availableModels: ['Nemotron 3.5'],
            permissionMode: 'ask',
            chatMcpEnabled: false,
          }),
          saveConfig: async (cfg: any) => {
            (window as any).__savedConfigPatch = cfg;
            return cfg;
          },
          getActiveWorkspace: async () => null,
          selectDirectory: async () => null,
          listSkills: async () => [],
          onWorkspaceChanged: () => () => {},
          onChatDelta: () => () => {},
          onChatStarted: () => () => {},
          onAppFlush: () => () => {},
          getMcpStatus: async () => ({}),
          listThreads: async () => [],
          minimizeWindow: async () => {},
          maximizeWindow: async () => {},
          closeWindow: async () => {},
          isMaximized: async () => false,
          onMaximizedChange: () => () => {},
        };
      });

      try {
        await appPage.goto(appUrl, { waitUntil: 'domcontentloaded' });
        await appPage.waitForSelector('button[title="Settings"]', { timeout: 10000 });
        await appPage.click('button[title="Settings"]');
        await appPage.waitForSelector('h2:has-text("Settings")', { timeout: 5000 });
        await appPage.getByRole('tab', { name: 'Model', exact: true }).click({ timeout: 5000 });
        const mcpChatToggle = appPage.locator('text=Allow MCP tools in Chat mode');
        await mcpChatToggle.scrollIntoViewIfNeeded();
        await mcpChatToggle.waitFor({ state: 'visible', timeout: 5000 });
        await mcpChatToggle.click();
        await appPage.locator('text=MCP permission').waitFor({ state: 'visible', timeout: 5000 });
        await appPage.click('button:has-text("Save & Apply")');
        await appPage.waitForTimeout(150);

        const saved = await appPage.evaluate(() => (window as any).__savedConfigPatch);
        expect(saved?.chatMcpEnabled).toBe(true);
      } finally {
        await appPage.close();
      }
    }, 30000);

    it('M-01: waits for all mounted modes (Chat + IDE) to finish awaited saves before sending a single flushDone', async () => {
      const appUrl = `http://127.0.0.1:5201/`;
      const appPage = await browser.newPage({ viewport: { width: 1280, height: 800 } });
      await appPage.addInitScript(() => {
        (window as any).__flushDoneCount = 0;
        (window as any).__ideSaveResolved = false;
        (window as any).__ideResolvedBeforeFlush = false;
        const flushCallbacks: Array<() => any> = [];
        (window as any).__triggerAppFlush = async () => {
          for (const cb of flushCallbacks) {
            await cb();
          }
        };

        (window as any).xlaude = {
          getConfig: async () => ({
            baseUrl: 'https://api.example.com/v1',
            apiKey: 'test',
            selectedModel: 'Nemotron 3.5',
            availableModels: ['Nemotron 3.5'],
            permissionMode: 'ask',
          }),
          saveConfig: async (cfg: any) => cfg,
          getActiveWorkspace: async () => '/mock/ws-m01',
          selectDirectory: async () => '/mock/ws-m01',
          validateWorkspace: async () => ({ valid: true, status: 'ok', resolvedPath: '/mock/ws-m01' }),
          listDirectory: async () => [],
          getXlaudeMd: async () => null,
          getWorkspaceTrust: async () => false,
          listSkills: async () => [],
          getIdeHistory: async () => null,
          saveIdeHistory: async () => {
            await new Promise((r) => setTimeout(r, 180));
            (window as any).__ideSaveResolved = true;
            return true;
          },
          onWorkspaceChanged: () => () => {},
          onTerminalData: () => () => {},
          onTerminalExit: () => () => {},
          terminalCreate: async () => true,
          terminalResize: async () => true,
          terminalKill: async () => true,
          onAgentDelta: () => () => {},
          onAgentToolStart: () => () => {},
          onAgentToolComplete: () => () => {},
          onAgentApprovalRequest: () => () => {},
          onChatDelta: () => () => {},
          onChatStarted: () => () => {},
          onAppFlush: (cb: () => any) => {
            flushCallbacks.push(cb);
            return () => {
              const idx = flushCallbacks.indexOf(cb);
              if (idx !== -1) flushCallbacks.splice(idx, 1);
            };
          },
          flushDone: () => {
            (window as any).__flushDoneCount += 1;
            (window as any).__ideResolvedBeforeFlush = Boolean((window as any).__ideSaveResolved);
          },
          getMcpStatus: async () => ({}),
          listThreads: async () => [],
          saveThread: async () => true,
          minimizeWindow: async () => {},
          maximizeWindow: async () => {},
          closeWindow: async () => {},
          isMaximized: async () => false,
          onMaximizedChange: () => () => {},
        };
      });

      try {
        await appPage.goto(appUrl, { waitUntil: 'domcontentloaded' });
        await appPage.waitForSelector('button[title="IDE Agent Mode"]', { timeout: 10000 });
        await appPage.click('button[title="IDE Agent Mode"]');
        await appPage.waitForSelector('textarea[placeholder*="Ask the agent"]', { timeout: 10000 });
        await appPage.waitForTimeout(200);

        await appPage.evaluate(() => (window as any).__triggerAppFlush());
        await appPage.waitForTimeout(250);

        const res = await appPage.evaluate(() => ({
          flushDoneCount: (window as any).__flushDoneCount,
          ideResolvedBeforeFlush: (window as any).__ideResolvedBeforeFlush,
        }));
        expect(res.flushDoneCount).toBe(1);
        expect(res.ideResolvedBeforeFlush).toBe(true);
      } finally {
        await appPage.close();
      }
    }, 30000);

    it('M-02: rejected saveConfig leaves displayed permission mode unchanged and surfaces error', async () => {
      const appUrl = `http://127.0.0.1:5201/`;
      const appPage = await browser.newPage({ viewport: { width: 1280, height: 800 } });
      await appPage.addInitScript(() => {
        (window as any).xlaude = {
          getConfig: async () => ({
            baseUrl: 'https://api.example.com/v1',
            apiKey: 'test',
            selectedModel: 'Nemotron 3.5',
            availableModels: ['Nemotron 3.5'],
            permissionMode: 'ask',
          }),
          saveConfig: async () => {
            throw new Error('Modifying permissions during agent execution is not allowed.');
          },
          getActiveWorkspace: async () => '/mock/ws-m02',
          selectDirectory: async () => '/mock/ws-m02',
          validateWorkspace: async () => ({ valid: true, status: 'ok', resolvedPath: '/mock/ws-m02' }),
          listDirectory: async () => [],
          getXlaudeMd: async () => null,
          getWorkspaceTrust: async () => false,
          listSkills: async () => [],
          getIdeHistory: async () => null,
          saveIdeHistory: async () => true,
          onWorkspaceChanged: () => () => {},
          onTerminalData: () => () => {},
          onTerminalExit: () => () => {},
          terminalCreate: async () => true,
          terminalResize: async () => true,
          terminalKill: async () => true,
          onAgentDelta: () => () => {},
          onAgentToolStart: () => () => {},
          onAgentToolComplete: () => () => {},
          onAgentApprovalRequest: () => () => {},
          onChatDelta: () => () => {},
          onChatStarted: () => () => {},
          onAppFlush: () => () => {},
          flushDone: () => {},
          getMcpStatus: async () => ({}),
          listThreads: async () => [],
          saveThread: async () => true,
          minimizeWindow: async () => {},
          maximizeWindow: async () => {},
          closeWindow: async () => {},
          isMaximized: async () => false,
          onMaximizedChange: () => () => {},
        };
      });

      try {
        await appPage.goto(appUrl, { waitUntil: 'domcontentloaded' });
        await appPage.waitForSelector('button[title="IDE Agent Mode"]', { timeout: 10000 });
        await appPage.click('button[title="IDE Agent Mode"]');
        await appPage.waitForSelector('button:has-text("Ask")', { timeout: 10000 });

        await appPage.click('button:has-text("Ask")');
        await appPage.waitForSelector('text=Auto-Edit', { timeout: 5000 });
        await appPage.click('text=Auto-Edit');
        await appPage.waitForSelector('text=Modifying permissions during agent execution is not allowed.', { timeout: 5000 });

        const stillAsk = await appPage.locator('button:has-text("Ask")').count();
        expect(stillAsk).toBeGreaterThan(0);
      } finally {
        await appPage.close();
      }
    }, 30000);

    it('M-03: marks expired approveAgentAction response as expired and converts stale pending history cards to expired', async () => {
      const appUrl = `http://127.0.0.1:5201/`;
      const appPage = await browser.newPage({ viewport: { width: 1280, height: 800 } });
      await appPage.addInitScript(() => {
        let approvalCb: ((req: any) => void) | null = null;
        (window as any).__emitApproval = (req: any) => approvalCb?.(req);
        (window as any).xlaude = {
          getConfig: async () => ({
            baseUrl: 'https://api.example.com/v1',
            apiKey: 'test',
            selectedModel: 'Nemotron 3.5',
            availableModels: ['Nemotron 3.5'],
            permissionMode: 'ask',
          }),
          saveConfig: async (cfg: any) => cfg,
          getActiveWorkspace: async () => '/mock/ws-m03',
          selectDirectory: async () => '/mock/ws-m03',
          validateWorkspace: async () => ({ valid: true, status: 'ok', resolvedPath: '/mock/ws-m03' }),
          listDirectory: async () => [],
          getXlaudeMd: async () => null,
          getWorkspaceTrust: async () => false,
          listSkills: async () => [],
          getIdeHistory: async () => ({
            logs: [
              {
                id: 'old-apr',
                type: 'approval',
                decision: 'pending',
                approval: {
                  id: 'old-apr',
                  tool: 'run_command',
                  input: { command: 'echo old' },
                  preview: { title: 'Run old', detail: 'echo old' },
                },
              },
            ],
            todos: [],
            finalStatus: null,
            diffs: [],
          }),
          saveIdeHistory: async () => true,
          approveAgentAction: async () => false, // Simulate expired/denied by main
          onWorkspaceChanged: () => () => {},
          onTerminalData: () => () => {},
          onTerminalExit: () => () => {},
          terminalCreate: async () => true,
          terminalResize: async () => true,
          terminalKill: async () => true,
          onAgentDelta: () => () => {},
          onAgentToolStart: () => () => {},
          onAgentToolComplete: () => () => {},
          onAgentApprovalRequest: (cb: any) => {
            approvalCb = cb;
            return () => {};
          },
          onChatDelta: () => () => {},
          onChatStarted: () => () => {},
          onAppFlush: () => () => {},
          flushDone: () => {},
          getMcpStatus: async () => ({}),
          listThreads: async () => [],
          saveThread: async () => true,
          minimizeWindow: async () => {},
          maximizeWindow: async () => {},
          closeWindow: async () => {},
          isMaximized: async () => false,
          onMaximizedChange: () => () => {},
        };
      });

      try {
        await appPage.goto(appUrl, { waitUntil: 'domcontentloaded' });
        await appPage.waitForSelector('button[title="IDE Agent Mode"]', { timeout: 10000 });
        await appPage.click('button[title="IDE Agent Mode"]');
        await appPage.waitForSelector('text=Decision: expired', { timeout: 10000 });

        // No live Allow button from stale history
        expect(await appPage.locator('button:has-text("Allow")').count()).toBe(0);

        // Emit live approval request and click Allow when main returns false (expired)
        await appPage.evaluate(() => {
          (window as any).__emitApproval({
            id: 'live-apr',
            tool: 'run_command',
            input: { command: 'echo live' },
            preview: { title: 'Run live', detail: 'echo live' },
          });
        });
        await appPage.waitForSelector('button:has-text("Allow")', { timeout: 5000 });
        await appPage.click('button:has-text("Allow")');
        await appPage.waitForTimeout(100);

        const expiredCount = await appPage.locator('text=Decision: expired').count();
        expect(expiredCount).toBe(2);
      } finally {
        await appPage.close();
      }
    }, 30000);

    it('M-04: slash commands like /new are not queued as prompts while a task is running', async () => {
      const appUrl = `http://127.0.0.1:5201/`;
      const appPage = await browser.newPage({ viewport: { width: 1280, height: 800 } });
      await appPage.addInitScript(() => {
        (window as any).__runAgentCalls = [];
        (window as any).xlaude = {
          getConfig: async () => ({
            baseUrl: 'https://api.example.com/v1',
            apiKey: 'test',
            selectedModel: 'Nemotron 3.5',
            availableModels: ['Nemotron 3.5'],
            permissionMode: 'ask',
          }),
          saveConfig: async (cfg: any) => cfg,
          getActiveWorkspace: async () => '/mock/ws-m04',
          selectDirectory: async () => '/mock/ws-m04',
          validateWorkspace: async () => ({ valid: true, status: 'ok', resolvedPath: '/mock/ws-m04' }),
          listDirectory: async () => [],
          getXlaudeMd: async () => null,
          getWorkspaceTrust: async () => false,
          listSkills: async () => [],
          getIdeHistory: async () => null,
          saveIdeHistory: async () => true,
          runAgentTask: async (params: any) => {
            (window as any).__runAgentCalls.push(params.goal);
            await new Promise((r) => setTimeout(r, 700));
            return { text: 'done', reason: 'done', messages: [], diffs: [], todos: [] };
          },
          onWorkspaceChanged: () => () => {},
          onTerminalData: () => () => {},
          onTerminalExit: () => () => {},
          terminalCreate: async () => true,
          terminalResize: async () => true,
          terminalKill: async () => true,
          onAgentDelta: () => () => {},
          onAgentToolStart: () => () => {},
          onAgentToolComplete: () => () => {},
          onAgentApprovalRequest: () => () => {},
          onChatDelta: () => () => {},
          onChatStarted: () => () => {},
          onAppFlush: () => () => {},
          flushDone: () => {},
          getMcpStatus: async () => ({}),
          listThreads: async () => [],
          saveThread: async () => true,
          minimizeWindow: async () => {},
          maximizeWindow: async () => {},
          closeWindow: async () => {},
          isMaximized: async () => false,
          onMaximizedChange: () => () => {},
        };
      });

      try {
        await appPage.goto(appUrl, { waitUntil: 'domcontentloaded' });
        await appPage.waitForSelector('button[title="IDE Agent Mode"]', { timeout: 10000 });
        await appPage.click('button[title="IDE Agent Mode"]');
        const input = appPage.locator('textarea[placeholder*="Ask the agent"]');
        await input.waitFor({ state: 'visible', timeout: 10000 });

        await input.fill('first task');
        await input.press('Enter');
        await appPage.waitForTimeout(100);

        await input.fill('/new');
        await input.press('Enter');
        await input.press('Enter');
        await appPage.waitForSelector('text=Stop the running agent task before running /new.', { timeout: 2000 });
        await appPage.waitForTimeout(800);

        const calls = await appPage.evaluate(() => (window as any).__runAgentCalls);
        expect(calls).toEqual(['first task']);
      } finally {
        await appPage.close();
      }
    }, 30000);
  });
});
