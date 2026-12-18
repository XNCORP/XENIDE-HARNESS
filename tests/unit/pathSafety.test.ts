import { describe, it, expect } from 'vitest';
import * as path from 'path';
import { isPathInside, pathsEqual } from '../../electron/agent/agentEngine';

describe('Path Safety', () => {
  const root = process.platform === 'win32' ? 'C:\\workspace\\project' : '/workspace/project';

  it('allows child file and directories inside root', () => {
    const childFile = path.join(root, 'src', 'index.ts');
    const childDir = path.join(root, 'node_modules');
    expect(isPathInside(root, childFile)).toBe(true);
    expect(isPathInside(root, childDir)).toBe(true);
    expect(isPathInside(root, root)).toBe(true);
  });

  it('rejects directory traversal attempts', () => {
    const outside1 = path.join(root, '..', 'other');
    const outside2 = path.join(root, '..', '..', 'etc', 'passwd');
    expect(isPathInside(root, outside1)).toBe(false);
    expect(isPathInside(root, outside2)).toBe(false);
  });

  it('rejects absolute paths pointing outside root', () => {
    const otherDrive = process.platform === 'win32' ? 'D:\\secret\\file.txt' : '/etc/shadow';
    expect(isPathInside(root, otherDrive)).toBe(false);
  });

  it('handles pathsEqual case sensitivity per platform', () => {
    const p1 = path.join(root, 'Foo', 'Bar.ts');
    const p2 = path.join(root, 'foo', 'bar.ts');
    if (process.platform === 'win32') {
      expect(pathsEqual(p1, p2)).toBe(true);
    } else {
      expect(pathsEqual(p1, p2)).toBe(false);
    }
  });
});
