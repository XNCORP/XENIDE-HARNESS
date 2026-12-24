// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Md Rashedul Islam

import { app, safeStorage } from 'electron';
import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';
import * as crypto from 'crypto';
import { AppConfig, McpServerConfig, ThemeId } from '../types';
import { validateGlobPattern } from '../agent/permissionPolicy';
import { ConfigSigner, getConfigSigner } from './configSigner';

let hasWarnedSafeStorage = false;

export function resolveDefaultProfileName(): string {
  try {
    const username = os.userInfo()?.username?.trim();
    if (username) return username.slice(0, 50);
  } catch {
    // Fallback to hostname
  }
  try {
    const hostname = os.hostname()?.trim();
    if (hostname) return hostname.slice(0, 50);
  } catch {
    // Fallback to User
  }
  return 'User';
}

function normalizeProfileName(name: unknown): string {
  if (typeof name === 'string') {
    const trimmed = name.trim();
    if (trimmed && trimmed !== 'Default') {
      return trimmed.slice(0, 50);
    }
  }
  return resolveDefaultProfileName();
}

const VALID_THEMES = new Set<ThemeId>([
  'system',
  'dark',
  'light',
  'obsidian',
  'graphite',
  'tokyo-night',
  'nord',
  'dracula',
  'catppuccin',
  'emerald',
  'amber',
  'paper',
  'solar-light',
  'frost',
]);

const LEGACY_THEME_MAP: Record<string, ThemeId> = {
  midnight: 'tokyo-night',
  forest: 'emerald',
  rose: 'dracula',
  violet: 'catppuccin',
  arctic: 'frost',
};

function normalizeThemeId(val: unknown): ThemeId {
  if (typeof val === 'string') {
    if (VALID_THEMES.has(val as ThemeId)) return val as ThemeId;
    if (val in LEGACY_THEME_MAP) return LEGACY_THEME_MAP[val];
  }
  return 'system';
}

const DEFAULT_CONFIG: AppConfig = {
  baseUrl: 'https://openrouter.ai/api/v1',
  apiKey: '',
  selectedModel: 'anthropic/claude-sonnet-4',
  availableModels: [],
  systemPrompt: 'You are XENIDE, an expert AI software engineer and assistant.',
  temperature: 0.7,
  hasApiKey: false,
  permissionMode: 'ask',
  effortMode: 'medium',
  profileName: 'Default',
  modelTierFilter: 'all',
  theme: 'system',
  maxTurns: 50,
  supportsImages: true,
  serifAssistantText: false,
  chatMcpEnabled: false,
  chatMcpAccessMode: 'restricted',
  chatFileAccessEnabled: false,
  chatFileAccessMode: 'restricted',
};

const ALLOWED_KEYS = new Set([
  'baseUrl', 'selectedModel', 'availableModels', 'systemPrompt',
  'temperature', 'permissionMode', 'effortMode', 'maxTokens', 'contextLimit',
  'supportsImages', 'keepImagesInHistory', 'serifAssistantText', 'commandTimeout', 'maxTurns', 'apiKey', 'clearApiKey',
  'provider', 'mcpServers', 'mcpReadOnlyTools', 'chatMcpEnabled', 'chatMcpAccessMode', 'chatFileAccessEnabled', 'chatFileAccessMode', 'permissionRules', 'profileName', 'modelTierFilter', 'theme', 'chatHistoryPath', 'ideHistoryPath',
]);

interface StoredConfigFile extends Omit<AppConfig, 'hasApiKey' | 'apiKey'> {
  encryptedApiKey?: string;
  apiKey?: string;
  _securityHmac?: string;
}

interface PendingSecurityConfig {
  mcpServers?: Record<string, McpServerConfig>;
  permissionRules?: any[];
  mcpReadOnlyTools?: string[];
  baseUrl: string;
  permissionMode: AppConfig['permissionMode'];
  chatMcpAccessMode?: 'restricted' | 'unrestricted';
}

