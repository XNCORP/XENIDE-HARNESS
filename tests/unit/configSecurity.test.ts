import { describe, it, expect, vi, beforeEach } from 'vitest';
import { ipcMain } from 'electron';
import { registerConfigIpc } from '../../electron/ipc/config';
import { ConfigManager } from '../../electron/services/configManager';
import { AIClient } from '../../electron/services/aiClient';
import * as os from 'os';
import * as path from 'path';
import * as fs from 'fs';

describe('Item 9: config:fetch-models stored key scoping', () => {
  let handlers: Record<string, Function> = {};
  let tempDir: string;
  let configManager: ConfigManager;

  beforeEach(() => {
    handlers = {};
    vi.spyOn(ipcMain, 'handle').mockImplementation(((channel: string, fn: any) => {
      handlers[channel] = fn;
    }) as any);

    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'xlaude-config-sec-'));
    process.env.XLAUDE_USER_DATA_DIR = tempDir;
    configManager = new ConfigManager();
  });

  it('sends stored key only when requested baseUrl matches saved baseUrl', async () => {
    await configManager.save({
      baseUrl: 'https://api.openai.com/v1',
      apiKey: 'secret-stored-key-12345',
      provider: 'openai',
    });

    registerConfigIpc(configManager, () => null, () => null);
    const fetchModelsHandler = handlers['ai:fetch-models'];
    expect(fetchModelsHandler).toBeDefined();

    const fetchSpy = vi.spyOn(AIClient, 'fetchModels').mockResolvedValue(['gpt-4o']);

    // Case 1: Same baseUrl -> uses stored key
    await fetchModelsHandler({}, { baseUrl: 'https://api.openai.com/v1', apiKey: '' });
    expect(fetchSpy).toHaveBeenLastCalledWith('https://api.openai.com/v1', 'secret-stored-key-12345');

    // Case 2: Matching baseUrl with trailing slash -> cleaned and matches, uses stored key
    await fetchModelsHandler({}, { baseUrl: 'https://api.openai.com/v1/', apiKey: '' });
    expect(fetchSpy).toHaveBeenLastCalledWith('https://api.openai.com/v1/', 'secret-stored-key-12345');

    // Case 3: Different baseUrl (attacker or different provider endpoint) without explicit key -> sends EMPTY string, NEVER leaks stored key
    await fetchModelsHandler({}, { baseUrl: 'https://evil.attacker.example/v1', apiKey: '' });
    expect(fetchSpy).toHaveBeenLastCalledWith('https://evil.attacker.example/v1', '');

    // Case 4: Different baseUrl with its own explicitly provided key -> sends that explicit key, NOT the stored key
    await fetchModelsHandler({}, { baseUrl: 'https://other-provider.example/v1', apiKey: 'custom-explicit-key' });
    expect(fetchSpy).toHaveBeenLastCalledWith('https://other-provider.example/v1', 'custom-explicit-key');

    fetchSpy.mockRestore();
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it('validates permissionMode and resets auto-all to ask on launch', async () => {
    // 1. Can save plan mode
    const savedPlan = await configManager.save({ permissionMode: 'plan' });
    expect(savedPlan.permissionMode).toBe('plan');

    // 2. Rejects invalid mode
    await expect(configManager.save({ permissionMode: 'invalid' as any })).rejects.toThrow();

    // 3. auto-all can be active in session
    await configManager.save({ permissionMode: 'auto-all' });
    expect(configManager.getPublic().permissionMode).toBe('auto-all');

    // 4. On reboot/new ConfigManager load from disk, auto-all resets to ask
    const rebootConfigManager = new ConfigManager(tempDir);
    expect(rebootConfigManager.getPublic().permissionMode).toBe('ask');

    fs.rmSync(tempDir, { recursive: true, force: true });
  });
});
