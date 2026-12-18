// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Md Rashedul Islam

import * as fs from 'fs';
import * as path from 'path';
import * as crypto from 'crypto';

export interface CheckpointManifest {
  taskId: string;
  goal: string;
  timestamp: number;
  snapshotFiles: string[]; // relative paths of files modified
  createdFiles: string[];  // relative paths of newly created files
  postEditHashes?: Record<string, string>; // SHA-256 hashes recorded after agent edits
  skippedLargeFiles?: string[]; // files > 10MB skipped from snapshot
}

export class CheckpointManager {
  private baseDir: string;

  public readonly userDataPath: string;

  constructor(userDataPath: string) {
    this.userDataPath = userDataPath;
    this.baseDir = path.join(userDataPath, 'checkpoints');
    if (!fs.existsSync(this.baseDir)) {
      fs.mkdirSync(this.baseDir, { recursive: true });
    }
  }

  public getWorkspaceHash(workspaceRoot: string): string {
    return crypto.createHash('sha256').update(workspaceRoot.toLowerCase()).digest('hex').slice(0, 16);
  }

  private getWorkspaceDir(workspaceRoot: string): string {
    const hash = this.getWorkspaceHash(workspaceRoot);
    const dir = path.join(this.baseDir, hash);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    return dir;
  }

  public getTaskDir(workspaceRoot: string, taskId: string): string {
    return path.join(this.getWorkspaceDir(workspaceRoot), taskId);
  }

  public initCheckpoint(workspaceRoot: string, taskId: string, goal: string): string {
    const taskDir = this.getTaskDir(workspaceRoot, taskId);
    const snapDir = path.join(taskDir, 'snapshot');
    if (!fs.existsSync(snapDir)) {
      fs.mkdirSync(snapDir, { recursive: true });
    }
    const manifest: CheckpointManifest = {
      taskId,
      goal,
      timestamp: Date.now(),
      snapshotFiles: [],
      createdFiles: [],
    };
    fs.writeFileSync(path.join(taskDir, 'manifest.json'), JSON.stringify(manifest, null, 2), 'utf8');
    this.pruneOldCheckpoints(workspaceRoot, 10);
    this.pruneStaleWorkspaceCheckpoints();
    return taskDir;
  }

