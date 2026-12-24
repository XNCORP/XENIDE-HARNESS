import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import * as http from 'http';
import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';
import { AgentEngine } from '../../electron/agent/agentEngine';
import { CheckpointManager } from '../../electron/agent/checkpointManager';

describe('H-07: Agent error preservation, cutOff handling, output budget, and loop guards', () => {
  let server: http.Server;
  let serverPort: number;
  let receivedRequests: Array<{ body: any }> = [];
  let responseQueue: Array<(res: http.ServerResponse, body: any) => void> = [];
  let tempDir: string;
  let workspaceDir: string;
  let userDataDir: string;

  beforeAll(async () => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'xcode-h07-'));
    workspaceDir = path.join(tempDir, 'ws');
    userDataDir = path.join(tempDir, 'ud');
    fs.mkdirSync(workspaceDir, { recursive: true });
    fs.mkdirSync(userDataDir, { recursive: true });

    server = http.createServer((req, res) => {
      let data = '';
      req.on('data', (c) => { data += c; });
      req.on('end', () => {
        let parsed: any = {};
        try { parsed = JSON.parse(data); } catch {}
        receivedRequests.push({ body: parsed });
        const handler = responseQueue.shift();
        if (handler) {
          handler(res, parsed);
        } else {
          res.writeHead(500);
          res.end('No queued response');
        }
      });
    });

    await new Promise<void>((resolve) => {
      server.listen(0, '127.0.0.1', () => {
        serverPort = (server.address() as any).port;
        resolve();
      });
    });
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    try { fs.rmSync(tempDir, { recursive: true, force: true }); } catch {}
  });

  beforeEach(() => {
    receivedRequests = [];
    responseQueue = [];
  });

  function sendSseToolCall(res: http.ServerResponse, id: string, name: string, rawArgs: string, finishReason = 'tool_calls') {
    res.writeHead(200, { 'Content-Type': 'text/event-stream' });
    res.write(`data: ${JSON.stringify({
      choices: [{
        delta: {
          tool_calls: [{
            index: 0,
            id,
            type: 'function',
            function: { name, arguments: rawArgs },
          }],
        },
      }],
    })}\n\n`);
    res.write(`data: ${JSON.stringify({ choices: [{ finish_reason: finishReason }] })}\n\n`);
    res.write('data: [DONE]\n\n');
    res.end();
  }

  function sendSseText(res: http.ServerResponse, text: string, finishReason = 'stop') {
    res.writeHead(200, { 'Content-Type': 'text/event-stream' });
    res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: text } }] })}\n\n`);
    res.write(`data: ${JSON.stringify({ choices: [{ finish_reason: finishReason }] })}\n\n`);
    res.write('data: [DONE]\n\n');
    res.end();
  }

  function createEngine(overrides: any = {}) {
    const cm = new CheckpointManager(userDataDir);
    return new AgentEngine(workspaceDir, {
      baseUrl: `http://127.0.0.1:${serverPort}/v1`,
      apiKey: 'test-key',
      selectedModel: 'gpt-4o',
      provider: 'openai',
      effortMode: 'balanced',
      permissionMode: 'auto-all',
      maxTurns: 10,
      ...overrides,
    } as any, cm);
  }

  it('returns reason "error" and preserves messages on turn N API failure', async () => {
    // Turn 1: write_file
    responseQueue.push((res) => {
      sendSseToolCall(res, 'tc_1', 'write_file', JSON.stringify({ path: 'step1.txt', content: 'hello' }));
    });
    // Turn 2: HTTP 500 error
    responseQueue.push((res) => {
      res.writeHead(500, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: { message: 'Upstream server overloaded' } }));
    });

    const engine = createEngine();
    const result = await engine.runTask({ goal: 'Create step1.txt then finish' });

    expect(result.reason).toBe('error');
    expect(result.error).toMatch(/500|Upstream server overloaded/i);
    expect(result.messages && result.messages.length).toBeGreaterThanOrEqual(3); // user, assistant(tc), tool
    expect(result.diffs && result.diffs.length).toBe(1);
    expect(fs.existsSync(path.join(workspaceDir, 'step1.txt'))).toBe(true);
  }, 20000);

  it('uses >= 16384 output budget in agent mode even when effortMode is balanced', async () => {
    responseQueue.push((res) => sendSseText(res, 'Done!'));

    const engine = createEngine({ effortMode: 'balanced', maxTokens: undefined });
    const result = await engine.runTask({ goal: 'Say done' });

    expect(result.reason).toBe('done');
    expect(receivedRequests[0].body.max_tokens).toBeGreaterThanOrEqual(16384);
  });

  it('detects cut-off tool call (finish_reason=length), instructs model to split work, and bumps max_tokens', async () => {
    // Turn 1: cut-off tool call with invalid truncated JSON
    responseQueue.push((res) => {
      sendSseToolCall(res, 'tc_cut', 'write_file', '{"path":"big.txt","content":"abc', 'length');
    });
    // Turn 2: model splits and succeeds
    responseQueue.push((res) => {
      sendSseText(res, 'Split work completed.');
    });

    const engine = createEngine();
    const result = await engine.runTask({ goal: 'Write big file' });

    expect(result.reason).toBe('done');
    expect(receivedRequests.length).toBe(2);
    const turn2Messages = receivedRequests[1].body.messages;
    const toolMsg = turn2Messages.find((m: any) => m.role === 'tool' && m.tool_call_id === 'tc_cut');
    expect(toolMsg?.content).toMatch(/cut off|split/i);
    expect(receivedRequests[1].body.max_tokens).toBeGreaterThan(receivedRequests[0].body.max_tokens);
  });

  it('stops with error after 3 consecutive identical failing tool calls (repetition guard)', async () => {
    for (let i = 0; i < 5; i++) {
      responseQueue.push((res) => {
        sendSseToolCall(res, `tc_dup_${i}`, 'read_file', JSON.stringify({ path: 'nonexistent-file-xyz.txt' }));
      });
    }

    const engine = createEngine({ maxTurns: 10 });
    const result = await engine.runTask({ goal: 'Read missing file' });

    expect(result.reason).toBe('error');
    expect(result.text).toMatch(/3 consecutive|repeated/i);
    expect(receivedRequests.length).toBe(3);
  });

  it('compacts old turns and retries once on context_length_exceeded', async () => {
    // Turn 1: HTTP 400 context_length_exceeded
    responseQueue.push((res) => {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: { code: 'context_length_exceeded', message: 'context_length_exceeded: maximum context length reached' } }));
    });
    // Retry: succeeds
    responseQueue.push((res) => {
      sendSseText(res, 'Recovered after compaction.');
    });

    const longHistory = Array.from({ length: 12 }, (_, i) => ({
      role: i % 2 === 0 ? 'user' : 'assistant',
      content: `Turn ${i}: ` + 'x'.repeat(500),
    }));

    const engine = createEngine();
    const result = await engine.runTask({
      goal: 'Continue after long history',
      existingHistory: longHistory,
    });

    expect(result.reason).toBe('done');
    expect(result.text).toBe('Recovered after compaction.');
    expect(receivedRequests.length).toBe(2);
    expect(receivedRequests[1].body.messages.length).toBeLessThan(receivedRequests[0].body.messages.length);
  });

  it('retries once on empty model response and returns error (never done) if still empty', async () => {
    responseQueue.push((res) => {
      sendSseText(res, '');
    });
    responseQueue.push((res) => {
      sendSseText(res, '   ');
    });

    const engine = createEngine();
    const result = await engine.runTask({ goal: 'Build something' });

    expect(result.reason).toBe('error');
    expect(result.error).toContain('empty response');
    expect(receivedRequests.length).toBe(2);
  });
});