function canonicalJson(val: unknown): string {
  if (val === null || val === undefined || typeof val !== 'object') {
    return JSON.stringify(val);
  }
  if (Array.isArray(val)) {
    return '[' + val.map((item) => canonicalJson(item)).join(',') + ']';
  }
  const obj = val as Record<string, unknown>;
  const keys = Object.keys(obj).sort();
  return '{' + keys
    .filter((k) => obj[k] !== undefined)
    .map((k) => JSON.stringify(k) + ':' + canonicalJson(obj[k]))
    .join(',') + '}';
}

export function buildSecurityConfirmationDialogOptions(summary: string[]) {
  const detailsBlock = summary.length > 0 ? `\n\n${summary.join('\n')}` : '';
  return {
    type: 'warning' as const,
    title: 'Verify Configuration Settings',
    message: 'Loaded settings from an older version or modified outside XENIDE require your confirmation.',
    detail: `Review the sensitive settings below before enabling them. Choosing Cancel resets them to safe defaults.${detailsBlock}`,
    buttons: ['Cancel', 'Approve & Sign'],
    defaultId: 0,
    cancelId: 0,
  };
}

export class ConfigManager {
  private configPath: string;
  private sealedMarkerPath: string;
  private signer: ConfigSigner;
  private config: AppConfig;
  private rawApiKey: string = '';
  private decryptedMcpSecrets = new Map<string, Record<string, string>>();
  private lastSavedHash: string = '';
  private configWarnings: string[] = [];
  private hasDroppedPermissionRules: boolean = false;
  private pendingSecurityConfig: PendingSecurityConfig | null = null;

  constructor(customUserDataPath?: string) {
    const userData = customUserDataPath || (app && app.getPath ? app.getPath('userData') : process.env.XLAUDE_USER_DATA_DIR || process.cwd());
    this.configPath = path.join(userData, 'xlaude_config.json');
    this.signer = getConfigSigner(userData);
    this.sealedMarkerPath = path.join(userData, 'xlaude_config.sealed');
    this.config = this.load();
  }

  /**
   * Records a persistent signed-once marker (safeStorage-encrypted when available)
   * so deleting both xlaude_config.key and _securityHmac is still detected as tampering.
   * Security limit: same-user local processes with FS/DPAPI access can still delete/forfeit both files.
   */
  private writeSignedOnceMarker(): void {
    try {
      const canEncrypt = Boolean(safeStorage && typeof safeStorage.isEncryptionAvailable === 'function' && safeStorage.isEncryptionAvailable());
      const content = canEncrypt
        ? 'enc:' + safeStorage.encryptString('xenide-signed-once-v1').toString('base64')
        : 'xenide-signed-once-v1';
      fs.mkdirSync(path.dirname(this.sealedMarkerPath), { recursive: true });
      fs.writeFileSync(this.sealedMarkerPath, content, { encoding: 'utf8', mode: 0o600 });
    } catch {
      // Best-effort marker persistence
    }
  }

  public signPayload(payload: string): string {
    return this.signer.signPayload(payload);
  }

  public verifyPayloadSignature(payload: string, sigHex: string | undefined): boolean {
    return this.signer.verifyPayloadSignature(payload, sigHex);
  }

  private computeSecurityHmac(cfg: {
    baseUrl?: unknown;
    mcpReadOnlyTools?: unknown;
    mcpServers?: unknown;
    permissionMode?: unknown;
    permissionRules?: unknown;
    chatMcpAccessMode?: unknown;
  }): string {
    const secPayload = {
      baseUrl: typeof cfg.baseUrl === 'string' ? cfg.baseUrl : DEFAULT_CONFIG.baseUrl,
      mcpReadOnlyTools: Array.isArray(cfg.mcpReadOnlyTools) ? cfg.mcpReadOnlyTools : [],
      mcpServers: cfg.mcpServers && typeof cfg.mcpServers === 'object' ? cfg.mcpServers : {},
      permissionMode: cfg.permissionMode === 'auto-all' ? 'ask' : (cfg.permissionMode || 'ask'),
      permissionRules: Array.isArray(cfg.permissionRules) ? cfg.permissionRules : [],
      ...(cfg.chatMcpAccessMode === 'unrestricted' ? { chatMcpAccessMode: 'unrestricted' } : {}),
    };
    return this.signer.signPayload(canonicalJson(secPayload));
  }

