import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';
import {
  isPathInside,
  isToolErrorOutput,
  countDiffLines,
  AgentEngine,
} from '../../electron/agent/agentEngine';
import { validateSkillGitUrl } from '../../electron/services/skillManager';
import type { AppConfig } from '../../electron/types';

describe('Batch 7: Low Severity Fixes (L-01 to L-14)', () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'xcode-batch7-'));
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('L-01: isPathInside allows folders/files named "..foo" inside parent while rejecting ".." escapes', () => {
    const parent = path.join(tmpDir, 'ws');
    expect(isPathInside(parent, path.join(parent, '..foo'))).toBe(true);
    expect(isPathInside(parent, path.join(parent, '..foo', 'bar.ts'))).toBe(true);
    expect(isPathInside(parent, path.join(parent, '..'))).toBe(false);
    expect(isPathInside(parent, path.join(parent, '..', 'outside.ts'))).toBe(false);
  });

  it('L-04: isToolErrorOutput marks timeouts, tool execution failures, and non-zero exits as errors', () => {
    expect(isToolErrorOutput('Error: file missing')).toBe(true);
    expect(isToolErrorOutput('Tool execution failed: boom')).toBe(true);
    expect(isToolErrorOutput('Command timed out after 10s.')).toBe(true);
    expect(isToolErrorOutput('Command aborted by user.')).toBe(true);
    expect(isToolErrorOutput('Command execution failed: ENOENT')).toBe(true);
    expect(isToolErrorOutput('output\nCommand exited with error code: 1')).toBe(true);
    expect(isToolErrorOutput('Successfully wrote 10 bytes')).toBe(false);
  });

  it('L-05: countDiffLines uses line-order diff so reordered lines are not counted as 0 changes', () => {
    const res = countDiffLines('a\nb\nc', 'c\nb\na');
    expect(res.additions).toBeGreaterThan(0);
    expect(res.deletions).toBeGreaterThan(0);
  });

  it('L-06: AgentEngine omits huge diff text (>200KB) from stored diffs while keeping line counts', async () => {
    const config: AppConfig = {
      baseUrl: 'https://api.openai.com/v1',
      apiKey: 'sk-test',
      selectedModel: 'gpt-4o',
      profileName: 'Default',
      temperature: 0.2,
      maxTokens: 4096,
      permissionMode: 'auto-all',
      permissionRules: [],
      mcpReadOnlyTools: [],
    };
    const wsDir = path.join(tmpDir, 'ws');
    const udDir = path.join(tmpDir, 'userdata');
    fs.mkdirSync(wsDir, { recursive: true });
    fs.mkdirSync(udDir, { recursive: true });
    const engine = new AgentEngine(wsDir, config, undefined, undefined, udDir);
    const bigContent = 'line\n'.repeat(50_000); // > 200KB
    const res = await engine.executeTool('write_file', { path: 'big.txt', content: bigContent });
    expect(res).toContain('Successfully wrote');
    const diffs = (engine as any).diffs as Map<string, { before: string; after: string; additions: number }>;
    const diff = diffs.get('big.txt') || Array.from(diffs.values())[0];
    expect(diff).toBeDefined();
    expect(diff!.before).toContain('Diff omitted');
    expect(diff!.after).toContain('Diff omitted');
    expect(diff!.additions).toBeGreaterThan(1000);
  });

  it('L-13: validateSkillGitUrl requires https: and rejects http:', () => {
    expect(() => validateSkillGitUrl('http://github.com/user/repo')).toThrow(/https: required/i);
    expect(validateSkillGitUrl('https://github.com/user/repo')).toBe('https://github.com/user/repo.git');
  });

  it('L-14: executeTool is a normal async function that handles unknown tools cleanly without throwing', async () => {
    const config: AppConfig = {
      baseUrl: 'https://api.openai.com/v1',
      apiKey: 'sk-test',
      selectedModel: 'gpt-4o',
      profileName: 'Default',
      temperature: 0.2,
      maxTokens: 4096,
      permissionMode: 'auto-all',
      permissionRules: [],
      mcpReadOnlyTools: [],
    };
    const wsDir = path.join(tmpDir, 'ws');
    const udDir = path.join(tmpDir, 'userdata');
    fs.mkdirSync(wsDir, { recursive: true });
    fs.mkdirSync(udDir, { recursive: true });
    const engine = new AgentEngine(wsDir, config, undefined, undefined, udDir);
    const res = await engine.executeTool('nonexistent_tool', {});
    expect(res).toContain("Unknown tool 'nonexistent_tool'");
  });

  it('L-07: runtime brand leftovers (XlaudeBot, XNCORP) are removed across electron and src', () => {
    const netGuardSrc = fs.readFileSync(path.resolve(__dirname, '../../electron/services/netGuard.ts'), 'utf8');
    const engineSrc = fs.readFileSync(path.resolve(__dirname, '../../electron/agent/agentEngine.ts'), 'utf8');
    const ideSrc = fs.readFileSync(path.resolve(__dirname, '../../src/components/ide/IdeMode.tsx'), 'utf8');
    const settingsSrc = fs.readFileSync(path.resolve(__dirname, '../../src/components/settings/SettingsModal.tsx'), 'utf8');

    expect(netGuardSrc).toContain('XENIDEBot/1.0');
    expect(netGuardSrc).not.toContain('XlaudeBot');
    expect(engineSrc).not.toContain('x-code-org');
    expect(ideSrc).not.toContain('x-code-org');
    expect(settingsSrc).not.toContain('x-code-org');
  });

  it('L-08: message and log IDs use crypto.randomUUID() in ChatMode and IdeMode (no colliding Date.now() IDs)', () => {
    const chatSrc = fs.readFileSync(path.resolve(__dirname, '../../src/components/chat/ChatMode.tsx'), 'utf8');
    const ideSrc = fs.readFileSync(path.resolve(__dirname, '../../src/components/ide/IdeMode.tsx'), 'utf8');

    expect(chatSrc).toContain('`msg_${crypto.randomUUID()}`');
    expect(chatSrc).toContain('`th_${crypto.randomUUID()}`');
    expect(chatSrc).not.toMatch(/id:\s*`(?:msg|th)_\$\{Date\.now\(\)/);

    expect(ideSrc).toContain('`msg_${crypto.randomUUID()}`');
    expect(ideSrc).toContain('`user_${crypto.randomUUID()}`');
    expect(ideSrc).toContain('`skill_${crypto.randomUUID()}`');
    expect(ideSrc).not.toMatch(/id:\s*`(?:msg|user|notice|skill|err)_\$\{Date\.now\(\)/);
  });

  it('L-11: IdeMode global keydown listener uses activeTabRef with empty dependency array (no re-registration per keystroke)', () => {
    const ideSrc = fs.readFileSync(path.resolve(__dirname, '../../src/components/ide/IdeMode.tsx'), 'utf8');
    expect(ideSrc).toContain('const activeTabRef = useRef<OpenTab | undefined>(activeTab);');
    expect(ideSrc).toMatch(/window\.addEventListener\('keydown',\s*handleKeyDown\);[\s\S]{0,160}\},\s*\[\]\);/);
    expect(ideSrc).not.toMatch(/window\.addEventListener\('keydown',\s*handleKeyDown\);[\s\S]{0,160}\},\s*\[activeTab\]\);/);
  });
});
