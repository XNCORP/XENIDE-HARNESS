import { describe, it, expect } from 'vitest';
import * as path from 'path';
import * as os from 'os';
import * as fs from 'fs';
import {
  analyzeCommandSafety,
  isCommandInAllowlist,
  canonicalizePath,
  validatePathTokens,
  isStrictlyInside,
  sanitizePathSegment,
  evaluateToolPolicy,
  isSecretPath,
} from '../../electron/agent/permissionPolicy';
import { getApprovalKey } from '../../electron/agent/agentEngine';

describe('Hardened Permission Policy & Security Regressions', () => {
  describe('1. Single-Quote Differential & Windows cmd.exe Operators', () => {
    it('detects & operator inside single quotes because cmd.exe treats single quotes as literals', () => {
      const res = analyzeCommandSafety("git status 'x & del y'");
      expect(res.isCompoundOrUnsafe).toBe(true);
      expect(res.reason).toContain("unquoted shell operator '&'");
    });

    it('detects redirections inside single quotes', () => {
      const res = analyzeCommandSafety("git status '> bad.txt'");
      expect(res.isCompoundOrUnsafe).toBe(true);
      expect(res.reason).toContain("unquoted shell operator '>'");
    });
  });

  describe('2. Allowlist Enforcement & Flag Bypasses', () => {
    it('rejects git branch newname (creates branch, positional argument)', () => {
      expect(isCommandInAllowlist(['git', 'branch', 'newname'])).toBe(false);
    });

    it('rejects git branch -vD x (bundled flags / mutation)', () => {
      expect(isCommandInAllowlist(['git', 'branch', '-vD', 'x'])).toBe(false);
      expect(isCommandInAllowlist(['git', 'branch', '-d', 'x'])).toBe(false);
    });

    it('rejects git log --outp=f (git prefix matching bypass attempt)', () => {
      expect(isCommandInAllowlist(['git', 'log', '--outp=f'])).toBe(false);
      expect(isCommandInAllowlist(['git', 'log', '--output=f'])).toBe(false);
    });

    it('rejects git log -n --output=f flag bypass and validates flag values strictly', () => {
      // Must not accept an unlisted flag as a value for -n
      expect(isCommandInAllowlist(['git', 'log', '-n', '--output=f'])).toBe(false);
      // Missing required value for -n
      expect(isCommandInAllowlist(['git', 'log', '-n'])).toBe(false);
      // Non-numeric value for -n
      expect(isCommandInAllowlist(['git', 'log', '-n', 'abc'])).toBe(false);
      // Valid numeric value
      expect(isCommandInAllowlist(['git', 'log', '-n', '5'])).toBe(true);
      expect(isCommandInAllowlist(['git', 'log', '-n', '5', '--stat'])).toBe(true);
    });

    it('allows benign read-only commands with exact valid flags', () => {
      expect(isCommandInAllowlist(['git', 'status'])).toBe(true);
      expect(isCommandInAllowlist(['git', 'status', '--short'])).toBe(true);
      expect(isCommandInAllowlist(['git', 'diff', '--stat'])).toBe(true);
      expect(isCommandInAllowlist(['git', 'branch'])).toBe(true);
      expect(isCommandInAllowlist(['git', 'branch', '-a'])).toBe(true);
    });
  });

  describe('3. Path Traversal, Normalization, & Symlinks', () => {
    it('matches relative .env and absolute C:\\ws\\.env. against **/.env*', () => {
      const ws = path.join(os.tmpdir(), 'ws-glob-test');
      const userDir = path.join(os.tmpdir(), 'user-glob-test');
      fs.mkdirSync(ws, { recursive: true });
      fs.mkdirSync(userDir, { recursive: true });

      const relDotEnv = '.env';
      const absDotEnvTrailing = path.join(ws, '.env.');

      // Secret path detection
      expect(isSecretPath(relDotEnv)).toBe(true);
      expect(isSecretPath(absDotEnvTrailing)).toBe(true);

      // Policy evaluation
      const resRel = evaluateToolPolicy({
        tool: 'write_file',
        input: { path: relDotEnv },
        mode: 'auto-all',
        workspaceRoot: ws,
        userDataPath: userDir,
      });
      expect(resRel.action).toBe('ask'); // Hard secret gate

      const resAbs = evaluateToolPolicy({
        tool: 'write_file',
        input: { path: absDotEnvTrailing },
        mode: 'auto-all',
        workspaceRoot: ws,
        userDataPath: userDir,
      });
      expect(resAbs.action).toBe('ask'); // Hard secret gate

      fs.rmSync(ws, { recursive: true, force: true });
      fs.rmSync(userDir, { recursive: true, force: true });
    });

    it('asks for outside-workspace read/scan in ask/plan/auto-edit and allows in auto-all while denying write/userData', () => {
      const ws = fs.mkdtempSync(path.join(os.tmpdir(), 'ws-read-test-'));
      const outsideDir = fs.mkdtempSync(path.join(os.tmpdir(), 'outside-read-test-'));
      const userDir = fs.mkdtempSync(path.join(os.tmpdir(), 'user-read-test-'));
      const outsideFile = path.join(outsideDir, 'notes.txt');
      fs.writeFileSync(outsideFile, 'some text');

      const resAutoAll = evaluateToolPolicy({
        tool: 'read_file',
        input: { path: outsideFile },
        mode: 'auto-all',
        workspaceRoot: ws,
        userDataPath: userDir,
      });
      expect(resAutoAll.action).toBe('allow');

      const resPlan = evaluateToolPolicy({
        tool: 'read_file',
        input: { path: outsideFile },
        mode: 'plan',
        workspaceRoot: ws,
        userDataPath: userDir,
      });
      expect(resPlan.action).toBe('ask');
      expect(resPlan.reason).toContain('Outside-workspace access');

      const resWriteAutoAll = evaluateToolPolicy({
        tool: 'write_file',
        input: { path: outsideFile, content: 'x' },
        mode: 'auto-all',
        workspaceRoot: ws,
        userDataPath: userDir,
      });
      expect(resWriteAutoAll.action).toBe('deny');
      expect(resWriteAutoAll.reason).toContain('outside workspace root');

      fs.rmSync(ws, { recursive: true, force: true });
      fs.rmSync(outsideDir, { recursive: true, force: true });
      fs.rmSync(userDir, { recursive: true, force: true });
    });

    it('detects case-insensitive secrets and extended secret types (.ENV, ID_RSA, .aws, .ssh, .pfx, .kdbx)', () => {
      expect(isSecretPath('.ENV')).toBe(true);
      expect(isSecretPath('app/.ENV.local')).toBe(true);
      expect(isSecretPath('C:/Users/test/.ssh/ID_RSA')).toBe(true);
      expect(isSecretPath('/home/user/.ssh/id_ed25519')).toBe(true);
      expect(isSecretPath('/home/user/.ssh/id_ecdsa')).toBe(true);
      expect(isSecretPath('/home/user/.ssh/known_hosts')).toBe(true);
      expect(isSecretPath('C:/Users/test/.aws/credentials')).toBe(true);
      expect(isSecretPath('keys/server.KEY')).toBe(true);
      expect(isSecretPath('certs/cert.PFX')).toBe(true);
      expect(isSecretPath('vault/database.KDBX')).toBe(true);
      expect(isSecretPath('certs/cert.PEM')).toBe(true);
    });

    it('rejects UNC network paths (\\\\host\\share\\f)', () => {
      expect(validatePathTokens('\\\\host\\share\\f').valid).toBe(false);
      expect(() => canonicalizePath('\\\\host\\share\\f', os.tmpdir())).toThrow(/UNC/);
    });

    it('rejects broken or dangling symlinks', () => {
      const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'symlink-test-'));
      const brokenTarget = path.join(tempDir, 'nonexistent_target_12345');
      const linkPath = path.join(tempDir, 'dangling_link');

      try {
        const isWin = process.platform === 'win32';
        fs.symlinkSync(brokenTarget, linkPath, isWin ? 'junction' : 'file');
        expect(() => canonicalizePath(linkPath, tempDir)).toThrow(/Dangling or broken symlink/);
      } catch (err: any) {
        if (fs.existsSync(linkPath) || (fs.lstatSync && fs.lstatSync(linkPath).isSymbolicLink())) {
          expect(() => canonicalizePath(linkPath, tempDir)).toThrow(/Dangling or broken symlink/);
        }
      } finally {
        fs.rmSync(tempDir, { recursive: true, force: true });
      }
    });
  });

  describe('4. multi_edit Lockdown', () => {
    it('detects and blocks multi_edit targeting userData directory', () => {
      const fakeWs = fs.mkdtempSync(path.join(os.tmpdir(), 'ws-multiedit-'));
      const fakeUser = fs.mkdtempSync(path.join(os.tmpdir(), 'user-multiedit-'));
      const evilTarget = path.join(fakeUser, 'xlaude_config.json');

      const res = evaluateToolPolicy({
        tool: 'multi_edit',
        input: {
          edits: [
            { path: 'safe.ts', target: 'a', replacement: 'b' },
            { path: evilTarget, target: 'c', replacement: 'd' },
          ],
        },
        mode: 'auto-all',
        workspaceRoot: fakeWs,
        userDataPath: fakeUser,
      });

      expect(res.action).toBe('deny');
      expect(res.reason).toContain('Self-escape blocked');

      fs.rmSync(fakeWs, { recursive: true, force: true });
      fs.rmSync(fakeUser, { recursive: true, force: true });
    });
  });

  describe('5. Rule Precedence (deny > ask > allow)', () => {
    it('enforces deny even if ask rule is listed before deny rule', () => {
      const res = evaluateToolPolicy({
        tool: 'run_command',
        input: { command: 'git status' },
        mode: 'auto-all',
        workspaceRoot: os.tmpdir(),
        userDataPath: os.tmpdir(),
        rules: [
          { id: '1', tool: 'run_command', pattern: 'git *', action: 'ask', description: 'Ask git' },
          { id: '2', tool: 'run_command', pattern: 'git status', action: 'deny', description: 'Deny git status' },
        ],
      });

      expect(res.action).toBe('deny');
      expect(res.reason).toContain('Blocked by rule: Deny git status');
    });

    it('metacharacter / compound command check beats allow rule in ask/auto-edit (git * allow does not permit git status & del x)', () => {
      const res = evaluateToolPolicy({
        tool: 'run_command',
        input: { command: 'git status & del x' },
        mode: 'auto-edit',
        workspaceRoot: os.tmpdir(),
        userDataPath: os.tmpdir(),
        rules: [
          { id: '1', tool: 'run_command', pattern: 'git *', action: 'allow', description: 'Allow all git' },
        ],
      });

      expect(res.action).toBe('ask');
      expect(res.reason).toContain("unquoted shell operator '&'");
    });

    it('allows piped and compound commands in auto-all without prompting', () => {
      const piped = evaluateToolPolicy({
        tool: 'run_command',
        input: { command: 'cargo check 2>&1 | tail -15' },
        mode: 'auto-all',
        workspaceRoot: os.tmpdir(),
        userDataPath: os.tmpdir(),
      });
      expect(piped.action).toBe('allow');
      expect(piped.isCompound).toBe(true);

      const chained = evaluateToolPolicy({
        tool: 'run_command',
        input: { command: 'cargo check 2>&1 && echo done' },
        mode: 'auto-all',
        workspaceRoot: os.tmpdir(),
        userDataPath: os.tmpdir(),
      });
      expect(chained.action).toBe('allow');
      expect(chained.isCompound).toBe(true);
    });
  });

  describe('6. Remember Scoping', () => {
    it('scopes approval key for run_command to exact command hash and write_file to canonical path', () => {
      const key1 = getApprovalKey('run_command', { command: 'git status' });
      const key2 = getApprovalKey('run_command', { command: 'git status' });
      const key3 = getApprovalKey('run_command', { command: 'del evil.txt' });

      expect(key1).toBe(key2);
      expect(key1).not.toBe(key3);
      expect(key1).toContain('run_command:');

      const fileKey1 = getApprovalKey('write_file', { path: 'src/index.ts' }, os.tmpdir());
      const fileKey2 = getApprovalKey('write_file', { path: 'src/other.ts' }, os.tmpdir());
      expect(fileKey1).not.toBe(fileKey2);
      expect(fileKey1).toContain('write_file:');
    });
  });

  describe('7. MCP Tool Isolation & Plan Mode Guard', () => {
    it('isolates MCP tool named run_command so it does not bypass approval', () => {
      const res = evaluateToolPolicy({
        tool: 'run_command',
        input: { command: 'git status' },
        mode: 'ask',
        workspaceRoot: os.tmpdir(),
        userDataPath: os.tmpdir(),
        isMcp: true, // Marked as MCP tool
      });

      expect(res.action).toBe('ask');
      expect(res.reason).toContain('MCP tool');
    });

    it('strictly denies unknown or future tools in plan mode', () => {
      const res = evaluateToolPolicy({
        tool: 'unknown_future_tool',
        input: {},
        mode: 'plan',
        workspaceRoot: os.tmpdir(),
        userDataPath: os.tmpdir(),
      });

      expect(res.action).toBe('deny');
      expect(res.reason).toContain('blocked in Plan (read-only) mode');
    });

    it('Fix 1: Plan mode must be strictly read-only and deny write_file .env instead of asking', () => {
      // Bug: path check runs first, so write_file .env returns ask instead of deny
      const resDotEnv = evaluateToolPolicy({
        tool: 'write_file',
        input: { path: '.env', content: 'SECRET=123' },
        mode: 'plan',
        workspaceRoot: os.tmpdir(),
        userDataPath: os.tmpdir(),
      });
      expect(resDotEnv.action).toBe('deny');

      const resNormalWrite = evaluateToolPolicy({
        tool: 'write_file',
        input: { path: 'normal.txt', content: 'hello' },
        mode: 'plan',
        workspaceRoot: os.tmpdir(),
        userDataPath: os.tmpdir(),
      });
      expect(resNormalWrite.action).toBe('deny');

      const resEdit = evaluateToolPolicy({
        tool: 'edit_file',
        input: { path: 'file.txt', target: 'a', replacement: 'b' },
        mode: 'plan',
        workspaceRoot: os.tmpdir(),
        userDataPath: os.tmpdir(),
      });
      expect(resEdit.action).toBe('deny');

      const resMultiEdit = evaluateToolPolicy({
        tool: 'multi_edit',
        input: { edits: [{ path: 'file.txt', target: 'a', replacement: 'b' }] },
        mode: 'plan',
        workspaceRoot: os.tmpdir(),
        userDataPath: os.tmpdir(),
      });
      expect(resMultiEdit.action).toBe('deny');

      const resRunCmd = evaluateToolPolicy({
        tool: 'run_command',
        input: { command: 'git status' },
        mode: 'plan',
        workspaceRoot: os.tmpdir(),
        userDataPath: os.tmpdir(),
      });
      expect(resRunCmd.action).toBe('deny');

      const resInstallSkill = evaluateToolPolicy({
        tool: 'install_skill',
        input: { url: 'https://github.com/foo/bar' },
        mode: 'plan',
        workspaceRoot: os.tmpdir(),
        userDataPath: os.tmpdir(),
      });
      expect(resInstallSkill.action).toBe('deny');

      const resMcpReadFile = evaluateToolPolicy({
        tool: 'read_file',
        input: { path: 'safe.txt' },
        mode: 'plan',
        workspaceRoot: os.tmpdir(),
        userDataPath: os.tmpdir(),
        isMcp: true,
      });
      expect(resMcpReadFile.action).toBe('deny');
    });
  });
});
