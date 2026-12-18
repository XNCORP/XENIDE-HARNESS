import { describe, it, expect } from 'vitest';
import * as os from 'os';
import * as path from 'path';
import * as fs from 'fs';
import { checkToolHasSecret } from '../../electron/agent/agentEngine';

describe('Fix 3: multi_edit secret detection in dispatch', () => {
  it('detects secret in multi_edit edits array and canonical path', () => {
    const tempWs = fs.mkdtempSync(path.join(os.tmpdir(), 'xcode-ws-me-'));
    try {
      // 1. multi_edit targeting .env
      const hasSecretEnv = checkToolHasSecret('multi_edit', {
        edits: [
          { path: 'safe.ts', target: 'a', replacement: 'b' },
          { path: '.env', target: 'KEY=1', replacement: 'KEY=2' },
        ],
      }, tempWs);
      expect(hasSecretEnv).toBe(true);

      // 2. multi_edit targeting safe files only
      const hasSecretSafe = checkToolHasSecret('multi_edit', {
        edits: [
          { path: 'safe.ts', target: 'a', replacement: 'b' },
          { path: 'src/main.ts', target: 'c', replacement: 'd' },
        ],
      }, tempWs);
      expect(hasSecretSafe).toBe(false);

      // 3. multi_edit targeting sub/.env.local
      const hasSecretLocal = checkToolHasSecret('multi_edit', {
        edits: [
          { path: 'sub/.env.local', target: 'a', replacement: 'b' },
        ],
      }, tempWs);
      expect(hasSecretLocal).toBe(true);
    } finally {
      fs.rmSync(tempWs, { recursive: true, force: true });
    }
  });
});
