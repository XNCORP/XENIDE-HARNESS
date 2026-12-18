import { describe, it, expect } from 'vitest';
import { McpManager, sanitizeMcpInputSchema, maskSecretsInText } from '../../electron/mcp/mcpManager';

describe('M-09: MCP lifecycle, schema validation, abort signal, and secret masking', () => {
  it('sanitizeMcpInputSchema skips malformed schemas and normalizes valid ones', () => {
    expect(sanitizeMcpInputSchema({ type: 'string' })).toBeNull();
    expect(sanitizeMcpInputSchema({ type: 'object', properties: ['bad'] })).toBeNull();
    const valid = sanitizeMcpInputSchema({
      $schema: 'http://json-schema.org/draft-07/schema#',
      type: 'object',
      properties: { q: { type: 'string' } },
      required: ['q'],
    });
    expect(valid).toEqual({
      type: 'object',
      properties: { q: { type: 'string' } },
      required: ['q'],
    });
  });

  it('maskSecretsInText redacts secret values from stderr', () => {
    const masked = maskSecretsInText('Auth failed for token=sk-super-secret-12345 in header', {
      API_TOKEN: 'sk-super-secret-12345',
    });
    expect(masked).not.toContain('sk-super-secret-12345');
    expect(masked).toContain('[REDACTED]');
  });

  it('callTool cancels immediately when AbortSignal fires', async () => {
    const mgr = new McpManager();
    // Inject a fake connected client & tool mapping
    (mgr as any).clients.set('slowsrv', {
      client: {
        callTool: (_params: any, _schema: any, opts: any) =>
          new Promise((_resolve, reject) => {
            opts?.signal?.addEventListener('abort', () => {
              const err = new Error('Aborted');
              err.name = 'AbortError';
              reject(err);
            });
          }),
      },
      transport: {},
    });
    (mgr as any).toolMappings.set('mcp__slowsrv__hang', {
      serverName: 'slowsrv',
      originalName: 'hang',
      prefixedName: 'mcp__slowsrv__hang',
      openaiTool: { type: 'function', function: { name: 'mcp__slowsrv__hang', description: '', parameters: { type: 'object', properties: {} } } },
    });

    const ac = new AbortController();
    setTimeout(() => ac.abort(), 40);
    const t0 = Date.now();
    await expect((mgr as any).callTool('mcp__slowsrv__hang', {}, ac.signal)).rejects.toThrow(/abort/i);
    expect(Date.now() - t0).toBeLessThan(1000);
  });

  it('removes tool mappings on server removal / transport close', async () => {
    const mgr = new McpManager();
    (mgr as any).toolMappings.set('mcp__s1__t1', {
      serverName: 's1',
      originalName: 't1',
      prefixedName: 'mcp__s1__t1',
      openaiTool: { type: 'function', function: { name: 'mcp__s1__t1', description: '', parameters: { type: 'object', properties: {} } } },
    });
    (mgr as any).clearServerTools('s1');
    expect(mgr.getOpenAiTools().length).toBe(0);
    expect(mgr.isMcpTool('mcp__s1__t1')).toBe(false);
  });
});
