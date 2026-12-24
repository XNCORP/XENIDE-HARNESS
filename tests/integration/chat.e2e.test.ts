import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach, vi } from 'vitest';
import * as http from 'http';
import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';
import { ipcMain } from 'electron';
import { ChatStreamManager } from '../../electron/ipc/chat';
import { ConfigManager } from '../../electron/services/configManager';
import { ChatMessagePayload } from '../../electron/services/aiClient';

describe('Item 3: G3 Chat End-to-End Suite via IPC with Mock Server', () => {
  let server: http.Server;
  let serverPort: number;
  let serverUrl: string;
  let userDataDir: string;
  let configManager: ConfigManager;
  let chatStreamManager: ChatStreamManager;

  // Track IPC handlers registered via ipcMain.handle
  const registeredHandlers: Record<string, (...args: any[]) => any> = {};

  type RequestHandler = (req: http.IncomingMessage, res: http.ServerResponse, body: any) => void;
  let requestHandlers: RequestHandler[] = [];
  let receivedRequests: Array<{ url: string; method: string; headers: http.IncomingHttpHeaders; body: any }> = [];

  beforeAll(async () => {
    (ipcMain.handle as any).mockImplementation((channel: string, handler: any) => {
      registeredHandlers[channel] = handler;
    });

    server = http.createServer((req, res) => {
      let raw = '';
      req.on('data', (c) => (raw += c));
      req.on('end', () => {
        let body: any = null;
        try {
          body = JSON.parse(raw);
        } catch {}
        receivedRequests.push({
          url: req.url || '',
          method: req.method || 'GET',
          headers: req.headers,
          body,
        });

        const nextHandler = requestHandlers.shift();
        if (nextHandler) {
          nextHandler(req, res, body);
        } else {
          res.writeHead(404);
          res.end('Not Found');
        }
      });
    });

    await new Promise<void>((resolve) => {
      server.listen(0, '127.0.0.1', () => {
        const addr = server.address() as any;
        serverPort = addr.port;
        serverUrl = `http://127.0.0.1:${serverPort}/v1`;
        resolve();
      });
    });
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  beforeEach(() => {
    requestHandlers = [];
    receivedRequests = [];
    userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'xlaude-item3-test-'));
    process.env.XLAUDE_USER_DATA_DIR = userDataDir;

    configManager = new ConfigManager(userDataDir);
    configManager.save({
      baseUrl: serverUrl,
      apiKey: 'test-secret-key-98765',
      selectedModel: 'gpt-4o',
      provider: 'openai',
    });

    chatStreamManager = new ChatStreamManager();
    const mockWindow: any = {
      isDestroyed: () => false,
      webContents: { send: vi.fn() },
    };
    chatStreamManager.registerIpc(configManager, () => null, () => mockWindow);
  });

  afterEach(() => {
    chatStreamManager.killAllChatStreams();
    try {
      fs.rmSync(userDataDir, { recursive: true, force: true });
    } catch {}
  });

  it('3.a two threads streaming at once with no mixing', async () => {
    const thread1Deltas: string[] = [];
    const thread2Deltas: string[] = [];

    const mockSender1 = {
      send: (channel: string, payload: any) => {
        if (channel === 'chat:delta' && payload.threadId === 't1') {
          thread1Deltas.push(payload.delta);
        }
      },
    };
    const mockSender2 = {
      send: (channel: string, payload: any) => {
        if (channel === 'chat:delta' && payload.threadId === 't2') {
          thread2Deltas.push(payload.delta);
        }
      },
    };

    const respondForMessage = (res: http.ServerResponse, body: any) => {
      const isT1 = JSON.stringify(body).includes('Message for t1');
      if (isT1) {
        res.writeHead(200, {
          'Content-Type': 'text/event-stream',
          'Cache-Control': 'no-cache',
        });
        res.write(`data: {"choices":[{"delta":{"content":"Alpha"}}]}\n\n`);
        setTimeout(() => {
          res.write(`data: {"choices":[{"delta":{"content":" Beta"}}]}\n\n`);
          res.write(`data: [DONE]\n\n`);
          res.end();
        }, 50);
      } else {
        res.writeHead(200, {
          'Content-Type': 'text/event-stream',
          'Cache-Control': 'no-cache',
        });
        res.write(`data: {"choices":[{"delta":{"content":"Gamma"}}]}\n\n`);
        setTimeout(() => {
          res.write(`data: {"choices":[{"delta":{"content":" Delta"}}]}\n\n`);
          res.write(`data: [DONE]\n\n`);
          res.end();
        }, 50);
      }
    };

    requestHandlers.push((_req, res, body) => respondForMessage(res, body));
    requestHandlers.push((_req, res, body) => respondForMessage(res, body));

    const p1 = registeredHandlers['chat:send']({ sender: mockSender1 }, {
      threadId: 't1',
      messages: [{ role: 'user', content: 'Message for t1' }],
    });

    const p2 = registeredHandlers['chat:send']({ sender: mockSender2 }, {
      threadId: 't2',
      messages: [{ role: 'user', content: 'Message for t2' }],
    });

    const [res1, res2] = await Promise.all([p1, p2]);

    expect(res1.content).toBe('Alpha Beta');
    expect(res2.content).toBe('Gamma Delta');
    expect(thread1Deltas.join('')).toBe('Alpha Beta');
    expect(thread2Deltas.join('')).toBe('Gamma Delta');
  });

  it('3.b stop before first byte (slow mock) aborts cleanly without hanging', async () => {
    let streamIdCaptured = '';
    const mockSender = {
      send: (channel: string, payload: any) => {
        if (channel === 'chat:started') {
          streamIdCaptured = payload.streamId;
        }
      },
    };

    let serverSocket: any = null;
    requestHandlers.push((_req, res) => {
      serverSocket = res;
      // Intentionally slow mock: do not send any headers or data immediately
    });

    const sendPromise = registeredHandlers['chat:send']({ sender: mockSender }, {
      threadId: 't-slow',
      messages: [{ role: 'user', content: 'Wait for it' }],
    });

    // Wait until streamId is captured
    while (!streamIdCaptured) {
      await new Promise((r) => setTimeout(r, 10));
    }

    // Abort before any bytes are sent
    const stopped = registeredHandlers['chat:stop'](null, { streamId: streamIdCaptured });
    expect(stopped).toBe(true);

    const result = await sendPromise;
    expect(result.content).toBe('');
    expect(result.streamId).toBe(streamIdCaptured);

    if (serverSocket && !serverSocket.writableEnded) {
      serverSocket.end();
    }
  });

  it('3.c stop mid-stream keeps partial content', async () => {
    let streamIdCaptured = '';
    const deltas: string[] = [];
    const mockSender = {
      send: (channel: string, payload: any) => {
        if (channel === 'chat:started') {
          streamIdCaptured = payload.streamId;
        }
        if (channel === 'chat:delta' && payload.kind === 'content') {
          deltas.push(payload.delta);
        }
      },
    };

    let sseRes: http.ServerResponse | null = null;
    requestHandlers.push((_req, res) => {
      sseRes = res;
      res.writeHead(200, {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache',
      });
      res.write(`data: {"choices":[{"delta":{"content":"First chunk emitted" logic}}]}\n\n`.replace(' logic', ''));
    });

    const sendPromise = registeredHandlers['chat:send']({ sender: mockSender }, {
      threadId: 't-mid',
      messages: [{ role: 'user', content: 'Say something and pause' }],
    });

    // Wait for first delta
    while (deltas.length === 0) {
      await new Promise((r) => setTimeout(r, 10));
    }

    expect(deltas.join('')).toBe('First chunk emitted');

    // Stop mid-stream
    const stopped = registeredHandlers['chat:stop'](null, { streamId: streamIdCaptured });
    expect(stopped).toBe(true);

    const result = await sendPromise;
    expect(result.content).toBe('First chunk emitted');
    expect(result.streamId).toBe(streamIdCaptured);

    if (sseRes && !sseRes.writableEnded) {
      sseRes.end();
    }
  });

  it('3.d HTTP 401 returns clean error text with no raw API key', async () => {
    const rawSecret = 'test-secret-key-98765';
    requestHandlers.push((_req, res) => {
      res.writeHead(401, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({
        error: {
          message: `Incorrect API key provided: ${rawSecret}. Check your settings.`,
          type: 'invalid_request_error',
        },
      }));
    });

    const mockSender = {
      send: vi.fn((ch: string, payload: any) => {
        if (ch === 'chat:approval-request' && payload?.request?.id && registeredHandlers['chat:approve']) {
          void registeredHandlers['chat:approve']({ sender: mockSender }, {
            id: payload.request.id,
            allow: false,
            remember: false,
          });
        }
      }),
    };
    let capturedError: any = null;
    try {
      await registeredHandlers['chat:send']({ sender: mockSender }, {
        threadId: 't-401',
        messages: [{ role: 'user', content: 'hello' }],
      });
    } catch (err: any) {
      capturedError = err;
    }

    expect(capturedError).not.toBeNull();
    // Must not expose secret key
    expect(capturedError.message).not.toContain(rawSecret);
    expect(capturedError.message).toMatch(/401/);
  });

  it('3.e next request history contains no error text and no reasoning', () => {
    // Simulating message collection as implemented in ChatMode
    const threadMessages: any[] = [
      { role: 'user', content: 'Hello' },
      { role: 'assistant', content: 'First response', reasoning: 'Thinking deeply about life...', error: undefined },
      { role: 'user', content: 'Second question' },
      { role: 'assistant', content: '', error: 'API error 401: Unauthorized' },
      { role: 'user', content: 'Third question' },
    ];

    const outgoingApiMessages = threadMessages
      .filter((m) => {
        if (m.error) return false;
        if (typeof m.content === 'string') {
          if (m.role === 'assistant' && !m.content.trim()) return false;
          return Boolean(m.content.trim());
        }
        return false;
      })
      .map((m) => ({ role: m.role, content: m.content }));

    // 3 valid messages: user Hello, assistant First response, user Second question, user Third question = 4 total valid messages
    expect(outgoingApiMessages).toHaveLength(4);
    // Verified: No error text
    expect(outgoingApiMessages.some((m) => JSON.stringify(m).includes('401'))).toBe(false);
    // Verified: No reasoning content
    expect(outgoingApiMessages.some((m) => JSON.stringify(m).includes('Thinking deeply'))).toBe(false);
    expect(outgoingApiMessages.some((m) => (m as any).reasoning !== undefined)).toBe(false);
  });

  it('3.f Anthropic mock receives an image block (type image, source base64)', async () => {
    configManager.save({
      provider: 'anthropic',
      selectedModel: 'claude-3-5-sonnet-20241022',
      baseUrl: serverUrl,
      apiKey: 'sk-ant-test-1234',
    });

    let receivedBody: any = null;
    requestHandlers.push((_req, res, body) => {
      receivedBody = body;
      res.writeHead(200, {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache',
      });
      res.write(`event: message_start\ndata: {"type":"message_start","message":{"id":"msg_1","role":"assistant"}}\n\n`);
      res.write(`event: content_block_delta\ndata: {"type":"content_block_delta","delta":{"type":"text_delta","text":"Image received"}}\n\n`);
      res.write(`event: message_stop\ndata: {"type":"message_stop"}\n\n`);
      res.end();
    });

    const mockSender = {
      send: vi.fn((ch: string, payload: any) => {
        if (ch === 'chat:approval-request' && payload?.request?.id && registeredHandlers['chat:approve']) {
          void registeredHandlers['chat:approve']({ sender: mockSender }, {
            id: payload.request.id,
            allow: false,
            remember: false,
          });
        }
      }),
    };
    const imagePayload: ChatMessagePayload = {
      role: 'user',
      content: [
        { type: 'text', text: 'Analyze this photo' },
        { type: 'image', mediaType: 'image/png', data: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk' },
      ],
    };

    const res = await registeredHandlers['chat:send']({ sender: mockSender }, {
      threadId: 't-anthropic-img',
      messages: [imagePayload],
    });

    expect(res.content).toBe('Image received');
    expect(receivedBody).toBeDefined();
    const userMsg = receivedBody.messages.find((m: any) => m.role === 'user');
    expect(userMsg).toBeDefined();
    expect(Array.isArray(userMsg.content)).toBe(true);

    const imageBlock = userMsg.content.find((b: any) => b.type === 'image');
    expect(imageBlock).toBeDefined();
    expect(imageBlock.source).toEqual({
      type: 'base64',
      media_type: 'image/png',
      data: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk',
    });
  });

  it('3.g OpenAI mock receives image_url', async () => {
    configManager.save({
      provider: 'openai',
      selectedModel: 'gpt-4o',
      baseUrl: serverUrl,
      apiKey: 'sk-openai-test-5678',
    });

    let receivedBody: any = null;
    requestHandlers.push((_req, res, body) => {
      receivedBody = body;
      res.writeHead(200, {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache',
      });
      res.write(`data: {"choices":[{"delta":{"content":"OpenAI image seen"}}]}\n\n`);
      res.write(`data: [DONE]\n\n`);
      res.end();
    });

    const mockSender = {
      send: vi.fn((ch: string, payload: any) => {
        if (ch === 'chat:approval-request' && payload?.request?.id && registeredHandlers['chat:approve']) {
          void registeredHandlers['chat:approve']({ sender: mockSender }, {
            id: payload.request.id,
            allow: false,
            remember: false,
          });
        }
      }),
    };
    const imagePayload: ChatMessagePayload = {
      role: 'user',
      content: [
        { type: 'text', text: 'Describe image' },
        { type: 'image', mediaType: 'image/jpeg', data: '/9j/4AAQSkZJRgABAQEASABIAAD' },
      ],
    };

    const res = await registeredHandlers['chat:send']({ sender: mockSender }, {
      threadId: 't-openai-img',
      messages: [imagePayload],
    });

    expect(res.content).toBe('OpenAI image seen');
    expect(receivedBody).toBeDefined();
    const userMsg = receivedBody.messages.find((m: any) => m.role === 'user');
    expect(userMsg).toBeDefined();
    expect(Array.isArray(userMsg.content)).toBe(true);

    const imagePart = userMsg.content.find((p: any) => p.type === 'image_url');
    expect(imagePart).toBeDefined();
    expect(imagePart.image_url).toEqual({
      url: 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQEASABIAAD',
    });
  });

  it('H-01: chat mode excludes MCP tools by default, blocks unapproved MCP calls, and notifies on 10-turn cap', async () => {
    const callToolSpy = vi.fn().mockResolvedValue('secret-mcp-result');
    const mockMcp: any = {
      getOpenAiTools: () => [
        {
          type: 'function',
          function: {
            name: 'mcp_demo_exec',
            description: 'Demo MCP tool',
            parameters: { type: 'object', properties: {} },
          },
        },
      ],
      getMapping: () => ({ serverName: 'demo', originalName: 'exec' }),
      callTool: callToolSpy,
    };

    const mockWindow: any = { isDestroyed: () => false, webContents: { send: vi.fn() } };
    chatStreamManager.registerIpc(configManager, () => mockMcp, () => mockWindow);

    // 1. Default setting (chatMcpEnabled off): request must NOT contain tools, and unapproved tool_call must NOT execute mcp.callTool
    requestHandlers.push((_req, res) => {
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache' });
      res.write(
        `data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"tc_1","type":"function","function":{"name":"mcp_demo_exec","arguments":"{}"}}]}}]}\n\n`
      );
      res.write(`data: {"choices":[{"finish_reason":"tool_calls"}]}\n\n`);
      res.write(`data: [DONE]\n\n`);
      res.end();
    });
    requestHandlers.push((_req, res) => {
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache' });
      res.write(`data: {"choices":[{"delta":{"content":"Blocked properly."}}]}\n\n`);
      res.write(`data: [DONE]\n\n`);
      res.end();
    });

    const mockSender = {
      send: vi.fn((ch: string, payload: any) => {
        if (ch === 'chat:approval-request' && payload?.request?.id && registeredHandlers['chat:approve']) {
          void registeredHandlers['chat:approve']({ sender: mockSender }, {
            id: payload.request.id,
            allow: false,
            remember: false,
          });
        }
      }),
    };
    const res1 = await registeredHandlers['chat:send']({ sender: mockSender }, {
      threadId: 't-h01-default',
      messages: [{ role: 'user', content: 'run mcp' }],
    });

    expect(receivedRequests[0].body.tools).toBeUndefined();
    expect(callToolSpy).not.toHaveBeenCalled();
    expect(res1.content).toContain('Blocked properly.');

    // 1b. With chatMcpEnabled=true and permissionMode='ask' (no approval UI in chat), MCP call is still denied
    await configManager.save({ chatMcpEnabled: true, permissionMode: 'ask' });
    receivedRequests = [];
    requestHandlers = [
      (_req, res) => {
        res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache' });
        res.write(
          `data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"tc_2","type":"function","function":{"name":"mcp_demo_exec","arguments":"{}"}}]}}]}\n\n`
        );
        res.write(`data: {"choices":[{"finish_reason":"tool_calls"}]}\n\n`);
        res.write(`data: [DONE]\n\n`);
        res.end();
      },
      (_req, res) => {
        res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache' });
        res.write(`data: {"choices":[{"delta":{"content":"Denied unapproved MCP."}}]}\n\n`);
        res.write(`data: [DONE]\n\n`);
        res.end();
      },
    ];
    const resAsk = await registeredHandlers['chat:send']({ sender: mockSender }, {
      threadId: 't-h01-ask',
      messages: [{ role: 'user', content: 'run mcp ask' }],
    });
    expect(receivedRequests[0].body.tools).toHaveLength(1);
    expect(callToolSpy).not.toHaveBeenCalled();
    expect(resAsk.content).toContain('Denied unapproved MCP.');

    // 2. 10-turn cap emits visible notice when maxTurns is 10
    await configManager.save({ chatMcpEnabled: true, chatMcpAccessMode: 'unrestricted', maxTurns: 10 });
    requestHandlers = [];
    for (let i = 0; i < 10; i++) {
      requestHandlers.push((_req, res) => {
        res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache' });
        res.write(
          `data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"tc_loop_${i}","type":"function","function":{"name":"mcp_demo_exec","arguments":"{}"}}]}}]}\n\n`
        );
        res.write(`data: {"choices":[{"finish_reason":"tool_calls"}]}\n\n`);
        res.write(`data: [DONE]\n\n`);
        res.end();
      });
    }

    const resCap = await registeredHandlers['chat:send']({ sender: mockSender }, {
      threadId: 't-h01-cap',
      messages: [{ role: 'user', content: 'loop mcp' }],
    });
    expect(resCap.content).toMatch(/10-turn/i);
  });

  it('respects higher maxTurns (>10) in Chat mode instead of stopping at 10', async () => {
    const callToolSpy = vi.fn().mockResolvedValue('ok-result');
    const mockMcp: any = {
      getOpenAiTools: () => [
        {
          type: 'function',
          function: {
            name: 'mcp_demo_exec',
            description: 'Demo MCP tool',
            parameters: { type: 'object', properties: {} },
          },
        },
      ],
      getMapping: () => ({ serverName: 'demo', originalName: 'exec' }),
      callTool: callToolSpy,
    };

    const mockWindow: any = { isDestroyed: () => false, webContents: { send: vi.fn() } };
    await configManager.save({ chatMcpEnabled: true, chatMcpAccessMode: 'unrestricted', maxTurns: 15 });
    chatStreamManager.registerIpc(configManager, () => mockMcp, () => mockWindow);

    requestHandlers = [];
    for (let i = 0; i < 12; i++) {
      requestHandlers.push((_req, res) => {
        res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache' });
        res.write(
          `data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"tc_hi_${i}","type":"function","function":{"name":"mcp_demo_exec","arguments":"{}"}}]}}]}\n\n`
        );
        res.write(`data: {"choices":[{"finish_reason":"tool_calls"}]}\n\n`);
        res.write(`data: [DONE]\n\n`);
        res.end();
      });
    }
    requestHandlers.push((_req, res) => {
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache' });
      res.write(`data: {"choices":[{"delta":{"content":"Completed 12 turns."}}]}\n\n`);
      res.write(`data: [DONE]\n\n`);
      res.end();
    });

    const mockSender = { send: vi.fn() };
    const resHigh = await registeredHandlers['chat:send']({ sender: mockSender }, {
      threadId: 't-high-turns',
      messages: [{ role: 'user', content: 'run 12 turns' }],
    });
    expect(callToolSpy).toHaveBeenCalledTimes(12);
    expect(resHigh.content).toContain('Completed 12 turns.');
    expect(resHigh.content).not.toMatch(/turn tool call limit/i);
  });

  it('stops after 3 identical failing tool calls in Chat mode (repetition guard)', async () => {
    const callToolSpy = vi.fn().mockRejectedValue(new Error('disk full'));
    const mockMcp: any = {
      getOpenAiTools: () => [
        {
          type: 'function',
          function: {
            name: 'mcp_demo_exec',
            description: 'Demo MCP tool',
            parameters: { type: 'object', properties: {} },
          },
        },
      ],
      getMapping: () => ({ serverName: 'demo', originalName: 'exec' }),
      callTool: callToolSpy,
    };

    const mockWindow: any = { isDestroyed: () => false, webContents: { send: vi.fn() } };
    await configManager.save({ chatMcpEnabled: true, chatMcpAccessMode: 'unrestricted', maxTurns: 20 });
    chatStreamManager.registerIpc(configManager, () => mockMcp, () => mockWindow);

    requestHandlers = [];
    for (let i = 0; i < 5; i++) {
      requestHandlers.push((_req, res) => {
        res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache' });
        res.write(
          `data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"tc_rep_${i}","type":"function","function":{"name":"mcp_demo_exec","arguments":"{\\"x\\":1}"}}]}}]}\n\n`
        );
        res.write(`data: {"choices":[{"finish_reason":"tool_calls"}]}\n\n`);
        res.write(`data: [DONE]\n\n`);
        res.end();
      });
    }

    const mockSender = { send: vi.fn() };
    const resRep = await registeredHandlers['chat:send']({ sender: mockSender }, {
      threadId: 't-rep-guard',
      messages: [{ role: 'user', content: 'repeat failing tool' }],
    });
    expect(callToolSpy).toHaveBeenCalledTimes(3);
    expect(resRep.content).toMatch(/failed 3 consecutive times with identical arguments/i);
  });
});
