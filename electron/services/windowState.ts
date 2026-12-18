// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Md Rashedul Islam

import * as fs from 'fs';
import * as path from 'path';

export interface WindowBoundsState {
  width: number;
  height: number;
  x?: number;
  y?: number;
  isMaximized?: boolean;
}

const DEFAULT_BOUNDS: WindowBoundsState = { width: 1280, height: 850 };

export function clampWindowState(
  raw: Partial<WindowBoundsState> | null | undefined,
  workAreas: Array<{ x: number; y: number; width: number; height: number }>
): WindowBoundsState {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_BOUNDS };
  const width = typeof raw.width === 'number' && Number.isFinite(raw.width) ? Math.max(900, Math.min(3840, Math.round(raw.width))) : DEFAULT_BOUNDS.width;
  const height = typeof raw.height === 'number' && Number.isFinite(raw.height) ? Math.max(600, Math.min(2160, Math.round(raw.height))) : DEFAULT_BOUNDS.height;
  const isMaximized = Boolean(raw.isMaximized);

  if (typeof raw.x === 'number' && Number.isFinite(raw.x) && typeof raw.y === 'number' && Number.isFinite(raw.y)) {
    const x = Math.round(raw.x);
    const y = Math.round(raw.y);
    const visible = workAreas.some(
      (wa) => x + 80 > wa.x && x < wa.x + wa.width - 80 && y + 40 > wa.y && y < wa.y + wa.height - 40
    );
    if (visible) {
      return { width, height, x, y, isMaximized };
    }
  }
  return { width, height, isMaximized };
}

export function loadWindowState(
  userDataDir: string,
  workAreas: Array<{ x: number; y: number; width: number; height: number }>
): WindowBoundsState {
  try {
    const file = path.join(userDataDir, 'window-state.json');
    if (!fs.existsSync(file)) return { ...DEFAULT_BOUNDS };
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
    return clampWindowState(parsed, workAreas);
  } catch {
    return { ...DEFAULT_BOUNDS };
  }
}

export function saveWindowState(userDataDir: string, state: WindowBoundsState): void {
  try {
    fs.mkdirSync(userDataDir, { recursive: true });
    const file = path.join(userDataDir, 'window-state.json');
    const tmp = `${file}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(state, null, 2), 'utf8');
    fs.renameSync(tmp, file);
  } catch {
    // Best-effort window geometry persistence
  }
}
