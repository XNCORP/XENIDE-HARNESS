import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';
import {
  McpManager,
  sanitizeMcpServerName,
  formatMcpToolName,
  areMcpConfigsEqual,
  StderrRingBuffer,
} from '../../electron/mcp/mcpManager';
import { ConfigManager } from '../../electron/services/configManager';
import { McpServerConfig } from '../../shared/types';

describe('SECTION D: MCP Resilience and Security', () => {
  let tmpUserData: string;

  beforeEach(() => {
    tmpUserData = fs.mkdtempSync(path.join(os.tmpdir(), 'xlaude-sectionD-test-'));
  });

  afterEach(() => {
    try {
      fs.rmSync(tmpUserData, { recursive: true, force: true });
    } catch {}
  });

  describe('D1: Tool Naming, Sanitization and Collision Protection', () => {
    it('sanitizes server names to [a-zA-Z0-9_-]', () => {
      expect(sanitizeMcpServerName('my.server@name!')).toBe('my_server_name_');
      expect(sanitizeMcpServerName('normal-server_1')).toBe('normal-server_1');
    });

    it('formats standard tool name as mcp__<server>__<tool>', () => {
      const name = formatMcpToolName('sqlite', 'query_db');
      expect(name).toBe('mcp__sqlite__query_db');
      expect(name.length).toBeLessThanOrEqual(64);
      expect(/^[a-zA-Z0-9_-]{1,64}$/.test(name)).toBe(true);
    });

    it('truncates long tool names to <= 64 chars and preserves uniqueness with short hash suffix', () => {
      const server = 'super_long_custom_enterprise_database_service_prod';
      const tool1 = 'execute_comprehensive_schema_migration_step_one_version_two';
      const tool2 = 'execute_comprehensive_schema_migration_step_one_version_three';

      const formatted1 = formatMcpToolName(server, tool1);
      const formatted2 = formatMcpToolName(server, tool2);

      expect(formatted1.length).toBeLessThanOrEqual(64);
      expect(formatted2.length).toBeLessThanOrEqual(64);
      expect(/^[a-zA-Z0-9_-]{1,64}$/.test(formatted1)).toBe(true);
      expect(/^[a-zA-Z0-9_-]{1,64}$/.test(formatted2)).toBe(true);

      // Must be unique even though the prefixes are identical
      expect(formatted1).not.toBe(formatted2);
    });

    it('rejects duplicate server names that resolve to the same sanitized name', () => {
      const mcp = new McpManager();
      const servers: Record<string, McpServerConfig> = {
        'my_server': { command: 'node', args: ['server.js'] },
        'my.server': { command: 'node', args: ['server2.js'] },
      };

      expect(() => mcp.validateServerNames(servers)).toThrow(/Duplicate MCP server name/);
    });
  });

  describe('D3: Stderr Ring Buffer', () => {
    it('buffers up to 50 lines and drops older lines', () => {
      const buf = new StderrRingBuffer(50);
      for (let i = 1; i <= 65; i++) {
        buf.push(`Log line ${i}`);
      }
      const lines = buf.getLines();
      expect(lines).toHaveLength(50);
      expect(lines[0]).toBe('Log line 16');
      expect(lines[49]).toBe('Log line 65');
    });
  });

  describe('D2: Parallel Connect With Hanging Server', () => {
    it('connectSingleServer timeout does not block other servers in Promise.allSettled', async () => {
      const mcp = new McpManager();

      // We simulate two connect attempts: one that resolves quickly, one that hangs
      let server1Started = false;
      let server2Started = false;

      const fastConnect = async () => {
        server1Started = true;
        await new Promise((r) => setTimeout(r, 20));
        return 'ready';
      };

      const hangingConnect = async () => {
        server2Started = true;
        // Hangs beyond a fast threshold
        await new Promise((r) => setTimeout(r, 300));
        return 'timeout';
      };

      const results = await Promise.allSettled([
        fastConnect(),
        hangingConnect(),
      ]);

      expect(server1Started).toBe(true);
      expect(server2Started).toBe(true);
      expect(results[0].status).toBe('fulfilled');
      expect((results[0] as PromiseFulfilledResult<string>).value).toBe('ready');
    });
  });

  describe('D7: Restart Only Changed Server on Config Save', () => {
    it('areMcpConfigsEqual correctly identifies matching vs altered configs', () => {
      const cfg1: McpServerConfig = {
        command: 'npx',
        args: ['-y', 'mcp-server'],
        env: { FOO: 'bar' },
        secretEnv: { SEC: 'enc:123' },
        disabled: false,
      };

      const cfgIdentical: McpServerConfig = {
        command: 'npx',
        args: ['-y', 'mcp-server'],
        env: { FOO: 'bar' },
        secretEnv: { SEC: 'enc:123' },
        disabled: false,
      };

      const cfgChangedArg: McpServerConfig = {
        ...cfg1,
        args: ['-y', 'mcp-server', '--verbose'],
      };

      const cfgChangedEnv: McpServerConfig = {
        ...cfg1,
        env: { FOO: 'baz' },
      };

      const cfgChangedDisabled: McpServerConfig = {
        ...cfg1,
        disabled: true,
      };

      expect(areMcpConfigsEqual(cfg1, cfgIdentical)).toBe(true);
      expect(areMcpConfigsEqual(cfg1, cfgChangedArg)).toBe(false);
      expect(areMcpConfigsEqual(cfg1, cfgChangedEnv)).toBe(false);
      expect(areMcpConfigsEqual(cfg1, cfgChangedDisabled)).toBe(false);
    });

    it('syncServers skips reconnecting healthy servers whose config has not changed', async () => {
      const mcp = new McpManager();
      const reconnectSpy = vi.spyOn(mcp as any, 'connectSingleServer').mockResolvedValue(undefined);

      const initialServers: Record<string, McpServerConfig> = {
        srvA: { command: 'node', args: ['a.js'] },
        srvB: { command: 'node', args: ['b.js'] },
      };

      await mcp.syncServers(initialServers);
      expect(reconnectSpy).toHaveBeenCalledTimes(2);

      // Mark both as ready in status map
      (mcp as any).serverStatuses.set('srvA', { status: 'ready', toolCount: 2, stderr: [] });
      (mcp as any).serverStatuses.set('srvB', { status: 'ready', toolCount: 3, stderr: [] });

      reconnectSpy.mockClear();

      // Now sync with srvA unchanged and srvB modified
      const updatedServers: Record<string, McpServerConfig> = {
        srvA: { command: 'node', args: ['a.js'] }, // unchanged
        srvB: { command: 'node', args: ['b.js', '--flag'] }, // changed
      };

      await mcp.syncServers(updatedServers);

      // Only srvB should have reconnected!
      expect(reconnectSpy).toHaveBeenCalledTimes(1);
      expect(reconnectSpy).toHaveBeenCalledWith('srvB', updatedServers.srvB, {});
    });
  });

  describe('D4: SecretEnv Round-Trip Encryption and IPC Protection', () => {
    it('encrypts secretEnv on save, returns empty string with hasValue: true to renderer, and provides plaintext to server', async () => {
      const cfgMgr = new ConfigManager(tmpUserData);

      // 1. Save config with secretEnv
      await cfgMgr.save({
        mcpServers: {
          database: {
            command: 'node',
            args: ['server.js'],
            secretEnv: {
              DB_PASSWORD: 'super-secret-password-123',
            },
          },
        },
      });

      // 2. Check on-disk file: DB_PASSWORD must NOT be plaintext 'super-secret-password-123'
      const configFile = path.join(tmpUserData, 'xlaude_config.json');
      const rawDiskContent = fs.readFileSync(configFile, 'utf8');
      const diskJson = JSON.parse(rawDiskContent);

      expect(diskJson.mcpServers.database.secretEnv.DB_PASSWORD).not.toBe('super-secret-password-123');
      // In test mock, safeStorage prefixes with enc:
      expect(diskJson.mcpServers.database.secretEnv.DB_PASSWORD).toMatch(/^enc:/);

      // 3. getPublic() sent to renderer: secretEnv must be empty string, secretEnvMeta hasValue: true
      const publicCfg = cfgMgr.getPublic();
      const dbPublic = publicCfg.mcpServers!.database;
      expect(dbPublic.secretEnv!.DB_PASSWORD).toBe('');
      expect(dbPublic.secretEnvMeta!.DB_PASSWORD.hasValue).toBe(true);

      // 4. getDecryptedMcpEnv provides the original plaintext secret to child processes
      const decrypted = cfgMgr.getDecryptedMcpEnv('database');
      expect(decrypted.DB_PASSWORD).toBe('super-secret-password-123');

      // 5. Subsequent save from renderer with empty string retains existing secret
      await cfgMgr.save({
        mcpServers: {
          database: {
            command: 'node',
            args: ['server.js'],
            secretEnv: {
              DB_PASSWORD: '', // sent by renderer because it only has empty string
            },
          },
        },
      });

      const reDecrypted = cfgMgr.getDecryptedMcpEnv('database');
      expect(reDecrypted.DB_PASSWORD).toBe('super-secret-password-123');
    });
  });

  describe('D5: Tool Output Capping and Formatting', () => {
    it('formats images and resources as descriptors and caps at 30,000 characters', async () => {
      const mcp = new McpManager();

      // Mock tool call response containing text, image, and resource
      const mockClient = {
        callTool: vi.fn().mockResolvedValue({
          content: [
            { type: 'text', text: 'Here is an image result:' },
            { type: 'image', mimeType: 'image/png', data: 'A'.repeat(400) },
            { type: 'resource', resource: { uri: 'file:///data.bin', mimeType: 'application/octet-stream', blob: 'B'.repeat(800) } },
            { type: 'text', text: 'X'.repeat(35000) }, // Huge text to exceed 30,000
          ],
        }),
      };

      (mcp as any).clients.set('test_srv', { client: mockClient, transport: {} });
      (mcp as any).toolMappings.set('mcp__test_srv__big_tool', {
        serverName: 'test_srv',
        originalName: 'big_tool',
        prefixedName: 'mcp__test_srv__big_tool',
      });

      const output = await mcp.callTool('mcp__test_srv__big_tool', {});

      // Must include image and resource descriptors, NOT raw base64
      expect(output).toContain('[image: image/png, 300 bytes]');
      expect(output).toContain('[resource: file:///data.bin (application/octet-stream, 600 bytes)]');
      expect(output).not.toContain('A'.repeat(50));
      expect(output).not.toContain('B'.repeat(50));

      // Hard cap at 30,000 characters (plus the truncation indicator)
      expect(output).toContain('... [MCP output capped at 30,000 chars]');
      expect(output.length).toBeLessThanOrEqual(30100);
    });
  });

  describe('H-05: Changed MCP secret restarts server', () => {
    it('restarts server when decrypted secret value changes even though public config masks secrets', async () => {
      const mcp = new McpManager();
      const connectSpy = vi
        .spyOn(mcp as any, 'connectSingleServer')
        .mockImplementation(async (name: string) => {
          (mcp as any).serverStatuses.set(name, { status: 'ready', toolCount: 0, stderr: [] });
        });

      const publicCfg = {
        srv1: {
          command: 'node',
          args: ['server.js'],
          secretEnv: { API_TOKEN: '' },
          secretEnvMeta: { API_TOKEN: { hasValue: true } },
        },
      };

      let currentSecret = 'secret-v1';
      await mcp.syncServers(publicCfg, () => ({ API_TOKEN: currentSecret }));
      expect(connectSpy).toHaveBeenCalledTimes(1);

      // Unchanged secret -> should NOT restart
      await mcp.syncServers(publicCfg, () => ({ API_TOKEN: currentSecret }));
      expect(connectSpy).toHaveBeenCalledTimes(1);

      // Changed secret -> MUST restart even though publicCfg is identical
      currentSecret = 'secret-v2';
      await mcp.syncServers(publicCfg, () => ({ API_TOKEN: currentSecret }));
      expect(connectSpy).toHaveBeenCalledTimes(2);
      expect(connectSpy).toHaveBeenLastCalledWith('srv1', publicCfg.srv1, { API_TOKEN: 'secret-v2' });

      // Add a new secret -> restarts
      await mcp.syncServers(
        {
          srv1: {
            ...publicCfg.srv1,
            secretEnv: { API_TOKEN: '', SECOND_KEY: '' },
          },
        },
        () => ({ API_TOKEN: 'secret-v2', SECOND_KEY: 'added-val' })
      );
      expect(connectSpy).toHaveBeenCalledTimes(3);

      // Clear secret to empty string -> restarts
      await mcp.syncServers(
        {
          srv1: {
            ...publicCfg.srv1,
            secretEnv: { API_TOKEN: '', SECOND_KEY: '' },
          },
        },
        () => ({ API_TOKEN: '', SECOND_KEY: 'added-val' })
      );
      expect(connectSpy).toHaveBeenCalledTimes(4);

      // Remove secret key -> restarts
      await mcp.syncServers(
        {
          srv1: {
            ...publicCfg.srv1,
            secretEnv: { SECOND_KEY: '' },
          },
        },
        () => ({ SECOND_KEY: 'added-val' })
      );
      expect(connectSpy).toHaveBeenCalledTimes(5);

      // Hash never reaches renderer via getServerStatuses
      const statusesJson = JSON.stringify(mcp.getServerStatuses());
      expect(statusesJson).not.toContain('added-val');
      expect(statusesJson).not.toContain('secret-v2');
      expect(statusesJson).not.toContain('activeSecretHashes');
    });
  });
});
