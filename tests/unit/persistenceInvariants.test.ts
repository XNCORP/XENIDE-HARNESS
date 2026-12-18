import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import * as os from 'os';
import * as path from 'path';
import * as fs from 'fs';
import { ConfigManager } from '../../electron/services/configManager';
import { registerConfigIpc } from '../../electron/ipc/config';
import { ipcMain } from 'electron';

describe('Fix 11: Persistence & Safety Invariants', () => {
  let tempDir: string;
  let configPath: string;
  let handlers: Record<string, Function> = {};

  beforeEach(() => {
    handlers = {};
    vi.spyOn(ipcMain, 'handle').mockImplementation(((channel: string, fn: any) => {
      handlers[channel] = fn;
    }) as any);

    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'xcode-invariants-'));
    process.env.XLAUDE_USER_DATA_DIR = tempDir;
    configPath = path.join(tempDir, 'xlaude_config.json');
  });

  afterEach(() => {
    try { fs.rmSync(tempDir, { recursive: true, force: true }); } catch {}
  });

  it('resets auto-all to ask on reload/restart (never persists across app restart)', async () => {
    const cm1 = new ConfigManager(tempDir);
    await cm1.save({ permissionMode: 'auto-all' });
    expect(cm1.getPublic().permissionMode).toBe('auto-all');

    // Simulate app restart by creating a new ConfigManager reading the same directory
    const cm2 = new ConfigManager(tempDir);
    expect(cm2.getPublic().permissionMode).toBe('ask');
  });

  it('detects external tampering of xlaude_config.json and resets permissionMode to ask', async () => {
    const cm = new ConfigManager(tempDir);
    await cm.save({ permissionMode: 'auto-edit' });
    expect(cm.getPublic().permissionMode).toBe('auto-edit');

    // Attacker modifies xlaude_config.json on disk directly
    const currentData = JSON.parse(fs.readFileSync(configPath, 'utf8'));
    currentData.permissionMode = 'auto-all';
    fs.writeFileSync(configPath, JSON.stringify(currentData), 'utf8');

    // Verification must detect hash mismatch and reset mode to ask
    const check = cm.verifyConfigIntegrity();
    expect(check.tampered).toBe(true);
    expect(cm.getPublic().permissionMode).toBe('ask');
  });

  it('blocks modifying permissionMode or permissionRules during active agent task execution', async () => {
    let isTaskRunning = true;
    const cm = new ConfigManager(tempDir);
    registerConfigIpc(cm, () => null, () => null, () => isTaskRunning);

    const saveHandler = handlers['config:save'];
    expect(saveHandler).toBeDefined();

    // While task is running, changing permissionMode must be rejected
    await expect(
      saveHandler({}, { permissionMode: 'auto-all' })
    ).rejects.toThrow(/modifying permissions during agent execution is not allowed/i);

    // After task finishes, changing permissionMode is allowed
    isTaskRunning = false;
    await expect(
      saveHandler({}, { permissionMode: 'plan' })
    ).resolves.toBeDefined();
    expect(cm.getPublic().permissionMode).toBe('plan');
  });
});