  public hasPendingSecurityConfirmation(): boolean {
    return this.pendingSecurityConfig !== null;
  }

  public getPendingSecuritySummary(): string[] {
    if (!this.pendingSecurityConfig) return [];
    const items: string[] = [];
    if (this.pendingSecurityConfig.baseUrl) {
      items.push(`API Base URL: ${this.pendingSecurityConfig.baseUrl}`);
    }
    if (this.pendingSecurityConfig.mcpServers && Object.keys(this.pendingSecurityConfig.mcpServers).length > 0) {
      items.push('MCP servers:');
      for (const [srvName, srvCfg] of Object.entries(this.pendingSecurityConfig.mcpServers)) {
        if (!srvCfg || typeof srvCfg !== 'object') {
          items.push(`  - ${srvName}`);
          continue;
        }
        const cmdLine = [srvCfg.command, ...(Array.isArray(srvCfg.args) ? srvCfg.args : [])]
          .filter((part): part is string => typeof part === 'string' && part.length > 0)
          .join(' ');
        const remoteUrl = (srvCfg as { url?: unknown }).url;
        const endpoint = cmdLine || (typeof remoteUrl === 'string' ? remoteUrl : '(no command)');
        items.push(`  - ${srvName}: ${endpoint}`);
      }
    }
    if (this.pendingSecurityConfig.permissionRules && this.pendingSecurityConfig.permissionRules.length > 0) {
      items.push(`Permission rules: ${this.pendingSecurityConfig.permissionRules.length} rule(s)`);
    }
    if (this.pendingSecurityConfig.mcpReadOnlyTools && this.pendingSecurityConfig.mcpReadOnlyTools.length > 0) {
      items.push(`MCP read-only tools: ${this.pendingSecurityConfig.mcpReadOnlyTools.length} entry(s)`);
    }
    if (this.pendingSecurityConfig.permissionMode === 'auto-all') {
      items.push('Permission Mode: auto-all');
    }
    if (this.pendingSecurityConfig.chatMcpAccessMode === 'unrestricted') {
      items.push('Chat MCP Permission: unrestricted');
    }
    return items;
  }

  public async confirmLoadedSecurityConfig(accepted: boolean): Promise<void> {
    if (!this.pendingSecurityConfig) return;
    const pending = this.pendingSecurityConfig;
    this.pendingSecurityConfig = null;
    if (accepted) {
      this.config.mcpServers = pending.mcpServers || {};
      this.config.permissionRules = pending.permissionRules || [];
      this.config.mcpReadOnlyTools = pending.mcpReadOnlyTools || [];
      this.config.baseUrl = pending.baseUrl;
      this.config.permissionMode = pending.permissionMode;
      if (pending.chatMcpAccessMode !== undefined) {
        this.config.chatMcpAccessMode = pending.chatMcpAccessMode;
      }
      this.decryptedMcpSecrets.clear();
      if (this.config.mcpServers) {
        for (const [srvName, srvCfg] of Object.entries(this.config.mcpServers)) {
          if (srvCfg && srvCfg.secretEnv) {
            const secrets: Record<string, string> = {};
            for (const [k, v] of Object.entries(srvCfg.secretEnv)) {
              if (typeof v === 'string') secrets[k] = this.decryptSecret(v);
            }
            this.decryptedMcpSecrets.set(srvName, secrets);
          }
        }
      }
    }
    await this.save({});
  }

  public getUserDataPath(): string {
    return path.dirname(this.configPath);
  }

