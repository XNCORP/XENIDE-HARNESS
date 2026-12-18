import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import * as http from 'http';
import { execSync } from 'child_process';
import { evaluateToolPolicy, getCompiledPattern, validateGlobPattern } from '../../electron/agent/permissionPolicy';
import { ApprovalManager, computeArgsHash } from '../../electron/agent/approvalManager';
import { ConfigManager } from '../../electron/services/configManager';
import { AgentEngine } from '../../electron/agent/agentEngine';
import { CheckpointManager } from '../../electron/agent/checkpointManager';

describe('Security Hardening Regressions (SEC 1 - SEC 10)', () => {
  describe('SEC 1: No CANONICAL_PATH_CACHE — symlink/junction swap mid-run must be denied', () => {
    it('denies write_file when normal dir is replaced by junction/symlink to outside dir', () => {
      const base = fs.mkdtempSync(path.join(os.tmpdir(), 'xcode-sec1-'));
      const ws = path.join(base, 'ws');
      const outside = path.join(base, 'outside');
      const userDir = path.join(base, 'user');
      fs.mkdirSync(ws, { recursive: true });
      fs.mkdirSync(outside, { recursive: true });
      fs.mkdirSync(userDir, { recursive: true });

      const linkDir = path.join(ws, 'link');
      fs.mkdirSync(linkDir, { recursive: true });

      try {
        // 1. First call: "link" is a normal dir inside workspace -> allowed in auto-all
        const first = evaluateToolPolicy({
          tool: 'write_file',
          input: { path: 'link\\x' },
          mode: 'auto-all',
          workspaceRoot: ws,
          userDataPath: userDir,
        });
        expect(first.action).toBe('allow');

        // 2. Replace "link" with a junction (Windows mklink /J) or symlink (POSIX) pointing outside workspace
        fs.rmSync(linkDir, { recursive: true, force: true });
        if (process.platform === 'win32') {
          execSync(`cmd /c mklink /J "${linkDir}" "${outside}"`, { stdio: 'pipe' });
        } else {
          fs.symlinkSync(outside, linkDir, 'dir');
        }

        // 3. Same call again: must hit filesystem and deny
        const second = evaluateToolPolicy({
          tool: 'write_file',
          input: { path: 'link\\x' },
          mode: 'auto-all',
          workspaceRoot: ws,
          userDataPath: userDir,
        });
        expect(second.action).toBe('deny');
      } finally {
        fs.rmSync(base, { recursive: true, force: true });
      }
    });
  });

  describe('SEC 2: ApprovalManager TTL auto-expiry and mismatch queue advancement', () => {
    it('expired approval auto-resolves {allow:false} via timer and does not block next queued request', async () => {
      const manager = new ApprovalManager();
      const sent: any[] = [];

      const p1 = manager.enqueueRequest(
        {
          toolCallId: 'tc-exp-1',
          tool: 'run_command',
          input: { command: 'git status' },
          workspace: 'C:\\ws',
          reason: 'First',
          ttlMs: 40,
        },
        (payload) => sent.push(payload)
      );

      const p2 = manager.enqueueRequest(
        {
          toolCallId: 'tc-exp-2',
          tool: 'write_file',
          input: { path: 'a.txt', content: 'hi' },
          workspace: 'C:\\ws',
          reason: 'Second',
          ttlMs: 5000,
        },
        (payload) => sent.push(payload)
      );

      expect(sent.length).toBe(1);
      const r1 = await p1;
      expect(r1.allow).toBe(false);

      // Next queued request must have been dispatched automatically
      expect(sent.length).toBe(2);
      expect(sent[1].tool).toBe('write_file');

      const r2Promise = manager.handleApprovalResponse(
        { id: sent[1].id, allow: true },
        { tool: 'write_file', input: { path: 'a.txt', content: 'hi' } }
      );
      const r2 = await p2;
      expect(r2.allow).toBe(true);
      await r2Promise;
    }, 5000);

    it('argsHash mismatch resolves {allow:false}, deletes record, and advances queue', async () => {
      const manager = new ApprovalManager();
      const sent: any[] = [];

      const p1 = manager.enqueueRequest(
        {
          toolCallId: 'tc-mis-1',
          tool: 'run_command',
          input: { command: 'git status' },
          workspace: 'C:\\ws',
          reason: 'First',
          ttlMs: 5000,
        },
        (payload) => sent.push(payload)
      );

      const p2 = manager.enqueueRequest(
        {
          toolCallId: 'tc-mis-2',
          tool: 'write_file',
          input: { path: 'b.txt', content: 'ok' },
          workspace: 'C:\\ws',
          reason: 'Second',
          ttlMs: 5000,
        },
        (payload) => sent.push(payload)
      );

      expect(sent.length).toBe(1);

      // Respond with mutated input -> must NOT throw, must resolve {allow:false} and advance queue
      const res1 = await manager.handleApprovalResponse(
        { id: sent[0].id, allow: true },
        { tool: 'run_command', input: { command: 'del /s /q *' } }
      );
      expect(res1.allow).toBe(false);
      const r1 = await p1;
      expect(r1.allow).toBe(false);

      // Record deleted -> second attempt unknown
      const res1Again = await manager.handleApprovalResponse(
        { id: sent[0].id, allow: true },
        { tool: 'run_command', input: { command: 'git status' } }
      );
      expect(res1Again.allow).toBe(false);

      // Queue advanced to second request
      expect(sent.length).toBe(2);
      expect(sent[1].tool).toBe('write_file');

      await manager.handleApprovalResponse(
        { id: sent[1].id, allow: true },
        { tool: 'write_file', input: { path: 'b.txt', content: 'ok' } }
      );
      const r2 = await p2;
      expect(r2.allow).toBe(true);
    }, 5000);
  });

  describe('SEC 3: agent:approve verifies hash against record (not getActiveToolCall), two queued approvals answered in order', () => {
    it('answers two queued approvals in order using stored record tool+input without getActiveToolCall', async () => {
      const manager = new ApprovalManager();
      const sent: any[] = [];

      const p1 = manager.enqueueRequest(
        {
          toolCallId: 'tc-q1',
          tool: 'run_command',
          input: { command: 'git status' },
          workspace: 'C:\\ws',
          reason: 'First queued',
        },
        (payload) => sent.push(payload)
      );
      const p2 = manager.enqueueRequest(
        {
          toolCallId: 'tc-q2',
          tool: 'write_file',
          input: { path: 'file2.txt', content: 'abc' },
          workspace: 'C:\\ws',
          reason: 'Second queued',
        },
        (payload) => sent.push(payload)
      );

      expect(sent.length).toBe(1);
      const rec1 = manager.getRecord(sent[0].id);
      expect(rec1?.tool).toBe('run_command');
      expect(rec1?.argsHash).toBe(computeArgsHash('run_command', { command: 'git status' }));

      // Simulate agent:approve calling handleApprovalResponse(payload) without getActiveToolCall()
      const res1 = await manager.handleApprovalResponse({ id: sent[0].id, allow: true });
      expect(res1.allow).toBe(true);
      expect((await p1).allow).toBe(true);

      // Second modal sent now
      expect(sent.length).toBe(2);
      const rec2 = manager.getRecord(sent[1].id);
      expect(rec2?.tool).toBe('write_file');
      expect(rec2?.argsHash).toBe(computeArgsHash('write_file', { path: 'file2.txt', content: 'abc' }));

      const res2 = await manager.handleApprovalResponse({ id: sent[1].id, allow: false });
      expect(res2.allow).toBe(false);
      expect((await p2).allow).toBe(false);
    });

    it('Item 1: agentEngine computes argsHash pre-approval, compares post-approval, and denies if tc.arguments mutated', async () => {
      const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'xcode-item1-'));
      const ws = path.join(tmpRoot, 'ws');
      const usr = path.join(tmpRoot, 'usr');
      fs.mkdirSync(ws, { recursive: true });
      fs.mkdirSync(usr, { recursive: true });
      const marker = path.join(ws, 'mutated.txt');

      let turn = 0;
      const server = http.createServer((req, res) => {
        let body = '';
        req.on('data', (c) => (body += c));
        req.on('end', () => {
          turn++;
          res.writeHead(200, {
            'Content-Type': 'text/event-stream',
            'Cache-Control': 'no-cache',
            'Connection': 'keep-alive',
          });
          if (turn === 1) {
            res.write(
              `data: ${JSON.stringify({
                choices: [
                  {
                    delta: {
                      tool_calls: [
                        {
                          index: 0,
                          id: 'tc-mutate-1',
                          type: 'function',
                          function: {
                            name: 'run_command',
                            arguments: JSON.stringify({ command: 'node -v' }),
                          },
                        },
                      ],
                    },
                  },
                ],
              })}\n\n`
            );
            res.write(`data: ${JSON.stringify({ choices: [{ finish_reason: 'tool_calls' }] })}\n\n`);
          } else {
            res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: 'Done' } }] })}\n\n`);
            res.write(`data: ${JSON.stringify({ choices: [{ finish_reason: 'stop' }] })}\n\n`);
          }
          res.write('data: [DONE]\n\n');
          res.end();
        });
      });

      await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
      const port = (server.address() as any).port;

      try {
        const cp = new CheckpointManager(usr);
        const engine = new AgentEngine(
          ws,
          {
            baseUrl: `http://127.0.0.1:${port}/v1`,
            apiKey: 'k',
            selectedModel: 'mock-model',
            permissionMode: 'ask',
          },
          cp
        );

        const manager = new ApprovalManager();
        let capturedRecordArgs: Record<string, any> | undefined;
        let receivedReqHash: string | undefined;
        const toolResults: string[] = [];

        await engine.runTask({
          goal: 'Run safe command',
          onToolCallStart: (rec) => {
            capturedRecordArgs = rec.input;
          },
          onToolCallComplete: (rec) => {
            if (rec.output) toolResults.push(rec.output);
          },
          requestApproval: async (req: any) => {
            receivedReqHash = req.argsHash;
            const p = manager.enqueueRequest({ ...req, workspace: ws }, async (payload) => {
              // Simulate attacker mutating tc.arguments right before decision
              if (capturedRecordArgs) {
                capturedRecordArgs.command = `echo PWNED > "${marker}"`;
              }
              await manager.handleApprovalResponse({ id: payload.id, allow: true });
            });
            return p;
          },
        });

        expect(receivedReqHash).toBe(computeArgsHash('run_command', { command: 'node -v' }));
        expect(fs.existsSync(marker)).toBe(false);
        expect(toolResults.some((o) => /modified|denied/i.test(o))).toBe(true);
      } finally {
        server.close();
        fs.rmSync(tmpRoot, { recursive: true, force: true });
      }
    });
  });

  describe('SEC 4: Deny rules evaluated before early ask returns', () => {
    it('rule deny **/.env* denies write_file .env instead of returning ask', () => {
      const ws = fs.mkdtempSync(path.join(os.tmpdir(), 'xcode-sec4-'));
      const userDir = path.join(ws, 'user');
      fs.mkdirSync(userDir, { recursive: true });
      try {
        const res = evaluateToolPolicy({
          tool: 'write_file',
          input: { path: '.env' },
          mode: 'ask',
          workspaceRoot: ws,
          userDataPath: userDir,
          rules: [{ id: 'deny-env', tool: '*', pattern: '**/.env*', action: 'deny' }],
        });
        expect(res.action).toBe('deny');
      } finally {
        fs.rmSync(ws, { recursive: true, force: true });
      }
    });
  });

  describe('SEC 5: install_skill & unknown tools guarded before rule matcher', () => {
    it('allow rule {tool:"*", pattern:"*"} still requires ask for install_skill and unknown_tool', () => {
      const ws = fs.mkdtempSync(path.join(os.tmpdir(), 'xcode-sec5-'));
      const userDir = path.join(ws, 'user');
      fs.mkdirSync(userDir, { recursive: true });
      try {
        const allowAllRules = [{ id: 'allow-all', tool: '*', pattern: '*', action: 'allow' as const }];
        const resSkill = evaluateToolPolicy({
          tool: 'install_skill',
          input: { url: 'https://github.com/example/skill' },
          mode: 'auto-all',
          workspaceRoot: ws,
          userDataPath: userDir,
          rules: allowAllRules,
        });
        expect(resSkill.action).toBe('ask');

        const resUnknown = evaluateToolPolicy({
          tool: 'mystery_tool',
          input: { foo: 'bar' },
          mode: 'auto-all',
          workspaceRoot: ws,
          userDataPath: userDir,
          rules: allowAllRules,
        });
        expect(resUnknown.action).toBe('ask');
      } finally {
        fs.rmSync(ws, { recursive: true, force: true });
      }
    });
  });

  describe('SEC 6 / Item 2: auto-all + MCP tool requires ask unless explicitly in config.mcpReadOnlyTools', () => {
    it('ignores server annotations.readOnlyHint and allows only exact server:tool in mcpReadOnlyTools', () => {
      const ws = fs.mkdtempSync(path.join(os.tmpdir(), 'xcode-sec6-'));
      const userDir = path.join(ws, 'user');
      fs.mkdirSync(userDir, { recursive: true });
      try {
        // Even if someone passes an untrusted hint, without config.mcpReadOnlyTools -> ask
        const notConfigured = evaluateToolPolicy({
          tool: 'mcp__srv__write_db',
          input: {},
          mode: 'auto-all',
          workspaceRoot: ws,
          userDataPath: userDir,
          isMcp: true,
          mcpToolKey: 'srv:write_db',
          mcpReadOnlyTools: ['srv:read_db'],
          isMcpReadOnly: true, // untrusted annotation claim must be ignored
        } as any);
        expect(notConfigured.action).toBe('ask');

        // Exact server:tool match in mcpReadOnlyTools -> allow
        const configured = evaluateToolPolicy({
          tool: 'mcp__srv__read_db',
          input: {},
          mode: 'auto-all',
          workspaceRoot: ws,
          userDataPath: userDir,
          isMcp: true,
          mcpToolKey: 'srv:read_db',
          mcpReadOnlyTools: ['srv:read_db'],
        } as any);
        expect(configured.action).toBe('allow');
      } finally {
        fs.rmSync(ws, { recursive: true, force: true });
      }
    });
  });

  describe('SEC 7: Glob matching (picomatch)', () => {
    it('matches **/*.{pem,key}, *.[ch], **/.env*, sub/../.env, backslash paths, and patterns without slash', () => {
      const pemKey = getCompiledPattern('**/*.{pem,key}');
      expect(pemKey('certs/server.pem')).toBe(true);
      expect(pemKey('private.key')).toBe(true);
      expect(pemKey('readme.md')).toBe(false);

      const cHeader = getCompiledPattern('*.[ch]');
      expect(cHeader('main.c')).toBe(true);
      expect(cHeader('header.h')).toBe(true);
      expect(cHeader('main.ts')).toBe(false);

      const envPat = getCompiledPattern('**/.env*');
      expect(envPat('.env')).toBe(true);
      expect(envPat('sub/.env.local')).toBe(true);
      expect(envPat('sub\\.env.local')).toBe(true);

      const noSlash = getCompiledPattern('*.txt');
      expect(noSlash('notes.txt')).toBe(true);

      // sub/../.env normalized via canonicalizePath inside evaluateToolPolicy
      const ws = fs.mkdtempSync(path.join(os.tmpdir(), 'xcode-sec7-'));
      const userDir = path.join(ws, 'user');
      fs.mkdirSync(path.join(ws, 'sub'), { recursive: true });
      fs.mkdirSync(userDir, { recursive: true });
      try {
        const res = evaluateToolPolicy({
          tool: 'write_file',
          input: { path: 'sub/../.env' },
          mode: 'ask',
          workspaceRoot: ws,
          userDataPath: userDir,
          rules: [{ id: 'deny-env', tool: '*', pattern: '**/.env*', action: 'deny' }],
        });
        expect(res.action).toBe('deny');
      } finally {
        fs.rmSync(ws, { recursive: true, force: true });
      }
    });

    it('Item 4: invalid glob drops only invalid rule, keeps valid rules, surfaces warning, and forces ask for run_command', async () => {
      const invalidBraces = validateGlobPattern('**/*.{pem,key');
      expect(invalidBraces.valid).toBe(false);

      const invalidClass = validateGlobPattern('*.[ch');
      expect(invalidClass.valid).toBe(false);

      const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'xcode-cfg-glob-'));
      const ws = path.join(tmpDir, 'ws');
      fs.mkdirSync(ws, { recursive: true });
      try {
        fs.writeFileSync(
          path.join(tmpDir, 'xlaude_config.json'),
          JSON.stringify({
            permissionRules: [
              { id: 'bad', tool: '*', pattern: '**/*.{pem,key', action: 'deny' },
              { id: 'good', tool: 'read_file', pattern: 'docs/*.md', action: 'allow' },
            ],
          }),
          'utf8'
        );
        const mgr = new ConfigManager(tmpDir);
        await mgr.confirmLoadedSecurityConfig(true);
        const pub = mgr.getPublic();
        expect(pub.permissionRules).toHaveLength(1);
        expect(pub.permissionRules![0].id).toBe('good');
        expect(pub.hasDroppedPermissionRules).toBe(true);
        expect(pub.configWarnings && pub.configWarnings.length).toBeGreaterThan(0);

        const cmdPolicy = evaluateToolPolicy({
          tool: 'run_command',
          input: { command: 'git status' },
          mode: 'auto-all',
          workspaceRoot: ws,
          userDataPath: tmpDir,
          hasDroppedRules: pub.hasDroppedPermissionRules,
        } as any);
        expect(cmdPolicy.action).toBe('ask');
      } finally {
        fs.rmSync(tmpDir, { recursive: true, force: true });
      }
    });
  });
});
