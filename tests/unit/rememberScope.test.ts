import { describe, it, expect } from 'vitest';
import * as os from 'os';
import { getApprovalKey } from '../../electron/agent/agentEngine';

describe('Fix 4: remember scope', () => {
  it('returns null for MCP tools and install_skill', () => {
    // Current bug: returns bare tool name 'install_skill' and MCP tool names
    expect(getApprovalKey('install_skill', { url: 'https://github.com/foo/bar' }, os.tmpdir())).toBeNull();
    expect(getApprovalKey('custom_mcp_tool', { foo: 'bar' }, os.tmpdir(), true)).toBeNull();
  });

  it('returns null for unknown tools', () => {
    expect(getApprovalKey('unknown_random_tool', { x: 1 }, os.tmpdir())).toBeNull();
  });

  it('returns null when canonicalizePath throws on invalid paths (e.g. ADS or UNC)', () => {
    // ADS path throws in canonicalizePath -> should return null
    expect(getApprovalKey('write_file', { path: 'file.txt::$DATA' }, os.tmpdir())).toBeNull();
    expect(getApprovalKey('write_file', { path: '\\\\host\\share\\file.txt' }, os.tmpdir())).toBeNull();
  });

  it('scopes run_command strictly to exact command string', () => {
    const key1 = getApprovalKey('run_command', { command: 'git status' });
    const key2 = getApprovalKey('run_command', { command: 'git status -s' });
    expect(key1).not.toBeNull();
    expect(key2).not.toBeNull();
    expect(key1).not.toBe(key2);
  });
});
