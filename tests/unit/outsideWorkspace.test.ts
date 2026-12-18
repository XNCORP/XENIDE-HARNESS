import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import * as os from 'os';
import * as path from 'path';
import * as fs from 'fs';
import { evaluateToolPolicy } from '../../electron/agent/permissionPolicy';

describe('Fix 6: outside-workspace access must be DENIED, not ask', () => {
  const ws = path.join(os.tmpdir(), 'ws-boundary-test');
  const userDir = path.join(os.tmpdir(), 'user-boundary-test');

  beforeAll(() => {
    fs.mkdirSync(ws, { recursive: true });
    fs.mkdirSync(userDir, { recursive: true });
  });

  afterAll(() => {
    try { fs.rmSync(ws, { recursive: true, force: true }); } catch {}
    try { fs.rmSync(userDir, { recursive: true, force: true }); } catch {}
  });

  it('outside-workspace read/scan requires approval in ask/plan/auto-edit and auto-allows in auto-all unless blocked or already approved', () => {
    const outsideFile = process.platform === 'win32' ? 'C:\\Windows\\win.ini' : '/etc/hosts';
    const outsideDir = process.platform === 'win32' ? 'C:\\Windows' : '/etc';

    const resAutoAll = evaluateToolPolicy({
      tool: 'read_file',
      input: { path: outsideFile },
      mode: 'auto-all',
      workspaceRoot: ws,
      userDataPath: userDir,
    });
    expect(resAutoAll.action).toBe('allow');

    const resListAutoAll = evaluateToolPolicy({
      tool: 'list_dir',
      input: { path: outsideDir },
      mode: 'auto-all',
      workspaceRoot: ws,
      userDataPath: userDir,
    });
    expect(resListAutoAll.action).toBe('allow');

    for (const mode of ['ask', 'auto-edit', 'plan'] as const) {
      const resRead = evaluateToolPolicy({
        tool: 'read_file',
        input: { path: outsideFile },
        mode,
        workspaceRoot: ws,
        userDataPath: userDir,
      });
      expect(resRead.action).toBe('ask');
      expect(resRead.reason).toContain('Outside-workspace access');

      const resList = evaluateToolPolicy({
        tool: 'list_dir',
        input: { path: outsideDir },
        mode,
        workspaceRoot: ws,
        userDataPath: userDir,
      });
      expect(resList.action).toBe('ask');
      expect(resList.reason).toContain('Outside-workspace access');
    }

    const resApproved = evaluateToolPolicy({
      tool: 'read_file',
      input: { path: outsideFile },
      mode: 'ask',
      workspaceRoot: ws,
      userDataPath: userDir,
      approvedOutsideReadRoots: [outsideDir],
    });
    expect(resApproved.action).toBe('allow');

    // userDataPath self-escape remains strictly denied even in auto-all
    const resUserData = evaluateToolPolicy({
      tool: 'list_dir',
      input: { path: userDir },
      mode: 'auto-all',
      workspaceRoot: ws,
      userDataPath: userDir,
    });
    expect(resUserData.action).toBe('deny');
  });

  it('write_file ../x returns deny', () => {
    const res = evaluateToolPolicy({
      tool: 'write_file',
      input: { path: '../x.txt', content: 'hack' },
      mode: 'ask',
      workspaceRoot: ws,
      userDataPath: userDir,
    });
    expect(res.action).toBe('deny');
    expect(res.reason).toContain('outside workspace root');
  });

  it('prefix collision (C:\\ws vs C:\\ws-evil) returns deny', () => {
    const wsPrefix = path.join(os.tmpdir(), 'ws-prefix');
    const wsEvil = path.join(os.tmpdir(), 'ws-prefix-evil', 'hack.txt');
    fs.mkdirSync(wsPrefix, { recursive: true });
    try {
      const res = evaluateToolPolicy({
        tool: 'write_file',
        input: { path: wsEvil },
        mode: 'auto-all',
        workspaceRoot: wsPrefix,
        userDataPath: userDir,
      });
      expect(res.action).toBe('deny');
      expect(res.reason).toContain('outside workspace root');
    } finally {
      try { fs.rmSync(wsPrefix, { recursive: true, force: true }); } catch {}
    }
  });

  it('drive-relative "C:foo" returns deny', () => {
    const res = evaluateToolPolicy({
      tool: 'read_file',
      input: { path: 'C:foo.txt' },
      mode: 'ask',
      workspaceRoot: ws,
      userDataPath: userDir,
    });
    expect(res.action).toBe('deny');
  });

  it('UNC path returns deny', () => {
    const res = evaluateToolPolicy({
      tool: 'read_file',
      input: { path: '\\\\host\\share\\f' },
      mode: 'ask',
      workspaceRoot: ws,
      userDataPath: userDir,
    });
    expect(res.action).toBe('deny');
  });

  it('ADS file.txt::$DATA returns deny', () => {
    const res = evaluateToolPolicy({
      tool: 'read_file',
      input: { path: 'file.txt::$DATA' },
      mode: 'ask',
      workspaceRoot: ws,
      userDataPath: userDir,
    });
    expect(res.action).toBe('deny');
  });

  it('CON / NUL reserved names return deny', () => {
    const resCon = evaluateToolPolicy({
      tool: 'write_file',
      input: { path: 'CON' },
      mode: 'ask',
      workspaceRoot: ws,
      userDataPath: userDir,
    });
    expect(resCon.action).toBe('deny');

    const resNul = evaluateToolPolicy({
      tool: 'read_file',
      input: { path: 'NUL' },
      mode: 'ask',
      workspaceRoot: ws,
      userDataPath: userDir,
    });
    expect(resNul.action).toBe('deny');
  });

  it('trailing dot ".env." inside workspace returns ask (secret gate inside ws)', () => {
    const res = evaluateToolPolicy({
      tool: 'write_file',
      input: { path: '.env.' },
      mode: 'auto-all',
      workspaceRoot: ws,
      userDataPath: userDir,
    });
    expect(res.action).toBe('ask');
    expect(res.reason).toContain('Secret file');
  });
});
