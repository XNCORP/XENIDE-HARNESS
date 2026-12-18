import { describe, it, expect } from 'vitest';
import * as http from 'http';
import { AIClient } from '../../electron/services/aiClient';

describe('H-10: Redirect key-leak prevention, single auth header, and stream timeouts', () => {
  it('blocks redirects so API key is never sent to redirect target, and sends only Authorization header', async () => {
    let targetReceivedHeaders: http.IncomingHttpHeaders | null = null;
    let sourceReceivedHeaders: http.IncomingHttpHeaders | null = null;

    const targetServer = http.createServer((req, res) => {
      targetReceivedHeaders = req.headers;
      res.writeHead(200, { 'Content-Type': 'text/event-stream' });
      res.end('data: [DONE]\n\n');
    });

    const sourceServer = http.createServer((req, res) => {
      sourceReceivedHeaders = req.headers;
      const targetPort = (targetServer.address() as any).port;
      res.writeHead(302, { Location: `http://127.0.0.1:${targetPort}/v1/chat/completions` });
      res.end();
    });

    await new Promise<void>((r) => targetServer.listen(0, '127.0.0.1', r));
    await new Promise<void>((r) => sourceServer.listen(0, '127.0.0.1', r));

    try {
      const sourcePort = (sourceServer.address() as any).port;
      await expect(
        AIClient.streamChat({
          baseUrl: `http://127.0.0.1:${sourcePort}/v1`,
          apiKey: 'super-secret-api-key',
          model: 'gpt-4o',
          messages: [{ role: 'user', content: 'hi' }],
          onDelta: () => {},
        })
      ).rejects.toThrow(/redirect/i);

      expect(targetReceivedHeaders).toBeNull();
      expect(sourceReceivedHeaders).not.toBeNull();
      expect((sourceReceivedHeaders as any)['authorization']).toBe('Bearer super-secret-api-key');
      expect((sourceReceivedHeaders as any)['x-api-key']).toBeUndefined();
    } finally {
      await new Promise<void>((r) => sourceServer.close(() => r()));
      await new Promise<void>((r) => targetServer.close(() => r()));
    }
  });

  it('fails with timeout error when server never sends response headers (connect/first-byte timeout)', async () => {
    const hangingServer = http.createServer((_req, _res) => {
      // Intentionally never respond
    });
    await new Promise<void>((r) => hangingServer.listen(0, '127.0.0.1', r));

    try {
      const port = (hangingServer.address() as any).port;
      await expect(
        AIClient.streamChat({
          baseUrl: `http://127.0.0.1:${port}/v1`,
          apiKey: 'test-key',
          model: 'gpt-4o',
          messages: [{ role: 'user', content: 'hi' }],
          connectTimeoutMs: 120,
          onDelta: () => {},
        } as any)
      ).rejects.toThrow(/timed out|timeout/i);
    } finally {
      await new Promise<void>((r) => hangingServer.close(() => r()));
    }
  });

  it('user AbortSignal cancels stalled connection immediately', async () => {
    const hangingServer = http.createServer((_req, _res) => {});
    await new Promise<void>((r) => hangingServer.listen(0, '127.0.0.1', r));

    try {
      const port = (hangingServer.address() as any).port;
      const ac = new AbortController();
      setTimeout(() => ac.abort(), 60);

      await expect(
        AIClient.streamChat({
          baseUrl: `http://127.0.0.1:${port}/v1`,
          apiKey: 'test-key',
          model: 'gpt-4o',
          messages: [{ role: 'user', content: 'hi' }],
          signal: ac.signal,
          onDelta: () => {},
        })
      ).rejects.toThrow(/abort/i);
    } finally {
      await new Promise<void>((r) => hangingServer.close(() => r()));
    }
  });
});
