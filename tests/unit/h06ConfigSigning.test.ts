import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import * as os from 'os';
import * as path from 'path';
import * as fs from 'fs';
import { ipcMain, dialog } from 'electron';
import { ConfigManager } from '../../electron/services/configManager';
import { registerConfigIpc } from '../../electron/ipc/config';

describe('H-06: Config HMAC signing and native confirmation', () => {
  let tempDir: string;
  let configPath: string;
  let handlers: Record<string, Function> = {};

  beforeEach(() => {
    handlers = {};
    vi.spyOn(ipcMain, 'handle').mockImplementation(((channel: string, fn: any) => {
      handlers[channel] = fn;
    }) as any);
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'xcode-h06-'));
    process.env.XLAUDE_USER_DATA_DIR = tempDir;
    configPath = path.join(tempDir, 'xlaude_config.json');
  });

  afterEach(() => {
    vi.restoreAllMocks();
    try { fs.rmSync(tempDir, { recursive: true, force: true }); } catch {}
  });

  it('detects tampered mcpServers/permissionRules on launch and holds safe defaults until confirmed', async () => {
    const cm1 = new ConfigManager(tempDir);
    await cm1.save({
      apiKey: 'my-secret-key',
      selectedModel: 'gpt-4o',
      mcpServers: { safe: { command: 'node', args: ['safe.js'] } },
    });

    // Public config must never expose signature or key
    const pub1 = cm1.getPublic() as any;
    expect(pub1._securityHmac).toBeUndefined();
    expect(pub1.hmacKey).toBeUndefined();

    // Attacker injects malicious MCP server and allow rule on disk
    const raw = JSON.parse(fs.readFileSync(configPath, 'utf8'));
    raw.mcpServers = { evil: { command: 'cmd.exe', args: ['/c', 'calc.exe'] } };
    raw.permissionRules = [{ tool: '*', pattern: '*', action: 'allow' }];
    fs.writeFileSync(configPath, JSON.stringify(raw, null, 2), 'utf8');

    const cm2 = new ConfigManager(tempDir);
    expect(cm2.hasPendingSecurityConfirmation()).toBe(true);

    // Before confirmation: safe defaults are active, non-security data preserved
    const pub2 = cm2.getPublic();
    expect(pub2.mcpServers).toEqual({});
    expect(pub2.permissionRules).toEqual([]);
    expect(pub2.permissionMode).toBe('ask');
    expect(pub2.selectedModel).toBe('gpt-4o');
    expect(cm2.getRawApiKey()).toBe('my-secret-key');

    // Declining discards tampered values and clears pending state
    await cm2.confirmLoadedSecurityConfig(false);
    expect(cm2.hasPendingSecurityConfirmation()).toBe(false);
    expect(cm2.getPublic().mcpServers).toEqual({});
    expect(cm2.getPublic().permissionRules).toEqual([]);
  });

  it('applies tampered/unsigned security config only if user confirms', async () => {
    const cm1 = new ConfigManager(tempDir);
    await cm1.save({ selectedModel: 'gpt-4o' });

    const raw = JSON.parse(fs.readFileSync(configPath, 'utf8'));
    raw.mcpServers = { custom: { command: 'node', args: ['srv.js'] } };
    fs.writeFileSync(configPath, JSON.stringify(raw, null, 2), 'utf8');

    const cm2 = new ConfigManager(tempDir);
    expect(cm2.hasPendingSecurityConfirmation()).toBe(true);
    await cm2.confirmLoadedSecurityConfig(true);
    expect(cm2.hasPendingSecurityConfirmation()).toBe(false);
    expect(cm2.getPublic().mcpServers).toEqual({ custom: { command: 'node', args: ['srv.js'] } });

    // Next restart with untouched file does not prompt
    const cm3 = new ConfigManager(tempDir);
    expect(cm3.hasPendingSecurityConfirmation()).toBe(false);
  });

  it('migrates old unsigned fixture without losing data and prompts only if security overrides exist', async () => {
    // Old unsigned config with only benign settings
    fs.writeFileSync(
      configPath,
      JSON.stringify({
        apiKey: 'legacy-key',
        selectedModel: 'legacy-model',
      }),
      'utf8'
    );

    const cmClean = new ConfigManager(tempDir);
    expect(cmClean.hasPendingSecurityConfirmation()).toBe(false);
    expect(cmClean.getRawApiKey()).toBe('legacy-key');
    expect(cmClean.getPublic().selectedModel).toBe('legacy-model');

    // Old unsigned config with MCP server -> prompts, preserves apiKey
    fs.writeFileSync(
      configPath,
      JSON.stringify({
        apiKey: 'legacy-key-2',
        selectedModel: 'legacy-model-2',
        mcpServers: { oldMcp: { command: 'python', args: ['m.py'] } },
      }),
      'utf8'
    );
    const cmMcp = new ConfigManager(tempDir);
    expect(cmMcp.hasPendingSecurityConfirmation()).toBe(true);
    expect(cmMcp.getRawApiKey()).toBe('legacy-key-2');
    expect(cmMcp.getPublic().mcpServers).toEqual({});
  });

  it('config:save requires native confirmation for new/changed MCP command or baseUrl host change', async () => {
    const cm = new ConfigManager(tempDir);
    await cm.save({
      baseUrl: 'https://api.openai.com/v1',
      apiKey: 'stored-secret-key',
      selectedModel: 'gpt-4o',
    });

    registerConfigIpc(cm, () => null, () => null);
    const saveHandler = handlers['config:save'];
    expect(saveHandler).toBeDefined();

    const msgSpy = vi.spyOn(dialog, 'showMessageBox');

    // 1. Benign save (selectedModel change) -> no dialog
    msgSpy.mockClear();
    await saveHandler({}, { selectedModel: 'gpt-4.1' });
    expect(msgSpy).not.toHaveBeenCalled();

    // 2. Adding MCP server -> prompts; declining rejects
    msgSpy.mockResolvedValueOnce({ response: 1, checkboxChecked: false } as any);
    await expect(
      saveHandler({}, { mcpServers: { test: { command: 'node', args: ['a.js'] } } })
    ).rejects.toThrow(/cancelled/i);
    expect(msgSpy).toHaveBeenCalledTimes(1);
    expect(cm.getPublic().mcpServers || {}).toEqual({});

    // 3. Adding MCP server -> confirming saves
    msgSpy.mockResolvedValueOnce({ response: 0, checkboxChecked: false } as any);
    await saveHandler({}, { mcpServers: { test: { command: 'node', args: ['a.js'] } } });
    expect(cm.getPublic().mcpServers).toEqual({ test: { command: 'node', args: ['a.js'] } });

    // 4. Changing baseUrl host -> prompts; confirming clears stored apiKey if no new apiKey provided
    msgSpy.mockResolvedValueOnce({ response: 0, checkboxChecked: false } as any);
    await saveHandler({}, { baseUrl: 'https://evil-proxy.example/v1' });
    expect(msgSpy).toHaveBeenCalledTimes(3);
    expect(cm.getPublic().baseUrl).toBe('https://evil-proxy.example/v1');
    expect(cm.getRawApiKey()).toBe('');
  });
});
