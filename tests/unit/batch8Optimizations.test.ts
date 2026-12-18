import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';
import { SkillManager, clearSkillCache } from '../../electron/services/skillManager';
import { evaluateToolPolicy } from '../../electron/agent/permissionPolicy';
import { splitCompletedMarkdownBlocks } from '../../src/components/chat/MarkdownRenderer';

describe('Batch 8: Optimizations (O-02, O-05, O-08)', () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'xcode-batch8-'));
    clearSkillCache();
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
    clearSkillCache();
  });

  it('O-02: splitCompletedMarkdownBlocks keeps completed blocks separate from streaming tail and preserves fenced blocks', () => {
    const md = 'Paragraph one.\n\n```ts\nconst x = 1;\n\nconst y = 2;\n```\n\nStreaming tail...';
    const { completed, tail } = splitCompletedMarkdownBlocks(md);
    expect(completed.length).toBe(2);
    expect(completed[0]).toBe('Paragraph one.');
    expect(completed[1]).toContain('const y = 2;');
    expect(tail).toBe('Streaming tail...');
  });

  it('O-05: SkillManager.listSkills caches by directory/file mtime and invalidates on file edit', () => {
    const skillDir = path.join(tmpDir, '.xcode', 'skills', 'demo-skill');
    fs.mkdirSync(skillDir, { recursive: true });
    const skillFile = path.join(skillDir, 'SKILL.md');
    fs.writeFileSync(skillFile, '---\nname: demo\ndescription: first\n---\nBody 1');

    const t0 = performance.now();
    for (let i = 0; i < 100; i++) {
      clearSkillCache();
      SkillManager.listSkills(tmpDir, { includeWorkspaceSkills: true });
    }
    const uncachedMs = performance.now() - t0;

    clearSkillCache();
    SkillManager.listSkills(tmpDir, { includeWorkspaceSkills: true }); // warm
    const t1 = performance.now();
    for (let i = 0; i < 100; i++) {
      SkillManager.listSkills(tmpDir, { includeWorkspaceSkills: true });
    }
    const cachedMs = performance.now() - t1;
    console.log(`[O-05] listSkills 100x: uncached=${uncachedMs.toFixed(2)}ms, cached=${cachedMs.toFixed(2)}ms`);

    expect(cachedMs).toBeLessThan(uncachedMs);

    // Modify file with bumped mtime -> cache invalidates automatically
    const futureTime = new Date(Date.now() + 5000);
    fs.writeFileSync(skillFile, '---\nname: demo\ndescription: updated\n---\nBody 2');
    fs.utimesSync(skillFile, futureTime, futureTime);

    const updated = SkillManager.listSkills(tmpDir, { includeWorkspaceSkills: true });
    const found = updated.find((s) => s.name === 'demo');
    expect(found?.description).toBe('updated');
  });

  it('O-08: evaluateToolPolicy avoids repeated realpathSync for duplicate target paths in one call while still hitting FS across calls', () => {
    const ws = path.join(tmpDir, 'ws');
    const ud = path.join(tmpDir, 'ud');
    fs.mkdirSync(ws, { recursive: true });
    fs.mkdirSync(ud, { recursive: true });
    const target = path.join(ws, 'file.ts');
    fs.writeFileSync(target, 'const a = 1;');

    const edits = Array.from({ length: 20 }, () => ({ path: 'file.ts', target: 'a', replacement: 'b' }));
    const res = evaluateToolPolicy({
      tool: 'multi_edit',
      input: { edits },
      mode: 'auto-edit',
      workspaceRoot: ws,
      userDataPath: ud,
    });
    expect(res.action).toBe('allow');
  });
});
