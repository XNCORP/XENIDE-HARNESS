import { describe, it, expect } from 'vitest';
import { repairToolCallHistory } from '../../electron/agent/agentEngine';

describe('N-06: repairToolCallHistory drops assistant tool_calls without a valid string id', () => {
  it('filters out tool_calls lacking a non-empty string id while keeping valid calls and matching tool results', () => {
    const history: any[] = [
      { role: 'user', content: 'run tools' },
      {
        role: 'assistant',
        content: 'calling tools',
        tool_calls: [
          { id: null, type: 'function', function: { name: 'list_dir', arguments: '{}' } },
          { id: 12345, type: 'function', function: { name: 'list_dir', arguments: '{}' } },
          { id: '', type: 'function', function: { name: 'list_dir', arguments: '{}' } },
          { type: 'function', function: { name: 'list_dir', arguments: '{}' } },
          { id: 'valid_tc_1', type: 'function', function: { name: 'read_file', arguments: '{}' } },
        ],
      },
      { role: 'tool', tool_call_id: 'valid_tc_1', content: 'ok' },
    ];

    const repaired = repairToolCallHistory(history);
    const assistant = repaired.find((m: any) => m.role === 'assistant');
    expect(assistant).toBeDefined();
    expect(assistant.tool_calls).toHaveLength(1);
    expect(assistant.tool_calls[0].id).toBe('valid_tc_1');
    const toolMsgs = repaired.filter((m: any) => m.role === 'tool');
    expect(toolMsgs.map((m: any) => m.tool_call_id)).toEqual(['valid_tc_1']);
  });

  it('removes empty tool_calls array when every tool_call lacks a valid string id', () => {
    const history: any[] = [
      { role: 'user', content: 'hello' },
      {
        role: 'assistant',
        content: 'partial text',
        tool_calls: [
          { id: undefined, type: 'function', function: { name: 'list_dir', arguments: '{}' } },
          { id: 42, type: 'function', function: { name: 'read_file', arguments: '{}' } },
        ],
      },
      { role: 'tool', tool_call_id: 'stray', content: 'stray result' },
      { role: 'user', content: 'next' },
    ];

    const repaired = repairToolCallHistory(history);
    const assistant = repaired.find((m: any) => m.role === 'assistant');
    expect(assistant).toBeDefined();
    expect(assistant.tool_calls).toBeUndefined();
    expect(assistant.content).toBe('partial text');
    expect(repaired.some((m: any) => m.role === 'tool')).toBe(false);
  });
});
