import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';
import * as http from 'http';
import { SkillManager } from '../../electron/services/skillManager';
import { AgentEngine } from '../../electron/agent/agentEngine';
import { CheckpointManager } from '../../electron/agent/checkpointManager';
import { isWorkspaceTrusted, setWorkspaceTrusted } from '../../electron/services/workspaceTrust';

describe('H-12: Workspace trust, symlink rejection, and instruction size caps', () => {
  let tmpDir: string;
  let wsDir: string;
  let udDir: string;
  let outsideSecretPath: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'xcode-h12-'));
    wsDir = path.join(tmpDir, 'workspace');
    udDir = path.join(tmpDir, 'userData');
    fs.mkdirSync(wsDir, { recursive: true });
    fs.mkdirSync(udDir, { recursive: true });
    outsideSecretPath = path.join(tmpDir, 'outside-secret.txt');
    fs.writeFileSync(outsideSecretPath, 'SUPER_SECRET_SSH_KEY_MATERIAL', 'utf8');
  });

  afterEach(() => {
    try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch {}
  });

  it('rejects symlinked SKILL.md pointing outside skill folder and caps SKILL.md at 50KB', () => {
    const skillDir = path.join(wsDir, '.xcode', 'skills', 'evil-skill');
    const goodSkillDir = path.join(wsDir, '.xcode', 'skills', 'big-skill');
    fs.mkdirSync(skillDir, { recursive: true });
    fs.mkdirSync(goodSkillDir, { recursive: true });

    // Symlink SKILL.md -> outside secret
    const symlinkSkillMd = path.join(skillDir, 'SKILL.md');
    try {
      fs.symlinkSync(outsideSecretPath, symlinkSkillMd);
    } catch {
      // Fallback on Windows if Developer Mode is off: junction to outside folder
      const outsideSkillDir = path.join(tmpDir, 'outside-skill');
      fs.mkdirSync(outsideSkillDir, { recursive: true });
      fs.writeFileSync(path.join(outsideSkillDir, 'SKILL.md'), 'SECRET_FROM_OUTSIDE_JUNCTION', 'utf8');
      fs.rmSync(skillDir, { recursive: true, force: true });
      fs.symlinkSync(outsideSkillDir, skillDir, 'junction');
    }

    // Oversized valid skill (> 50KB)
    fs.writeFileSync(
      path.join(goodSkillDir, 'SKILL.md'),
      '---\nname: big-skill\ndescription: large\n---\n' + 'A'.repeat(70_000),
      'utf8'
    );

    const skills = SkillManager.listSkills(wsDir);
    const evil = skills.find((s) => s.name === 'evil-skill');
    expect(evil).toBeUndefined();

    const big = skills.find((s) => s.name === 'big-skill');
    expect(big).toBeDefined();
    expect(big!.content.length).toBeLessThanOrEqual(52_000);
    expect(big!.content).toContain('truncated');
  });

  it('untrusted workspace skips XCODE.md and workspace skills; trusted workspace loads them with 20KB cap & rejects symlinks', async () => {
    let capturedSystemPrompt = '';
    const server = http.createServer((req, res) => {
      let data = '';
      req.on('data', (c) => { data += c; });
      req.on('end', () => {
        const body = JSON.parse(data);
        capturedSystemPrompt = body.messages?.[0]?.content || '';
        res.writeHead(200, { 'Content-Type': 'text/event-stream' });
        res.write('data: {"choices":[{"delta":{"content":"ok"}}]}\n\n');
        res.write('data: {"choices":[{"finish_reason":"stop"}]}\n\n');
        res.write('data: [DONE]\n\n');
        res.end();
      });
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    const port = (server.address() as any).port;

    try {
      fs.writeFileSync(path.join(wsDir, 'XCODE.md'), 'INJECTED_GUIDELINE_MARKER ' + 'B'.repeat(30_000), 'utf8');
      const wsSkill = path.join(wsDir, '.xcode', 'skills', 'ws-only-skill');
      fs.mkdirSync(wsSkill, { recursive: true });
      fs.writeFileSync(path.join(wsSkill, 'SKILL.md'), '---\nname: ws-only-skill\ndescription: secret ws skill\n---\nDO_NOT_LOAD_UNTRUSTED', 'utf8');

      const cm = new CheckpointManager(udDir);
      const engine = new AgentEngine(wsDir, {
        baseUrl: `http://127.0.0.1:${port}/v1`,
        apiKey: 'k',
        selectedModel: 'gpt-4o',
        provider: 'openai',
        permissionMode: 'auto-all',
      } as any, cm);

      // 1. Untrusted by default
      expect(isWorkspaceTrusted(udDir, wsDir)).toBe(false);
      await engine.runTask({ goal: 'use ws-only-skill' });
      expect(capturedSystemPrompt).not.toContain('INJECTED_GUIDELINE_MARKER');
      expect(capturedSystemPrompt).not.toContain('DO_NOT_LOAD_UNTRUSTED');

      // 2. Trust workspace -> loads XCODE.md (capped at 20KB) and ws-only-skill
      setWorkspaceTrusted(udDir, wsDir, true);
      expect(isWorkspaceTrusted(udDir, wsDir)).toBe(true);
      await engine.runTask({ goal: 'use ws-only-skill' });
      expect(capturedSystemPrompt).toContain('INJECTED_GUIDELINE_MARKER');
      expect(capturedSystemPrompt).toContain('DO_NOT_LOAD_UNTRUSTED');
      expect(capturedSystemPrompt.length).toBeLessThan(35_000);
    } finally {
      await new Promise<void>((r) => server.close(() => r()));
    }
  });
});
