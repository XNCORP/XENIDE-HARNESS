// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Md Rashedul Islam

import * as fs from 'fs';
import * as path from 'path';
import * as crypto from 'crypto';

export function cleanupStaleTmpFiles(dir: string): void {
  try {
    if (!fs.existsSync(dir)) return;
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    for (const entry of entries) {
      if (entry.isFile() && entry.name.endsWith('.tmp')) {
        try {
          fs.unlinkSync(path.join(dir, entry.name));
        } catch {}
      }
    }
  } catch {}
}

export async function atomicWriteWithBackup(
  filePath: string,
  content: string,
  keepBackup: boolean = false
): Promise<void> {
  const dir = path.dirname(filePath);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }

  if (keepBackup && fs.existsSync(filePath)) {
    try {
      await fs.promises.copyFile(filePath, `${filePath}.bak`);
    } catch {}
  }

  const tmpPath = path.join(dir, `${path.basename(filePath)}.${crypto.randomUUID()}.tmp`);
  await fs.promises.writeFile(tmpPath, content, 'utf8');

  let lastError: any = null;
  const maxRetries = 3;
  let delayMs = 50;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      await fs.promises.rename(tmpPath, filePath);
      return;
    } catch (err: any) {
      lastError = err;
      if (attempt < maxRetries && (err.code === 'EPERM' || err.code === 'EBUSY')) {
        await new Promise((r) => setTimeout(r, delayMs));
        delayMs *= 2;
        continue;
      }
      break;
    }
  }

  try {
    if (fs.existsSync(tmpPath)) {
      await fs.promises.unlink(tmpPath);
    }
  } catch {}

  throw lastError;
}

const MAX_CORRUPT_BACKUPS_PER_FILE = 3;

export async function preserveCorruptAndReadBackup<T>(filePath: string): Promise<T | null> {
  try {
    if (fs.existsSync(filePath)) {
      const corruptPath = `${filePath}.corrupt.${Date.now()}`;
      await fs.promises.copyFile(filePath, corruptPath);
      console.warn(`[Storage] Preserved corrupt file at ${corruptPath}`);

      const dir = path.dirname(filePath);
      const prefix = `${path.basename(filePath)}.corrupt.`;
      const entries = await fs.promises.readdir(dir);
      const corruptFiles = entries
        .filter((name) => name.startsWith(prefix))
        .sort((a, b) => b.localeCompare(a));
      for (const stale of corruptFiles.slice(MAX_CORRUPT_BACKUPS_PER_FILE)) {
        try {
          await fs.promises.unlink(path.join(dir, stale));
        } catch {}
      }
    }
  } catch {}

  const bakPath = `${filePath}.bak`;
  if (fs.existsSync(bakPath)) {
    try {
      const rawBak = await fs.promises.readFile(bakPath, 'utf8');
      const parsed = JSON.parse(rawBak) as T;
      console.warn(`[Storage] Recovered from backup ${bakPath}`);
      return parsed;
    } catch {}
  }
  return null;
}
