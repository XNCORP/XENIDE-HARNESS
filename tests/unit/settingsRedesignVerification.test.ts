// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Md Rashedul Islam

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import * as path from 'node:path';
import { createServer, ViteDevServer } from 'vite';
import { chromium, Browser, Page } from 'playwright';
import AxeBuilder from '@axe-core/playwright';

let hasBrowser = true;
try {
  const b = await chromium.launch({ headless: true });
  await b.close();
} catch {
  hasBrowser = false;
}

describe.skipIf(!hasBrowser && !process.env.CI)(
  'Step 6: Settings Redesign Geometry, Tokens, Responsive, Interactions & Axe A11y',
  () => {
    let server: ViteDevServer;
    let browser: Browser;
    let page: Page;
    let baseUrl: string;

    beforeAll(async () => {
      const PORT = 5211;
      server = await createServer({
        root: path.resolve(__dirname, '../..'),
        server: { port: PORT, host: '127.0.0.1' },
        logLevel: 'silent',
      });
      await server.listen();
      baseUrl = `http://127.0.0.1:${PORT}/`;
      browser = await chromium.launch({ headless: true });
      const ctx = await browser.newContext({ viewport: { width: 1168, height: 876 } });
      page = await ctx.newPage();

      await page.addInitScript(() => {
        const listeners = new Map<string, Set<(...args: any[]) => void>>();
        const cfg: Record<string, any> = {
          provider: 'openai',
          baseUrl: 'https://openrouter.ai/api/v1',
          selectedModel: 'nvidia/nemotron-3-super-v1:free',
          availableModels: ['nvidia/nemotron-3-super-v1:free', 'anthropic/claude-sonnet-4'],
          temperature: 0.8,
          systemPrompt: 'You are XENIDE, an expert AI software engineer and assistant.',
          permissionMode: 'ask',
          contextLimit: 100000,
          commandTimeout: 120,
          maxTurns: 50,
          hasApiKey: true,
          safeStorageAvailable: true,
          profileName: 'XENON',
          mcpServers: {},
        };
        const skills: any[] = [];
        (window as any).__savedConfigs = [];
        (window as any).__openedLinks = [];

        const base = {
          getConfig: async () => ({ ...cfg }),
          saveConfig: async (patch: any) => {
            Object.assign(cfg, patch);
            (window as any).__savedConfigs.push(patch);
            return { ...cfg };
          },
          fetchModels: async () => cfg.availableModels,
          getActiveWorkspace: async () => 'C:\\mock\\ws',
          validateWorkspace: async () => ({ valid: true, status: 'ok', resolvedPath: 'C:\\mock\\ws' }),
          selectDirectory: async () => 'C:\\mock\\new-storage',
          selectStorageDirectory: async () => 'C:\\mock\\new-storage',
          setChatStoragePath: async ({ newPath }: any) => ({ success: true, count: 1, newPath }),
          getStoragePaths: async () => ({
            chatHistoryPath: 'C:\\mock\\chat',
            ideHistoryPath: 'C:\\mock\\ide',
            defaultChatHistoryPath: 'C:\\mock\\chat',
            defaultIdeHistoryPath: 'C:\\mock\\ide',
            chatThreadsCount: 2,
            ideProjectsCount: 1,
          }),
          listIdeProjects: async () => [],
          listSkills: async () => [...skills],
          installSkill: async ({ url, global }: any) => {
            skills.push({ name: 'demo-skill', scope: global ? 'global' : 'workspace', description: 'Demo' });
            return { message: `Installed from ${url}` };
          },
          deleteSkill: async ({ name }: any) => {
            const idx = skills.findIndex((s) => s.name === name);
            if (idx >= 0) skills.splice(idx, 1);
            return true;
          },
          getMcpStatus: async () => ({}),
          listThreads: async () => [],
          getAllThreads: async () => [],
          openExternalLink: async (url: string) => {
            (window as any).__openedLinks.push(url);
            return true;
          },
          openThirdPartyNotices: async () => {
            (window as any).__openedLinks.push('third-party-notices');
            return true;
          },
          openLogsFolder: async () => {
            (window as any).__openedLinks.push('logs-folder');
            return true;
          },
          isWindowMaximized: async () => false,
          on: (ch: string, fn: (...args: any[]) => void) => {
            if (!listeners.has(ch)) listeners.set(ch, new Set());
            listeners.get(ch)!.add(fn);
            return () => listeners.get(ch)?.delete(fn);
          },
          off: (ch: string, fn: (...args: any[]) => void) => listeners.get(ch)?.delete(fn),
          flushDone: () => {},
        };
        (window as any).xlaude = new Proxy(base, {
          get(target, prop: string) {
            if (prop in target) return (target as any)[prop];
            if (prop.startsWith('on')) return () => () => {};
            return async () => null;
          },
        });
      });

      await page.goto(baseUrl, { waitUntil: 'networkidle' });
      await page.click('button[title="Settings"]');
      await page.waitForSelector('h2#settings-modal-title', { timeout: 10000 });
    }, 30000);

    afterAll(async () => {
      await browser?.close().catch(() => {});
      await server?.close().catch(() => {});
    });

    it('6b & 6c: geometry matches SPEC.md and computed colors match resolved app CSS tokens across all 7 tabs', async () => {
      const tabs = ['Provider', 'Model', 'Agent', 'Skills', 'MCP', 'Storage', 'About'];
      for (const tab of tabs) {
        await page.getByRole('tab', { name: tab, exact: true }).click();
        await page.waitForTimeout(40);

        const metrics = await page.evaluate(() => {
          const rootStyles = getComputedStyle(document.documentElement);
          const normColor = (val: string) => {
            const el = document.createElement('div');
            el.style.color = val;
            document.body.appendChild(el);
            const c = getComputedStyle(el).color;
            el.remove();
            return c;
          };

          const dialog = document.querySelector('[role="dialog"].xenide-settings-modal') as HTMLElement;
          const headerTitle = document.getElementById('settings-modal-title') as HTMLElement;
          const tablist = document.querySelector('[role="tablist"]') as HTMLElement;
          const activeTabEl = document.querySelector('[role="tab"][aria-selected="true"]') as HTMLElement;
          const saveBtn = Array.from(dialog.querySelectorAll('button')).find((b) =>
            b.textContent?.includes('Save & Apply')
          ) as HTMLElement;
          const footer = saveBtn.closest('.border-t') as HTMLElement;

          const dRect = dialog.getBoundingClientRect();
          const fRect = footer.getBoundingClientRect();
          const tRect = tablist.getBoundingClientRect();
          const hRect = headerTitle.getBoundingClientRect();
          const sRect = saveBtn.getBoundingClientRect();

          const dStyle = getComputedStyle(dialog);
          const hStyle = getComputedStyle(headerTitle);
          const tabStyle = getComputedStyle(activeTabEl);
          const saveStyle = getComputedStyle(saveBtn);

          return {
            modalW: Math.round(dRect.width),
            modalH: Math.round(dRect.height),
            modalRadius: parseFloat(dStyle.borderRadius),
            headerTopOffset: Math.round(hRect.top - dRect.top),
            titleFontSize: parseFloat(hStyle.fontSize),
            titleFontWeight: Number(hStyle.fontWeight),
            tablistBottomOffset: Math.round(tRect.bottom - dRect.top),
            activeTabFontSize: parseFloat(tabStyle.fontSize),
            footerH: Math.round(fRect.height),
            saveBtnH: Math.round(sRect.height),
            saveBtnRadius: parseFloat(saveStyle.borderRadius),
            modalBg: dStyle.backgroundColor,
            expectedModalBg: normColor(rootStyles.getPropertyValue('--bg-sidebar').trim()),
            titleColor: hStyle.color,
            expectedTitleColor: normColor(rootStyles.getPropertyValue('--text-primary').trim()),
            saveBg: saveStyle.backgroundColor,
            expectedAccent: normColor(rootStyles.getPropertyValue('--accent').trim()),
          };
        });

        // Fixed size: min(780px, 92vw) x min(620px, 86vh) at 1168x876 -> 780 x 620
        expect(metrics.modalW).toBeGreaterThanOrEqual(778);
        expect(metrics.modalW).toBeLessThanOrEqual(782);
        expect(metrics.modalH).toBeGreaterThanOrEqual(618);
        expect(metrics.modalH).toBeLessThanOrEqual(622);
        expect(metrics.modalRadius).toBe(16);
        expect(metrics.titleFontSize).toBe(18);
        expect(metrics.titleFontWeight).toBe(600);
        expect(metrics.activeTabFontSize).toBe(14);
        expect(metrics.footerH).toBeGreaterThanOrEqual(58);
        expect(metrics.footerH).toBeLessThanOrEqual(62);
        expect(metrics.saveBtnH).toBe(36);
        expect(metrics.saveBtnRadius).toBe(8);

        // Token checks
        expect(metrics.modalBg).toBe(metrics.expectedModalBg);
        expect(metrics.titleColor).toBe(metrics.expectedTitleColor);
        expect(metrics.saveBg).toBe(metrics.expectedAccent);
      }
    });

    it('6d: responsive at 1200x800, 1000x700, 800x600 with no horizontal scroll and footer visible', async () => {
      for (const vp of [
        { width: 1200, height: 800 },
        { width: 1000, height: 700 },
        { width: 800, height: 600 },
      ]) {
        await page.setViewportSize(vp);
        await page.waitForTimeout(50);
        const info = await page.evaluate(() => {
          const panel = document.querySelector('[role="tabpanel"]') as HTMLElement;
          const saveBtn = Array.from(document.querySelectorAll('button')).find((b) =>
            b.textContent?.includes('Save & Apply')
          ) as HTMLElement;
          const rect = saveBtn.getBoundingClientRect();
          return {
            overflowX: panel.scrollWidth - panel.clientWidth,
            footerVisible: rect.bottom <= window.innerHeight && rect.top >= 0,
          };
        });
        expect(info.overflowX).toBeLessThanOrEqual(1);
        expect(info.footerVisible).toBe(true);
      }
      await page.setViewportSize({ width: 1168, height: 876 });
    });

    it(
      '6f: axe-core scan reports 0 critical and 0 serious violations across all 7 tabs',
      async () => {
        const tabs = ['Provider', 'Model', 'Agent', 'Skills', 'MCP', 'Storage', 'About'];
        for (const tab of tabs) {
          await page.getByRole('tab', { name: tab, exact: true }).click();
          await page.waitForTimeout(50);
          const res = await new AxeBuilder({ page })
            .include('.xenide-settings-modal')
            .withTags(['wcag2a', 'wcag2aa'])
            .analyze();
          const severe = res.violations.filter((v) => v.impact === 'critical' || v.impact === 'serious');
          expect(
            severe,
            `${tab} tab axe violations: ${JSON.stringify(severe.map((v) => ({ id: v.id, nodes: v.nodes.map((n) => n.html) })))}`
          ).toEqual([]);
        }
      },
      20000
    );

    it('6e: keyboard tab nav, unsaved-changes confirm, save, reset, MCP add/remove, skill install/delete, storage browse, About links', async () => {
      // Keyboard tab navigation
      const providerTab = page.getByRole('tab', { name: 'Provider', exact: true });
      await providerTab.focus();
      await page.keyboard.press('ArrowRight');
      expect(await page.getByRole('tab', { name: 'Model', exact: true }).getAttribute('aria-selected')).toBe('true');
      await page.keyboard.press('End');
      expect(await page.getByRole('tab', { name: 'About', exact: true }).getAttribute('aria-selected')).toBe('true');
      await page.keyboard.press('Home');
      expect(await providerTab.getAttribute('aria-selected')).toBe('true');

      // About links
      await page.getByRole('tab', { name: 'About', exact: true }).click();
      await page.getByRole('button', { name: 'Repository' }).click();
      await page.getByRole('button', { name: 'Check for releases' }).click();
      const links = await page.evaluate(() => (window as any).__openedLinks);
      expect(links.length).toBeGreaterThanOrEqual(2);

      // MCP add/remove
      await page.getByRole('tab', { name: 'MCP', exact: true }).click();
      await page.fill('#mcp-server-name', 'fs');
      await page.fill('#mcp-server-command', 'npx');
      await page.fill('#mcp-server-args', '-y @modelcontextprotocol/server-filesystem .');
      await page.getByRole('button', { name: 'Add Server' }).click();
      expect(await page.locator('text=1 server').count()).toBeGreaterThan(0);
      await page.getByRole('button', { name: 'Remove fs server' }).click();
      expect(await page.locator('text=0 servers').count()).toBeGreaterThan(0);

      // Skills install & remove
      await page.getByRole('tab', { name: 'Skills', exact: true }).click();
      await page.fill('#xs-skill-url', 'https://github.com/XNCORP/demo-skill');
      await page.getByRole('button', { name: 'Install to Workspace' }).click();
      await page.waitForSelector('text=demo-skill', { timeout: 3000 });
      await page.getByRole('button', { name: 'Delete skill' }).click();
      await page.waitForSelector('text=No skills installed yet', { timeout: 3000 });

      // Storage browse -> apply
      await page.getByRole('tab', { name: 'Storage', exact: true }).click();
      await page.getByRole('button', { name: 'Browse...' }).first().click();
      await page.waitForSelector('text=Change Storage Location', { timeout: 3000 });
      await page.getByRole('button', { name: 'Apply Location' }).click();
      await page.waitForSelector('text=Chat history location updated', { timeout: 3000 });

      // Edit field -> Cancel triggers unsaved-changes confirm -> Keep editing -> Save & Apply
      await page.getByRole('tab', { name: 'Provider', exact: true }).click();
      await page.fill('input[aria-label="User Profile Name"]', 'XENON-UPDATED');
      await page.getByRole('button', { name: 'Cancel' }).click();
      await page.waitForSelector('text=Discard unsaved changes?', { timeout: 3000 });
      await page.getByRole('button', { name: 'Keep editing' }).click();
      await page.getByRole('button', { name: 'Save & Apply' }).click();
      await page.waitForTimeout(100);
      const saved = await page.evaluate(() => (window as any).__savedConfigs);
      expect(saved.some((s: any) => s.profileName === 'XENON-UPDATED')).toBe(true);
    });

    it('6g: custom model dropdown selection, keyboard navigation, and Escape closes only dropdown', async () => {
      if ((await page.getByRole('dialog').count()) === 0) {
        await page.click('button[title="Settings"]');
        await page.waitForSelector('h2#settings-modal-title', { timeout: 5000 });
      }
      await page.getByRole('tab', { name: 'Model', exact: true }).click();
      const trigger = page.getByRole('combobox', { name: 'Selected model' });
      await trigger.focus();

      // Open via Enter, navigate with ArrowDown/Home/End, select via Enter
      await page.keyboard.press('Enter');
      await page.waitForSelector('[role="listbox"]', { timeout: 2000 });
      await page.keyboard.press('End');
      await page.keyboard.press('Enter');
      expect((await trigger.textContent())?.trim()).toBe('anthropic/claude-sonnet-4');

      // Reopen, type-ahead jump, then Escape closes ONLY dropdown (modal stays open)
      await page.keyboard.press('ArrowDown');
      await page.waitForSelector('[role="listbox"]', { timeout: 2000 });
      await page.keyboard.type('n');
      await page.keyboard.press('Escape');
      await page.waitForSelector('[role="listbox"]', { state: 'detached', timeout: 1000 });
      expect(await page.locator('[role="listbox"]').count()).toBe(0);
      expect(await page.getByRole('dialog').count()).toBe(1);

      // Click selection still works
      await trigger.click();
      await page.waitForSelector('[role="listbox"]', { timeout: 2000 });
      await page.getByRole('option', { name: 'nvidia/nemotron-3-super-v1:free' }).click();
      expect((await trigger.textContent())?.trim()).toBe('nvidia/nemotron-3-super-v1:free');
    });
  }
);
