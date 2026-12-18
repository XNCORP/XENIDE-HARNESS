import { describe, it, expect, vi, afterEach } from 'vitest';
import * as http from 'http';
import { safeWebFetch, stripHtmlLinear } from '../../electron/services/netGuard';

describe('H-11: netGuard body timeout, linear HTML strip, abort signal, multi-address fallback', () => {
  const origFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = origFetch;
    vi.restoreAllMocks();
  });

  it('strips 1MB of repeated unclosed <script> tags in linear time (< 300ms)', () => {
    const evilHtml = '<script>'.repeat(120_000) + '<p>Safe content</p>';
    const t0 = performance.now();
    const out = stripHtmlLinear(evilHtml);
    const elapsed = performance.now() - t0;
    expect(elapsed).toBeLessThan(300);
    expect(typeof out).toBe('string');
  });

  it('aborts stalled response body when total timeoutMs expires', async () => {
    globalThis.fetch = vi.fn().mockImplementation((_url: string, init: any) => {
      const stream = new ReadableStream({
        start(controller) {
          controller.enqueue(new TextEncoder().encode('hello '));
          init?.signal?.addEventListener('abort', () => {
            try { controller.error(new DOMException('Aborted', 'AbortError')); } catch {}
          });
        },
      });
      return Promise.resolve(new Response(stream, {
        status: 200,
        headers: { 'content-type': 'text/plain' },
      }));
    }) as any;

    await expect(
      safeWebFetch('https://example.com/slow', {
        timeoutMs: 150,
        lookupFn: (async () => [{ address: '93.184.216.34', family: 4 }]) as any,
      })
    ).rejects.toThrow(/abort|timed out|timeout/i);
  });

  it('aborts immediately when external AbortSignal fires', async () => {
    globalThis.fetch = vi.fn().mockImplementation((_url: string, init: any) => {
      return new Promise((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => {
          const err = new Error('Aborted');
          err.name = 'AbortError';
          reject(err);
        });
      });
    }) as any;

    const ac = new AbortController();
    setTimeout(() => ac.abort(), 50);

    await expect(
      safeWebFetch('https://example.com/test', {
        signal: ac.signal,
        lookupFn: (async () => [{ address: '93.184.216.34', family: 4 }]) as any,
      } as any)
    ).rejects.toThrow(/abort/i);
  });

  it('falls back to second validated IP address when first address (e.g. IPv6) fails to connect', async () => {
    let fetchAttempt = 0;
    globalThis.fetch = vi.fn().mockImplementation(async () => {
      fetchAttempt++;
      if (fetchAttempt === 1) {
        const err: any = new Error('connect ENETUNREACH 2001:db8::1:443');
        err.code = 'ENETUNREACH';
        throw err;
      }
      return new Response('<p>Fallback IPv4 OK</p>', {
        status: 200,
        headers: { 'content-type': 'text/html' },
      });
    }) as any;

    const result = await safeWebFetch('https://example.com/fallback', {
      lookupFn: (async () => [
        { address: '2606:2800:220:1:248:1893:25c8:1946', family: 6 },
        { address: '93.184.216.34', family: 4 },
      ]) as any,
    });

    expect(fetchAttempt).toBe(2);
    expect(result).toContain('Fallback IPv4 OK');
  });
});
