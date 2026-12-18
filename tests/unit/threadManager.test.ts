import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';
import { ThreadManager } from '../../electron/services/threadManager';
import { ThreadData } from '../../shared/types';

describe('ThreadManager Persistence', () => {
  let tempUserDataDir: string;
  let manager: ThreadManager;

  beforeAll(() => {
    tempUserDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'xlaude-test-threads-'));
    manager = new ThreadManager(tempUserDataDir);
  });

  afterAll(() => {
    try {
      fs.rmSync(tempUserDataDir, { recursive: true, force: true });
    } catch {}
  });

  it('saves and retrieves thread atomically', async () => {
    const thread: ThreadData = {
      id: 'thread-test-1',
      title: 'First Test Thread',
      createdAt: 1000,
      updatedAt: 2000,
      messages: [
        { id: 'msg-1', role: 'user', content: 'hello', timestamp: 1000 },
        { id: 'msg-2', role: 'assistant', content: 'world', timestamp: 1100 },
      ],
    };

    const saved = await manager.saveThread(thread);
    expect(saved).toBe(true);

    const retrieved = await manager.getThread('thread-test-1');
    expect(retrieved).not.toBeNull();
    expect(retrieved?.id).toBe('thread-test-1');
    expect(retrieved?.messages.length).toBe(2);
    expect(retrieved?.messages[0].content).toBe('hello');
  });

  it('lists threads sorted by updatedAt descending', async () => {
    const thread2: ThreadData = {
      id: 'thread-test-2',
      title: 'Second Test Thread',
      createdAt: 3000,
      updatedAt: 5000,
      messages: [{ id: 'm1', role: 'user', content: 'newest', timestamp: 3000 }],
    };
    await manager.saveThread(thread2);

    const list = await manager.listThreads();
    expect(list.length).toBe(2);
    expect(list[0].id).toBe('thread-test-2');
    expect(list[1].id).toBe('thread-test-1');
  });

  it('deletes thread file and removes from index', async () => {
    const deleted = await manager.deleteThread('thread-test-1');
    expect(deleted).toBe(true);

    const retrieved = await manager.getThread('thread-test-1');
    expect(retrieved).toBeNull();

    const list = await manager.listThreads();
    expect(list.length).toBe(1);
    expect(list[0].id).toBe('thread-test-2');
  });

  it('rejects threads exceeding 20MB limit', async () => {
    const hugeContent = 'a'.repeat(21 * 1024 * 1024);
    const hugeThread: ThreadData = {
      id: 'thread-huge',
      title: 'Huge Thread',
      createdAt: 1000,
      updatedAt: 1000,
      messages: [{ id: 'm-huge', role: 'user', content: hugeContent, timestamp: 1000 }],
    };

    await expect(manager.saveThread(hugeThread)).rejects.toThrow('20MB limit');
  });

  it('persists projectPath and projectName metadata', async () => {
    const projectThread: ThreadData = {
      id: 'thread-proj-1',
      title: 'Project Thread',
      projectPath: '/workspace/project-alpha',
      projectName: 'project-alpha',
      createdAt: 2000,
      updatedAt: 6000,
      messages: [{ id: 'm1', role: 'user', content: 'hello alpha', timestamp: 2000 }],
    };
    await manager.saveThread(projectThread);

    const retrieved = await manager.getThread('thread-proj-1');
    expect(retrieved?.projectPath).toBe('/workspace/project-alpha');
    expect(retrieved?.projectName).toBe('project-alpha');

    const list = await manager.listThreads();
    const item = list.find((t) => t.id === 'thread-proj-1');
    expect(item?.projectPath).toBe('/workspace/project-alpha');
    expect(item?.projectName).toBe('project-alpha');
  });

  it('migrates threads to new storage path safely', async () => {
    const newStorageDir = fs.mkdtempSync(path.join(os.tmpdir(), 'xlaude-migrated-threads-'));
    try {
      const res = await manager.setStoragePath(newStorageDir, true);
      expect(res.success).toBe(true);
      expect(res.count).toBeGreaterThan(0);

      expect(manager.getThreadsDir()).toBe(path.resolve(newStorageDir));
      const list = await manager.listThreads();
      expect(list.length).toBeGreaterThan(0);

      const thread = await manager.getThread('thread-proj-1');
      expect(thread?.title).toBe('Project Thread');

      // Restore default
      const restoreRes = await manager.restoreDefaultPath(true);
      expect(restoreRes.success).toBe(true);
      expect(manager.getThreadsDir()).toBe(manager.getDefaultThreadsDir());
    } finally {
      try { fs.rmSync(newStorageDir, { recursive: true, force: true }); } catch {}
    }
  });
});
