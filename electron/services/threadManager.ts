// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Md Rashedul Islam

import { app } from 'electron';
import * as fs from 'fs';
import * as path from 'path';
import * as crypto from 'crypto';
import { ThreadData, ThreadSummary, ChatMessage, ContentPart } from '../types';
import { atomicWriteWithBackup, cleanupStaleTmpFiles, preserveCorruptAndReadBackup } from './storageUtils';

const MAX_THREAD_SIZE_BYTES = 20 * 1024 * 1024; // 20 MB
const THREAD_ID_REGEX = /^[a-zA-Z0-9_-]{1,64}$/;

export function migrateMarkdownImagesToParts(content: any): string | ContentPart[] {
  if (Array.isArray(content)) {
    return content;
  }
  if (typeof content !== 'string') {
    return content || '';
  }

  const imgRegex = /!\[(.*?)\]\(data:([^;]+);base64,([A-Za-z0-9+/=\r\n]+?)\)/g;
  if (!imgRegex.test(content)) {
    return content;
  }

  imgRegex.lastIndex = 0;
  const parts: ContentPart[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = imgRegex.exec(content)) !== null) {
    const textBefore = content.substring(lastIndex, match.index);
    if (textBefore.trim()) {
      parts.push({ type: 'text', text: textBefore.trim() });
    }
    const mediaType = match[2].trim();
    const data = match[3].replace(/\s+/g, '');
    parts.push({
      type: 'image',
      mediaType,
      data,
    });
    lastIndex = imgRegex.lastIndex;
  }

  const textAfter = content.substring(lastIndex);
  if (textAfter.trim()) {
    parts.push({ type: 'text', text: textAfter.trim() });
  }

  return parts.length > 0 ? parts : content;
}

export class ThreadManager {
  private threadsDir: string;
  private defaultThreadsDir: string;
  private indexPath: string;
  private indexLock: Promise<void> = Promise.resolve();

