// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Md Rashedul Islam

/**
 * Formats an elapsed duration in seconds into `Xs`, `Xm Ys`, or `Xh Ym Zs`.
 */
export function formatElapsed(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  if (s < 60) return `${s}s`;
  if (s < 3600) {
    const m = Math.floor(s / 60);
    const remS = s % 60;
    return `${m}m ${remS}s`;
  }
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const remS = s % 60;
  return `${h}h ${m}m ${remS}s`;
}
