import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import * as os from 'os';
import * as path from 'path';
import * as fs from 'fs';
import { evaluateToolPolicy } from '../../electron/agent/permissionPolicy';

describe('Fix 8: rule matching on canonical paths and command tokens', () => {
  const ws = path.join(os.tmpdir(), 'ws-fix8-test');
  const userDir = path.join(os.tmpdir(), 'user-fix8-test');

  beforeAll(() => {
    fs.mkdirSync(path.join(ws, 'sub'), { recursive: true });
    fs.mkdirSync(userDir, { recursive: true });
    fs.writeFileSync(path.join(ws, 'secret.config'), 'SECRET_DATA');
  });

  afterAll(() => {
    try { fs.rmSync(ws, { recursive: true, force: true }); } catch {}
    try { fs.rmSync(userDir, { recursive: true, force: true }); } catch {}
  });

  it('rule deny "secret.config" matches traversal path "sub/../secret.config" via canonical resolution', () => {
    const res = evaluateToolPolicy({
      tool: 'read_file',
      input: { path: 'sub/../secret.config' },
      mode: 'ask',
      workspaceRoot: ws,
      userDataPath: userDir,
      rules: [
        { id: '1', tool: 'read_file', pattern: 'secret.config', action: 'deny', description: 'Deny secret.config' },
      ],
    });
    expect(res.action).toBe('deny');
    expect(res.reason).toContain('Blocked by rule');
  });

  it('rule ask before deny in array order -> deny wins (deny > ask > allow)', () => {
    const res = evaluateToolPolicy({
      tool: 'read_file',
      input: { path: 'secret.config' },
      mode: 'auto-all',
      workspaceRoot: ws,
      userDataPath: userDir,
      rules: [
        { id: '1', tool: 'read_file', pattern: 'secret.config', action: 'ask', description: 'Ask secret.config' },
        { id: '2', tool: 'read_file', pattern: 'secret.config', action: 'deny', description: 'Deny secret.config' },
      ],
    });
    expect(res.action).toBe('deny');
    expect(res.reason).toContain('Blocked by rule: Deny secret.config');
  });

  it('allow rule "git *" + compound command "git status & del x" -> ask (metacharacter check beats allow rule)', () => {
    const res = evaluateToolPolicy({
      tool: 'run_command',
      input: { command: 'git status & del x' },
      mode: 'auto-edit',
      workspaceRoot: ws,
      userDataPath: userDir,
      rules: [
        { id: '1', tool: 'run_command', pattern: 'git *', action: 'allow' },
      ],
    });
    expect(res.action).toBe('ask');
  });

  it('run_command rule matches first token (e.g. pattern "del" matches "del /s /q file")', () => {
    const res = evaluateToolPolicy({
      tool: 'run_command',
      input: { command: 'del file.txt' },
      mode: 'auto-all',
      workspaceRoot: ws,
      userDataPath: userDir,
      rules: [
        { id: '1', tool: 'run_command', pattern: 'del', action: 'deny', description: 'Deny del' },
      ],
    });
    expect(res.action).toBe('deny');
  });
});
