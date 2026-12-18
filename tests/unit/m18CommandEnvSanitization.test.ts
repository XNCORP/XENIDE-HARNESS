import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';
import { AgentEngine, sanitizeCommandEnv } from '../../electron/agent/agentEngine';
import type { AppConfig } from '../../electron/types';

describe('M-18 Agent command environment variable sanitization', () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'xcode-m18-'));
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
    delete process.env.OPENAI_API_KEY;
    delete process.env.GITHUB_TOKEN;
    delete process.env.AWS_SECRET_ACCESS_KEY;
    delete process.env.XLAUDE_REMOTE_DEBUGGING_PORT;
  });

  it('strips KEY/TOKEN/SECRET/PASSWORD/CREDENTIAL and XLAUDE_* variables unless explicitly allowlisted', () => {
    const clean = sanitizeCommandEnv({
      PATH: 'C:\\Windows\\System32',
      OPENAI_API_KEY: 'sk-test-secret',
      GITHUB_TOKEN: 'ghp_secret',
      DB_PASSWORD: 'pw',
      MY_CREDENTIAL: 'cred',
      XLAUDE_USER_DATA_DIR: 'C:\\data',
      SAFE_VAR: 'ok',
    });

    expect(clean.PATH).toBe('C:\\Windows\\System32');
    expect(clean.SAFE_VAR).toBe('ok');
    expect(clean.CI).toBe('1');
    expect(clean.GIT_TERMINAL_PROMPT).toBe('0');
    expect(clean.OPENAI_API_KEY).toBeUndefined();
    expect(clean.GITHUB_TOKEN).toBeUndefined();
    expect(clean.DB_PASSWORD).toBeUndefined();
    expect(clean.MY_CREDENTIAL).toBeUndefined();
    expect(clean.XLAUDE_USER_DATA_DIR).toBeUndefined();

    const withAllowed = sanitizeCommandEnv(
      { OPENAI_API_KEY: 'sk-test-secret', CUSTOM_TOKEN: 'tok' },
      ['CUSTOM_TOKEN']
    );
    expect(withAllowed.CUSTOM_TOKEN).toBe('tok');
    expect(withAllowed.OPENAI_API_KEY).toBeUndefined();
  });

  it('does not expose OPENAI_API_KEY in run_command child process output', async () => {
    process.env.OPENAI_API_KEY = 'sk-leak-check-12345';
    process.env.XLAUDE_REMOTE_DEBUGGING_PORT = '9222';

    const config: AppConfig = {
      baseUrl: 'https://api.openai.com/v1',
      apiKey: 'sk-test',
      selectedModel: 'gpt-4o',
      profileName: 'Default',
      temperature: 0.2,
      maxTokens: 4096,
      permissionMode: 'auto-all',
      permissionRules: [],
      mcpReadOnlyTools: [],
      commandTimeout: 10000,
    };

    const engine = new AgentEngine(tmpDir, config, undefined, undefined, tmpDir);
    const cmd = process.platform === 'win32'
      ? 'echo %OPENAI_API_KEY%-%XLAUDE_REMOTE_DEBUGGING_PORT%'
      : 'echo "$OPENAI_API_KEY-$XLAUDE_REMOTE_DEBUGGING_PORT"';

    const result = await (engine as any).executeTool({
      id: 'tc1',
      name: 'run_command',
      arguments: { command: cmd },
    });

    expect(result).not.toContain('sk-leak-check-12345');
    expect(result).not.toContain('9222');
  });
});
