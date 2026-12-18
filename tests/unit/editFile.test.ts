import { describe, it, expect } from 'vitest';
import { applyTextEdit } from '../../electron/agent/agentEngine';

describe('edit_file logic', () => {
  it('performs exact literal replacement with special symbols $&, $$, $`', () => {
    const original = 'const price = 100;\nconst tax = 10;\n';
    const target = 'const price = 100;';
    const replacement = 'const price = $& + $$ + $` + 100;';

    const res = applyTextEdit(original, target, replacement, 'test.ts');
    expect(res.success).toBe(true);
    if (res.success) {
      expect(res.updated).toBe('const price = $& + $$ + $` + 100;\nconst tax = 10;\n');
    }
  });

  it('preserves CRLF line endings when input has CRLF', () => {
    const original = 'line1\r\nline2\r\nline3\r\n';
    const target = 'line2';
    const replacement = 'line2_edited';

    const res = applyTextEdit(original, target, replacement, 'test.txt');
    expect(res.success).toBe(true);
    if (res.success) {
      expect(res.updated).toBe('line1\r\nline2_edited\r\nline3\r\n');
      expect(res.updated.includes('\r\n')).toBe(true);
    }
  });

  it('returns error with closest line hint when 0 matches found', () => {
    const original = 'alpha\nbeta\ngamma\n';
    const target = 'beta_not_here\nextra';

    const res = applyTextEdit(original, target, 'new', 'sample.ts');
    expect(res.success).toBe(false);
    if (!res.success) {
      expect(res.error).toContain('matched 0 times');
    }
  });

  it('returns line hint when first line of target is found', () => {
    const original = 'first\nsecond line here\nthird\n';
    const target = 'second line here\nfourth';

    const res = applyTextEdit(original, target, 'replaced', 'sample.ts');
    expect(res.success).toBe(false);
    if (!res.success) {
      expect(res.error).toContain('near line 2');
    }
  });

  it('fails if target matches more than 1 time', () => {
    const original = 'dup\nfoo\ndup\n';
    const target = 'dup';

    const res = applyTextEdit(original, target, 'unique', 'sample.ts');
    expect(res.success).toBe(false);
    if (!res.success) {
      expect(res.error).toContain('matched 2 times');
    }
  });
});
