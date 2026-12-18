import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';
import { SkillManager } from '../../electron/services/skillManager';

describe('SkillManager Unit Tests', () => {
  let testDir: string;

  beforeEach(() => {
    testDir = fs.mkdtempSync(path.join(os.tmpdir(), 'xcode_skill_test_'));
  });

  afterEach(() => {
    try {
      fs.rmSync(testDir, { recursive: true, force: true });
    } catch {}
  });

  it('parses YAML frontmatter correctly', () => {
    const raw = `---
name: unslop
description: Cleans up AI slop from UI
---
# Unslop Guide
Instructions go here.`;

    const parsed = SkillManager.parseFrontmatter(raw);
    expect(parsed.name).toBe('unslop');
    expect(parsed.description).toBe('Cleans up AI slop from UI');
    expect(parsed.body).toContain('# Unslop Guide');
  });

  it('handles markdown without frontmatter', () => {
    const raw = '# Plain Markdown\nJust instructions.';
    const parsed = SkillManager.parseFrontmatter(raw);
    expect(parsed.name).toBeUndefined();
    expect(parsed.description).toBeUndefined();
    expect(parsed.body).toBe(raw);
  });

  it('lists skills from workspace .xcode/skills directory', () => {
    const skillsDir = path.join(testDir, '.xcode', 'skills', 'tester');
    fs.mkdirSync(skillsDir, { recursive: true });
    fs.writeFileSync(
      path.join(skillsDir, 'SKILL.md'),
      `---
name: tester
description: Test skill description
---
Test instructions.`
    );

    const skills = SkillManager.listSkills(testDir);
    const found = skills.find((s) => s.name === 'tester');
    expect(found).toBeDefined();
    expect(found?.description).toBe('Test skill description');
    expect(found?.scope).toBe('workspace');
    expect(found?.content).toContain('Test instructions.');
  });

  it('fetches a single skill by name ignoring slash prefix', () => {
    const skillsDir = path.join(testDir, '.xcode', 'skills', 'animator');
    fs.mkdirSync(skillsDir, { recursive: true });
    fs.writeFileSync(
      path.join(skillsDir, 'SKILL.md'),
      `---
name: animator
description: Animations guide
---
Animate things.`
    );

    const skill = SkillManager.getSkill('/animator', testDir);
    expect(skill).not.toBeNull();
    expect(skill?.name).toBe('animator');
  });

  it('deletes a workspace skill correctly', () => {
    const skillsDir = path.join(testDir, '.xcode', 'skills', 'doomed');
    fs.mkdirSync(skillsDir, { recursive: true });
    fs.writeFileSync(path.join(skillsDir, 'SKILL.md'), 'doomed skill');

    expect(fs.existsSync(skillsDir)).toBe(true);
    const deleted = SkillManager.deleteSkill({ name: 'doomed', workspacePath: testDir });
    expect(deleted).toBe(true);
    expect(fs.existsSync(skillsDir)).toBe(false);
  });
});
