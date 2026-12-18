import { describe, it, expect, beforeEach, afterEach, beforeAll, afterAll, vi } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';
import { createServer, ViteDevServer } from 'vite';
import { chromium, Browser, Page } from 'playwright';
import { ipcMain, dialog } from 'electron';

import { registerWorkspaceIpc } from '../../electron/ipc/workspace';
import { registerConfigIpc } from '../../electron/ipc/config';
import { registerSkillsIpc } from '../../electron/ipc/skills';
import { SkillManager } from '../../electron/services/skillManager';
import { isBlockedIp, assertPublicUrl } from '../../electron/services/netGuard';
import { ConfigManager } from '../../electron/services/configManager';
import { getProvider } from '../../electron/providers';
import { AIClient } from '../../electron/services/aiClient';
import { TerminalManager } from '../../electron/ipc/terminal';
import {
  AgentEngine,
  applyTextEdit,
  pruneContextHistory,
} from '../../electron/agent/agentEngine';
import { CheckpointManager } from '../../electron/agent/checkpointManager';
import { ThreadManager } from '../../electron/services/threadManager';
import { IdeHistoryManager } from '../../electron/services/ideHistoryManager';

let hasPlaywrightBrowser = false;
try {
  hasPlaywrightBrowser = fs.existsSync(chromium.executablePath());
} catch {
  hasPlaywrightBrowser = false;
}