  private runWithIndexLock<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.indexLock.then(fn, fn);
    this.indexLock = run.then(() => undefined, () => undefined);
    return run;
  }

  constructor(customUserDataPath?: string, customThreadsPath?: string) {
    const baseDir = customUserDataPath || (app && app.getPath ? app.getPath('userData') : process.env.XLAUDE_USER_DATA_DIR || process.cwd());
    this.defaultThreadsDir = path.join(baseDir, 'threads');
    this.threadsDir = customThreadsPath && customThreadsPath.trim() ? path.resolve(customThreadsPath.trim()) : this.defaultThreadsDir;
    this.indexPath = path.join(this.threadsDir, 'index.json');
    this.ensureDir();
  }

  public getThreadsDir(): string {
    return this.threadsDir;
  }

  public getDefaultThreadsDir(): string {
    return this.defaultThreadsDir;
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
    const oldDir = this.threadsDir;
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
        return { success: false, error: `Failed to migrate existing threads: ${copyErr.message}` };
      }
    }

    this.threadsDir = targetDir;
    this.indexPath = path.join(this.threadsDir, 'index.json');
    this.ensureDir();
    await this.rebuildIndex();
    return { success: true, count: migratedCount };
  }

  public async restoreDefaultPath(migrate: boolean): Promise<{ success: boolean; count?: number; error?: string }> {
    return this.setStoragePath(this.defaultThreadsDir, migrate);
  }

  private ensureDir(): void {
    if (!fs.existsSync(this.threadsDir)) {
      fs.mkdirSync(this.threadsDir, { recursive: true });
    }
    cleanupStaleTmpFiles(this.threadsDir);
  }

  public validateId(id: string): void {
    if (!id || typeof id !== 'string' || !THREAD_ID_REGEX.test(id)) {
      throw new Error(`Invalid threadId format: '${id}'`);
    }
  }

  private getThreadPath(id: string): string {
    this.validateId(id);
    return path.join(this.threadsDir, `${id}.json`);
  }

  public async atomicWriteFile(filePath: string, content: string, keepBackup = false): Promise<void> {
    return atomicWriteWithBackup(filePath, content, keepBackup);
  }

  public async rebuildIndex(): Promise<ThreadSummary[]> {
    this.ensureDir();
    const files = await fs.promises.readdir(this.threadsDir);
    const summaries: ThreadSummary[] = [];

    for (const file of files) {
      if (!file.endsWith('.json') || file === 'index.json' || file.includes('.tmp')) {
        continue;
      }

      const id = file.slice(0, -5);
      if (!THREAD_ID_REGEX.test(id)) continue;

      const fullPath = path.join(this.threadsDir, file);
      try {
        const stats = await fs.promises.stat(fullPath);
        if (stats.size > MAX_THREAD_SIZE_BYTES) continue;

        const content = await fs.promises.readFile(fullPath, 'utf8');
        const parsed = JSON.parse(content) as ThreadData;

        summaries.push({
          id: parsed.id || id,
          title: parsed.title || 'Untitled',
          createdAt: typeof parsed.createdAt === 'number' ? parsed.createdAt : stats.birthtimeMs || Date.now(),
          updatedAt: typeof parsed.updatedAt === 'number' ? parsed.updatedAt : stats.mtimeMs || Date.now(),
          ...(parsed.titleEdited !== undefined ? { titleEdited: Boolean(parsed.titleEdited) } : {}),
          ...(parsed.projectPath ? { projectPath: parsed.projectPath } : {}),
          ...(parsed.projectName ? { projectName: parsed.projectName } : {}),
        });
      } catch (err) {
        // Skip corrupt or unreadable files during index rebuild
        console.warn(`ThreadManager: skipping unreadable thread file '${file}':`, err);
      }
    }

    summaries.sort((a, b) => b.updatedAt - a.updatedAt);

    try {
      await this.atomicWriteFile(this.indexPath, JSON.stringify(summaries, null, 2));
    } catch (saveErr) {
      console.error('ThreadManager: failed to write rebuilt index.json:', saveErr);
    }

    return summaries;
  }

  public async listThreads(): Promise<ThreadSummary[]> {
    this.ensureDir();
    if (!fs.existsSync(this.indexPath)) {
      return this.rebuildIndex();
    }

    try {
      const stats = await fs.promises.stat(this.indexPath);
      if (stats.size > MAX_THREAD_SIZE_BYTES) {
        return this.rebuildIndex();
      }
      const raw = await fs.promises.readFile(this.indexPath, 'utf8');
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return parsed;
      }
      return this.rebuildIndex();
    } catch (err) {
      console.warn('ThreadManager: index.json corrupted or unreadable, rebuilding...', err);
      return this.rebuildIndex();
    }
  }

  private getAttachmentsDir(): string {
    return path.join(this.threadsDir, 'attachments');
  }

  private async externalizeImagePart(part: any): Promise<any> {
    if (!part || part.type !== 'image' || typeof part.data !== 'string' || part.data.length === 0) {
      return part;
    }
    const hash = crypto.createHash('sha256').update(part.data).digest('hex');
    const refName = `${hash}.b64`;
    const attDir = this.getAttachmentsDir();
    if (!fs.existsSync(attDir)) {
      fs.mkdirSync(attDir, { recursive: true });
    }
    const attPath = path.join(attDir, refName);
    if (!fs.existsSync(attPath)) {
      await fs.promises.writeFile(attPath, part.data, 'utf8');
    }
    return {
      type: 'image',
      mediaType: part.mediaType,
      data: '',
      imageRef: refName,
    };
  }

  private async rehydrateImagePart(part: any): Promise<any> {
    if (!part || part.type !== 'image' || (typeof part.data === 'string' && part.data.length > 0)) {
      return part;
    }
    const refName = part.imageRef;
    if (typeof refName !== 'string' || !/^[a-f0-9]{64}\.b64$/.test(refName)) {
      return part;
    }
    const attPath = path.join(this.getAttachmentsDir(), refName);
    try {
      const data = await fs.promises.readFile(attPath, 'utf8');
      return { type: 'image', mediaType: part.mediaType, data };
    } catch {
      return part;
    }
  }

  public async getThread(id: string): Promise<ThreadData | null> {
    this.validateId(id);
    const filePath = this.getThreadPath(id);

    if (!fs.existsSync(filePath)) {
      return null;
    }

    const stats = await fs.promises.stat(filePath);
    if (stats.size > MAX_THREAD_SIZE_BYTES) {
      console.warn(`ThreadManager: thread '${id}.json' exceeds 20MB (${stats.size} bytes); reading tolerantly.`);
    }

    try {
      const raw = await fs.promises.readFile(filePath, 'utf8');
      const parsed = JSON.parse(raw) as ThreadData;

      // Strip isStreaming, migrate markdown images to parts, rehydrate externalized images, and mark interrupted if killed mid-stream
      const messages: ChatMessage[] = await Promise.all(
        (parsed.messages || []).map(async (m: any) => {
          const wasStreaming = m.isStreaming === true;
          const { isStreaming, ...rest } = m;
          let content = rest.content;
          if (typeof content === 'string') {
            content = migrateMarkdownImagesToParts(content);
          } else if (Array.isArray(content)) {
            content = await Promise.all(content.map((p: any) => this.rehydrateImagePart(p)));
          }
          return {
            ...rest,
            content,
            isStreaming: false,
            isStopped: wasStreaming ? true : Boolean(rest.isStopped),
          };
        })
      );

      return {
        id: parsed.id || id,
        title: parsed.title || 'Untitled',
        createdAt: parsed.createdAt || Date.now(),
        updatedAt: parsed.updatedAt || Date.now(),
        ...(parsed.titleEdited !== undefined ? { titleEdited: Boolean(parsed.titleEdited) } : {}),
        ...(parsed.projectPath ? { projectPath: parsed.projectPath } : {}),
        ...(parsed.projectName ? { projectName: parsed.projectName } : {}),
        messages,
      };
    } catch (err) {
      console.error(`ThreadManager: failed to parse thread file '${id}.json':`, err);
      return await preserveCorruptAndReadBackup<ThreadData>(filePath);
    }
  }

  public async saveThread(thread: ThreadData): Promise<boolean> {
    if (!thread || typeof thread !== 'object') {
      throw new Error('Invalid thread payload: must be an object');
    }
    this.validateId(thread.id);

    if (typeof thread.title !== 'string') {
      throw new Error('Invalid thread payload: title must be a string');
    }
    if (thread.titleEdited !== undefined && typeof thread.titleEdited !== 'boolean') {
      throw new Error('Invalid thread payload: titleEdited must be a boolean');
    }
    if (!Array.isArray(thread.messages)) {
      throw new Error('Invalid thread payload: messages must be an array');
    }
    if (thread.messages.length > 5000) {
      throw new Error(`Thread message limit exceeded: ${thread.messages.length} messages (max 5000)`);
    }

    for (let i = 0; i < thread.messages.length; i++) {
      const m = thread.messages[i];
      if (!m || typeof m !== 'object') {
        throw new Error(`Invalid message at index ${i}: must be an object`);
      }
      if (typeof m.id !== 'string' || !m.id) {
        throw new Error(`Invalid message at index ${i}: id must be a non-empty string`);
      }
      if (m.role !== 'user' && m.role !== 'assistant' && m.role !== 'system') {
        throw new Error(`Invalid message at index ${i}: role must be 'user' | 'assistant' | 'system'`);
      }
      if (typeof m.content !== 'string' && !Array.isArray(m.content)) {
        throw new Error(`Invalid message at index ${i}: content must be a string or ContentPart[]`);
      }
      if (Array.isArray(m.content)) {
        for (let j = 0; j < m.content.length; j++) {
          const part = m.content[j];
          if (!part || typeof part !== 'object') {
            throw new Error(`Invalid content part at index ${i}.${j}: must be an object`);
          }
          if (part.type === 'text') {
            if (typeof part.text !== 'string') {
              throw new Error(`Invalid text part at index ${i}.${j}: text must be a string`);
            }
          } else if (part.type === 'image') {
            if (typeof part.mediaType !== 'string' || typeof part.data !== 'string') {
              throw new Error(`Invalid image part at index ${i}.${j}: mediaType and data must be strings`);
            }
          } else {
            throw new Error(`Invalid part type at index ${i}.${j}: must be 'text' or 'image'`);
          }
        }
      }
      if (m.reasoning !== undefined && typeof m.reasoning !== 'string') {
        throw new Error(`Invalid message at index ${i}: reasoning must be a string if defined`);
      }
      if (m.error !== undefined && typeof m.error !== 'string') {
        throw new Error(`Invalid message at index ${i}: error must be a string if defined`);
      }
    }

    const now = Date.now();
    // Strip isStreaming if false/falsy, externalize image blobs by hash, and preserve isStreaming: true for mid-stream crash recovery
    const sanitizedMessages: ChatMessage[] = await Promise.all(
      (thread.messages || []).map(async (m) => {
        let content = m.content;
        if (Array.isArray(content)) {
          content = await Promise.all(content.map((p) => this.externalizeImagePart(p)));
        }
        if (m.isStreaming === true) {
          return { ...m, content, isStreaming: true };
        }
        const { isStreaming, ...rest } = m;
        return { ...rest, content };
      })
    );

    const payloadToSave: ThreadData = {
      id: thread.id,
      title: thread.title,
      createdAt: typeof thread.createdAt === 'number' ? thread.createdAt : now,
      updatedAt: typeof thread.updatedAt === 'number' ? thread.updatedAt : now,
      ...(thread.titleEdited !== undefined ? { titleEdited: Boolean(thread.titleEdited) } : {}),
      ...(thread.projectPath ? { projectPath: String(thread.projectPath) } : {}),
      ...(thread.projectName ? { projectName: String(thread.projectName) } : {}),
      messages: sanitizedMessages,
    };

    return this.runWithIndexLock(async () => {
      const jsonString = JSON.stringify(payloadToSave);
      const sizeBytes = Buffer.byteLength(jsonString, 'utf8');
      if (sizeBytes > MAX_THREAD_SIZE_BYTES) {
        throw new Error(`Thread payload exceeds 20MB limit (${sizeBytes} bytes)`);
      }

      const filePath = this.getThreadPath(thread.id);
      await this.atomicWriteFile(filePath, jsonString, true);

      // Update index.json
      try {
        const index = await this.listThreads();
        const existingIdx = index.findIndex((t) => t.id === thread.id);
        const summary: ThreadSummary = {
          id: payloadToSave.id,
          title: payloadToSave.title,
          createdAt: payloadToSave.createdAt,
          updatedAt: payloadToSave.updatedAt,
          ...(payloadToSave.titleEdited !== undefined ? { titleEdited: payloadToSave.titleEdited } : {}),
          ...(payloadToSave.projectPath ? { projectPath: payloadToSave.projectPath } : {}),
          ...(payloadToSave.projectName ? { projectName: payloadToSave.projectName } : {}),
        };

        if (existingIdx !== -1) {
          index[existingIdx] = summary;
        } else {
          index.unshift(summary);
        }

        index.sort((a, b) => b.updatedAt - a.updatedAt);
        await this.atomicWriteFile(this.indexPath, JSON.stringify(index, null, 2));
      } catch (idxErr) {
        console.warn('ThreadManager: error updating index on save, scheduling rebuild:', idxErr);
        await this.rebuildIndex();
      }

      return true;
    });
  }

  public async deleteThread(id: string): Promise<boolean> {
    this.validateId(id);
    const filePath = this.getThreadPath(id);

    return this.runWithIndexLock(async () => {
      if (fs.existsSync(filePath)) {
        await fs.promises.unlink(filePath);
      }

      try {
        let index = await this.listThreads();
        index = index.filter((t) => t.id !== id);
        await this.atomicWriteFile(this.indexPath, JSON.stringify(index, null, 2));
      } catch (idxErr) {
        await this.rebuildIndex();
      }

      return true;
    });
  }
}
