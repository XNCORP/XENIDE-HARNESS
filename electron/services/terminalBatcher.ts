// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Md Rashedul Islam

export interface TerminalBatcherOptions {
  onFlush: (chunk: string) => void;
  onPause?: () => void;
  onResume?: () => void;
  flushMs?: number;
  maxBatchChars?: number;
  highWaterChars?: number;
  lowWaterChars?: number;
}

export function createTerminalOutputBatcher(opts: TerminalBatcherOptions) {
  const flushMs = opts.flushMs ?? 16;
  const maxBatchChars = opts.maxBatchChars ?? 65536;
  const highWaterChars = opts.highWaterChars ?? 262144;
  const lowWaterChars = opts.lowWaterChars ?? Math.min(65536, Math.floor(highWaterChars / 4));
  let buffer: string[] = [];
  let bufferedChars = 0;
  let unackedChars = 0;
  let timer: NodeJS.Timeout | null = null;
  let isPaused = false;

  const checkWatermark = () => {
    const pending = bufferedChars + unackedChars;
    if (!isPaused && pending >= highWaterChars) {
      isPaused = true;
      opts.onPause?.();
    } else if (isPaused && pending <= lowWaterChars) {
      isPaused = false;
      opts.onResume?.();
    }
  };

  const flushNow = () => {
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
    if (bufferedChars === 0) return;
    const payload = buffer.length === 1 ? buffer[0] : buffer.join('');
    buffer = [];
    bufferedChars = 0;
    unackedChars += payload.length;
    opts.onFlush(payload);
    checkWatermark();
  };

  const push = (chunk: string) => {
    if (!chunk) return;
    buffer.push(chunk);
    bufferedChars += chunk.length;

    checkWatermark();

    if (bufferedChars >= maxBatchChars) {
      flushNow();
      return;
    }

    if (!timer) {
      timer = setTimeout(flushNow, flushMs);
    }
  };

  const ack = (bytes: number) => {
    if (!Number.isFinite(bytes) || bytes <= 0) return;
    unackedChars = Math.max(0, unackedChars - bytes);
    checkWatermark();
  };

  const dispose = () => {
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
    buffer = [];
    bufferedChars = 0;
    unackedChars = 0;
    if (isPaused) {
      isPaused = false;
      opts.onResume?.();
    }
  };

  return { push, flushNow, ack, dispose };
}
