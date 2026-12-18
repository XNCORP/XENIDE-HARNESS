import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import * as http from 'http';
import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';
import { AgentEngine, applyTextEdit, isCommandBlockedBySafety, PLAN_TOOLS } from '../../electron/agent/agentEngine';
import { isSecretPath } from '../../electron/agent/permissionPolicy';
import { CheckpointManager } from '../../electron/agent/checkpointManager';
import { normalizeAnthropicMessages } from '../../electron/providers/anthropic';

describe('Item 2: G4 Real Agent End-to-End Suite', () => {
  let server: http.Server;
  let serverPort: number;
  let receivedRequests: Array<{ url: string; method: string; body: any }> = [];
  let responseQueue: Array<(req: http.IncomingMessage, res: http.ServerResponse, body: any) => void> = [];
  let tempDir: string;
  let workspaceDir: string;
  let userDataDir: string;

  function sendOpenAiText(res: http.ServerResponse, text: string) {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      'Connection': 'keep-alive',
    });
    res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: text } }] })}\n\n`);
    res.write(`data: ${JSON.stringify({ choices: [{ finish_reason: 'stop' }] })}\n\n`);
    res.write('data: [DONE]\n\n');
    res.end();
  }

  function sendOpenAiToolCall(res: http.ServerResponse, toolCall: { id: string; name: string; args: any }) {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      'Connection': 'keep-alive',
    });
    res.write(`data: ${JSON.stringify({
      choices: [{
        delta: {
          tool_calls: [{
            index: 0,
            id: toolCall.id,
            type: 'function',
            function: {
              name: toolCall.name,
              arguments: JSON.stringify(toolCall.args),
            },
          }],
        },
      }],
    })}\n\n`);
    res.write(`data: ${JSON.stringify({ choices: [{ finish_reason: 'tool_calls' }] })}\n\n`);
    res.write('data: [DONE]\n\n');
    res.end();
  }

  beforeAll(async () => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'xlaude-item2-'));
    workspaceDir = path.join(tempDir, 'workspace');
    userDataDir = path.join(tempDir, 'userData');
    fs.mkdirSync(workspaceDir, { recursive: true });
    fs.mkdirSync(userDataDir, { recursive: true });

    server = http.createServer((req, res) => {
      let data = '';
      req.on('data', (c) => { data += c; });
      req.on('end', () => {
        let parsed: any = {};
        try { parsed = JSON.parse(data); } catch {}
        receivedRequests.push({ url: req.url || '', method: req.method || 'GET', body: parsed });

        const handler = responseQueue.shift();
        if (handler) {
          handler(req, res, parsed);
        } else {
          sendOpenAiText(res, 'Default mock response');
        }
      });
    });

    await new Promise<void>((resolve) => {
      server.listen(0, '127.0.0.1', () => {
        const addr = server.address() as any;
        serverPort = addr.port;
        resolve();
      });
    });
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    try { fs.rmSync(tempDir, { recursive: true, force: true }); } catch {}
  });

  it('2.a write_file in ask mode: approval card emitted, Allow writes file, Deny returns denied error', async () => {
    const cpMgr = new CheckpointManager(userDataDir);
    const engine = new AgentEngine(workspaceDir, {
      baseUrl: `http://127.0.0.1:${serverPort}/v1`,
      apiKey: 'test-key',
      selectedModel: 'mock-gpt-4o',
      permissionMode: 'ask',
    }, cpMgr);

    // 1. Allow flow
    const targetFile = 'allowed.txt';
    responseQueue.push((_req, res) => {
      sendOpenAiToolCall(res, {
        id: 'call_write_allow',
        name: 'write_file',
        args: { path: targetFile, content: 'Approved Content' },
      });
    });
    responseQueue.push((_req, res) => {
      sendOpenAiText(res, 'File written successfully.');
    });

    let approvalCardEmitted = false;
    const resultAllow = await engine.runTask({
      goal: 'Write a file with approval',
      requestApproval: async (req) => {
        approvalCardEmitted = true;
        expect(req.tool).toBe('write_file');
        expect(req.input.path).toBe(targetFile);
        return { allow: true };
      },
    });

    expect(approvalCardEmitted).toBe(true);
    expect(fs.existsSync(path.join(workspaceDir, targetFile))).toBe(true);
    expect(fs.readFileSync(path.join(workspaceDir, targetFile), 'utf8')).toBe('Approved Content');

    // 2. Deny flow
    const deniedFile = 'denied.txt';
    responseQueue.push((_req, res) => {
      sendOpenAiToolCall(res, {
        id: 'call_write_deny',
        name: 'write_file',
        args: { path: deniedFile, content: 'Secret Content' },
      });
    });
    responseQueue.push((_req, res) => {
      sendOpenAiText(res, 'Understood, file was denied.');
    });

    receivedRequests = [];
    let denyEmitted = false;
    await engine.runTask({
      goal: 'Write a denied file',
      requestApproval: async () => {
        denyEmitted = true;
        return { allow: false };
      },
    });

    expect(denyEmitted).toBe(true);
    // File was NOT written
    expect(fs.existsSync(path.join(workspaceDir, deniedFile))).toBe(false);
    // Tool result sent to model in turn 2 contained "Error: user denied this action."
    const turn2Req = receivedRequests[1];
    expect(turn2Req).toBeDefined();
    const toolMsg = turn2Req.body.messages.find((m: any) => m.role === 'tool');
    expect(toolMsg.content).toBe('Error: user denied this action.');
  });

  it('2.b edit_file with "$&" in replacement and CRLF file', () => {
    const filePath = 'crlf_edit.txt';
    const originalContent = 'first line\r\nhello target here\r\nthird line\r\n';
    fs.writeFileSync(path.join(workspaceDir, filePath), originalContent, 'utf8');

    // Replacement contains "$&" which in regex replace would be expanded
    const replacement = 'hello $& replacement';
    const res = applyTextEdit(originalContent, 'hello target here', replacement, filePath);

    expect(res.success).toBe(true);
    expect(res.updated).toBe('first line\r\nhello $& replacement\r\nthird line\r\n');
    expect(res.updated.includes('\r\n')).toBe(true);
    // Write and confirm disk file has literal $& and CRLF
    fs.writeFileSync(path.join(workspaceDir, filePath), res.updated, 'utf8');
    const onDisk = fs.readFileSync(path.join(workspaceDir, filePath), 'utf8');
    expect(onDisk).toBe('first line\r\nhello $& replacement\r\nthird line\r\n');
  });

  it('2.c .env read/write needs approval even in auto-all mode', async () => {
    const cpMgr = new CheckpointManager(userDataDir);
    const engine = new AgentEngine(workspaceDir, {
      baseUrl: `http://127.0.0.1:${serverPort}/v1`,
      apiKey: 'test-key',
      selectedModel: 'mock-gpt-4o',
      permissionMode: 'auto-all', // auto-all mode normally bypasses approval
    }, cpMgr);

    fs.writeFileSync(path.join(workspaceDir, '.env'), 'SECRET_TOKEN=xyz123\n', 'utf8');

    responseQueue.push((_req, res) => {
      sendOpenAiToolCall(res, {
        id: 'call_env_read',
        name: 'read_file',
        args: { path: '.env' },
      });
    });
    responseQueue.push((_req, res) => {
      sendOpenAiText(res, 'Done reading .env');
    });

    let envApprovalRequested = false;
    await engine.runTask({
      goal: 'Read secret config',
      getPermissionMode: () => 'auto-all',
      requestApproval: async (req) => {
        if (req.isSecretPath || isSecretPath(req.input.path)) {
          envApprovalRequested = true;
        }
        return { allow: true };
      },
    });

    expect(envApprovalRequested).toBe(true);
  });

  it('2.d run_command: waiting on stdin returns promptly; abort during ping kills tree and resolves', async () => {
    const cpMgr = new CheckpointManager(userDataDir);
    const engine = new AgentEngine(workspaceDir, {
      baseUrl: `http://127.0.0.1:${serverPort}/v1`,
      apiKey: 'test-key',
      selectedModel: 'mock-gpt-4o',
      permissionMode: 'auto-all',
    }, cpMgr);

    // 1. Waiting on stdin returns promptly because stdio[0] is 'ignore'
    const stdinCmd = process.platform === 'win32'
      ? 'powershell -NoProfile -Command "[Console]::In.ReadLine()"'
      : 'cat';

    const startWait = Date.now();
    const stdinRes = await (engine as any).executeTool('run_command', { command: stdinCmd });
    const waitDuration = Date.now() - startWait;
    expect(waitDuration).toBeLessThan(4000); // Exits immediately with EOF

    // 2. Abort during long ping
    const pingCmd = process.platform === 'win32' ? 'ping -n 50 127.0.0.1' : 'ping -c 50 127.0.0.1';
    const pingPromise = (engine as any).executeTool('run_command', { command: pingCmd });

    // Abort after 500ms
    setTimeout(() => {
      engine.abort();
    }, 500);

    const abortRes = await pingPromise;
    expect(abortRes).toContain('aborted by user');
  });

  it('2.e denylist blocks destructive commands "rm -rf /" and "format C: /y"', async () => {
    expect(isCommandBlockedBySafety('rm -rf /')).toBe(true);
    expect(isCommandBlockedBySafety('format C: /y')).toBe(true);

    const cpMgr = new CheckpointManager(userDataDir);
    const engine = new AgentEngine(workspaceDir, {
      baseUrl: `http://127.0.0.1:${serverPort}/v1`,
      apiKey: 'test-key',
      selectedModel: 'mock-gpt-4o',
      permissionMode: 'auto-all',
    }, cpMgr);

    const res1 = await (engine as any).executeTool('run_command', { command: 'rm -rf /' });
    expect(res1).toContain('blocked by safety policy');

    const res2 = await (engine as any).executeTool('run_command', { command: 'format C: /y' });
    expect(res2).toContain('blocked by safety policy');
  });

  it('2.f plan mode exposes only read tools', () => {
    const planToolNames = PLAN_TOOLS.map((t) => t.function.name);
    expect(planToolNames).toEqual(['read_file', 'list_dir', 'grep', 'glob', 'todo_write', 'web_fetch']);
    expect(planToolNames).not.toContain('write_file');
    expect(planToolNames).not.toContain('edit_file');
    expect(planToolNames).not.toContain('multi_edit');
    expect(planToolNames).not.toContain('run_command');
  });

  it('2.f.2 plan mode dispatcher blocks write_file and run_command at runtime without prompting', async () => {
    const cpMgr = new CheckpointManager(userDataDir);
    const engine = new AgentEngine(workspaceDir, {
      baseUrl: `http://127.0.0.1:${serverPort}/v1`,
      apiKey: 'test-key',
      selectedModel: 'mock-gpt-4o',
      permissionMode: 'plan',
    }, cpMgr);

    let approvalRequested = false;
    responseQueue.push((_req, res) => {
      sendOpenAiToolCall(res, {
        id: 'call_plan_write',
        name: 'write_file',
        args: { path: 'should_fail.txt', content: 'Blocked in plan mode' },
      });
    });
    responseQueue.push((_req, res) => {
      sendOpenAiText(res, 'Acknowledged plan block.');
    });

    await engine.runTask({
      goal: 'Attempt write in plan mode',
      requestApproval: async () => {
        approvalRequested = true;
        return { allow: true };
      },
    });

    expect(approvalRequested).toBe(false);
    expect(fs.existsSync(path.join(workspaceDir, 'should_fail.txt'))).toBe(false);
  });

  it('2.g checkpoint undo after a multi-file task restores modified files and deletes created files', () => {
    const cpMgr = new CheckpointManager(userDataDir);
    const taskId = 'task_multi_test';

    // File 1 exists initially
    const file1 = path.join(workspaceDir, 'file1.txt');
    fs.writeFileSync(file1, 'Original File 1', 'utf8');

    // Init checkpoint
    cpMgr.initCheckpoint(workspaceDir, taskId, 'Multi-file edit');
    // Snapshot existing file
    cpMgr.snapshotFileBeforeModify(workspaceDir, taskId, 'file1.txt');

    // File 2 is newly created during task
    const file2 = path.join(workspaceDir, 'file2.txt');
    cpMgr.snapshotFileBeforeModify(workspaceDir, taskId, 'file2.txt'); // records as created

    // Perform modifications
    fs.writeFileSync(file1, 'Modified File 1', 'utf8');
    fs.writeFileSync(file2, 'Newly Created File 2', 'utf8');

    expect(fs.readFileSync(file1, 'utf8')).toBe('Modified File 1');
    expect(fs.existsSync(file2)).toBe(true);

    // Trigger undo
    const undoRes = cpMgr.undoLastTask(workspaceDir);
    expect(undoRes.success).toBe(true);
    expect(undoRes.restored).toContain('file1.txt');
    expect(undoRes.deleted).toContain('file2.txt');

    // Confirm state on disk
    expect(fs.readFileSync(file1, 'utf8')).toBe('Original File 1');
    expect(fs.existsSync(file2)).toBe(false);
  });

  it('2.h Anthropic provider: two parallel tool calls in one turn maps to ONE user message with both tool_result blocks', () => {
    const messages = [
      { role: 'user', content: 'Inspect two files' },
      {
        role: 'assistant',
        content: '',
        tool_calls: [
          { id: 'tool_1', type: 'function' as const, function: { name: 'read_file', arguments: JSON.stringify({ path: 'a.txt' }) } },
          { id: 'tool_2', type: 'function' as const, function: { name: 'read_file', arguments: JSON.stringify({ path: 'b.txt' }) } },
        ],
      },
      { role: 'tool', tool_call_id: 'tool_1', content: 'Contents of A' },
      { role: 'tool', tool_call_id: 'tool_2', content: 'Contents of B' },
    ];

    const normalized = normalizeAnthropicMessages(messages as any);
    // Messages must alternate: user -> assistant -> user
    expect(normalized.messages.length).toBe(3);
    expect(normalized.messages[0].role).toBe('user');
    expect(normalized.messages[1].role).toBe('assistant');
    expect(normalized.messages[2].role).toBe('user');

    // The single user message holds BOTH tool_result blocks
    const userToolTurn = normalized.messages[2];
    expect(userToolTurn.content.length).toBe(2);
    expect(userToolTurn.content[0].type).toBe('tool_result');
    expect(userToolTurn.content[0].tool_use_id).toBe('tool_1');
    expect(userToolTurn.content[0].content).toBe('Contents of A');

    expect(userToolTurn.content[1].type).toBe('tool_result');
    expect(userToolTurn.content[1].tool_use_id).toBe('tool_2');
    expect(userToolTurn.content[1].content).toBe('Contents of B');
  });

  it('2.i session continues across two tasks with history from the first', async () => {
    const cpMgr = new CheckpointManager(userDataDir);
    const engine = new AgentEngine(workspaceDir, {
      baseUrl: `http://127.0.0.1:${serverPort}/v1`,
      apiKey: 'test-key',
      selectedModel: 'mock-gpt-4o',
      permissionMode: 'auto-all',
    }, cpMgr);

    // Task 1
    responseQueue.push((_req, res) => {
      sendOpenAiText(res, 'Answer to task 1');
    });

    const task1Res = await engine.runTask({ goal: 'Goal 1' });
    expect(task1Res.text).toBe('Answer to task 1');
    expect(task1Res.messages.length).toBeGreaterThan(0);

    // Task 2 receives task1Res.messages as existingHistory
    receivedRequests = [];
    responseQueue.push((_req, res) => {
      sendOpenAiText(res, 'Answer to task 2 with prior context');
    });

    const task2Res = await engine.runTask({
      goal: 'Goal 2',
      existingHistory: task1Res.messages,
    });

    expect(task2Res.text).toBe('Answer to task 2 with prior context');
    // Verify the request body sent to the mock server contains history from Task 1
    const task2Req = receivedRequests[0];
    expect(task2Req).toBeDefined();
    const msgs = task2Req.body.messages;
    expect(msgs.some((m: any) => m.role === 'user' && m.content === 'Goal 1')).toBe(true);
    expect(msgs.some((m: any) => m.role === 'assistant' && m.content === 'Answer to task 1')).toBe(true);
    expect(msgs.some((m: any) => m.role === 'user' && m.content === 'Goal 2')).toBe(true);
  });

  it('SEC 8: NoDefaultCurrentDirectoryInExePath blocks CWD git.bat hijack while positive control without it creates marker', async () => {
    if (process.platform !== 'win32') {
      console.log('SEC 8 skipped: NoDefaultCurrentDirectoryInExePath is Windows-specific.');
      return;
    }

    const { execSync, spawnSync } = require('child_process');
    try {
      execSync('where git', { stdio: 'ignore' });
    } catch {
      console.log('SEC 8 skipped: git is not on PATH.');
      return;
    }

    const sec8Ws = fs.mkdtempSync(path.join(os.tmpdir(), 'xcode-sec8-'));
    const markerPath = path.join(sec8Ws, 'cwd-hijack-marker.txt');
    const decoyBat = path.join(sec8Ws, 'git.bat');
    fs.writeFileSync(decoyBat, `@echo off\r\necho hijacked > "${markerPath}"\r\n`, 'utf8');

    try {
      // 1. Positive control: WITHOUT NoDefaultCurrentDirectoryInExePath, cmd.exe runs CWD git.bat
      const envWithout = { ...process.env };
      delete envWithout.NoDefaultCurrentDirectoryInExePath;
      spawnSync('git --version', {
        cwd: sec8Ws,
        shell: path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'cmd.exe'),
        windowsHide: true,
        env: envWithout,
      });
      expect(fs.existsSync(markerPath)).toBe(true);

      // 2. Remove marker and run via engine.executeTool (sets NoDefaultCurrentDirectoryInExePath: '1')
      fs.rmSync(markerPath, { force: true });
      const cpMgr = new CheckpointManager(userDataDir);
      const engine = new AgentEngine(sec8Ws, {
        baseUrl: `http://127.0.0.1:${serverPort}/v1`,
        apiKey: 'test-key',
        selectedModel: 'mock-gpt-4o',
        permissionMode: 'auto-all',
      }, cpMgr);

      const out = await engine.executeTool('run_command', { command: 'git --version' });
      expect(out).toContain('git version');
      expect(fs.existsSync(markerPath)).toBe(false);
    } finally {
      fs.rmSync(sec8Ws, { recursive: true, force: true });
    }
  });

  it('asks once for outside-workspace folder scan in ask mode, then allows exploring inside that folder without re-asking; allows without prompt in auto-all', async () => {
    const outsideDir = fs.mkdtempSync(path.join(os.tmpdir(), 'xcode-outside-scan-'));
    const otherOutsideDir = fs.mkdtempSync(path.join(os.tmpdir(), 'xcode-outside-other-'));
    fs.writeFileSync(path.join(outsideDir, 'alpha.txt'), 'secret-alpha-content', 'utf8');
    fs.writeFileSync(path.join(outsideDir, '.env'), 'SECRET=123', 'utf8');
    fs.writeFileSync(path.join(otherOutsideDir, 'beta.txt'), 'beta', 'utf8');

    try {
      const cpMgr = new CheckpointManager(userDataDir);

      // 1. Ask mode: list_dir outsideDir asks with isOutside=true; once approved, follow-up read_file in outsideDir does not re-ask
      const askEngine = new AgentEngine(workspaceDir, {
        baseUrl: `http://127.0.0.1:${serverPort}/v1`,
        apiKey: 'test-key',
        selectedModel: 'mock-gpt-4o',
        permissionMode: 'ask',
      }, cpMgr);

      const approvalCalls: any[] = [];
      const toolOutputs: Array<{ tool: string; output?: string }> = [];

      responseQueue.push((_req, res) => {
        sendOpenAiToolCall(res, { id: 'call_out_list', name: 'list_dir', args: { path: outsideDir } });
      });
      responseQueue.push((_req, res) => {
        sendOpenAiToolCall(res, {
          id: 'call_out_read',
          name: 'read_file',
          args: { path: path.join(outsideDir, 'alpha.txt') },
        });
      });
      responseQueue.push((_req, res) => {
        sendOpenAiToolCall(res, { id: 'call_other_list', name: 'list_dir', args: { path: otherOutsideDir } });
      });
      responseQueue.push((_req, res) => {
        sendOpenAiText(res, 'Done scanning approved outside folder.');
      });

      const askRes = await askEngine.runTask({
        goal: `Scan ${outsideDir}`,
        requestApproval: async (req) => {
          approvalCalls.push(req);
          // Allow outsideDir, deny otherOutsideDir
          const allow = req.preview?.path === outsideDir;
          return { allow };
        },
        onToolCallComplete: (tc) => {
          toolOutputs.push({ tool: tc.name, output: tc.output });
        },
      });

      expect(askRes.reason).toBe('done');
      expect(approvalCalls.length).toBe(2);
      expect(approvalCalls[0].tool).toBe('list_dir');
      expect(approvalCalls[0].isOutside).toBe(true);
      expect(approvalCalls[0].preview?.path).toBe(outsideDir);
      expect(approvalCalls[1].tool).toBe('list_dir');
      expect(approvalCalls[1].preview?.path).toBe(otherOutsideDir);

      const listOut = toolOutputs.find((t) => t.tool === 'list_dir' && t.output?.includes('alpha.txt'));
      expect(listOut?.output).toContain('[FILE] alpha.txt');
      expect(listOut?.output).not.toContain('[FILE] .env');
      const readOut = toolOutputs.find((t) => t.tool === 'read_file');
      expect(readOut?.output).toContain('secret-alpha-content');

      // 2. Unrestricted (auto-all) mode: outsideDir list_dir + glob + grep + read_file succeed with zero approval prompts
      const autoAllEngine = new AgentEngine(workspaceDir, {
        baseUrl: `http://127.0.0.1:${serverPort}/v1`,
        apiKey: 'test-key',
        selectedModel: 'mock-gpt-4o',
        permissionMode: 'auto-all',
      }, cpMgr);

      let autoApprovalCount = 0;
      const autoOutputs: Record<string, string | undefined> = {};

      responseQueue.push((_req, res) => {
        sendOpenAiToolCall(res, { id: 'call_aa_list', name: 'list_dir', args: { path: outsideDir } });
      });
      responseQueue.push((_req, res) => {
        sendOpenAiToolCall(res, { id: 'call_aa_glob', name: 'glob', args: { pattern: '*.txt', path: outsideDir } });
      });
      responseQueue.push((_req, res) => {
        sendOpenAiToolCall(res, { id: 'call_aa_grep', name: 'grep', args: { query: 'secret-alpha-content', path: outsideDir } });
      });
      responseQueue.push((_req, res) => {
        sendOpenAiText(res, 'Done unrestricted.');
      });

      const aaRes = await autoAllEngine.runTask({
        goal: `Scan ${outsideDir} unrestricted`,
        requestApproval: async () => {
          autoApprovalCount++;
          return { allow: false };
        },
        onToolCallComplete: (tc) => {
          autoOutputs[tc.name] = tc.output;
        },
      });

      expect(aaRes.reason).toBe('done');
      expect(autoApprovalCount).toBe(0);
      expect(autoOutputs['list_dir']).toContain('alpha.txt');
      expect(autoOutputs['glob']).toContain('alpha.txt');
      expect(autoOutputs['grep']).toContain('secret-alpha-content');
    } finally {
      fs.rmSync(outsideDir, { recursive: true, force: true });
      fs.rmSync(otherOutsideDir, { recursive: true, force: true });
    }
  });

  it('H-04: planMode=true with auto-all config enforces plan policy and denies write_file', async () => {
    const cpMgr = new CheckpointManager(userDataDir);
    const engine = new AgentEngine(workspaceDir, {
      baseUrl: `http://127.0.0.1:${serverPort}/v1`,
      apiKey: 'test-key',
      selectedModel: 'mock-gpt-4o',
      permissionMode: 'auto-all',
    }, cpMgr);

    let approvalRequested = false;
    const blockedPath = path.join(workspaceDir, 'h04-blocked.txt');
    responseQueue.push((_req, res) => {
      sendOpenAiToolCall(res, {
        id: 'call_h04_write',
        name: 'write_file',
        args: { path: 'h04-blocked.txt', content: 'should never be written' },
      });
    });
    responseQueue.push((_req, res) => {
      sendOpenAiText(res, 'Blocked write in plan mode.');
    });

    await engine.runTask({
      goal: 'Write file while planMode=true',
      planMode: true,
      requestApproval: async () => {
        approvalRequested = true;
        return { allow: true };
      },
    });

    expect(approvalRequested).toBe(false);
    expect(fs.existsSync(blockedPath)).toBe(false);
  });
});