  public snapshotFileBeforeModify(workspaceRoot: string, taskId: string, relPath: string): void {
    const taskDir = this.getTaskDir(workspaceRoot, taskId);
    const manifestPath = path.join(taskDir, 'manifest.json');
    if (!fs.existsSync(manifestPath)) return;

    const fullSource = path.resolve(workspaceRoot, relPath);
    const relCheck = path.relative(workspaceRoot, fullSource);
    if (relCheck.startsWith('..') || path.isAbsolute(relCheck)) return;

    const manifest: CheckpointManifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));

    if (fs.existsSync(fullSource)) {
      // Existing file: snapshot only if not already snapshotted and not originally created during this task
      if (!manifest.createdFiles.includes(relPath) && !manifest.snapshotFiles.includes(relPath)) {
        const MAX_SNAPSHOT_BYTES = 10 * 1024 * 1024;
        try {
          const st = fs.statSync(fullSource);
          if (st.size > MAX_SNAPSHOT_BYTES) {
            manifest.skippedLargeFiles = manifest.skippedLargeFiles || [];
            if (!manifest.skippedLargeFiles.includes(relPath)) {
              manifest.skippedLargeFiles.push(relPath);
              fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2), 'utf8');
            }
            return;
          }
        } catch {}
        const dest = path.join(taskDir, 'snapshot', relPath);
        const destDir = path.dirname(dest);
        if (!fs.existsSync(destDir)) fs.mkdirSync(destDir, { recursive: true });
        fs.copyFileSync(fullSource, dest);
        manifest.snapshotFiles.push(relPath);
        fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2), 'utf8');
      }
    } else {
      // Non-existent: will be created
      if (!manifest.createdFiles.includes(relPath) && !manifest.snapshotFiles.includes(relPath)) {
        manifest.createdFiles.push(relPath);
        fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2), 'utf8');
      }
    }
  }

  public recordPostEditHash(workspaceRoot: string, taskId: string, relPath: string): void {
    const taskDir = this.getTaskDir(workspaceRoot, taskId);
    const manifestPath = path.join(taskDir, 'manifest.json');
    if (!fs.existsSync(manifestPath)) return;
    const fullSource = path.resolve(workspaceRoot, relPath);
    const relCheck = path.relative(workspaceRoot, fullSource);
    if (relCheck.startsWith('..') || path.isAbsolute(relCheck)) return;
    try {
      const manifest: CheckpointManifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
      manifest.postEditHashes = manifest.postEditHashes || {};
      if (fs.existsSync(fullSource)) {
        manifest.postEditHashes[relPath] = crypto.createHash('sha256').update(fs.readFileSync(fullSource)).digest('hex');
        fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2), 'utf8');
      }
    } catch {}
  }

  public undoLastTask(
    workspaceRoot: string,
    options?: { force?: boolean }
  ): { success: boolean; message: string; restored: string[]; deleted: string[]; needsConfirmation?: boolean; modifiedSinceTask?: string[] } {
    const wsDir = this.getWorkspaceDir(workspaceRoot);
    const entries = fs.readdirSync(wsDir, { withFileTypes: true })
      .filter((e) => e.isDirectory())
      .map((e) => {
        const manPath = path.join(wsDir, e.name, 'manifest.json');
        let ts = 0;
        if (fs.existsSync(manPath)) {
          try {
            ts = JSON.parse(fs.readFileSync(manPath, 'utf8')).timestamp;
          } catch {}
        }
        return { name: e.name, ts, dir: path.join(wsDir, e.name) };
      })
      .sort((a, b) => b.ts - a.ts);

    if (entries.length === 0) {
      return { success: false, message: 'No checkpoints found for this workspace.', restored: [], deleted: [] };
    }

    const latest = entries[0];
    const manPath = path.join(latest.dir, 'manifest.json');
    if (!fs.existsSync(manPath)) {
      return { success: false, message: 'Latest checkpoint manifest is missing.', restored: [], deleted: [] };
    }

    const manifest: CheckpointManifest = JSON.parse(fs.readFileSync(manPath, 'utf8'));
    const restored: string[] = [];
    const deleted: string[] = [];

    // Check if user modified any tracked files after the agent task finished
    if (!options?.force && manifest.postEditHashes) {
      const modifiedSinceTask: string[] = [];
      for (const [rel, expectedHash] of Object.entries(manifest.postEditHashes)) {
        const targetDest = path.resolve(workspaceRoot, rel);
        const relCheck = path.relative(workspaceRoot, targetDest);
        if (relCheck.startsWith('..') || path.isAbsolute(relCheck)) continue;
        if (fs.existsSync(targetDest)) {
          try {
            const actualHash = crypto.createHash('sha256').update(fs.readFileSync(targetDest)).digest('hex');
            if (actualHash !== expectedHash) {
              modifiedSinceTask.push(rel);
            }
          } catch {}
        }
      }
      if (modifiedSinceTask.length > 0) {
        return {
          success: false,
          needsConfirmation: true,
          modifiedSinceTask,
          message: `The following file(s) were edited after the agent task finished: ${modifiedSinceTask.join(', ')}. Overwrite your changes?`,
          restored: [],
          deleted: [],
        };
      }
    }

    // Restore snapshotted files
    for (const rel of manifest.snapshotFiles) {
      const snapSrc = path.join(latest.dir, 'snapshot', rel);
      const targetDest = path.resolve(workspaceRoot, rel);
      // Guard against boundary escape
      const relCheck = path.relative(workspaceRoot, targetDest);
      if (relCheck.startsWith('..') || path.isAbsolute(relCheck)) continue;

      if (fs.existsSync(snapSrc)) {
        const destDir = path.dirname(targetDest);
        if (!fs.existsSync(destDir)) fs.mkdirSync(destDir, { recursive: true });
        fs.copyFileSync(snapSrc, targetDest);
        restored.push(rel);
      }
    }

    // Delete created files
    for (const rel of manifest.createdFiles) {
      const targetDest = path.resolve(workspaceRoot, rel);
      const relCheck = path.relative(workspaceRoot, targetDest);
      if (relCheck.startsWith('..') || path.isAbsolute(relCheck)) continue;

      if (fs.existsSync(targetDest)) {
        fs.unlinkSync(targetDest);
        deleted.push(rel);
      }
    }

    // Remove the checkpoint dir
    try {
      fs.rmSync(latest.dir, { recursive: true, force: true });
    } catch {}

    return {
      success: true,
      message: `Undid task "${manifest.goal}". Restored ${restored.length} files, deleted ${deleted.length} created files.`,
      restored,
      deleted,
    };
  }

  public pruneOldCheckpoints(workspaceRoot: string, keepCount = 10): void {
    const wsDir = this.getWorkspaceDir(workspaceRoot);
    const entries = fs.readdirSync(wsDir, { withFileTypes: true })
      .filter((e) => e.isDirectory())
      .map((e) => {
        const manPath = path.join(wsDir, e.name, 'manifest.json');
        let ts = 0;
        if (fs.existsSync(manPath)) {
          try {
            ts = JSON.parse(fs.readFileSync(manPath, 'utf8')).timestamp;
          } catch {}
        }
        return { name: e.name, ts, dir: path.join(wsDir, e.name) };
      })
      .sort((a, b) => b.ts - a.ts);

    if (entries.length > keepCount) {
      const toRemove = entries.slice(keepCount);
      for (const item of toRemove) {
        try {
          fs.rmSync(item.dir, { recursive: true, force: true });
        } catch {}
      }
    }
  }

  public pruneStaleWorkspaceCheckpoints(keepWorkspaces = 10, maxAgeMs = 30 * 24 * 60 * 60 * 1000): void {
    try {
      if (!fs.existsSync(this.baseDir)) return;
      const now = Date.now();
      const wsDirs = fs.readdirSync(this.baseDir, { withFileTypes: true })
        .filter((e) => e.isDirectory())
        .map((e) => {
          const dir = path.join(this.baseDir, e.name);
          let mtimeMs = 0;
          try {
            mtimeMs = fs.statSync(dir).mtimeMs;
          } catch {}
          return { dir, mtimeMs };
        })
        .sort((a, b) => b.mtimeMs - a.mtimeMs);

      for (let i = 0; i < wsDirs.length; i++) {
        const entry = wsDirs[i];
        if (i >= keepWorkspaces || (entry.mtimeMs > 0 && now - entry.mtimeMs > maxAgeMs)) {
          try {
            fs.rmSync(entry.dir, { recursive: true, force: true });
          } catch {}
        }
      }
    } catch {}
  }
}