  public verifyConfigIntegrity(): { tampered: boolean; message?: string } {
    if (!fs.existsSync(this.configPath)) {
      return { tampered: false };
    }
    try {
      const currentContent = fs.readFileSync(this.configPath, 'utf8');
      const currentHash = crypto.createHash('sha256').update(currentContent).digest('hex');
      const parsed = JSON.parse(currentContent) as StoredConfigFile;
      const expectedHmac = this.computeSecurityHmac(parsed);
      const hmacInvalid = parsed._securityHmac !== undefined
        ? !this.signer.verifyHmacHex(expectedHmac, parsed._securityHmac)
        : false;
      if ((this.lastSavedHash && currentHash !== this.lastSavedHash) || hmacInvalid) {
        console.warn('ConfigManager: xlaude_config.json was modified outside the UI. Reverting security settings to safe defaults.');
        this.config.permissionMode = 'ask';
        this.config.mcpServers = {};
        this.config.permissionRules = [];
        this.config.mcpReadOnlyTools = [];
        try {
          parsed.permissionMode = 'ask';
          parsed.mcpServers = {};
          parsed.permissionRules = [];
          parsed.mcpReadOnlyTools = [];
          parsed._securityHmac = this.computeSecurityHmac(parsed);
          const updatedText = JSON.stringify(parsed, null, 2);
          fs.writeFileSync(this.configPath, updatedText, 'utf8');
          this.lastSavedHash = crypto.createHash('sha256').update(updatedText).digest('hex');
        } catch {}
        return {
          tampered: true,
          message: 'Configuration file was modified outside the application. Security settings reset to safe defaults.',
        };
      }
    } catch (err) {
      console.error('ConfigManager: error verifying config integrity:', err);
    }
    return { tampered: false };
  }

  public clearDecryptedSecrets(): void {
    this.decryptedMcpSecrets.clear();
  }

  private warnSafeStorageUnavailable(): void {
    const warnMsg = 'OS credential encryption (safeStorage) is unavailable; secrets cannot be encrypted or decrypted safely.';
    if (!this.configWarnings.includes(warnMsg)) {
      this.configWarnings.push(warnMsg);
    }
    if (!hasWarnedSafeStorage) {
      console.warn('safeStorage encryption is unavailable on this system. Storing apiKey in plaintext.');
      hasWarnedSafeStorage = true;
    }
  }

  private encryptSecret(val: string): string {
    const canEncrypt = safeStorage && typeof safeStorage.isEncryptionAvailable === 'function' && safeStorage.isEncryptionAvailable();
    if (canEncrypt) {
      try {
        return 'enc:' + safeStorage.encryptString(val).toString('base64');
      } catch (err) {
        console.error('Failed to encrypt secretEnv:', err);
      }
    } else {
      this.warnSafeStorageUnavailable();
    }
    return val;
  }

  private decryptSecret(val: string): string {
    if (val.startsWith('enc:')) {
      const canEncrypt = safeStorage && typeof safeStorage.isEncryptionAvailable === 'function' && safeStorage.isEncryptionAvailable();
      if (canEncrypt) {
        try {
          return safeStorage.decryptString(Buffer.from(val.slice(4), 'base64'));
        } catch (err) {
          console.error('Failed to decrypt secretEnv:', err);
          return '';
        }
      }
      this.warnSafeStorageUnavailable();
      return '';
    }
    return val;
  }

