// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Md Rashedul Islam

import type { Client } from '@modelcontextprotocol/sdk/client/index.js';
import type { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

let mcpSdkPromise: Promise<{
  Client: typeof import('@modelcontextprotocol/sdk/client/index.js').Client;
  StdioClientTransport: typeof import('@modelcontextprotocol/sdk/client/stdio.js').StdioClientTransport;
}> | null = null;

function loadMcpSdk() {
  if (!mcpSdkPromise) {
    mcpSdkPromise = Promise.all([
      import('@modelcontextprotocol/sdk/client/index.js'),
      import('@modelcontextprotocol/sdk/client/stdio.js'),
    ]).then(([clientMod, stdioMod]) => ({
      Client: clientMod.Client,
      StdioClientTransport: stdioMod.StdioClientTransport,
    }));
  }
  return mcpSdkPromise;
}
import * as crypto from 'crypto';
import * as child_process from 'child_process';
import { McpServerConfig, McpServerStatus } from '../types';

export interface McpToolMapping {
  serverName: string;
  originalName: string;
  prefixedName: string;
  openaiTool: {
    type: 'function';
    function: {
      name: string;
      description: string;
      parameters: Record<string, any>;
    };
  };
}

export function sanitizeMcpServerName(name: string): string {
  const sanitized = name.replace(/[^a-zA-Z0-9_-]/g, '_');
  return sanitized || 'server';
}

export function maskSecretsInText(text: string, secrets: Record<string, string>): string {
  let out = text;
  for (const val of Object.values(secrets)) {
    if (typeof val === 'string' && val.length >= 4) {
      out = out.split(val).join('[REDACTED]');
    }
  }
  return out;
}

export function sanitizeMcpInputSchema(rawSchema: any): Record<string, any> | null {
  if (rawSchema === undefined || rawSchema === null) {
    return { type: 'object', properties: {} };
  }
  if (typeof rawSchema !== 'object' || Array.isArray(rawSchema)) {
    return null;
  }
  if (rawSchema.type !== undefined && rawSchema.type !== 'object') {
    return null;
  }
  if (
    rawSchema.properties !== undefined &&
    (typeof rawSchema.properties !== 'object' || rawSchema.properties === null || Array.isArray(rawSchema.properties))
  ) {
    return null;
  }
  const clean: Record<string, any> = {
    type: 'object',
    properties: rawSchema.properties || {},
  };
  if (Array.isArray(rawSchema.required)) {
    clean.required = rawSchema.required.filter((r: any) => typeof r === 'string');
  }
  if (typeof rawSchema.description === 'string') {
    clean.description = rawSchema.description;
  }
  return clean;
}

export function formatMcpToolName(serverName: string, originalToolName: string): string {
  const sanitizedServer = sanitizeMcpServerName(serverName);
  const sanitizedTool = originalToolName.replace(/[^a-zA-Z0-9_-]/g, '_');
  const baseName = `mcp__${sanitizedServer}__${sanitizedTool}`;

  if (baseName.length <= 64) {
    return baseName;
  }

  // OpenAI tool name limit is 64 characters: /^[a-zA-Z0-9_-]{1,64}$/
  // Truncate tool name and append short hash suffix (6 chars)
  // Format: mcp__<server>__<truncatedTool>_<hash>
  const prefix = `mcp__${sanitizedServer}__`;
  const hash = crypto.createHash('sha256').update(originalToolName).digest('hex').slice(0, 6);
  // Suffix is _ + hash = 7 chars
  const availableForTool = 64 - prefix.length - 7;
  const truncatedTool = sanitizedTool.slice(0, Math.max(1, availableForTool));
  const finalName = `${prefix}${truncatedTool}_${hash}`;
  return finalName.slice(0, 64);
}

export class StderrRingBuffer {
  private lines: string[] = [];
  private maxLines: number;

  constructor(maxLines = 50) {
    this.maxLines = maxLines;
  }

  public push(line: string): void {
    this.lines.push(line);
    if (this.lines.length > this.maxLines) {
      this.lines.shift();
    }
  }

  public pushChunk(chunk: string): void {
    const splitLines = chunk.split(/\r?\n/);
    for (const l of splitLines) {
      if (l.trim()) {
        this.push(l);
      }
    }
  }

  public getLines(): string[] {
    return [...this.lines];
  }

  public clear(): void {
    this.lines = [];
  }
}

export function areMcpConfigsEqual(a: McpServerConfig, b: McpServerConfig): boolean {
  if (a.command !== b.command) return false;
  if (Boolean(a.disabled) !== Boolean(b.disabled)) return false;
  const argsA = a.args || [];
  const argsB = b.args || [];
  if (argsA.length !== argsB.length || !argsA.every((v, i) => v === argsB[i])) return false;

  const envA = a.env || {};
  const envB = b.env || {};
  const envAKeys = Object.keys(envA);
  const envBKeys = Object.keys(envB);
  if (
    envAKeys.length !== envBKeys.length ||
    !envAKeys.every((k) => Object.prototype.hasOwnProperty.call(envB, k) && envA[k] === envB[k])
  ) return false;

  const secA = a.secretEnv || {};
  const secB = b.secretEnv || {};
  const secAKeys = Object.keys(secA);
  const secBKeys = Object.keys(secB);
  if (
    secAKeys.length !== secBKeys.length ||
    !secAKeys.every((k) => Object.prototype.hasOwnProperty.call(secB, k) && secA[k] === secB[k])
  ) return false;

  return true;
}

export class McpManager {
  private clients = new Map<string, { client: Client; transport: StdioClientTransport; pid?: number }>();
  private toolMappings = new Map<string, McpToolMapping>();
  private ringBuffers = new Map<string, StderrRingBuffer>();
  private serverStatuses = new Map<string, McpServerStatus>();
  private activeConfigs = new Map<string, McpServerConfig>();
  private activeSecretHashes = new Map<string, string>();
  private serverEpochs = new Map<string, number>();

  private computeSecretEnvHash(env: Record<string, string>): string {
    const entries = Object.keys(env)
      .sort()
      .map((k) => [k, env[k]]);
    return crypto.createHash('sha256').update(JSON.stringify(entries)).digest('hex');
  }

  private getRingBuffer(serverName: string): StderrRingBuffer {
    let buf = this.ringBuffers.get(serverName);
    if (!buf) {
      buf = new StderrRingBuffer(50);
      this.ringBuffers.set(serverName, buf);
    }
    return buf;
  }

  public getServerStatuses(): Record<string, McpServerStatus> {
    const res: Record<string, McpServerStatus> = {};
    for (const [name, status] of this.serverStatuses.entries()) {
      res[name] = {
        ...status,
        stderr: this.getRingBuffer(name).getLines(),
      };
    }
    return res;
  }

  public async killServerProcess(serverName: string): Promise<void> {
    const entry = this.clients.get(serverName);
    if (entry) {
      try {
        await entry.client.close();
      } catch {}
      try {
        await entry.transport.close();
      } catch {}

      if (entry.pid) {
        try {
          if (process.platform === 'win32') {
            child_process.spawn('taskkill', ['/pid', String(entry.pid), '/T', '/F'], {
              windowsHide: true,
              stdio: 'ignore',
            });
          } else {
            process.kill(entry.pid, 'SIGKILL');
          }
        } catch {}
      }

      this.clients.delete(serverName);
    }

    // Remove tool mappings belonging to this server
    for (const [toolName, mapping] of this.toolMappings.entries()) {
      if (mapping.serverName === serverName) {
        this.toolMappings.delete(toolName);
      }
    }
  }

  public async disconnectAll(): Promise<void> {
    const serverNames = Array.from(this.clients.keys());
    for (const name of serverNames) {
      await this.killServerProcess(name);
    }
    this.clients.clear();
    this.toolMappings.clear();
    this.activeSecretHashes.clear();
  }

  public getActivePids(): number[] {
    const pids: number[] = [];
    for (const entry of this.clients.values()) {
      if (entry.pid) pids.push(entry.pid);
    }
    return pids;
  }

  private async connectSingleServer(
    serverName: string,
    srvConfig: McpServerConfig,
    decryptedSecretEnv: Record<string, string> = {}
  ): Promise<void> {
    await this.killServerProcess(serverName);

    const epoch = (this.serverEpochs.get(serverName) || 0) + 1;
    this.serverEpochs.set(serverName, epoch);
    const isCurrentEpoch = () => this.serverEpochs.get(serverName) === epoch;

    const ringBuffer = this.getRingBuffer(serverName);
    this.serverStatuses.set(serverName, {
      status: 'connecting',
      toolCount: 0,
      stderr: ringBuffer.getLines(),
    });

    const timeoutMs = 15000;
    let timeoutHandle: NodeJS.Timeout | null = null;
    let timedOut = false;
    let activeTransport: StdioClientTransport | null = null;

    const timeoutPromise = new Promise<never>((_, reject) => {
      timeoutHandle = setTimeout(() => {
        timedOut = true;
        reject(new Error(`Connection timed out after ${timeoutMs / 1000}s`));
      }, timeoutMs);
    });

    const connectTask = async (): Promise<void> => {
      const SAFE_ENV_KEYS = [
        'PATH', 'Path', 'PATHEXT', 'SystemRoot', 'COMSPEC', 'TEMP', 'TMP',
        'HOME', 'USERPROFILE', 'APPDATA', 'LOCALAPPDATA', 'NODE_ENV', 'LANG', 'LC_ALL', 'TERM',
      ];
      const baseEnv: Record<string, string> = {};
      for (const k of SAFE_ENV_KEYS) {
        if (typeof process.env[k] === 'string') {
          baseEnv[k] = process.env[k]!;
        }
      }
      const combinedEnv: Record<string, string> = {
        ...baseEnv,
        ...(srvConfig.env || {}),
        ...decryptedSecretEnv,
      };

      const { Client, StdioClientTransport } = await loadMcpSdk();

      const transport = new StdioClientTransport({
        command: srvConfig.command,
        args: srvConfig.args || [],
        env: combinedEnv,
        stderr: 'pipe',
      });
      activeTransport = transport;

      if (transport.stderr) {
        transport.stderr.on('data', (chunk: Buffer | string) => {
          ringBuffer.pushChunk(maskSecretsInText(chunk.toString(), decryptedSecretEnv));
        });
      }

      const client = new Client(
        { name: `xlaude-${sanitizeMcpServerName(serverName)}`, version: '1.0.0' },
        { capabilities: {} }
      );

      transport.onerror = (err: Error) => {
        if (!isCurrentEpoch() || timedOut) return;
        ringBuffer.push(maskSecretsInText(`[Transport Error] ${err.message}`, decryptedSecretEnv));
      };

      transport.onclose = () => {
        if (!isCurrentEpoch() || timedOut) return;
        this.clearServerTools(serverName);
        this.clients.delete(serverName);
        const current = this.serverStatuses.get(serverName);
        if (current && (current.status === 'ready' || current.status === 'connecting')) {
          this.serverStatuses.set(serverName, {
            status: 'error',
            error: 'Transport closed unexpectedly',
            toolCount: 0,
            stderr: ringBuffer.getLines(),
          });
        }
      };

      await client.connect(transport);
      if (!isCurrentEpoch() || timedOut) {
        try { await transport.close(); } catch {}
        return;
      }
      const pid = (transport as any).pid || (transport as any)._process?.pid;
      this.clients.set(serverName, { client, transport, pid });

      // Discover tools
      const toolsResult = await client.listTools();
      if (!isCurrentEpoch() || timedOut) return;
      this.clearServerTools(serverName);
      let toolCount = 0;
      if (toolsResult && Array.isArray(toolsResult.tools)) {
        for (const t of toolsResult.tools) {
          const sanitizedParams = sanitizeMcpInputSchema(t.inputSchema);
          if (!sanitizedParams) {
            ringBuffer.push(`[Schema Warning] Skipped malformed tool '${t.name}'`);
            continue;
          }
          let prefixedName = formatMcpToolName(serverName, t.name);
          const existing = this.toolMappings.get(prefixedName);
          if (existing && (existing.serverName !== serverName || existing.originalName !== t.name)) {
            const disambig = crypto.createHash('sha256').update(`${serverName}:${t.name}`).digest('hex').slice(0, 6);
            prefixedName = `${prefixedName.slice(0, 57)}_${disambig}`;
          }
          const desc = t.description ? `[${serverName}] ${t.description}` : `[${serverName}] Tool ${t.name}`;

          this.toolMappings.set(prefixedName, {
            serverName,
            originalName: t.name,
            prefixedName,
            openaiTool: {
              type: 'function',
              function: {
                name: prefixedName,
                description: desc,
                parameters: sanitizedParams,
              },
            },
          });
          toolCount++;
        }
      }

      if (isCurrentEpoch() && !timedOut) {
        this.serverStatuses.set(serverName, {
          status: 'ready',
          toolCount,
          stderr: ringBuffer.getLines(),
        });
      }
    };

    try {
      await Promise.race([connectTask(), timeoutPromise]);
    } catch (err: any) {
      if (isCurrentEpoch()) {
        ringBuffer.push(`[Connection Error] ${err.message}`);
        this.serverStatuses.set(serverName, {
          status: 'error',
          error: err.message || 'Failed to connect',
          toolCount: 0,
          stderr: ringBuffer.getLines(),
        });
      }
      if (activeTransport) {
        try { await (activeTransport as StdioClientTransport).close(); } catch {}
      }
      await this.killServerProcess(serverName);
    } finally {
      if (timeoutHandle) {
        clearTimeout(timeoutHandle);
        timeoutHandle = null;
      }
    }
  }

  public validateServerNames(servers: Record<string, McpServerConfig>): void {
    const seen = new Map<string, string>();
    for (const rawName of Object.keys(servers)) {
      const sanitized = sanitizeMcpServerName(rawName);
      if (seen.has(sanitized)) {
        throw new Error(
          `Duplicate MCP server name detected: '${rawName}' and '${seen.get(sanitized)}' resolve to the same sanitized name '${sanitized}'`
        );
      }
      seen.set(sanitized, rawName);
    }
  }

  public async syncServers(
    newServers?: Record<string, McpServerConfig>,
    getDecryptedEnv?: (serverName: string) => Record<string, string>
  ): Promise<void> {
    if (!newServers || typeof newServers !== 'object') {
      await this.disconnectAll();
      this.activeConfigs.clear();
      this.serverStatuses.clear();
      return;
    }

    // D1: Reject duplicate server names
    this.validateServerNames(newServers);

    // 1. Remove servers that are no longer configured
    const oldServerNames = Array.from(this.activeConfigs.keys());
    for (const oldName of oldServerNames) {
      if (!(oldName in newServers)) {
        await this.killServerProcess(oldName);
        this.clearServerTools(oldName);
        this.activeConfigs.delete(oldName);
        this.activeSecretHashes.delete(oldName);
        this.serverStatuses.delete(oldName);
        this.ringBuffers.delete(oldName);
      }
    }

    // 2. Identify servers to connect / reconnect
    const connectPromises: Array<Promise<void>> = [];

    for (const [serverName, srvConfig] of Object.entries(newServers)) {
      if (!srvConfig || !srvConfig.command) {
        await this.killServerProcess(serverName);
        this.serverStatuses.set(serverName, {
          status: 'error',
          error: 'Missing command configuration',
          toolCount: 0,
          stderr: this.getRingBuffer(serverName).getLines(),
        });
        continue;
      }

      if (srvConfig.disabled) {
        await this.killServerProcess(serverName);
        this.serverStatuses.set(serverName, {
          status: 'disabled',
          toolCount: 0,
          stderr: this.getRingBuffer(serverName).getLines(),
        });
        this.activeConfigs.set(serverName, srvConfig);
        this.activeSecretHashes.delete(serverName);
        continue;
      }

      const prevConfig = this.activeConfigs.get(serverName);
      const prevSecretHash = this.activeSecretHashes.get(serverName);
      const currentStatus = this.serverStatuses.get(serverName);
      const decryptedEnv = getDecryptedEnv ? getDecryptedEnv(serverName) : {};
      const nextSecretHash = this.computeSecretEnvHash(decryptedEnv);

      // D7 + H-05: Saving unrelated settings must NOT restart unchanged MCP servers,
      // while changed decrypted secrets MUST trigger a restart.
      if (
        prevConfig &&
        areMcpConfigsEqual(prevConfig, srvConfig) &&
        prevSecretHash === nextSecretHash &&
        (currentStatus?.status === 'ready' || currentStatus?.status === 'connecting')
      ) {
        continue;
      }

      // Config changed, secret changed, new server, or error state retry: connect in parallel
      this.activeConfigs.set(serverName, srvConfig);
      this.activeSecretHashes.set(serverName, nextSecretHash);
      connectPromises.push(this.connectSingleServer(serverName, srvConfig, decryptedEnv));
    }

    // D2: Parallel connect using Promise.allSettled (15s timeout per server)
    if (connectPromises.length > 0) {
      await Promise.allSettled(connectPromises);
    }
  }

  public async connectServers(
    servers?: Record<string, McpServerConfig>,
    getDecryptedEnv?: (serverName: string) => Record<string, string>
  ): Promise<void> {
    return this.syncServers(servers, getDecryptedEnv);
  }

  public async restartServer(
    serverName: string,
    getDecryptedEnv?: (serverName: string) => Record<string, string>
  ): Promise<boolean> {
    const config = this.activeConfigs.get(serverName);
    if (!config) {
      throw new Error(`MCP server '${serverName}' is not configured`);
    }
    const decrypted = getDecryptedEnv ? getDecryptedEnv(serverName) : {};
    await this.connectSingleServer(serverName, config, decrypted);
    return this.serverStatuses.get(serverName)?.status === 'ready';
  }

  public getOpenAiTools(): any[] {
    return Array.from(this.toolMappings.values()).map((m) => m.openaiTool);
  }

  public isMcpTool(toolName: string): boolean {
    return this.toolMappings.has(toolName);
  }

  public getMapping(toolName: string): McpToolMapping | undefined {
    return this.toolMappings.get(toolName);
  }

  public clearServerTools(serverName: string): void {
    for (const [key, mapping] of this.toolMappings.entries()) {
      if (mapping.serverName === serverName) {
        this.toolMappings.delete(key);
      }
    }
  }

  public async callTool(prefixedName: string, args: Record<string, any> = {}, signal?: AbortSignal): Promise<string> {
    if (signal?.aborted) {
      const abortErr = new Error('Aborted');
      abortErr.name = 'AbortError';
      throw abortErr;
    }

    const mapping = this.toolMappings.get(prefixedName);
    if (!mapping) {
      throw new Error(`Unknown MCP tool: ${prefixedName}`);
    }

    const clientEntry = this.clients.get(mapping.serverName);
    if (!clientEntry) {
      throw new Error(`MCP server "${mapping.serverName}" is not connected.`);
    }

    const callPromise = clientEntry.client.callTool(
      {
        name: mapping.originalName,
        arguments: args,
      },
      undefined,
      { timeout: 60000, ...(signal ? { signal } : {}) }
    );

    const res = signal
      ? await new Promise<any>((resolve, reject) => {
          const onAbort = () => {
            const abortErr = new Error('Aborted');
            abortErr.name = 'AbortError';
            reject(abortErr);
          };
          signal.addEventListener('abort', onAbort, { once: true });
          callPromise.then(
            (val) => {
              signal.removeEventListener('abort', onAbort);
              resolve(val);
            },
            (err) => {
              signal.removeEventListener('abort', onAbort);
              reject(err);
            }
          );
        })
      : await callPromise;

    const contentList = Array.isArray(res.content) ? res.content : [];
    const formattedParts: string[] = [];

    // D5: If tool returns images/resources, describe as '[image: <mime>, <bytes> bytes]', never inline base64
    for (const item of contentList) {
      if (!item) continue;
      if (item.type === 'text') {
        formattedParts.push(item.text || '');
      } else if (item.type === 'image') {
        const mime = item.mimeType || 'image/png';
        const base64Data = item.data || '';
        const bytes = Math.round((base64Data.length * 3) / 4);
        formattedParts.push(`[image: ${mime}, ${bytes} bytes]`);
      } else if (item.type === 'resource') {
        const resObj = item.resource || {};
        if (resObj.text) {
          formattedParts.push(resObj.text);
        } else if (resObj.blob) {
          const bytes = Math.round((resObj.blob.length * 3) / 4);
          const mime = resObj.mimeType || 'application/octet-stream';
          formattedParts.push(`[resource: ${resObj.uri || 'blob'} (${mime}, ${bytes} bytes)]`);
        } else {
          formattedParts.push(`[resource: ${resObj.uri || 'unknown'}]`);
        }
      } else {
        formattedParts.push(typeof item === 'string' ? item : JSON.stringify(item));
      }
    }

    let outputText = formattedParts.join('\n');
    if (res.isError) {
      outputText = `Error from MCP [${mapping.serverName}]: ${outputText || 'Unknown tool error'}`;
    }

    // D5: Cap tool output at 30,000 characters
    if (outputText.length > 30000) {
      outputText = outputText.slice(0, 30000) + '\n... [MCP output capped at 30,000 chars]';
    }

    return outputText || '(No output returned from MCP tool)';
  }
}
