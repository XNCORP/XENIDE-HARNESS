// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Md Rashedul Islam

import * as fs from 'fs';
import * as path from 'path';

function copyDirMergeMissing(srcDir: string, destDir: string): void {
  fs.mkdirSync(destDir, { recursive: true });
  const entries = fs.readdirSync(srcDir, { withFileTypes: true });
  for (const entry of entries) {
    const srcPath = path.join(srcDir, entry.name);
    const destPath = path.join(destDir, entry.name);
    if (entry.isDirectory()) {
      copyDirMergeMissing(srcPath, destPath);
    } else if (entry.isFile() && !fs.existsSync(destPath)) {
      fs.copyFileSync(srcPath, destPath);
    }
  }
}

/**
 * Migrate legacy userData (X-CODE / Xlaude) into XENIDE userData on first launch
 * so existing configs, DPAPI-encrypted secrets, trusted workspaces, and history are preserved.
 */
export function migrateLegacyUserDataIfNeeded(
  targetUserDataDir: string,
  appDataRoot: string,
  legacyNames: string[] = ['X-CODE', 'Xlaude']
): string | null {
  try {
    const targetConfig = path.join(targetUserDataDir, 'xlaude_config.json');
    if (fs.existsSync(targetConfig)) {
      return null;
    }

    for (const legacyName of legacyNames) {
      const legacyDir = path.join(appDataRoot, legacyName);
      if (path.resolve(legacyDir).toLowerCase() === path.resolve(targetUserDataDir).toLowerCase()) {
        continue;
      }
      if (!fs.existsSync(legacyDir)) continue;
      const legacyConfig = path.join(legacyDir, 'xlaude_config.json');
      const legacyTrusted = path.join(legacyDir, 'trusted_workspaces.json');
      if (!fs.existsSync(legacyConfig) && !fs.existsSync(legacyTrusted)) {
        continue;
      }
      copyDirMergeMissing(legacyDir, targetUserDataDir);
      return legacyDir;
    }
  } catch (err) {
    console.warn('Legacy userData migration failed:', err);
  }
  return null;
}
