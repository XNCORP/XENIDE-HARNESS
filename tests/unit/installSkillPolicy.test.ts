import { describe, it, expect } from 'vitest';
import * as os from 'os';
import * as fs from 'fs';
import * as path from 'path';
import { evaluateToolPolicy } from '../../electron/agent/permissionPolicy';
import { AgentEngine } from '../../electron/agent/agentEngine';

describe('Fix 5: install_skill and unknown tools', () => {
  it('auto-all + install_skill -> ask (not allow)', () => {
    const res = evaluateToolPolicy({
      tool: 'install_skill',
      input: { url: 'https://github.com/foo/bar' },
      mode: 'auto-all',
      workspaceRoot: os.tmpdir(),
      userDataPath: os.tmpdir(),
    });
    expect(res.action).toBe('ask');
  });

  it('auto-edit + install_skill -> ask', () => {
    const res = evaluateToolPolicy({
      tool: 'install_skill',
      input: { url: 'https://github.com/foo/bar' },
      mode: 'auto-edit',
      workspaceRoot: os.tmpdir(),
      userDataPath: os.tmpdir(),
    });
    expect(res.action).toBe('ask');
  });

  it('auto-all + unknown tool -> ask (not allow)', () => {
    const res = evaluateToolPolicy({
      tool: 'mystery_tool',
      input: { cmd: 'do_something' },
      mode: 'auto-all',
      workspaceRoot: os.tmpdir(),
      userDataPath: os.tmpdir(),
    });
    expect(res.action).toBe('ask');
  });

  it('generatePreview includes full URL for install_skill', () => {
    const wsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'xcode-ws-'));
    const userDir = fs.mkdtempSync(path.join(os.tmpdir(), 'xcode-usr-'));
    try {
      const engine = new AgentEngine(wsDir, { permissionMode: 'ask' } as any, undefined, undefined, userDir);
      const preview = engine.generatePreview('install_skill', { url: 'https://github.com/test/skill-pkg' });
      expect(preview).toBeDefined();
      expect(preview?.url).toBe('https://github.com/test/skill-pkg');
    } finally {
      try { fs.rmSync(wsDir, { recursive: true, force: true }); } catch {}
      try { fs.rmSync(userDir, { recursive: true, force: true }); } catch {}
    }
  });
});
