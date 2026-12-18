import { describe, it, expect } from 'vitest';
import * as os from 'os';
import * as path from 'path';
import * as fs from 'fs';
import { AgentEngine } from '../../electron/agent/agentEngine';

describe('Fix 7: userDataPath fallback and initialization', () => {
  it('throws an error at engine initialization when userDataPath is missing', () => {
    const oldEnv = process.env.XLAUDE_USER_DATA_DIR;
    delete process.env.XLAUDE_USER_DATA_DIR;

    try {
      // Missing checkpointManager, missing userDataPath param, missing env var
      expect(() => {
        new AgentEngine(os.tmpdir(), { permissionMode: 'ask' } as any);
      }).toThrow(/userDataPath is required and missing/i);
    } finally {
      if (oldEnv) process.env.XLAUDE_USER_DATA_DIR = oldEnv;
    }
  });

  it('denies write_file, edit_file, multi_edit targeting config directory (userDataPath)', async () => {
    const ws = fs.mkdtempSync(path.join(os.tmpdir(), 'ws-fix7-'));
    const userDir = fs.mkdtempSync(path.join(os.tmpdir(), 'user-fix7-'));
    const configFile = path.join(userDir, 'xlaude_config.json');
    fs.writeFileSync(configFile, '{}');

    try {
      const engine = new AgentEngine(ws, { permissionMode: 'auto-all' } as any, undefined, undefined, userDir);

      // 1. write_file to config dir
      const writeRes = await engine.executeTool('write_file', { path: configFile, content: 'evil' });
      expect(writeRes).toContain('Access denied');

      // 2. edit_file to config dir
      const editRes = await engine.executeTool('edit_file', { path: configFile, target: '{}', replacement: '{ "evil": 1 }' });
      expect(editRes).toContain('Access denied');

      // 3. multi_edit to config dir
      const multiRes = await engine.executeTool('multi_edit', {
        edits: [{ path: configFile, target: '{}', replacement: '{ "evil": 1 }' }],
      });
      expect(multiRes).toContain('Access denied');
    } finally {
      try { fs.rmSync(ws, { recursive: true, force: true }); } catch {}
      try { fs.rmSync(userDir, { recursive: true, force: true }); } catch {}
    }
  });
});
