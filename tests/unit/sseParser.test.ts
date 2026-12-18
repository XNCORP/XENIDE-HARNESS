import { describe, it, expect } from 'vitest';
import { parseSSELine } from '../../electron/services/aiClient';

describe('SSE Parser', () => {
  it('parses data: lines with space', () => {
    const res = parseSSELine('data: {"choices":[{"delta":{"content":"hello"}}]}');
    expect(res).not.toBeNull();
    expect(res?.data).toBe('{"choices":[{"delta":{"content":"hello"}}]}');
  });

  it('parses data: lines without space', () => {
    const res = parseSSELine('data:{"choices":[{"delta":{"content":"world"}}]}');
    expect(res).not.toBeNull();
    expect(res?.data).toBe('{"choices":[{"delta":{"content":"world"}}]}');
  });

  it('identifies stream [DONE] signal with or without space', () => {
    const res1 = parseSSELine('data: [DONE]');
    const res2 = parseSSELine('data:[DONE]');
    expect(res1?.isDone).toBe(true);
    expect(res2?.isDone).toBe(true);
  });

  it('identifies comment/keep-alive lines', () => {
    const res = parseSSELine(': ping');
    expect(res?.isComment).toBe(true);
  });

  it('returns null for blank or empty lines', () => {
    expect(parseSSELine('')).toBeNull();
    expect(parseSSELine('   ')).toBeNull();
    expect(parseSSELine('\r\n')).toBeNull();
  });
});