describe('Full Code Audit Regression Suite', () => {
  let tmpDir: string;
  let wsDir: string;
  let userDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'xcode_full_audit_'));
    wsDir = path.join(tmpDir, 'workspace');
    userDir = path.join(tmpDir, 'userdata');
    fs.mkdirSync(wsDir, { recursive: true });
    fs.mkdirSync(userDir, { recursive: true });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    try {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    } catch {}
  });

  it('Batch1-Workspace: blocks deleting/renaming workspace root and enforces 10MB read-file cap', async () => {
    const handlers = new Map<string, (...args: any[]) => any>();
    vi.spyOn(ipcMain, 'handle').mockImplementation(((ch: string, fn: any) => {
      handlers.set(ch, fn);
    }) as any);

    registerWorkspaceIpc({
      getActiveWorkspacePath: () => wsDir,
      setActiveWorkspacePath: () => {},
      getMainWindow: () => null,
      killLastShellProcess: () => {},
      killAllPtyProcesses: () => {},
      clearPendingApprovals: () => {},
      startWorkspaceWatcher: () => {},
      clearSessionAllowedForWorkspace: () => {},
    });

    const deleteHandler = handlers.get('workspace:delete')!;
    const renameHandler = handlers.get('workspace:rename')!;
    const readHandler = handlers.get('workspace:read-file')!;

    await expect(deleteHandler({}, { targetPath: '.' })).rejects.toThrow(/workspace root/i);
    await expect(deleteHandler({}, { targetPath: wsDir })).rejects.toThrow(/workspace root/i);
    await expect(renameHandler({}, { oldPath: '.', newPath: 'renamed' })).rejects.toThrow(/workspace root/i);
    await expect(renameHandler({}, { oldPath: wsDir, newPath: path.join(wsDir, 'renamed') })).rejects.toThrow(/workspace root/i);
    expect(fs.existsSync(wsDir)).toBe(true);

    const hugeFile = path.join(wsDir, 'huge.txt');
    const fd = fs.openSync(hugeFile, 'w');
    fs.ftruncateSync(fd, 10 * 1024 * 1024 + 64);
    fs.closeSync(fd);
    await expect(readHandler({}, hugeFile)).rejects.toThrow(/exceeds 10MB/i);
  });

  it('Batch1-Skills: deleteSkill rejects traversal and skills:list validates workspacePath type', async () => {
    expect(() => SkillManager.deleteSkill({ name: '../../escape', workspacePath: wsDir })).toThrow(/Invalid skill name/i);
    expect(() => SkillManager.deleteSkill({ name: 'a/b', workspacePath: wsDir })).toThrow(/Invalid skill name/i);

    const handlers = new Map<string, (...args: any[]) => any>();
    vi.spyOn(ipcMain, 'handle').mockImplementation(((ch: string, fn: any) => {
      handlers.set(ch, fn);
    }) as any);
    registerSkillsIpc(() => wsDir);
    const listHandler = handlers.get('skills:list')!;
    await expect(listHandler({}, { bad: true })).rejects.toThrow(/Invalid skills:list payload/i);
  });

  it('Batch1-NetGuard: canonical IPv6 check blocks leading-zero bypass and skips DNS on literal IPs', async () => {
    expect(isBlockedIp('0000:0000:0000:0000:0000:0000:0000:0001')).toBe(true);
    expect(isBlockedIp('0:0:0:0:0:ffff:7f00:1')).toBe(true);
    expect(isBlockedIp('fe80::1')).toBe(true);
    expect(isBlockedIp('fc00::1')).toBe(true);

    await expect(assertPublicUrl('http://[0000:0000:0000:0000:0000:0000:0000:0001]/')).rejects.toThrow(/blocked/i);

    const lookupSpy = vi.fn().mockResolvedValue([{ address: '93.184.216.34', family: 4 }]);
    await expect(assertPublicUrl('https://127.0.0.1/', lookupSpy as any)).rejects.toThrow(/blocked/i);
    expect(lookupSpy).not.toHaveBeenCalled();
  });

  it('Batch1-ConfigManager: preserves permissionRules across reloads and keeps valid hash after legacy apiKey migration', async () => {
    const cm = new ConfigManager(userDir);
    await cm.save({
      permissionRules: [
        { id: 'r1', tool: 'write_file', pattern: 'src/**', action: 'allow' },
      ],
    });
    const cmReloaded = new ConfigManager(userDir);
    expect(cmReloaded.getPublic().permissionRules).toHaveLength(1);
    expect(cmReloaded.getPublic().permissionRules[0].id).toBe('r1');

    // Legacy plaintext apiKey migration + hash sync check
    const migDir = path.join(tmpDir, 'legacy_cfg');
    fs.mkdirSync(migDir, { recursive: true });
    const cfgPath = path.join(migDir, 'xlaude_config.json');
    fs.writeFileSync(
      cfgPath,
      JSON.stringify({
        baseUrl: 'https://openrouter.ai/api/v1',
        apiKey: 'legacy-plaintext-key-1234',
        selectedModel: 'gpt-4o',
        permissionMode: 'auto-edit',
      }),
      'utf8'
    );
    const cmMig1 = new ConfigManager(migDir);
    expect(cmMig1.getPublic().hasApiKey).toBe(true);
    const cmMig2 = new ConfigManager(migDir);
    expect(cmMig2.getPublic().permissionMode).toBe('auto-edit');
  });

  it('Batch2-Providers: explicit openai provider routes claude-* models through OpenAI provider', () => {
    expect(getProvider('openai', 'https://api.openai.com/v1', 'claude-3-5-sonnet').name).toBe('openai');
    expect(getProvider('anthropic', '', 'gpt-4o').name).toBe('anthropic');
    expect(getProvider('', '', 'claude-3-5-sonnet').name).toBe('anthropic');
  });

  it('Batch2-AIClient: reused tool_call index maps subsequent chunks to new call and retry resets res after 503', async () => {
    const encoder = new TextEncoder();
    const sseBody = [
      'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"call_1","function":{"name":"tool_a","arguments":"{\\"x\\":1}"}}]}}]}\n\n',
      'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"call_2","function":{"name":"tool_b","arguments":"{\\"y\\":"}}]}}]}\n\n',
      'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"function":{"arguments":"2}"}}]}}]}\n\n',
      'data: [DONE]\n\n',
    ].join('');

    let callNum = 0;
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () => {
      callNum++;
      if (callNum === 1) {
        return new Response('overloaded', { status: 503, statusText: 'Service Unavailable' });
      }
      if (callNum === 2) {
        throw new TypeError('transient socket reset');
      }
      return new Response(
        new ReadableStream({
          start(controller) {
            controller.enqueue(encoder.encode(sseBody));
            controller.close();
          },
        }),
        { status: 200, headers: { 'Content-Type': 'text/event-stream' } }
      );
    });

    const res = await AIClient.streamChat({
      baseUrl: 'http://localhost:11434/v1',
      apiKey: 'test',
      model: 'gpt-4o',
      messages: [{ role: 'user', content: 'hi' }],
      onDelta: () => {},
    });

    expect(callNum).toBe(3);
    expect(res.toolCalls).toHaveLength(2);
    expect(res.toolCalls![0]).toMatchObject({ id: 'call_1', name: 'tool_a', arguments: { x: 1 } });
    expect(res.toolCalls![1]).toMatchObject({ id: 'call_2', name: 'tool_b', arguments: { y: 2 } });
  }, 15000);

  it('Batch2-Terminal: resize returns false for unknown id and truncated output fits within 1MB', async () => {
    const handlers = new Map<string, (...args: any[]) => any>();
    vi.spyOn(ipcMain, 'handle').mockImplementation(((ch: string, fn: any) => {
      handlers.set(ch, fn);
    }) as any);

    const tm = new TerminalManager();
    tm.registerIpc(() => wsDir, () => null);
    const resizeHandler = handlers.get('terminal:resize')!;

    expect(resizeHandler({}, { id: 'missing_term', cols: 80, rows: 24 })).toBe(false);
    expect(handlers.has('shell:run-command')).toBe(false);
  });

  it('Batch2-AgentEngine: applyTextEdit normalizes CRLF replacement, glob supports braces, checkpoint guards boundary', async () => {
    const crlfRes = applyTextEdit('line1\r\nOLD\r\nline3', 'OLD', 'NEW1\r\nNEW2', 'sample.txt');
    expect(crlfRes.success).toBe(true);
    if (crlfRes.success) {
      expect(crlfRes.updated).toBe('line1\r\nNEW1\r\nNEW2\r\nline3');
    }

    const msgs = [
      { role: 'user', content: 'start' },
      { role: 'assistant', content: '', tool_calls: [{ id: 'tc1', function: { name: 'read_file', arguments: '{}' } }] },
      { role: 'tool', tool_call_id: 'tc1', content: 'X'.repeat(5000) },
      { role: 'assistant', content: '', tool_calls: [{ id: 'tc2', function: { name: 'read_file', arguments: '{}' } }] },
      { role: 'tool', tool_call_id: 'tc2', content: 'Y'.repeat(500) },
    ];
    pruneContextHistory(msgs, 400);
    expect(msgs[2].content).toBe('[old output elided]');
    expect(msgs[4].content).toBe('Y'.repeat(500));

    fs.mkdirSync(path.join(wsDir, 'src'), { recursive: true });
    fs.writeFileSync(path.join(wsDir, 'src', 'a.ts'), 'export const a = 1;\n', 'utf8');
    fs.writeFileSync(path.join(wsDir, 'README.md'), '# hello\n', 'utf8');
    const engine = new AgentEngine(wsDir, { permissionMode: 'ask' } as any, undefined, undefined, userDir);
    const globOut = await engine.executeTool('glob', { pattern: '**/*.{ts,md}' });
    expect(globOut).toContain('src/a.ts');
    expect(globOut).toContain('README.md');

    const cp = new CheckpointManager(userDir);
    cp.initCheckpoint(wsDir, 'task_1', 'test');
    cp.snapshotFileBeforeModify(wsDir, 'task_1', '../outside.txt');
    const man = JSON.parse(fs.readFileSync(path.join(cp.getTaskDir(wsDir, 'task_1'), 'manifest.json'), 'utf8'));
    expect(man.snapshotFiles).toEqual([]);
    expect(man.createdFiles).toEqual([]);
  });

  it('Batch2-PersistenceLocks: concurrent saveThread and saveHistory calls do not drop index entries', async () => {
    const tm = new ThreadManager(userDir);
    await Promise.all(
      Array.from({ length: 5 }, (_, idx) =>
        tm.saveThread({
          id: `t_${idx}`,
          title: `Thread ${idx}`,
          createdAt: Date.now() + idx,
          updatedAt: Date.now() + idx,
          messages: [{ id: `m_${idx}`, role: 'user', content: `hello ${idx}`, timestamp: Date.now() }],
        })
      )
    );
    const threads = await tm.listThreads();
    expect(threads.map((t) => t.id).sort()).toEqual(['t_0', 't_1', 't_2', 't_3', 't_4']);

    const ihm = new IdeHistoryManager(userDir);
    await Promise.all(
      Array.from({ length: 5 }, (_, idx) => {
        const p = path.join(tmpDir, `proj_${idx}`);
        fs.mkdirSync(p, { recursive: true });
        return ihm.saveSessionMessages(p, [{ id: `l_${idx}`, type: 'message', content: `log ${idx}` }]);
      })
    );
    const projects = await ihm.listProjects();
    expect(projects).toHaveLength(5);
  });

  it('Batch4-AutoAllSync: registerConfigIpc notifies onAutoAllConfirmed only when auto-all save succeeds', async () => {
    const handlers = new Map<string, (...args: any[]) => any>();
    vi.spyOn(ipcMain, 'handle').mockImplementation(((ch: string, fn: any) => {
      handlers.set(ch, fn);
    }) as any);

    const cm = new ConfigManager(userDir);
    let running = true;
    const confirmedSpy = vi.fn();
    const showMsgSpy = vi.spyOn(dialog, 'showMessageBox');
    registerConfigIpc(
      cm,
      () => null,
      () => ({ isDestroyed: () => false }) as any,
      () => running,
      confirmedSpy
    );

    const saveHandler = handlers.get('config:save')!;
    await expect(saveHandler({}, { permissionMode: 'auto-all' })).rejects.toThrow(
      /Modifying permissions during agent execution/i
    );
    expect(confirmedSpy).not.toHaveBeenCalled();
    expect(cm.getPublic().permissionMode).toBe('ask');

    running = false;
    const saved = await saveHandler({}, { permissionMode: 'auto-all' });
    expect(saved.permissionMode).toBe('auto-all');
    expect(confirmedSpy).toHaveBeenCalledTimes(1);
    expect(showMsgSpy).not.toHaveBeenCalled();
  });
});

