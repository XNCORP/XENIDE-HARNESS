import { describe, it, expect } from 'vitest';
import { pruneContextHistory } from '../../electron/agent/agentEngine';

describe('Context Budget & History Elision', () => {
  it('does nothing when history is under 70% threshold', () => {
    const messages = [
      { role: 'user', content: 'hello' },
      { role: 'assistant', content: 'hi' },
    ];
    pruneContextHistory(messages, 100000);
    expect(messages[0].content).toBe('hello');
    expect(messages[1].content).toBe('hi');
  });

  it('replaces oldest tool outputs with [old output elided] when budget exceeded', () => {
    const bigOutput1 = 'x'.repeat(4000);
    const bigOutput2 = 'y'.repeat(4000);

    const messages = [
      { role: 'user', content: 'find something' },
      {
        role: 'assistant',
        content: null,
        tool_calls: [{ id: 'call_1', type: 'function', function: { name: 'grep', arguments: '{}' } }],
      },
      {
        role: 'tool',
        tool_call_id: 'call_1',
        content: bigOutput1,
      },
      {
        role: 'assistant',
        content: null,
        tool_calls: [{ id: 'call_2', type: 'function', function: { name: 'read_file', arguments: '{}' } }],
      },
      {
        role: 'tool',
        tool_call_id: 'call_2',
        content: bigOutput2,
      },
    ];

    // Context limit low enough so estimate exceeds 70%
    pruneContextHistory(messages, 2000);

    // Oldest tool output call_1 should be elided
    expect(messages[2].content).toBe('[old output elided]');
    // Latest tool output call_2 should be preserved (never split latest assistant/tool pair)
    expect(messages[4].content).toBe(bigOutput2);
  });
});
