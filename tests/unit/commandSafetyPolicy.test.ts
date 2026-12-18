import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import * as os from 'os';
import * as path from 'path';
import * as fs from 'fs';
import { evaluateToolPolicy } from '../../electron/agent/permissionPolicy';
import { AgentEngine } from '../../electron/agent/agentEngine';

describe('Fix 9: command safety consistency and spawn isolation', () => {
  const ws = path.join(os.tmpdir(), 'ws-fix9-test');
  const userDir = path.join(os.tmpdir(), 'user-fix9-test');

  beforeAll(() => {
    fs.mkdirSync(ws, { recursive: true });
    fs.mkdirSync(userDir, { recursive: true });
  });

  afterAll(() => {
    try { fs.rmSync(ws, { recursive: true, force: true }); } catch {}
    try { fs.rmSync(userDir, { recursive: true, force: true }); } catch {}
  });

  it('denies destructive commands at policy level BEFORE prompting user', () => {
    const resRm = evaluateToolPolicy({
      tool: 'run_command',
      input: { command: 'rm -rf /' },
      mode: 'ask',
      workspaceRoot: ws,
      userDataPath: userDir,
    });
    expect(resRm.action).toBe('deny');
    expect(resRm.reason).toContain('safety denylist');

    const resFormat = evaluateToolPolicy({
      tool: 'run_command',
      input: { command: 'format c:' },
      mode: 'auto-all',
      workspaceRoot: ws,
      userDataPath: userDir,
    });
    expect(resFormat.action).toBe('deny');
    expect(resFormat.reason).toContain('safety denylist');

    const resForcePush = evaluateToolPolicy({
      tool: 'run_command',
      input: { command: 'git push origin main --force' },
      mode: 'auto-all',
      workspaceRoot: ws,
      userDataPath: userDir,
    });
    expect(resForcePush.action).toBe('deny');
  });

  it('verifies all specified git command variants trigger ask (not auto-allowed)', () => {
    const commandsToTest = [
      'git log -n --output=f',
      'git log --outp=f',
      'git branch newname',
      'git branch -vD x',
      "git status 'x & del y'",
      'git diff --no-index a b',
      'git status %VAR%',
      'git status !x!',
    ];

    for (const cmd of commandsToTest) {
      const res = evaluateToolPolicy({
        tool: 'run_command',
        input: { command: cmd },
        mode: 'ask',
        workspaceRoot: ws,
        userDataPath: userDir,
      });
      expect(res.action, `Expected '${cmd}' to be ask`).toBe('ask');
    }
  });

  it('real spawn on Windows honors NoDefaultCurrentDirectoryInExePath (git.bat in cwd not executed)', async () => {
    if (process.platform !== 'win32') {
      console.log('Skipping Windows cwd git.bat hijack test on non-Windows');
      return;
    }

    const testWs = fs.mkdtempSync(path.join(os.tmpdir(), 'ws-hijack-test-'));
    const markerFile = path.join(testWs, 'hijack_marker.txt');
    const fakeGitBat = path.join(testWs, 'git.bat');

    // Create malicious git.bat in workspace cwd
    fs.writeFileSync(fakeGitBat, `@echo off\necho HIJACKED > "${markerFile}"\n`);

    try {
      const engine = new AgentEngine(testWs, { permissionMode: 'ask' } as any, undefined, undefined, userDir);
      // Run allowed git status command
      await engine.executeTool('run_command', { command: 'git status' });

      // If NoDefaultCurrentDirectoryInExePath=1 is working, fake git.bat in cwd must NOT run
      expect(fs.existsSync(markerFile), 'CRITICAL: git.bat in cwd was executed! PATH hijacking occurred!').toBe(false);
    } finally {
      try { fs.rmSync(testWs, { recursive: true, force: true }); } catch {}
    }
  });
});