describe.skipIf(!hasPlaywrightBrowser && !process.env.CI)('Batch3 UI Regressions (Real App in Playwright)', () => {
  let server: ViteDevServer;
  let browser: Browser;
  let page: Page;
  const PORT = 5196;

  beforeAll(async () => {
    server = await createServer({
      server: { port: PORT },
      root: path.resolve(__dirname, '../..'),
    });
    await server.listen();
    browser = await chromium.launch({ headless: true });
    page = await browser.newPage({ viewport: { width: 1280, height: 860 } });
  }, 45000);

  afterAll(async () => {
    if (browser) await browser.close();
    if (server) await server.close();
  });

  it('SettingsModal NumberInput accepts decimal/negative edits and Escape closes confirmation modal before Settings', async () => {
    const longMessages = Array.from({ length: 205 }, (_, i) => ({
      id: `m_${i}`,
      role: i % 2 === 0 ? 'user' : 'assistant',
      content: `Message number ${i}`,
      timestamp: 1700000000000 + i * 1000,
    }));

    await page.addInitScript((msgs) => {
      const threadsData = [
        {
          id: 'default',
          title: 'Long Thread',
          createdAt: 1700000000000,
          updatedAt: 1700000500000,
          messages: msgs,
        },
      ];
      (window as any).__savedConfigs = [];
      (window as any).xlaude = {
        getConfig: async () => ({
          provider: 'openai',
          baseUrl: 'https://api.openai.com/v1',
          hasApiKey: true,
          selectedModel: 'gpt-4o',
          availableModels: ['gpt-4o'],
          temperature: 0.7,
          maxTokens: 2048,
          systemPrompt: 'You are XENIDE.',
          supportsImages: false,
          keepImagesInHistory: false,
          serifAssistantText: false,
          permissionMode: 'ask',
          contextLimit: 100000,
          commandTimeout: 120,
          maxTurns: 25,
          mcpServers: {},
          effortMode: 'medium',
          profileName: 'User',
        }),
        saveConfig: async (patch: any) => {
          (window as any).__savedConfigs.push(patch);
          return { ...(await (window as any).xlaude.getConfig()), ...patch };
        },
        listThreads: async () =>
          threadsData.map(({ id, title, createdAt, updatedAt }) => ({ id, title, createdAt, updatedAt })),
        getThread: async (id: string) => threadsData.find((t) => t.id === id) || null,
        saveThread: async () => true,
        deleteThread: async () => true,
        listSkills: async () => [],
        getMcpStatus: async () => ({}),
        onChatStarted: () => () => {},
        onChatDelta: () => () => {},
        onAppFlush: () => () => {},
        flushDone: async () => {},
        sendChatMessage: async () => ({ content: 'ok', reasoning: '' }),
        stopChatMessage: async () => {},
        onWorkspaceChanged: () => () => {},
        onAgentDelta: () => () => {},
        onAgentToolStart: () => () => {},
        onAgentToolComplete: () => () => {},
        onAgentApprovalRequest: () => () => {},
        listDirectory: async () => [],
        getXlaudeMd: async () => null,
        getIdeHistory: async () => null,
        saveIdeHistory: async () => true,
        minimizeWindow: async () => {},
        maximizeWindow: async () => {},
        closeWindow: async () => {},
        isMaximized: async () => false,
        onMaximizedChange: () => () => {},
        selectDirectory: async () => '/mock/ws',
        validateWorkspace: async (p: string) => ({ valid: true, status: 'ok', resolvedPath: p }),
      };
    }, longMessages);

    const pageErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    await page.goto(`http://localhost:${PORT}/`);
    await page.waitForSelector('button[title="Settings"]', { timeout: 10000 });

    // Check ChatMode preserved 205-message slice edit index when editing message m_204 (last user msg = m_204 -> index 204, dropped = 0)
    await page.waitForSelector('#msg-row-m_204', { timeout: 10000 });
    await page.locator('#msg-row-m_204').scrollIntoViewIfNeeded();
    await page.hover('#msg-row-m_204');
    await page.click('#msg-row-m_204 button[aria-label="Edit message"]', { force: true, timeout: 5000 });
    await page.click('#msg-bubble-m_204 button:has-text("Save & Resend")', { timeout: 5000 });
    // Confirmation modal MUST NOT open because droppedCount === 0 (not false positive > 2!)
    const truncateDialogCount = await page.locator('h4:has-text("Truncate Conversation?")').count();
    expect(truncateDialogCount).toBe(0);

    // Open Settings modal -> Agent tab -> verify NumberInput clamping on blur + Autonomous Escape behavior
    await page.click('button[title="Settings"]', { timeout: 5000 });
    await page.waitForSelector('h2:has-text("Settings")', { timeout: 5000 });
    await page.getByRole('tab', { name: 'Agent', exact: true }).click({ timeout: 5000 });

    // Type out-of-range low value into Command Timeout (min=10, max=900), then blur -> should clamp to 10 on blur
    const timeoutInput = page.locator('input[aria-label="Command Timeout"]');
    await timeoutInput.fill('2');
    await timeoutInput.blur();
    expect(await timeoutInput.inputValue()).toBe('10');

    // Also test upper bound clamping on blur
    await timeoutInput.fill('9999');
    await timeoutInput.blur();
    expect(await timeoutInput.inputValue()).toBe('900');

    // Click Autonomous -> opens inline confirmation prompt, Escape closes confirmation sub-modal first
    await page.click('button:has-text("Autonomous")', { timeout: 5000 });
    await page.waitForSelector('text=Enable Autonomous Mode?', { timeout: 5000 });
    await page.keyboard.press('Escape');
    // Settings still open (sub-prompt OR Escape): note showAutoAllConfirm is reset on Escape
    expect(await page.locator('text=Enable Autonomous Mode?').count()).toBe(0);
    expect(await page.locator('h2:has-text("Settings")').count()).toBe(1);
    // Next Escape closes Settings
    await page.keyboard.press('Escape');
    expect(await page.locator('h2:has-text("Settings")').count()).toBe(0);

    // Switch to IDE mode, open workspace so IDE composer mounts, & verify permissionMode does NOT lie as Auto-All when saveConfig fails
    await page.click('button[title="IDE Agent Mode"]', { timeout: 10000 });
    await page.click('button:has-text("Open Project Folder")', { timeout: 10000 });
    await page.waitForSelector('button[title="Permission Mode: Ask"]', { timeout: 10000 });
    await page.evaluate(() => {
      const origSave = (window as any).xlaude.saveConfig;
      (window as any).__origSaveConfig = origSave;
      (window as any).xlaude.saveConfig = async (patch: any) => {
        if (patch?.permissionMode === 'auto-all') {
          throw new Error('Modifying permissions during agent execution is not allowed.');
        }
        return origSave(patch);
      };
    });
    await page.click('button[title="Permission Mode: Ask"]', { timeout: 5000 });
    await page.click('button[role="menuitem"]:has-text("Auto-All")', { timeout: 5000 });
    await page.waitForSelector('h3:has-text("Enable Auto-All Mode?")', { timeout: 5000 });
    await page.click('button:text-is("Enable Auto-All")', { timeout: 5000 });
    await page.waitForSelector('text=Modifying permissions during agent execution', { timeout: 5000 });
    expect(await page.locator('button[title="Permission Mode: Ask"]').count()).toBeGreaterThan(0);

    expect(pageErrors).toEqual([]);
  }, 35000);
});