  private load(): AppConfig {
    try {
      if (fs.existsSync(this.configPath)) {
        const keyExistedBeforeLoad = this.signer.hasKey();
        const sealedExistedBeforeLoad = fs.existsSync(this.sealedMarkerPath);
        const rawText = fs.readFileSync(this.configPath, 'utf8');
        this.lastSavedHash = crypto.createHash('sha256').update(rawText).digest('hex');
        const parsed = JSON.parse(rawText) as StoredConfigFile;

        const hasNonDefaultSecurity =
          (typeof parsed.baseUrl === 'string' && parsed.baseUrl !== DEFAULT_CONFIG.baseUrl) ||
          (Array.isArray(parsed.permissionRules) && parsed.permissionRules.length > 0) ||
          (Array.isArray(parsed.mcpReadOnlyTools) && parsed.mcpReadOnlyTools.length > 0) ||
          (parsed.mcpServers && Object.keys(parsed.mcpServers).length > 0) ||
          parsed.permissionMode === 'auto-all' ||
          parsed.chatMcpAccessMode === 'unrestricted';

        // Verify HMAC signature on security-relevant fields BEFORE any legacy migration writes (H-06 / R-03)
        const expectedHmac = this.computeSecurityHmac(parsed);
        let securityTampered = false;
        if (typeof parsed._securityHmac === 'string') {
          if (!keyExistedBeforeLoad || !this.signer.verifyHmacHex(expectedHmac, parsed._securityHmac)) {
            securityTampered = true;
          }
        } else if (keyExistedBeforeLoad || sealedExistedBeforeLoad || hasNonDefaultSecurity) {
          securityTampered = true;
        }

        let loadedKey = '';

        if (parsed.encryptedApiKey) {
          const canEncrypt = safeStorage && typeof safeStorage.isEncryptionAvailable === 'function' && safeStorage.isEncryptionAvailable();
          if (canEncrypt) {
            try {
              loadedKey = safeStorage.decryptString(Buffer.from(parsed.encryptedApiKey, 'base64'));
            } catch (decErr) {
              console.error('Failed to decrypt stored apiKey:', decErr);
            }
          } else {
            this.warnSafeStorageUnavailable();
          }
        } else if (parsed.apiKey) {
          loadedKey = parsed.apiKey;
          // Plaintext found in existing config: encrypt on load and update file immediately
          const canEncrypt = safeStorage && typeof safeStorage.isEncryptionAvailable === 'function' && safeStorage.isEncryptionAvailable();
          if (canEncrypt) {
            try {
              parsed.encryptedApiKey = safeStorage.encryptString(loadedKey).toString('base64');
              delete parsed.apiKey;
              if (!securityTampered) {
                parsed._securityHmac = this.computeSecurityHmac(parsed);
              }
              const updatedRaw = JSON.stringify(parsed, null, 2);
              fs.writeFileSync(this.configPath, updatedRaw, 'utf8');
              this.lastSavedHash = crypto.createHash('sha256').update(updatedRaw).digest('hex');
            } catch (encErr) {
              console.error('Failed to encrypt legacy plaintext apiKey on load:', encErr);
            }
          } else {
            this.warnSafeStorageUnavailable();
          }
        }

        this.rawApiKey = loadedKey;

        if (parsed.mcpServers && typeof parsed.mcpServers === 'object') {
          for (const [srvName, srvCfg] of Object.entries(parsed.mcpServers)) {
            if (srvCfg && srvCfg.secretEnv) {
              const secrets: Record<string, string> = {};
              for (const [k, v] of Object.entries(srvCfg.secretEnv)) {
                if (typeof v === 'string') {
                  secrets[k] = this.decryptSecret(v);
                }
              }
              this.decryptedMcpSecrets.set(srvName, secrets);
            }
          }
        }

        const whitelisted: Record<string, any> = {};
        for (const [k, v] of Object.entries(parsed)) {
          if (ALLOWED_KEYS.has(k)) {
            whitelisted[k] = v;
          }
        }
        const loadedConfig: AppConfig = {
          ...DEFAULT_CONFIG,
          ...whitelisted,
          apiKey: '',
          hasApiKey: Boolean(loadedKey),
        };

        loadedConfig.theme = normalizeThemeId(loadedConfig.theme);
        loadedConfig.profileName = normalizeProfileName(loadedConfig.profileName);

        // auto-all never persists across restart; default to 'ask' on launch
        if (loadedConfig.permissionMode === 'auto-all') {
          loadedConfig.permissionMode = 'ask';
        }

        if (loadedConfig.systemPrompt && /\b(Xlaude|X CODE|X_CODE|X-CODE)\b/.test(loadedConfig.systemPrompt)) {
          loadedConfig.systemPrompt = loadedConfig.systemPrompt.replace(/\b(Xlaude|X CODE|X_CODE|X-CODE)\b/g, 'XENIDE');
        }

        // Validate permissionRules glob patterns on config load: drop invalid rules, keep others, warn (Item 4)
        if (Array.isArray(parsed.permissionRules)) {
          const validRules: any[] = [];
          for (const rule of parsed.permissionRules) {
            if (rule && typeof rule.pattern === 'string') {
              const check = validateGlobPattern(rule.pattern);
              if (!check.valid) {
                this.hasDroppedPermissionRules = true;
                const warnMsg = `Dropped invalid permission rule pattern "${rule.pattern}": ${check.error || 'invalid glob syntax'}. Command execution will require confirmation.`;
                console.warn('[ConfigManager]', warnMsg);
                this.configWarnings.push(warnMsg);
                continue;
              }
            }
            validRules.push(rule);
          }
          loadedConfig.permissionRules = validRules;
        }

        if (securityTampered) {
          this.pendingSecurityConfig = {
            mcpServers: loadedConfig.mcpServers,
            permissionRules: loadedConfig.permissionRules,
            mcpReadOnlyTools: loadedConfig.mcpReadOnlyTools,
            baseUrl: loadedConfig.baseUrl,
            permissionMode: loadedConfig.permissionMode,
            chatMcpAccessMode: loadedConfig.chatMcpAccessMode,
          };
          loadedConfig.mcpServers = {};
          loadedConfig.permissionRules = [];
          loadedConfig.mcpReadOnlyTools = [];
          loadedConfig.permissionMode = 'ask';
          loadedConfig.chatMcpAccessMode = 'restricted';
          loadedConfig.baseUrl = DEFAULT_CONFIG.baseUrl;
          this.decryptedMcpSecrets.clear();
          this.configWarnings.push('Configuration security signature missing or invalid. Security overrides held pending confirmation.');
        }

        return loadedConfig;
      }
    } catch (err) {
      console.error('Failed to load config, using default:', err);
    }
    return { ...DEFAULT_CONFIG, profileName: resolveDefaultProfileName() };
  }

