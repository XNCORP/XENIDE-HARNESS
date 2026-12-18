import { describe, it, expect, vi, beforeEach } from 'vitest';
import { AgentApproveSchema } from '../../electron/ipc/schemas';
import { ApprovalManager, computeArgsHash } from '../../electron/agent/approvalManager';

describe('Approval Tokens & IPC Validation (Fix 10)', () => {
  let manager: ApprovalManager;

  beforeEach(() => {
    manager = new ApprovalManager();
  });

  it('validates AgentApproveSchema with strict Zod parsing (rejects non-uuid and extra keys)', () => {
    // Valid UUID payload
    const valid = {
      id: '123e4567-e89b-12d3-a456-426614174000',
      allow: true,
      remember: false,
    };
    expect(AgentApproveSchema.safeParse(valid).success).toBe(true);

    // Reject non-UUID
    const nonUuid = {
      id: 'not-a-uuid-123',
      allow: true,
    };
    expect(AgentApproveSchema.safeParse(nonUuid).success).toBe(false);

    // Reject extra keys
    const extraKey = {
      id: '123e4567-e89b-12d3-a456-426614174000',
      allow: true,
      maliciousField: 'hack',
    };
    expect(AgentApproveSchema.safeParse(extraKey).success).toBe(false);
  });

  it('rejects unknown approval token ID by resolving allow:false', async () => {
    const unknownId = '123e4567-e89b-12d3-a456-426614174000';
    const res = await manager.handleApprovalResponse(
      { id: unknownId, allow: true },
      { tool: 'run_command', input: { command: 'dir' } }
    );
    expect(res).toEqual({ allow: false, remember: false });
  });

  it('rejects replay of the same approval token ID twice (single-use)', async () => {
    const req = manager.createRequest({
      toolCallId: 'tc-1',
      tool: 'run_command',
      input: { command: 'git status' },
      workspace: 'C:\\test\\ws',
      reason: 'Manual check',
    });

    // First use: succeeds
    const res1 = await manager.handleApprovalResponse(
      { id: req.rendererPayload.id, allow: true },
      { tool: 'run_command', input: { command: 'git status' } }
    );
    expect(res1.allow).toBe(true);

    // Second use: must resolve allow:false (record deleted)
    const res2 = await manager.handleApprovalResponse(
      { id: req.rendererPayload.id, allow: true },
      { tool: 'run_command', input: { command: 'git status' } }
    );
    expect(res2).toEqual({ allow: false, remember: false });
  });

  it('rejects expired approval token ID by resolving allow:false', async () => {
    const req = manager.createRequest({
      toolCallId: 'tc-2',
      tool: 'run_command',
      input: { command: 'npm test' },
      workspace: 'C:\\test\\ws',
      reason: 'Manual check',
      ttlMs: -1000, // force expired
    });

    const res = await manager.handleApprovalResponse(
      { id: req.rendererPayload.id, allow: true },
      { tool: 'run_command', input: { command: 'npm test' } }
    );
    expect(res).toMatchObject({ allow: false, remember: false });
  });

  it('detects argument mutation between approval request and execution and resolves allow:false', async () => {
    const req = manager.createRequest({
      toolCallId: 'tc-3',
      tool: 'run_command',
      input: { command: 'git status' },
      workspace: 'C:\\test\\ws',
      reason: 'Check status',
    });

    // Renderer sends approval for tc-3 id, but attacker mutated input to "del /s /q *"
    const res = await manager.handleApprovalResponse(
      { id: req.rendererPayload.id, allow: true },
      { tool: 'run_command', input: { command: 'del /s /q *' } }
    );
    expect(res).toMatchObject({ allow: false, remember: false });
  });

  it('rejects pending approvals when window closed or aborted mid-prompt', async () => {
    const req = manager.createRequest({
      toolCallId: 'tc-4',
      tool: 'run_command',
      input: { command: 'git status' },
      workspace: 'C:\\test\\ws',
      reason: 'Manual check',
    });

    manager.abortAll('Window closed mid-prompt');

    const res = await manager.handleApprovalResponse(
      { id: req.rendererPayload.id, allow: true },
      { tool: 'run_command', input: { command: 'git status' } }
    );
    expect(res).toMatchObject({ allow: false, remember: false });
  });

  it('ignores remember: true for compound commands, secret paths, MCP tools, and install_skill', async () => {
    // 1. Secret path
    const secretReq = manager.createRequest({
      toolCallId: 'tc-s1',
      tool: 'read_file',
      input: { path: '.env' },
      workspace: 'C:\\test\\ws',
      reason: 'Secret file access',
      isSecret: true,
    });
    const secretRes = await manager.handleApprovalResponse(
      { id: secretReq.rendererPayload.id, allow: true, remember: true },
      { tool: 'read_file', input: { path: '.env' } }
    );
    expect(secretRes.allow).toBe(true);
    expect(secretRes.remember).toBe(false);

    // 2. Compound command
    const compoundReq = manager.createRequest({
      toolCallId: 'tc-c1',
      tool: 'run_command',
      input: { command: 'git status & dir' },
      workspace: 'C:\\test\\ws',
      reason: 'Compound command',
      isCompound: true,
    });
    const compoundRes = await manager.handleApprovalResponse(
      { id: compoundReq.rendererPayload.id, allow: true, remember: true },
      { tool: 'run_command', input: { command: 'git status & dir' } }
    );
    expect(compoundRes.allow).toBe(true);
    expect(compoundRes.remember).toBe(false);

    // 3. install_skill
    const skillReq = manager.createRequest({
      toolCallId: 'tc-sk1',
      tool: 'install_skill',
      input: { url: 'https://github.com/foo/bar' },
      workspace: 'C:\\test\\ws',
      reason: 'Skill install',
    });
    const skillRes = await manager.handleApprovalResponse(
      { id: skillReq.rendererPayload.id, allow: true, remember: true },
      { tool: 'install_skill', input: { url: 'https://github.com/foo/bar' } }
    );
    expect(skillRes.allow).toBe(true);
    expect(skillRes.remember).toBe(false);

    // 4. MCP tool
    const mcpReq = manager.createRequest({
      toolCallId: 'tc-m1',
      tool: 'mcp_custom_tool',
      input: { query: 'test' },
      workspace: 'C:\\test\\ws',
      reason: 'MCP invocation',
      isMcp: true,
    });
    const mcpRes = await manager.handleApprovalResponse(
      { id: mcpReq.rendererPayload.id, allow: true, remember: true },
      { tool: 'mcp_custom_tool', input: { query: 'test' } }
    );
    expect(mcpRes.allow).toBe(true);
    expect(mcpRes.remember).toBe(false);
  });

  it('strips raw arguments and toolCallId from renderer payload', () => {
    const req = manager.createRequest({
      toolCallId: 'secret-tool-call-id-999',
      tool: 'run_command',
      input: { command: 'git log --oneline', confidentialParam: 'supersecret' },
      workspace: 'C:\\test\\ws',
      reason: 'Run git log',
      preview: { command: 'git log --oneline' },
      isSecret: false,
      isCompound: false,
      isMcp: false,
      isOutside: false,
    });

    const payload = req.rendererPayload as any;
    expect(payload.id).toBeDefined();
    expect(payload.tool).toBe('run_command');
    expect(payload.preview).toEqual({ command: 'git log --oneline' });
    expect(payload.reason).toBe('Run git log');
    expect(payload.toolCallId).toBeUndefined();
    expect(payload.input).toBeUndefined();
    expect(payload.confidentialParam).toBeUndefined();
  });

  it('queues multiple approval requests so only one modal shows at a time', async () => {
    const sentModals: any[] = [];
    const sendFn = (payload: any) => {
      sentModals.push(payload);
    };

    // Agent invokes two tools requiring approval in parallel
    const p1 = manager.enqueueRequest(
      {
        toolCallId: 'tc-q1',
        tool: 'run_command',
        input: { command: 'git status' },
        workspace: 'C:\\test\\ws',
        reason: 'First modal',
      },
      sendFn
    );

    const p2 = manager.enqueueRequest(
      {
        toolCallId: 'tc-q2',
        tool: 'write_file',
        input: { path: 'a.txt', content: 'hello' },
        workspace: 'C:\\test\\ws',
        reason: 'Second modal',
      },
      sendFn
    );

    // Only the first modal should have been sent to renderer
    expect(sentModals.length).toBe(1);
    expect(sentModals[0].tool).toBe('run_command');

    // Approve the first modal
    const firstId = sentModals[0].id;
    await manager.handleApprovalResponse(
      { id: firstId, allow: true },
      { tool: 'run_command', input: { command: 'git status' } }
    );
    const r1 = await p1;
    expect(r1.allow).toBe(true);

    // Now the second modal should have been popped and sent
    expect(sentModals.length).toBe(2);
    expect(sentModals[1].tool).toBe('write_file');

    // Approve the second modal
    const secondId = sentModals[1].id;
    await manager.handleApprovalResponse(
      { id: secondId, allow: true },
      { tool: 'write_file', input: { path: 'a.txt', content: 'hello' } }
    );
    const r2 = await p2;
    expect(r2.allow).toBe(true);
  });
});
