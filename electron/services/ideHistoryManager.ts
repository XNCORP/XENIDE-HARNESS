// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Md Rashedul Islam

import { app } from 'electron';
import * as fs from 'fs';
import * as path from 'path';
import * as crypto from 'crypto';
import { IdeProjectHistory, IdeProjectSummary, TodoItem, FileDiffItem } from '../types';
import { atomicWriteWithBackup, cleanupStaleTmpFiles, preserveCorruptAndReadBackup } from './storageUtils';

const MAX_IDE_HISTORY_SIZE_BYTES = 50 * 1024 * 1024; // 50 MB
const PROJECT_ID_REGEX = /^[a-zA-Z0-9_-]{8,64}$/;

export class IdeHistoryManager {
  private ideDir: string;
  private defaultIdeDir: string;
  private indexPath: string;
  private indexLock: Promise<void> = Promise.resolve();
  private historyCache = new Map<string, IdeProjectHistory>();
  private static readonly MAX_CACHE_ENTRIES = 8;

  private setCache(projectId: string, history: IdeProjectHistory): void {
    if (this.historyCache.has(projectId)) {
      this.historyCache.delete(projectId);
    } else if (this.historyCache.size >= IdeHistoryManager.MAX_CACHE_ENTRIES) {
      const oldestKey = this.historyCache.keys().next().value;
      if (oldestKey !== undefined) this.historyCache.delete(oldestKey);
    }
    this.historyCache.set(projectId, history);
  }