  public getPublic(): AppConfig {
    const publicMcpServers: Record<string, McpServerConfig> = {};
    if (this.config.mcpServers) {
      for (const [srvName, srvCfg] of Object.entries(this.config.mcpServers)) {
        const publicSecretEnv: Record<string, string> = {};
        const publicSecretEnvMeta: Record<string, { hasValue: boolean }> = {};
        if (srvCfg.secretEnv) {
          for (const key of Object.keys(srvCfg.secretEnv)) {
            publicSecretEnv[key] = '';
            publicSecretEnvMeta[key] = { hasValue: true };
          }
        }
        publicMcpServers[srvName] = {
          ...srvCfg,
          ...(Object.keys(publicSecretEnv).length > 0
            ? { secretEnv: publicSecretEnv, secretEnvMeta: publicSecretEnvMeta }
            : {}),
        };
      }
    }

    return {
      ...this.config,
      defaultProfileName: resolveDefaultProfileName(),
      ...(this.config.mcpServers ? { mcpServers: publicMcpServers } : {}),
      apiKey: '',
      hasApiKey: Boolean(this.rawApiKey),
      safeStorageAvailable: Boolean(safeStorage && typeof safeStorage.isEncryptionAvailable === 'function' && safeStorage.isEncryptionAvailable()),
      ...(this.configWarnings.length > 0 ? { configWarnings: [...this.configWarnings] } : {}),
      ...(this.hasDroppedPermissionRules ? { hasDroppedPermissionRules: true } : {}),
    };
  }

  public getDecryptedMcpEnv(serverName: string): Record<string, string> {
    return { ...(this.decryptedMcpSecrets.get(serverName) || {}) };
  }

  public getRawApiKey(): string {
    return this.rawApiKey;
  }

