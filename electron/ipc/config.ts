// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Md Rashedul Islam

import { BrowserWindow, dialog } from 'electron';
import { guardedHandle } from './senderGuard';
import { ConfigManager } from '../services/configManager';
import { McpManager } from '../mcp/mcpManager';
import { AIClient } from '../services/aiClient';
import { getProvider } from '../providers';
import { ConfigGetSchema, ConfigSaveSchema, FetchModelsSchema, McpGetStatusSchema, McpRestartServerSchema } from './schemas';

export function registerConfigIpc(
  configManager: ConfigManager,
  getMcpManager: () => McpManager | null,
  getMainWindow: () => BrowserWindow | null,
  isTaskRunning?: () => boolean,
  onAutoAllConfirmed?: () => void
) {
  guardedHandle('config:get', getMainWindow, (_, raw) => {
    const parsed = ConfigGetSchema.safeParse(raw);
    if (!parsed.success) {
      throw new Error('Invalid config:get payload');
    }
    return configManager.getPublic();
  });

  guardedHandle('config:save', getMainWindow, async (_, rawConfig) => {
    if (!rawConfig || typeof rawConfig !== 'object' || Array.isArray(rawConfig)) {
      throw new Error('Invalid config:save payload');
    }
    const parsed = ConfigSaveSchema.safeParse(rawConfig);
    if (!parsed.success) {
      throw new Error('Invalid config:save payload');
    }
    const newConfig = { ...parsed.data };

    if (isTaskRunning && isTaskRunning()) {
      if (newConfig.permissionMode !== undefined || newConfig.permissionRules !== undefined) {
        throw new Error('Modifying permissions during agent execution is not allowed.');
      }
    }

    if (newConfig.permissionMode === 'auto-all') {
      const activeWin = getMainWindow();
      if (!activeWin || activeWin.isDestroyed()) {
        throw new Error('Cannot enable auto-all mode without an active window.');
      }
    }

    const currentPublic = configManager.getPublic();
    const confirmReasons: string[] = [];

    if (newConfig.mcpServers !== undefined) {
      const prevServers = currentPublic.mcpServers || {};
      for (const [name, srv] of Object.entries(newConfig.mcpServers)) {
        const prev = prevServers[name];
        const cmdChanged = !prev || prev.command !== srv.command || JSON.stringify(prev.args || []) !== JSON.stringify(srv.args || []);
        if (cmdChanged) {
          confirmReasons.push(`MCP server "${name}" command: ${srv.command} ${(srv.args || []).join(' ')}`.trim());
        }
      }
    }

    let baseUrlHostChanged = false;
    if (newConfig.baseUrl !== undefined) {
      const extractHost = (u: string): string => {
        try { return new URL(u).host.toLowerCase(); } catch { return u.trim().toLowerCase(); }
      };
      if (extractHost(newConfig.baseUrl) !== extractHost(currentPublic.baseUrl)) {
        baseUrlHostChanged = true;
        confirmReasons.push(`API Base URL host changed to: ${newConfig.baseUrl} (stored API key will be cleared unless a new key is provided)`);
      }
    }

    if (newConfig.chatMcpAccessMode === 'unrestricted' && currentPublic.chatMcpAccessMode !== 'unrestricted') {
      confirmReasons.push('Chat MCP permission set to unrestricted (MCP tools in Chat mode will run without asking)');
    }

    if (confirmReasons.length > 0) {
      const win = getMainWindow();
      const opts: Electron.MessageBoxOptions = {
        type: 'warning',
        title: 'Confirm Security-Sensitive Configuration Change',
        message: 'Approve changes to MCP commands or API endpoint?',
        detail: confirmReasons.join('\n'),
        buttons: ['Approve', 'Cancel'],
        defaultId: 1,
        cancelId: 1,
      };
      const result = win && !win.isDestroyed()
        ? await dialog.showMessageBox(win, opts)
        : await dialog.showMessageBox(opts);
      if (result.response !== 0) {
        throw new Error('Configuration change cancelled by user');
      }
      if (baseUrlHostChanged && !newConfig.apiKey) {
        newConfig.clearApiKey = true;
      }
    }

    const mcpPre = getMcpManager();
    if (newConfig.mcpServers !== undefined && mcpPre) {
      mcpPre.validateServerNames(newConfig.mcpServers);
    }

    const saved = await configManager.save(newConfig);
    if (saved.permissionMode === 'auto-all') {
      onAutoAllConfirmed?.();
    }
    const mcp = getMcpManager();
    if (newConfig.mcpServers !== undefined && mcp) {
      mcp.syncServers(saved.mcpServers, (name) => configManager.getDecryptedMcpEnv(name));
    }
    return saved;
  });

  guardedHandle('mcp:get-status', getMainWindow, async (_, raw) => {
    const parsed = McpGetStatusSchema.safeParse(raw);
    if (!parsed.success) {
      throw new Error('Invalid mcp:get-status payload');
    }
    const mcp = getMcpManager();
    return mcp ? mcp.getServerStatuses() : {};
  });

  guardedHandle('mcp:restart-server', getMainWindow, async (_, raw) => {
    const parsed = McpRestartServerSchema.safeParse(raw);
    if (!parsed.success) {
      throw new Error('Invalid mcp:restart-server payload');
    }
    const mcp = getMcpManager();
    if (!mcp) return false;
    return mcp.restartServer(parsed.data.serverName, (name) => configManager.getDecryptedMcpEnv(name));
  });

  guardedHandle('ai:fetch-models', getMainWindow, async (_, raw) => {
    const parsed = FetchModelsSchema.safeParse(raw || {});
    if (!parsed.success) {
      throw new Error('Invalid ai:fetch-models payload');
    }
    const { baseUrl, apiKey } = parsed.data;
      let keyToUse = '';
      try {
        const savedConfig = configManager.getPublic();
        const cleanRequested = AIClient.cleanBaseUrl(baseUrl || '').toLowerCase();
        const cleanSaved = AIClient.cleanBaseUrl(savedConfig.baseUrl || '').toLowerCase();
        if (cleanRequested === cleanSaved) {
          keyToUse = (apiKey && apiKey.trim()) || configManager.getRawApiKey();
        } else {
          keyToUse = (apiKey && apiKey.trim()) ? apiKey.trim() : '';
        }
        const provider = getProvider(savedConfig.provider, baseUrl);
        return await provider.fetchModels(baseUrl, keyToUse);
      } catch (err: any) {
        let msg = err?.message || 'Failed to fetch models from base URL';
        const trimmedKey = keyToUse?.trim();
        if (trimmedKey && msg.includes(trimmedKey)) {
          msg = msg.split(trimmedKey).join('[REDACTED]');
        }
        console.error('Error fetching models:', msg);
        throw new Error(msg);
      }
  });
}
