// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Md Rashedul Islam

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { chromium, Browser, Page } from 'playwright';
import AxeBuilder from '@axe-core/playwright';
import { createServer, ViteDevServer } from 'vite';
import * as fs from 'fs';
import * as path from 'path';
import { THEMES } from '../../src/lib/theme';

const skipPlaywright = process.env.SKIP_PLAYWRIGHT === '1';

describe.skipIf(skipPlaywright)('Phase 5: All 13 Themes Playwright Screenshots & Axe Contrast', () => {
  let server: ViteDevServer;
  let browser: Browser;
  let page: Page;
  let baseUrl = '';
  const shotsDir = path.resolve(__dirname, '../../output/test-artifacts/themes');

  beforeAll(async () => {
    fs.mkdirSync(shotsDir, { recursive: true });
    server = await createServer({
      configFile: path.resolve(__dirname, '../../vite.config.mts'),
      server: { port: 0 },
    });
    await server.listen();
    const addr = server.httpServer?.address();
    const port = typeof addr === 'object' && addr ? addr.port : 5173;
    baseUrl = `http://localhost:${port}/`;

    browser = await chromium.launch({ headless: true });
    const ctx = await browser.newContext({ viewport: { width: 1200, height: 800 } });
    page = await ctx.newPage();

    await page.addInitScript(() => {
      const cfg: any = {
        provider: 'openai',
        baseUrl: 'https://openrouter.ai/api/v1',
        hasApiKey: true,
        selectedModel: 'anthropic/claude-sonnet-4',
        availableModels: ['anthropic/claude-sonnet-4'],
        profileName: 'Tester',
        theme: 'dark',
        permissionMode: 'ask',
        maxTurns: 50,
      };
      const base = {
        getConfig: async () => cfg,
        saveConfig: async (p: any) => Object.assign(cfg, p),
        listThreads: async () => [],
        getAllThreads: async () => [],
        listIdeProjects: async () => [],
        listSkills: async () => [],
        getMcpStatus: async () => ({}),
        fetchModels: async () => cfg.availableModels,
        getStoragePaths: async () => ({
          chatHistoryPath: 'C:\\mock\\chat',
          ideHistoryPath: 'C:\\mock\\ide',
          defaultChatHistoryPath: 'C:\\mock\\chat',
          defaultIdeHistoryPath: 'C:\\mock\\ide',
          chatThreadsCount: 0,
          ideProjectsCount: 0,
        }),
        getActiveWorkspace: async () => null,
        getUpdateState: async () => ({
          status: 'idle',
          currentVersion: '1.1.0',
          availableVersion: null,
          releaseNotes: null,
          releaseDate: null,
          progress: null,
          error: null,
          isPortable: false,
          isPackaged: false,
          isManualCheck: false,
        }),
        onUpdateState: () => () => {},
        onAppFlush: () => () => {},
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
  }, 30000);

  afterAll(async () => {
    await browser?.close().catch(() => {});
    await server?.close().catch(() => {});
  });

  it('renders Chat and Settings across all 13 concrete themes with 0 serious/critical axe contrast violations', async () => {
    const concreteThemes = THEMES.filter((t) => t.id !== 'system');
    expect(concreteThemes).toHaveLength(13);

    await page.waitForSelector('button[title="Settings"]', { timeout: 25000 });
    await page.click('button[title="Settings"]');
    await page.waitForSelector('h2#settings-modal-title', { timeout: 25000 });
    await page.getByRole('tab', { name: 'Appearance', exact: true }).click();

    for (const theme of concreteThemes) {
      await page.click(`#theme-radio-${theme.id}`);
      await page.waitForTimeout(80);

      const attr = await page.evaluate(() => document.documentElement.getAttribute('data-theme'));
      expect(attr).toBe(theme.id);

      await page.screenshot({ path: path.join(shotsDir, `settings-${theme.id}.png`) });

      const axeResults = await new AxeBuilder({ page })
        .include('.xenide-settings-modal')
        .withRules(['color-contrast'])
        .analyze();

      const severe = axeResults.violations.filter(
        (v) => v.impact === 'serious' || v.impact === 'critical'
      );
      expect(
        severe,
        `Theme "${theme.id}" contrast violations: ${JSON.stringify(
          severe.map((v) => ({
            id: v.id,
            nodes: v.nodes.map((n) => ({ html: n.html, summary: n.failureSummary })),
          }))
        )}`
      ).toEqual([]);
    }
  }, 45000);
});