  public async save(newConfig: Partial<AppConfig> & { clearApiKey?: boolean }): Promise<AppConfig> {
    if (!newConfig || typeof newConfig !== 'object') {
      throw new Error('Config payload must be an object');
    }

    // Reject unknown keys
    for (const key of Object.keys(newConfig)) {
      if (!ALLOWED_KEYS.has(key)) {
        throw new Error(`Unknown config key: '${key}'`);
      }
    }

    const stripped: Record<string, any> = {};
    for (const key of ALLOWED_KEYS) {
      if (key in newConfig) {
        stripped[key] = (newConfig as any)[key];
      }
    }

    // Validate fields
    if (stripped.baseUrl !== undefined) {
      try {
        const parsed = new URL(stripped.baseUrl);
        if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
          throw new Error('baseUrl must use http or https protocol');
        }
      } catch {
        throw new Error('baseUrl must be a valid http/https URL');
      }
    }
    if (stripped.temperature !== undefined) {
      const t = Number(stripped.temperature);
      if (isNaN(t) || t < 0 || t > 2) {
        throw new Error('temperature must be between 0 and 2');
      }
      stripped.temperature = t;
    }
    if (stripped.permissionMode !== undefined) {
      if (!['plan', 'ask', 'auto-edit', 'auto-all'].includes(stripped.permissionMode)) {
        throw new Error('permissionMode must be plan, ask, auto-edit, or auto-all');
      }
    }
    if (stripped.maxTokens !== undefined) {
      const mt = Math.floor(Number(stripped.maxTokens));
      if (isNaN(mt) || mt < 1 || mt > 200000) {
        throw new Error('maxTokens must be an integer between 1 and 200000');
      }
      stripped.maxTokens = mt;
    }

    // Handle clearApiKey
    if (stripped.clearApiKey === true) {
      this.rawApiKey = '';
      this.config = {
        ...this.config,
        apiKey: '',
        hasApiKey: false,
      };
    } else if (stripped.apiKey !== undefined && typeof stripped.apiKey === 'string' && stripped.apiKey.trim() !== '') {
      this.rawApiKey = stripped.apiKey.trim();
    }

    // Apply whitelisted config fields (excluding apiKey and clearApiKey from storage)
    const { apiKey: _apiKey, clearApiKey: _clearApiKey, ...restStripped } = stripped;
    if (restStripped.profileName !== undefined) {
      restStripped.profileName = normalizeProfileName(restStripped.profileName);
    }

    if (stripped.mcpServers !== undefined && typeof stripped.mcpServers === 'object') {
      const persistedMcpServers: Record<string, McpServerConfig> = {};
      for (const [srvName, rawSrvCfg] of Object.entries(stripped.mcpServers)) {
        const srvCfg = rawSrvCfg as any;
        if (!srvCfg || typeof srvCfg !== 'object') continue;
        const existingSecrets = this.decryptedMcpSecrets.get(srvName) || {};
        const nextEncryptedSecrets: Record<string, string> = {};
        const nextDecryptedSecrets: Record<string, string> = {};

        if (srvCfg.secretEnv && typeof srvCfg.secretEnv === 'object') {
          for (const [k, v] of Object.entries(srvCfg.secretEnv)) {
            if (typeof v === 'string') {
              if (v.trim() !== '') {
                nextEncryptedSecrets[k] = this.encryptSecret(v.trim());
                nextDecryptedSecrets[k] = v.trim();
              } else if (existingSecrets[k]) {
                nextEncryptedSecrets[k] = this.encryptSecret(existingSecrets[k]);
                nextDecryptedSecrets[k] = existingSecrets[k];
              }
            }
          }
        }

        this.decryptedMcpSecrets.set(srvName, nextDecryptedSecrets);
        persistedMcpServers[srvName] = {
          command: srvCfg.command,
          ...(srvCfg.args ? { args: srvCfg.args } : {}),
          ...(srvCfg.env ? { env: srvCfg.env } : {}),
          ...(Object.keys(nextEncryptedSecrets).length > 0 ? { secretEnv: nextEncryptedSecrets } : {}),
          ...(srvCfg.disabled !== undefined ? { disabled: Boolean(srvCfg.disabled) } : {}),
        };
      }
      this.config.mcpServers = persistedMcpServers;
      restStripped.mcpServers = persistedMcpServers;
    }

    if (restStripped.systemPrompt && typeof restStripped.systemPrompt === 'string' && /\b(Xlaude|X CODE|X_CODE|X-CODE)\b/.test(restStripped.systemPrompt)) {
      restStripped.systemPrompt = restStripped.systemPrompt.replace(/\b(Xlaude|X CODE|X_CODE|X-CODE)\b/g, 'XENIDE');
    }

