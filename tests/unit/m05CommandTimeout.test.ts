import { describe, it, expect } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';
import { AgentEngine } from '../../electron/agent/agentEngine';
import { CheckpointManager } from '../../electron/agent/checkpointManager';

describe('M-05: commandTimeout config enforcement', () => {
  it('uses config.commandTimeout as default and upper bound, ignoring higher model timeout_seconds', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'xcode-m05-'));
    try {
      const engine = new AgentEngine(tmpDir, {
        baseUrl: 'https://api.openai.com/v1',
        apiKey: 'k',
        selectedModel: 'gpt-4o',
        permissionMode: 'auto-all',
        commandTimeout: 1,
      } as any, new CheckpointManager(tmpDir));

      const t0 = Date.now();
      const out = await (engine as any).executeTool('run_command', {
        command: 'node -e "setTimeout(() => console.log(\'done\'), 10000)"',
        timeout_seconds: 60,
      });
      const elapsed = Date.now() - t0;

      expect(out).toMatch(/timed out after 1s/i);
      expect(elapsed).toBeLessThan(6000);
    } finally {
      try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch {}
    }
  });
});
