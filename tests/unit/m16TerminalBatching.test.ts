import { describe, it, expect, vi } from 'vitest';
import { createTerminalOutputBatcher } from '../../electron/services/terminalBatcher';

describe('M-16 & R-08: Terminal output batching & consumer-ack flow control', () => {
  it('batches 1000 small chunks into <= 2 IPC sends within 16ms', async () => {
    vi.useFakeTimers();
    const sent: string[] = [];
    const batcher = createTerminalOutputBatcher({
      onFlush: (chunk) => sent.push(chunk),
      flushMs: 16,
      maxBatchChars: 65536,
    });

    for (let i = 0; i < 1000; i++) {
      batcher.push(`line-${i}\n`);
    }

    expect(sent.length).toBe(0);
    await vi.advanceTimersByTimeAsync(20);
    vi.useRealTimers();

    expect(sent.length).toBe(1);
    expect(sent[0]).toContain('line-0\n');
    expect(sent[0]).toContain('line-999\n');
  });

  it('flushes immediately when hitting 64KB batch cap and sums all bytes', async () => {
    vi.useFakeTimers();
    const sent: string[] = [];
    const batcher = createTerminalOutputBatcher({
      onFlush: (chunk) => sent.push(chunk),
      flushMs: 16,
      maxBatchChars: 65536,
      highWaterChars: 262144,
    });

    const big = 'A'.repeat(70000);
    batcher.push(big);
    expect(sent.length).toBe(1);
    batcher.push(big);
    batcher.push(big);
    expect(sent.length).toBe(3);

    batcher.flushNow();
    vi.useRealTimers();
    expect(sent.reduce((acc, s) => acc + s.length, 0)).toBe(210000);
  });

  it('R-08: pauses PTY when unacked flushed bytes exceed highWater (> maxBatch) and resumes only after consumer ack below lowWater', () => {
    let paused = 0;
    let resumed = 0;
    const sent: string[] = [];

    const batcher = createTerminalOutputBatcher({
      onFlush: (chunk) => sent.push(chunk),
      onPause: () => { paused++; },
      onResume: () => { resumed++; },
      flushMs: 16,
      maxBatchChars: 65_536,
      highWaterChars: 262_144,
      lowWaterChars: 65_536,
    });

    // Push 5 x 60KB = 300KB without consumer ack -> flushes reach unacked >= 262144 -> pauses!
    const chunk = 'B'.repeat(60_000);
    for (let i = 0; i < 5; i++) {
      batcher.push(chunk);
    }
    batcher.flushNow();

    expect(paused).toBe(1);
    expect(resumed).toBe(0);

    // Ack 150KB -> unacked = 150KB (> lowWater 65536) -> still paused
    batcher.ack(150_000);
    expect(resumed).toBe(0);

    // Ack remaining 150KB -> unacked = 0 (<= lowWater) -> resumes!
    batcher.ack(150_000);
    expect(resumed).toBe(1);
  });
});