  private runWithIndexLock<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.indexLock.then(fn, fn);
    this.indexLock = run.then(() => undefined, () => undefined);
    return run;
  }

  constructor(customUserDataPath?: string, customIdePath?: string) {
    const baseDir = customUserDataPath || (app && app.getPath ? app.getPath('userData') : process.env.XLAUDE_USER_DATA_DIR || process.cwd());
    this.defaultIdeDir = path.join(baseDir, 'ide-history');
    this.ideDir = customIdePath && customIdePath.trim() ? path.resolve(customIdePath.trim()) : this.defaultIdeDir;
    this.indexPath = path.join(this.ideDir, 'index.json');
    this.ensureDir();
  }

  private ensureDir(): void {
    if (!fs.existsSync(this.ideDir)) {
      fs.mkdirSync(this.ideDir, { recursive: true });
    }
    cleanupStaleTmpFiles(this.ideDir);
  }

  public getStoragePath(): string {
    return this.ideDir;
  }

  public getDefaultStoragePath(): string {
    return this.defaultIdeDir;
  }

  public getProjectId(workspacePath: string): string {
    if (!workspacePath || typeof workspacePath !== 'string') {
      throw new Error('Invalid workspacePath');
    }
    let normalized = workspacePath;
    try {
      normalized = fs.realpathSync.native(workspacePath);
    } catch {
      normalized = path.resolve(workspacePath);
    }
    const clean = normalized.toLowerCase().replace(/\\/g, '/');
    return crypto.createHash('sha256').update(clean).digest('hex').slice(0, 16);
  }

  public getProjectName(workspacePath: string): string {
    const base = path.basename(workspacePath);
    return base || workspacePath || 'Untitled Project';
  }

  private getHistoryPath(projectId: string): string {
    if (!PROJECT_ID_REGEX.test(projectId)) {
      throw new Error(`Invalid projectId format: '${projectId}'`);
    }
    return path.join(this.ideDir, `${projectId}.json`);
  }

  public async atomicWriteFile(filePath: string, content: string, keepBackup = false): Promise<void> {
    return atomicWriteWithBackup(filePath, content, keepBackup);
  }

  public async rebuildIndex(): Promise<IdeProjectSummary[]> {
    this.ensureDir();
    const files = await fs.promises.readdir(this.ideDir);
    const summaries: IdeProjectSummary[] = [];

    for (const file of files) {
      if (!file.endsWith('.json') || file === 'index.json' || file.includes('.tmp')) {
        continue;
      }

      const id = file.slice(0, -5);
      if (!PROJECT_ID_REGEX.test(id)) continue;

      const fullPath = path.join(this.ideDir, file);
      try {
        const stats = await fs.promises.stat(fullPath);
        if (stats.size > MAX_IDE_HISTORY_SIZE_BYTES) continue;

        const content = await fs.promises.readFile(fullPath, 'utf8');
        const parsed = JSON.parse(content) as IdeProjectHistory;

        summaries.push({
          projectId: parsed.projectId || id,
          projectPath: parsed.projectPath || '',
          projectName: parsed.projectName || path.basename(parsed.projectPath || '') || 'Untitled Project',
          createdAt: typeof parsed.createdAt === 'number' ? parsed.createdAt : stats.birthtimeMs || Date.now(),
          updatedAt: typeof parsed.updatedAt === 'number' ? parsed.updatedAt : stats.mtimeMs || Date.now(),
          taskCount: Array.isArray(parsed.logs) ? parsed.logs.length : 0,
          todoCount: Array.isArray(parsed.todos) ? parsed.todos.length : 0,
        });
      } catch (err) {
        console.warn(`IdeHistoryManager: skipping unreadable history file '${file}':`, err);
      }
    }

    summaries.sort((a, b) => b.updatedAt - a.updatedAt);

    try {
      await this.atomicWriteFile(this.indexPath, JSON.stringify(summaries, null, 2));
    } catch (saveErr) {
      console.error('IdeHistoryManager: failed to write rebuilt index.json:', saveErr);
    }

    return summaries;
  }

  public async listProjects(): Promise<IdeProjectSummary[]> {
    this.ensureDir();
    if (!fs.existsSync(this.indexPath)) {
      return this.rebuildIndex();
    }

    try {
      const stats = await fs.promises.stat(this.indexPath);
      if (stats.size > MAX_IDE_HISTORY_SIZE_BYTES) {
        return this.rebuildIndex();
      }
      const raw = await fs.promises.readFile(this.indexPath, 'utf8');
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return parsed;
      }
      return this.rebuildIndex();
    } catch {
      return this.rebuildIndex();
    }
  }

  public async getHistory(workspacePath: string): Promise<IdeProjectHistory | null> {
    if (!workspacePath) return null;
    const projectId = this.getProjectId(workspacePath);
    const filePath = this.getHistoryPath(projectId);

    if (!fs.existsSync(filePath)) {
      return null;
    }

    try {
      const stats = await fs.promises.stat(filePath);
      if (stats.size > MAX_IDE_HISTORY_SIZE_BYTES) {
        throw new Error(`Project history exceeds 50MB limit (${stats.size} bytes)`);
      }
      const raw = await fs.promises.readFile(filePath, 'utf8');
      const parsed = JSON.parse(raw) as IdeProjectHistory;
      const normalized: IdeProjectHistory = {
        projectId: parsed.projectId || projectId,
        projectPath: parsed.projectPath || workspacePath,
        projectName: parsed.projectName || this.getProjectName(workspacePath),
        createdAt: parsed.createdAt || Date.now(),
        updatedAt: parsed.updatedAt || Date.now(),
        logs: Array.isArray(parsed.logs) ? parsed.logs : [],
        todos: Array.isArray(parsed.todos) ? parsed.todos : [],
        finalStatus: parsed.finalStatus !== undefined ? parsed.finalStatus : null,
        diffs: Array.isArray(parsed.diffs) ? parsed.diffs : [],
        sessionMessages: Array.isArray(parsed.sessionMessages) ? parsed.sessionMessages : [],
        prompts: Array.isArray(parsed.prompts) ? parsed.prompts : [],
      };
      this.setCache(projectId, normalized);
      return normalized;
    } catch (err) {
      console.error(`IdeHistoryManager: failed to read history for '${workspacePath}':`, err);
      const recovered = await preserveCorruptAndReadBackup<IdeProjectHistory>(filePath);
      if (recovered) {
        this.setCache(projectId, recovered);
        return recovered;
      }
      return null;
    }
  }

  public async saveHistory(workspacePath: string, data: Partial<IdeProjectHistory>): Promise<boolean> {
    if (!workspacePath) return false;
    return this.runWithIndexLock(async () => {
      const projectId = this.getProjectId(workspacePath);
      const filePath = this.getHistoryPath(projectId);
      const projectName = this.getProjectName(workspacePath);

      const now = Date.now();
      const existing = this.historyCache.get(projectId) || (await this.getHistory(workspacePath)) || {
        projectId,
        projectPath: workspacePath,
        projectName,
        createdAt: now,
        updatedAt: now,
        logs: [],
        todos: [],
        finalStatus: null,
        diffs: [],
        sessionMessages: [],
        prompts: [],
      };

      const updated: IdeProjectHistory = {
        projectId,
        projectPath: workspacePath,
        projectName: existing.projectName || projectName,
        createdAt: existing.createdAt || now,
        updatedAt: now,
        logs: data.logs !== undefined ? data.logs : existing.logs,
        todos: data.todos !== undefined ? data.todos : existing.todos,
        finalStatus: data.finalStatus !== undefined ? data.finalStatus : existing.finalStatus,
        diffs: data.diffs !== undefined ? data.diffs : existing.diffs,
        sessionMessages: data.sessionMessages !== undefined ? data.sessionMessages : existing.sessionMessages,
        prompts: data.prompts !== undefined ? data.prompts : existing.prompts,
      };

      const jsonString = JSON.stringify(updated);
      const sizeBytes = Buffer.byteLength(jsonString, 'utf8');
      if (sizeBytes > MAX_IDE_HISTORY_SIZE_BYTES) {
        throw new Error(`Project history exceeds 50MB limit (${sizeBytes} bytes)`);
      }

      await this.atomicWriteFile(filePath, jsonString, true);
      this.setCache(projectId, updated);

      // Update index
      try {
        const index = await this.listProjects();
        const existingIdx = index.findIndex((p) => p.projectId === projectId);
        const summary: IdeProjectSummary = {
          projectId,
          projectPath: workspacePath,
          projectName: updated.projectName,
          createdAt: updated.createdAt,
          updatedAt: updated.updatedAt,
          taskCount: updated.logs.length,
          todoCount: updated.todos.length,
        };

        if (existingIdx !== -1) {
          index[existingIdx] = summary;
        } else {
          index.unshift(summary);
        }

        index.sort((a, b) => b.updatedAt - a.updatedAt);
        await this.atomicWriteFile(this.indexPath, JSON.stringify(index, null, 2));
      } catch (idxErr) {
        console.warn('IdeHistoryManager: error updating index on save, scheduling rebuild:', idxErr);
        await this.rebuildIndex();
      }

      return true;
    });
  }

  public async saveSessionMessages(
    workspacePath: string,
    sessionMessages: any[],
    todos?: TodoItem[],
    diffs?: FileDiffItem[],
    finalStatus?: string,
  ): Promise<boolean> {
    return this.saveHistory(workspacePath, {
      sessionMessages,
      ...(todos !== undefined ? { todos } : {}),
      ...(diffs !== undefined ? { diffs } : {}),
      ...(finalStatus !== undefined ? { finalStatus } : {}),
    });
  }

  public async clearSessionMessages(workspacePath: string): Promise<boolean> {
    return this.saveHistory(workspacePath, {
      sessionMessages: [],
    });
  }

  public async clearHistory(workspacePath: string): Promise<boolean> {
    if (!workspacePath) return false;
    return this.runWithIndexLock(async () => {
      const projectId = this.getProjectId(workspacePath);
      const filePath = this.getHistoryPath(projectId);

      if (fs.existsSync(filePath)) {
        await fs.promises.unlink(filePath);
      }
      this.historyCache.delete(projectId);

      try {
        let index = await this.listProjects();
        index = index.filter((p) => p.projectId !== projectId);
        await this.atomicWriteFile(this.indexPath, JSON.stringify(index, null, 2));
      } catch {
        await this.rebuildIndex();
      }

      return true;
    });
  }

  public async setStoragePath(newPath: string, migrate: boolean): Promise<{ success: boolean; count?: number; error?: string }> {
    const targetDir = path.resolve(newPath.trim());
    if (!targetDir) {
      return { success: false, error: 'Invalid storage path' };
    }

    try {
      if (!fs.existsSync(targetDir)) {
        fs.mkdirSync(targetDir, { recursive: true });
      }
      const testFile = path.join(targetDir, `.write_test_${Date.now()}.tmp`);
      fs.writeFileSync(testFile, 'ok', 'utf8');
      fs.unlinkSync(testFile);
    } catch (err: any) {
      return { success: false, error: `Directory is not accessible or writable: ${err.message}` };
    }

    let migratedCount = 0;
    const oldDir = this.ideDir;
    if (migrate && fs.existsSync(oldDir) && path.resolve(oldDir) !== targetDir) {
      try {
        const files = await fs.promises.readdir(oldDir);
        for (const file of files) {
          if (file.endsWith('.json') && !file.includes('.tmp')) {
            const src = path.join(oldDir, file);
            const dst = path.join(targetDir, file);
            let shouldCopy = true;
            if (fs.existsSync(dst)) {
              try {
                const srcData = JSON.parse(fs.readFileSync(src, 'utf8'));
                const dstData = JSON.parse(fs.readFileSync(dst, 'utf8'));
                const srcTime = Number(srcData?.updatedAt || fs.statSync(src).mtimeMs || 0);
                const dstTime = Number(dstData?.updatedAt || fs.statSync(dst).mtimeMs || 0);
                if (dstTime >= srcTime) shouldCopy = false;
              } catch {}
            }
            if (shouldCopy) {
              await fs.promises.copyFile(src, dst);
              migratedCount++;
            }
          }
        }
      } catch (copyErr: any) {
        return { success: false, error: `Failed to migrate existing IDE histories: ${copyErr.message}` };
      }
    }

    this.ideDir = targetDir;
    this.indexPath = path.join(this.ideDir, 'index.json');
    this.historyCache.clear();
    this.ensureDir();
    await this.rebuildIndex();
    return { success: true, count: migratedCount };
  }

  public async restoreDefaultPath(migrate: boolean): Promise<{ success: boolean; count?: number; error?: string }> {
    return this.setStoragePath(this.defaultIdeDir, migrate);
  }
}