    this.config = {
      ...this.config,
      ...restStripped,
      apiKey: '',
      hasApiKey: Boolean(this.rawApiKey),
    };

    const toPersist: StoredConfigFile = {
      baseUrl: this.config.baseUrl,
      selectedModel: this.config.selectedModel,
      availableModels: this.config.availableModels,
      systemPrompt: this.config.systemPrompt,
      temperature: this.config.temperature,
      permissionMode: this.config.permissionMode,
      ...(this.config.effortMode !== undefined ? { effortMode: this.config.effortMode } : {}),
      ...(this.config.profileName !== undefined ? { profileName: this.config.profileName } : {}),
      ...(this.config.modelTierFilter !== undefined ? { modelTierFilter: this.config.modelTierFilter } : {}),
      ...(this.config.theme !== undefined ? { theme: this.config.theme } : {}),
      ...(this.config.provider !== undefined ? { provider: this.config.provider } : {}),
      ...(this.config.maxTokens !== undefined ? { maxTokens: this.config.maxTokens } : {}),
      ...(this.config.contextLimit !== undefined ? { contextLimit: this.config.contextLimit } : {}),
      ...(this.config.supportsImages !== undefined ? { supportsImages: this.config.supportsImages } : {}),
      ...(this.config.keepImagesInHistory !== undefined ? { keepImagesInHistory: this.config.keepImagesInHistory } : {}),
      ...(this.config.serifAssistantText !== undefined ? { serifAssistantText: this.config.serifAssistantText } : {}),
      ...(this.config.chatMcpEnabled !== undefined ? { chatMcpEnabled: this.config.chatMcpEnabled } : {}),
      ...(this.config.chatMcpAccessMode !== undefined ? { chatMcpAccessMode: this.config.chatMcpAccessMode } : {}),
      ...(this.config.chatFileAccessEnabled !== undefined ? { chatFileAccessEnabled: this.config.chatFileAccessEnabled } : {}),
      ...(this.config.chatFileAccessMode !== undefined ? { chatFileAccessMode: this.config.chatFileAccessMode } : {}),
      ...(this.config.commandTimeout !== undefined ? { commandTimeout: this.config.commandTimeout } : {}),
      ...(this.config.maxTurns !== undefined ? { maxTurns: this.config.maxTurns } : {}),
      ...(this.config.mcpServers !== undefined ? { mcpServers: this.config.mcpServers } : {}),
      ...(this.config.mcpReadOnlyTools !== undefined ? { mcpReadOnlyTools: this.config.mcpReadOnlyTools } : {}),
      ...(this.config.permissionRules !== undefined ? { permissionRules: this.config.permissionRules } : {}),
      ...(this.config.chatHistoryPath !== undefined ? { chatHistoryPath: this.config.chatHistoryPath } : {}),
      ...(this.config.ideHistoryPath !== undefined ? { ideHistoryPath: this.config.ideHistoryPath } : {}),
    };

    if (this.rawApiKey) {
      const canEncrypt = safeStorage && typeof safeStorage.isEncryptionAvailable === 'function' && safeStorage.isEncryptionAvailable();
      if (canEncrypt) {
        toPersist.encryptedApiKey = safeStorage.encryptString(this.rawApiKey).toString('base64');
      } else {
        this.warnSafeStorageUnavailable();
        toPersist.apiKey = this.rawApiKey;
      }
    }

    toPersist._securityHmac = this.computeSecurityHmac(toPersist);
    this.writeSignedOnceMarker();

    // Atomic write: unique temp path then rename synchronously so sync-like callers never lose writes
    const tmpPath = `${this.configPath}.${process.pid}.${Date.now()}.tmp`;
    try {
      const serialized = JSON.stringify(toPersist, null, 2);
      fs.writeFileSync(tmpPath, serialized, 'utf8');
      fs.renameSync(tmpPath, this.configPath);
      this.lastSavedHash = crypto.createHash('sha256').update(serialized).digest('hex');
    } catch (err) {
      console.error('Failed to save config:', err);
      try { fs.unlinkSync(tmpPath); } catch { }
      throw err;
    }

    return this.getPublic();
  }
}
