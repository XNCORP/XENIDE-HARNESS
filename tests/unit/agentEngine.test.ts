import { describe, it, expect } from 'vitest';
import {
  applyTextEdit,
  truncateOutput,
  truncateOutputLarge,
  pruneContextHistory,
  normalizePath,
  isPathInside,
  pathsEqual,
  countDiffLines,
  PLAN_TOOLS,
} from '../../electron/agent/agentEngine';

describe('agentEngine core utilities', () => {
  describe('applyTextEdit', () => {
    it('replaces exact match in content', () => {
      const original = 'function foo() {\n  return 1;\n}';
      const target = '  return 1;';
      const replacement = '  return 2;';
      const res = applyTextEdit(original, target, replacement, 'test.ts');
      expect(res.success).toBe(true);
      if (res.success) {
        expect(res.updated).toBe('function foo() {\n  return 2;\n}');
      }
    });

    it('returns error when target is not found', () => {
      const original = 'const a = 1;';
      const res = applyTextEdit(original, 'const b = 2;', 'const c = 3;', 'test.ts');
      expect(res.success).toBe(false);
      if (!res.success) {
        expect(res.error).toContain('matched 0 times');
      }
    });

    it('returns error when target is ambiguous (multiple occurrences)', () => {
      const original = 'const x = 1;\nconst x = 1;';
      const res = applyTextEdit(original, 'const x = 1;', 'const y = 2;', 'test.ts');
      expect(res.success).toBe(false);
      if (!res.success) {
        expect(res.error).toContain('matched 2 times');
      }
    });

    it('handles multiline replacements cleanly', () => {
      const original = 'line1\nline2\nline3';
      const res = applyTextEdit(original, 'line2', 'line2a\nline2b', 'test.ts');
      expect(res.success).toBe(true);
      if (res.success) {
        expect(res.updated).toBe('line1\nline2a\nline2b\nline3');
      }
    });
  });

  describe('truncateOutput & truncateOutputLarge', () => {
    it('returns original output if under maxChars', () => {
      const text = 'short output';
      expect(truncateOutput(text, 100)).toBe(text);
      expect(truncateOutputLarge(text)).toBe(text);
    });

    it('truncates output exceeding maxChars with note', () => {
      const longText = 'a'.repeat(500);
      const res = truncateOutput(longText, 200);
      expect(res.length).toBeLessThan(longText.length);
      expect(res).toContain('[truncated 300 chars]');
    });

    it('head+tail preserves boundaries in truncateOutputLarge', () => {
      const hugeText = 'H'.repeat(600 * 1024) + 'T'.repeat(600 * 1024);
      const res = truncateOutputLarge(hugeText);
      expect(res.startsWith('H')).toBe(true);
      expect(res.endsWith('T')).toBe(true);
      expect(res).toContain('[truncated');
    });
  });

  describe('path safety & normalization', () => {
    it('normalizes relative and slash variants', () => {
      const p1 = normalizePath('./foo/bar');
      const p2 = normalizePath('foo/bar');
      expect(pathsEqual(p1, p2)).toBe(true);
    });

    it('correctly determines if child path is inside parent directory', () => {
      const parent = normalizePath('/home/user/project');
      const childInside = normalizePath('/home/user/project/src/index.ts');
      const childOutside = normalizePath('/home/user/other/secret.txt');

      expect(isPathInside(parent, childInside)).toBe(true);
      expect(isPathInside(parent, childOutside)).toBe(false);
    });
  });

  describe('pruneContextHistory', () => {
    it('mutates messages array to elide tool output above budget', () => {
      const messages: any[] = [
        { role: 'system', content: 'You are an agent' },
        {
          role: 'assistant',
          tool_calls: [{ id: 'call_1', function: { name: 'read_file' } }],
        },
        { role: 'tool', tool_call_id: 'call_1', content: 'x'.repeat(1000) },
        {
          role: 'assistant',
          tool_calls: [{ id: 'call_2', function: { name: 'read_file' } }],
        },
        { role: 'tool', tool_call_id: 'call_2', content: 'latest output' },
      ];
      pruneContextHistory(messages, 200);
      expect(messages[2].content).toBe('[old output elided]');
      expect(messages[4].content).toBe('latest output');
    });
  });

  describe('PLAN_TOOLS', () => {
    it('contains strictly read-only tools and excludes mutating tools', () => {
      const planNames = PLAN_TOOLS.map((t) => t.function.name);
      expect(planNames).toContain('read_file');
      expect(planNames).toContain('list_dir');
      expect(planNames).toContain('grep');
      expect(planNames).toContain('glob');
      expect(planNames).toContain('todo_write');
      expect(planNames).toContain('web_fetch');

      expect(planNames).not.toContain('write_file');
      expect(planNames).not.toContain('edit_file');
      expect(planNames).not.toContain('multi_edit');
      expect(planNames).not.toContain('run_command');
    });
  });
});
