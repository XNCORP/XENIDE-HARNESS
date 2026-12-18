import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';
import { IdeHistoryManager } from '../../electron/services/ideHistoryManager';

describe('IdeHistoryManager Persistence & Project Isolation', () => {
  let tempUserDataDir: string;
  let manager: IdeHistoryManager;

  const projectA = path.join(os.tmpdir(), 'project-alpha');
  const projectB = path.join(os.tmpdir(), 'project-beta');

  beforeAll(() => {
    tempUserDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'xlaude-test-ide-history-'));
    manager = new IdeHistoryManager(tempUserDataDir);
    if (!fs.existsSync(projectA)) fs.mkdirSync(projectA, { recursive: true });
    if (!fs.existsSync(projectB)) fs.mkdirSync(projectB, { recursive: true });
  });

  afterAll(() => {
    try {
      fs.rmSync(tempUserDataDir, { recursive: true, force: true });
      fs.rmSync(projectA, { recursive: true, force: true });
      fs.rmSync(projectB, { recursive: true, force: true });
    } catch { }
  });

  it('generates deterministic project IDs for workspaces', () => {
    const idA1 = manager.getProjectId(projectA);
    const idA2 = manager.getProjectId(projectA);
    const idB = manager.getProjectId(projectB);

    expect(idA1).toBe(idA2);
    expect(idA1).not.toBe(idB);
    expect(idA1.length).toBe(16);
  });

  it('saves and retrieves project-specific history for Project A', async () => {
    const saved = await manager.saveHistory(projectA, {
      logs: [
        { id: '1', type: 'user', content: 'Explain code in Project A' },
        { id: '2', type: 'assistant', content: 'Here is Project A breakdown' },
      ],
      todos: [{ task: 'Write tests for Alpha', status: 'pending' }],
      finalStatus: 'Task finished successfully.',
      diffs: [{ path: 'alpha.ts', before: '1', after: '2', additions: 1, deletions: 0 }],
      sessionMessages: [
        { role: 'user', content: 'Build component' },
        { role: 'assistant', content: 'Done' },
      ],
      prompts: ['Explain code in Project A', 'Build component'],
    });

    expect(saved).toBe(true);

    const historyA = await manager.getHistory(projectA);
    expect(historyA).not.toBeNull();
    expect(historyA?.logs.length).toBe(2);
    expect(historyA?.todos.length).toBe(1);
    expect(historyA?.todos[0].task).toBe('Write tests for Alpha');
    expect(historyA?.finalStatus).toBe('Task finished successfully.');
    expect(historyA?.sessionMessages?.length).toBe(2);
    expect(historyA?.prompts?.length).toBe(2);
  });

  it('maintains strict isolation: Project A history does not appear in Project B', async () => {
    // Project B has not been saved yet
    const historyBBefore = await manager.getHistory(projectB);
    expect(historyBBefore).toBeNull();

    // Now save distinct history for Project B
    await manager.saveHistory(projectB, {
      logs: [{ id: 'b1', type: 'user', content: 'Project B Task' }],
      todos: [{ task: 'Beta unique todo', status: 'in_progress' }],
      finalStatus: 'Beta done',
    });

    const historyB = await manager.getHistory(projectB);
    expect(historyB?.logs.length).toBe(1);
    expect(historyB?.todos[0].task).toBe('Beta unique todo');

    // Re-verify Project A remains unaltered and separate
    const historyA = await manager.getHistory(projectA);
    expect(historyA?.todos[0].task).toBe('Write tests for Alpha');
    expect(historyA?.todos.some((t) => t.task === 'Beta unique todo')).toBe(false);
  });

  it('persists session messages across turns and updates', async () => {
    await manager.saveSessionMessages(
      projectA,
      [
        { role: 'user', content: 'Initial prompt' },
        { role: 'assistant', content: 'Step 1' },
        { role: 'assistant', content: 'Step 2' },
      ],
      [{ task: 'Refactor Alpha', status: 'completed' }],
    );

    const hist = await manager.getHistory(projectA);
    expect(hist?.sessionMessages?.length).toBe(3);
    expect(hist?.todos[0].task).toBe('Refactor Alpha');
  });

  it('clears session messages when requested', async () => {
    await manager.clearSessionMessages(projectA);
    const hist = await manager.getHistory(projectA);
    expect(hist?.sessionMessages?.length).toBe(0);
    // Todos and logs remain preserved
    expect(hist?.todos.length).toBeGreaterThan(0);
  });

  it('lists indexed projects with correct summaries', async () => {
    const list = await manager.listProjects();
    expect(list.length).toBe(2);

    const projectAItem = list.find((p) => p.projectPath === projectA);
    const projectBItem = list.find((p) => p.projectPath === projectB);
    expect(projectAItem).toBeDefined();
    expect(projectBItem).toBeDefined();
  });

  it('migrates IDE project histories to a new storage location safely', async () => {
    const newStorageDir = fs.mkdtempSync(path.join(os.tmpdir(), 'xlaude-migrated-ide-'));
    try {
      const res = await manager.setStoragePath(newStorageDir, true);
      expect(res.success).toBe(true);
      expect(res.count).toBeGreaterThan(0);

      expect(manager.getStoragePath()).toBe(path.resolve(newStorageDir));

      // Data is accessible in new location
      const historyA = await manager.getHistory(projectA);
      expect(historyA?.todos.length).toBeGreaterThan(0);

      // Restore default
      const restoreRes = await manager.restoreDefaultPath(true);
      expect(restoreRes.success).toBe(true);
      expect(manager.getStoragePath()).toBe(manager.getDefaultStoragePath());
    } finally {
      try { fs.rmSync(newStorageDir, { recursive: true, force: true }); } catch { }
    }
  });

  it('clears project history completely when explicitly cleared', async () => {
    await manager.clearHistory(projectB);
    const historyB = await manager.getHistory(projectB);
    expect(historyB).toBeNull();

    const list = await manager.listProjects();
    expect(list.some((p) => p.projectPath === projectB)).toBe(false);
  });
});
